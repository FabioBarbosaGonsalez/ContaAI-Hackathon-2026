"""O envio de e-mail (L6, #116; ADR 0023): a mensagem, o SMTP e o laço da fila (app.contas.avisos).

Por SMTP, com a biblioteca padrão: serve a qualquer serviço, sem dependência nova. Desligado por padrão: só liga com
CONTAAI_SMTP_HOST (app.config, `email_ligado`).

Segurança:
- TLS sempre, com o certificado conferido (STARTTLS obrigatório ou TLS direto); sem criptografia, só na própria máquina
  (app.config). Um servidor que não ofereça o STARTTLS não recebe nem a senha nem a mensagem;
- a mensagem não leva nada escrito por alguém (nome da organização, produto) nem dado da empresa: o e-mail não é
  verificado no cadastro, e a caixa pode ser de outra pessoa;
- o log leva só o tipo do erro: a resposta do servidor de e-mail costuma repetir o endereço.
"""

from __future__ import annotations

import asyncio
import logging
import smtplib
import ssl
import threading
from collections.abc import Callable
from contextlib import suppress
from datetime import datetime
from email.headerregistry import Address
from email.message import EmailMessage
from email.policy import SMTP
from email.utils import format_datetime, make_msgid, parseaddr

from app.config import Configuracao
from app.contas.avisos import AvisoPendente
from app.contas.servico import Contas
from app.nfe.importacao import agora_utc

log = logging.getLogger("contaai.correio")

ESPERA_DO_SERVIDOR_S = 15.0
INTERVALO_DA_FILA_S = 30.0
# Linhas de até 998 caracteres (RFC 5322, 2.1.1): com o limite padrão da biblioteca (78), o endereço comprido do
# List-Unsubscribe sairia codificado, e o programa de e-mail não o leria.
_FORMATO = SMTP.clone(max_line_length=998)
_FORMATO_DO_CORPO = SMTP.clone(max_line_length=76)  # RFC 2045, 6.7


def mensagem(cfg: Configuracao, para: str, alertas: int, codigo: str, quando: datetime | None = None) -> EmailMessage:
    base = cfg.endereco_publico
    novos = "1 alerta novo" if alertas == 1 else f"{alertas} alertas novos"
    destino = Address(addr_spec=para)
    if destino.addr_spec != para:
        # O contrato do cadastro aceita "(1)ana@b.c" e '"ana"@b.c', e a biblioteca entregaria os dois a ana@b.c: várias
        # contas com o mesmo endereço furariam o limite de um e-mail por hora.
        raise ValueError("Um endereço que o envio alteraria.")
    m = EmailMessage(policy=_FORMATO_DO_CORPO)
    m.set_content(
        "Olá,\n\n"
        f"Há {novos} de margem abaixo da meta, por causa de notas de compra importadas no ContaAI.\n\n"
        "Veja os produtos e os preços sugeridos no Painel:\n"
        f"{base}/painel\n\n"
        "Você recebe este e-mail porque pediu este aviso em Sua conta, no ContaAI. Para parar de receber, sem precisar "
        "entrar:\n"
        f"{base}/descadastro#{codigo}\n",
        cte="quoted-printable",  # só ASCII na rede: nem todo servidor aceita os acentos em 8 bits
    )
    m.policy = _FORMATO  # os cabeçalhos entram depois do corpo, com o formato deles
    m["From"] = cfg.smtp_remetente
    # Um endereço só, e nunca uma lista: em texto, um "a,b@c.d" cadastrado viraria dois destinatários.
    m["To"] = destino
    m["Subject"] = "ContaAI: margem abaixo da meta"
    m["Date"] = format_datetime(quando or agora_utc())
    # O domínio do remetente: o padrão da biblioteca poria o nome da máquina.
    m["Message-ID"] = make_msgid(domain=parseaddr(cfg.smtp_remetente or "")[1].rpartition("@")[2])
    m["Auto-Submitted"] = "auto-generated"  # RFC 3834: quem responde sozinho (férias) não responde a este
    # RFC 8058: o "cancelar inscrição" do próprio programa de e-mail, com um POST e sem abrir página.
    m["List-Unsubscribe"] = f"<{base}/api/email/descadastrar?codigo={codigo}>"
    m["List-Unsubscribe-Post"] = "List-Unsubscribe=One-Click"
    return m


def enviar(cfg: Configuracao, m: EmailMessage) -> None:
    """Uma conexão por mensagem (o volume é pequeno). As falhas saem como OSError: o SMTPException e o SSLError são."""
    host = cfg.smtp_host or ""
    tls = ssl.create_default_context()
    conexao: smtplib.SMTP
    if cfg.smtp_seguranca == "tls":
        conexao = smtplib.SMTP_SSL(host, cfg.smtp_porta, timeout=ESPERA_DO_SERVIDOR_S, context=tls)
    else:
        conexao = smtplib.SMTP(host, cfg.smtp_porta, timeout=ESPERA_DO_SERVIDOR_S)
    try:
        if cfg.smtp_seguranca == "starttls":
            conexao.starttls(context=tls)  # sem a extensão no servidor: SMTPNotSupportedError, antes da senha
        if cfg.smtp_usuario and cfg.smtp_senha:
            conexao.login(cfg.smtp_usuario, cfg.smtp_senha.get_secret_value())
        conexao.send_message(m)
        with suppress(OSError):  # o servidor já aceitou o e-mail: uma despedida que falha não pede outro envio
            conexao.quit()
    finally:
        conexao.close()


def _definitiva(erro: Exception) -> bool:
    """O servidor recusou o endereço de vez (5xx no RCPT). Um 5xx noutro ponto (a senha errada, por exemplo) é da
    configuração, que alguém conserta: esse é tentado de novo."""
    return isinstance(erro, smtplib.SMTPRecipientsRefused) and all(
        codigo >= 500 for codigo, _ in erro.recipients.values()
    )


def _entregar(contas: Contas, cfg: Configuracao, vencido: AvisoPendente, relogio: Callable[[], datetime]) -> bool:
    aviso = contas.reservar_aviso(vencido, relogio())
    if aviso is None:
        return False
    try:
        enviar(cfg, mensagem(cfg, aviso.email, aviso.alertas, aviso.codigo, relogio()))
    except Exception as e:  # qualquer defeito num aviso conta como falha dele, e os outros seguem
        desistiu = contas.aviso_falhou(aviso, relogio(), definitivo=_definitiva(e))
        log.warning(
            "Um alerta por e-mail não saiu (%s): %s.",
            type(e).__name__,
            "desistiu, e o alerta continua no Painel" if desistiu else "tenta de novo mais tarde",
        )
        return False
    contas.aviso_enviado(aviso, relogio())
    return True


def processar(
    contas: Contas, cfg: Configuracao, relogio: Callable[[], datetime], parar: threading.Event | None = None
) -> int:
    """Uma passada na fila. Devolve quantos e-mails o servidor aceitou. O relógio é lido a cada passo, porque um servidor
    lento segura cada envio por muitos segundos."""
    enviados = 0
    for vencido in contas.avisos_vencidos(relogio()):
        if parar is not None and parar.is_set():
            break
        enviados += _entregar(contas, cfg, vencido, relogio)
    return enviados


async def laco(contas: Contas, cfg: Configuracao) -> None:
    """Enquanto a API está no ar (app.main, ciclo_de_vida). Um erro da fila fica no log, e a próxima passada tenta."""
    parar = threading.Event()
    try:
        while True:
            try:
                await asyncio.to_thread(processar, contas, cfg, agora_utc, parar)
            except Exception as e:
                log.warning("A fila de e-mail falhou nesta passada (%s).", type(e).__name__)
            await asyncio.sleep(INTERVALO_DA_FILA_S)
    finally:
        # Cancelar a tarefa não para a thread: ela acaba o envio em curso e não começa outro.
        parar.set()
