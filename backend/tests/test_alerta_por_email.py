"""O alerta de margem por e-mail (L6, #116; ADR 0023): o envio desligado por padrão, o consentimento, a fila com nova
tentativa e o descadastro. O SMTP é um servidor falso em 127.0.0.1 (tests/apoio_smtp.py)."""

from __future__ import annotations

import asyncio
import email
import email.policy
import logging
import re
import shutil
import sqlite3
import ssl
import threading
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import pytest
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.x509.oid import NameOID
from fastapi.testclient import TestClient
from pydantic import SecretStr, ValidationError

from app import correio
from app import main as principal
from app.api import dependencias
from app.api.rotas import contas as rotas_contas
from app.api.rotas import notas as rotas_notas
from app.api.rotas import organizacao as rotas_organizacao
from app.config import Configuracao, configuracao
from app.contas import aviso_email
from app.contas.aviso_email import TEXTO_AVISO_EMAIL, VERSAO_AVISO_EMAIL
from app.contas.avisos import ESPERAS, INTERVALO
from app.contas.servico import PASTA_MIGRACOES, Contas
from app.main import app
from app.persistencia.banco import Banco
from tests.apoio_smtp import ServidorFalso, servidor_smtp
from tests.test_contas import SENHA, Relogio
from tests.test_empresa_propria import (
    cadastrar,
    com_conta,
    compra_anterior_mais_barata,
    criar_item,
    importar,
    nota_da_empresa,
)
from tests.test_papeis import BIA, membro_na_organizacao

ANA = "ana@exemplo.com.br"
ENDERECO = "http://localhost:3000"
REMETENTE = "ContaAI <avisos@contaai.example>"
SEGREDO = "senha-do-smtp-que-nao-pode-vazar"


def _cfg(porta: int = 2525, **kw: Any) -> Configuracao:
    base: dict[str, Any] = {
        "modo": "real",
        "smtp_host": "127.0.0.1",
        "smtp_porta": porta,
        "smtp_seguranca": "nenhuma",
        "smtp_remetente": REMETENTE,
        "endereco_publico": ENDERECO,
    }
    return Configuracao(_env_file=None, **(base | kw))  # type: ignore[call-arg]


@pytest.fixture
def smtp() -> Iterator[ServidorFalso]:
    with servidor_smtp() as falso:
        yield falso


@pytest.fixture
def relogio(motores_falsos, monkeypatch: pytest.MonkeyPatch) -> Relogio:
    r = Relogio()
    for modulo in (rotas_contas, rotas_notas, rotas_organizacao, dependencias):
        monkeypatch.setattr(modulo, "agora_utc", r)
    return r


@pytest.fixture
def ligado(relogio: Relogio, smtp: ServidorFalso) -> Configuracao:
    """Modo real (motores falsos) com o envio ligado no servidor falso."""
    cfg = _cfg(smtp.porta)
    app.dependency_overrides[configuracao] = lambda: cfg
    return cfg


def _servico(cfg: Configuracao) -> Contas:
    return dependencias.contas(cfg)


def _processar(cfg: Configuracao, relogio: Relogio) -> int:
    return correio.processar(_servico(cfg), cfg, relogio)


def _aceitar(c: TestClient) -> dict[str, Any]:
    r = c.post("/conta/alerta-por-email", json={"aceite": VERSAO_AVISO_EMAIL})
    assert r.status_code == 200, r.text
    return dict(r.json()["alertaPorEmail"])


def _com_empresa(relogio: Relogio) -> TestClient:
    c = com_conta(relogio, ANA)
    cadastrar(c)
    criar_item(c)
    assert importar(c, compra_anterior_mais_barata()).status_code == 200
    return c


def _importar_com_alerta(c: TestClient) -> None:
    r = importar(c, nota_da_empresa())
    assert r.status_code == 200, r.text
    assert len(r.json()["alertas"]) == 1


def _mensagem(bruta: bytes) -> email.message.EmailMessage:
    return email.message_from_bytes(bruta, policy=email.policy.default)  # type: ignore[return-value]


def _texto(bruta: bytes) -> str:
    return str(_mensagem(bruta).get_content())


# -- configuração -------------------------------------------------------------------------------------------


def test_o_envio_vem_desligado_e_as_linhas_vazias_do_env_nao_ligam(monkeypatch: pytest.MonkeyPatch) -> None:
    assert Configuracao(_env_file=None).email_ligado is False  # type: ignore[call-arg]
    for nome in ("SMTP_HOST", "SMTP_USUARIO", "SMTP_SENHA", "SMTP_REMETENTE", "ENDERECO_PUBLICO"):
        monkeypatch.setenv(f"CONTAAI_{nome}", "")
    assert Configuracao(_env_file=None).email_ligado is False  # type: ignore[call-arg]


@pytest.mark.parametrize(
    "campos",
    [
        {"smtp_remetente": None},
        {"endereco_publico": None},
        {"smtp_usuario": "u"},  # usuário sem senha
        {"smtp_senha": "s"},  # senha sem usuário
        {"smtp_host": "smtp.exemplo.com"},  # "nenhuma" fora da própria máquina: iria em texto claro
        {"endereco_publico": "http://contaai.example"},  # o link do descadastro só por HTTPS
        {"endereco_publico": "https://contaai.example/pasta"},
        {"smtp_remetente": "sem-arroba"},
        {"smtp_remetente": "ContaAI <a@b.example>\r\nBcc: x@y.example"},
    ],
)
def test_a_configuracao_pela_metade_ou_insegura_nao_sobe(campos: dict[str, Any]) -> None:
    with pytest.raises(ValidationError):
        _cfg(**campos)


def test_o_erro_da_configuracao_nao_mostra_a_senha() -> None:
    with pytest.raises(ValidationError) as erro:
        _cfg(smtp_usuario="u", smtp_senha=SEGREDO, smtp_remetente=None)
    assert SEGREDO not in str(erro.value)


def test_a_barra_final_do_endereco_sai() -> None:
    assert _cfg(endereco_publico="https://contaai.example/").endereco_publico == "https://contaai.example"


# -- consentimento ------------------------------------------------------------------------------------------


def test_com_o_envio_desligado_a_conta_diz_que_nao_ha_e_o_aceite_e_recusado(relogio: Relogio) -> None:
    c = com_conta(relogio)
    assert c.get("/conta").json()["alertaPorEmail"] == {
        "disponivel": False,
        "aceite": None,
        "aviso": TEXTO_AVISO_EMAIL,
    }
    r = c.post("/conta/alerta-por-email", json={"aceite": VERSAO_AVISO_EMAIL})
    assert r.status_code == 409
    assert c.get("/conta").json()["alertaPorEmail"]["aceite"] is None


def test_o_aceite_grava_a_versao_e_a_data_e_retirar_apaga(ligado: Configuracao, relogio: Relogio) -> None:
    c = com_conta(relogio)
    antes = c.get("/conta").json()["alertaPorEmail"]
    assert (antes["disponivel"], antes["aceite"]) == (True, None)  # nunca marcado de antemão
    aceite = _aceitar(c)["aceite"]
    assert aceite["versao"] == VERSAO_AVISO_EMAIL
    assert datetime.fromisoformat(aceite["aceitoEm"]) == relogio.agora
    r = c.post("/conta/alerta-por-email/retirar")
    assert r.status_code == 200 and r.json()["alertaPorEmail"]["aceite"] is None


def test_uma_versao_que_nao_e_a_atual_e_recusada(ligado: Configuracao, relogio: Relogio) -> None:
    r = com_conta(relogio).post("/conta/alerta-por-email", json={"aceite": "2020-01-01"})
    assert r.status_code == 422


def test_retirar_funciona_com_o_envio_desligado(ligado: Configuracao, relogio: Relogio) -> None:
    c = com_conta(relogio)
    _aceitar(c)
    app.dependency_overrides[configuracao] = lambda: Configuracao(modo="real")
    assert c.get("/conta").json()["alertaPorEmail"]["aceite"] is not None
    assert c.post("/conta/alerta-por-email/retirar").json()["alertaPorEmail"]["aceite"] is None


def test_sem_sessao_nao_ha_aceite(ligado: Configuracao) -> None:
    c = TestClient(app)
    assert c.post("/conta/alerta-por-email", json={"aceite": VERSAO_AVISO_EMAIL}).status_code == 401
    assert c.post("/conta/alerta-por-email/retirar").status_code == 401


def test_o_arquivo_dos_dados_leva_o_aceite_e_nao_o_codigo(ligado: Configuracao, relogio: Relogio) -> None:
    c = com_conta(relogio)
    _aceitar(c)
    r = c.post("/conta/dados", json={"senha": SENHA})
    assert r.json()["conta"]["alertaPorEmail"]["versao"] == VERSAO_AVISO_EMAIL
    with _servico(ligado).banco.transacao() as b:
        codigo = b.execute("SELECT alerta_email_codigo FROM usuarios").fetchone()[0]
    assert codigo and codigo not in r.text
    assert any("descadastro" in frase for frase in r.json()["naoIncluido"])


# -- do alerta ao e-mail -------------------------------------------------------------------------------------


def test_o_alerta_chega_a_quem_optou_e_so_a_quem_optou(
    ligado: Configuracao, relogio: Relogio, smtp: ServidorFalso
) -> None:
    ana = _com_empresa(relogio)
    membro_na_organizacao(ana, relogio)  # a Bia vê a mesma empresa e não optou
    _aceitar(ana)
    _importar_com_alerta(ana)
    assert smtp.mensagens == []  # a importação não espera o e-mail
    assert _processar(ligado, relogio) == 1
    assert len(smtp.destinatarios) == 1 and f"<{ANA}>" in smtp.destinatarios[0]
    assert BIA not in smtp.destinatarios[0]
    assert _processar(ligado, relogio) == 0 and len(smtp.mensagens) == 1  # um envio só


def test_outra_pessoa_importa_e_quem_optou_recebe(ligado: Configuracao, relogio: Relogio, smtp: ServidorFalso) -> None:
    ana = _com_empresa(relogio)
    bia = membro_na_organizacao(ana, relogio)
    _aceitar(bia)
    _importar_com_alerta(ana)
    _processar(ligado, relogio)
    assert len(smtp.destinatarios) == 1 and f"<{BIA}>" in smtp.destinatarios[0]


def test_a_mensagem_tem_o_minimo_e_o_descadastro(ligado: Configuracao, relogio: Relogio, smtp: ServidorFalso) -> None:
    c = _com_empresa(relogio)
    _aceitar(c)
    _importar_com_alerta(c)
    _processar(ligado, relogio)
    m = _mensagem(smtp.mensagens[0])
    texto = str(m.get_content())
    assert (m["To"], m["From"]) == (ANA, REMETENTE)
    assert "1 alerta novo" in texto and f"{ENDERECO}/painel" in texto
    codigo = re.search(rf"{re.escape(ENDERECO)}/descadastro#([A-Za-z0-9_-]{{43}})\b", texto)
    assert codigo is not None
    # RFC 8058: o descadastro com um clique do próprio programa de e-mail.
    assert m["List-Unsubscribe"] == f"<{ENDERECO}/api/email/descadastrar?codigo={codigo[1]}>"
    assert m["List-Unsubscribe-Post"] == "List-Unsubscribe=One-Click"
    assert m["Auto-Submitted"] == "auto-generated"
    assert m["Message-ID"].endswith("@contaai.example>")  # nunca o nome da máquina
    # Nada da empresa: o e-mail não é verificado no cadastro, e pode chegar a outra pessoa.
    for proibido in ("Chocolate", "Mercadinho", "Escritório", "11222333000181", "R$", "%"):
        assert proibido not in texto, proibido


def test_o_cabecalho_do_descadastro_vai_inteiro_na_rede() -> None:
    """Um endereço longo não pode sair quebrado nem codificado (RFC 2047): o programa de e-mail não o leria."""
    cfg = _cfg(endereco_publico="https://contaai-demo-com-um-nome-bem-comprido.westus2.cloudapp.azure.com")
    codigo = "a" * 43
    bruta = correio.mensagem(cfg, ANA, 2, codigo).as_bytes()
    esperado = f"List-Unsubscribe: <{cfg.endereco_publico}/api/email/descadastrar?codigo={codigo}>"
    assert esperado.encode() in re.split(rb"\r?\n", bruta)


def test_um_endereco_com_virgula_nao_vira_dois_destinatarios() -> None:
    """O contrato do cadastro aceita a vírgula: num cabeçalho em texto, "x,bia@..." chegaria à Bia."""
    with pytest.raises(Exception, match="addr-spec|address|Invalid|invalid"):
        correio.mensagem(_cfg(), f"x,{BIA}", 1, "a" * 43)


def test_a_nota_repetida_nao_avisa_de_novo(ligado: Configuracao, relogio: Relogio, smtp: ServidorFalso) -> None:
    c = _com_empresa(relogio)
    _aceitar(c)
    _importar_com_alerta(c)
    _processar(ligado, relogio)
    relogio.andar(minutes=20)
    assert importar(c, nota_da_empresa()).json()["jaImportada"] is True
    relogio.andar(minutes=50)
    assert _processar(ligado, relogio) == 0


def test_com_o_envio_desligado_nada_entra_na_fila(ligado: Configuracao, relogio: Relogio) -> None:
    c = _com_empresa(relogio)
    _aceitar(c)
    app.dependency_overrides[configuracao] = lambda: Configuracao(modo="real")
    _importar_com_alerta(c)
    assert _servico(ligado).avisos_vencidos(relogio.agora) == []


def test_a_demonstracao_nao_manda_email(ligado: Configuracao, relogio: Relogio) -> None:
    c = com_conta(relogio)
    _aceitar(c)
    demo = TestClient(app)
    assert demo.post("/demo/restaurar").status_code == 200
    espaco = {"X-ContaAI-Espaco": demo.post("/espacos").json()["id"]}
    from tests.test_nfe import NOTA_2, nota

    assert c.post(
        "/nfe/importar", files={"arquivo": ("n.xml", nota(NOTA_2), "application/xml")}, headers=espaco
    ).status_code in (200, 409)
    assert _servico(ligado).avisos_vencidos(relogio.agora) == []


def test_a_fila_com_erro_nao_derruba_a_importacao(
    ligado: Configuracao, relogio: Relogio, monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    c = _com_empresa(relogio)
    _aceitar(c)

    def quebra(*_: object) -> None:
        raise sqlite3.OperationalError("database is locked")

    monkeypatch.setattr(Contas, "avisar_da_margem", quebra)
    _importar_com_alerta(c)  # 200: a nota já está gravada, e o alerta está no Painel
    assert "OperationalError" in caplog.text


# -- a fila ---------------------------------------------------------------------------------------------------


@pytest.fixture
def fila(ligado: Configuracao, relogio: Relogio) -> tuple[Contas, str]:
    """A Ana optou. O serviço e o id da organização dela."""
    c = com_conta(relogio, ANA)
    _aceitar(c)
    return _servico(ligado), str(c.get("/conta").json()["organizacao"]["id"])


def test_no_maximo_um_email_por_hora_e_os_alertas_se_juntam(
    fila: tuple[Contas, str], ligado: Configuracao, relogio: Relogio, smtp: ServidorFalso
) -> None:
    contas, org = fila
    contas.avisar_da_margem(org, 1, relogio.agora)
    assert _processar(ligado, relogio) == 1
    for _ in range(3):
        relogio.andar(minutes=5)
        contas.avisar_da_margem(org, 2, relogio.agora)
        assert _processar(ligado, relogio) == 0
    relogio.agora += INTERVALO
    assert _processar(ligado, relogio) == 1
    assert "6 alertas novos" in _texto(smtp.mensagens[1])


def test_desligar_e_ligar_nao_fura_o_intervalo(
    fila: tuple[Contas, str], ligado: Configuracao, relogio: Relogio
) -> None:
    contas, org = fila
    contas.avisar_da_margem(org, 1, relogio.agora)
    _processar(ligado, relogio)
    with contas.banco.transacao() as b:
        usuario = b.execute("SELECT id FROM usuarios").fetchone()[0]
    contas.retirar_alerta_por_email(usuario)
    contas.aceitar_alerta_por_email(usuario, VERSAO_AVISO_EMAIL, relogio.agora)
    contas.avisar_da_margem(org, 1, relogio.agora)
    assert _processar(ligado, relogio) == 0


def test_o_que_falha_por_enquanto_e_tentado_de_novo_ate_o_teto(
    fila: tuple[Contas, str],
    ligado: Configuracao,
    relogio: Relogio,
    smtp: ServidorFalso,
    caplog: pytest.LogCaptureFixture,
) -> None:
    contas, org = fila
    smtp.resposta_rcpt = "451 tente depois"
    contas.avisar_da_margem(org, 1, relogio.agora)
    for espera in ESPERAS:
        assert _processar(ligado, relogio) == 0
        assert contas.avisos_vencidos(relogio.agora) == []  # não antes da espera
        relogio.agora += espera
        assert len(contas.avisos_vencidos(relogio.agora)) == 1
    _processar(ligado, relogio)  # a última
    relogio.andar(days=2)
    assert contas.avisos_vencidos(relogio.agora) == []
    assert "desistiu" in caplog.text and ANA not in caplog.text


def test_depois_de_uma_falha_o_envio_se_recupera(
    fila: tuple[Contas, str], ligado: Configuracao, relogio: Relogio, smtp: ServidorFalso
) -> None:
    contas, org = fila
    smtp.resposta_rcpt = "451 tente depois"
    contas.avisar_da_margem(org, 1, relogio.agora)
    _processar(ligado, relogio)
    smtp.resposta_rcpt = "250 ok"
    relogio.agora += ESPERAS[0]
    assert _processar(ligado, relogio) == 1 and len(smtp.mensagens) == 1


def test_o_endereco_recusado_de_vez_nao_e_insistido(
    fila: tuple[Contas, str], ligado: Configuracao, relogio: Relogio, smtp: ServidorFalso
) -> None:
    contas, org = fila
    smtp.resposta_rcpt = "550 nao existe"
    contas.avisar_da_margem(org, 1, relogio.agora)
    _processar(ligado, relogio)
    relogio.andar(days=2)
    assert contas.avisos_vencidos(relogio.agora) == []


def test_servidor_fora_do_ar_conta_como_falha_e_nao_para_os_outros(
    fila: tuple[Contas, str], relogio: Relogio, monkeypatch: pytest.MonkeyPatch, ligado: Configuracao
) -> None:
    contas, org = fila
    bia = com_conta(relogio, BIA)
    _aceitar(bia)
    contas.avisar_da_margem(org, 1, relogio.agora)
    contas.avisar_da_margem(str(bia.get("/conta").json()["organizacao"]["id"]), 1, relogio.agora)
    chegaram = []

    def enviar(_cfg: Configuracao, m: email.message.EmailMessage) -> None:
        if m["To"] == ANA:
            raise RuntimeError("um defeito qualquer")
        chegaram.append(m["To"])

    monkeypatch.setattr(correio, "enviar", enviar)
    assert _processar(ligado, relogio) == 1 and chegaram == [BIA]


def test_o_alerta_que_chega_durante_o_envio_nao_se_perde(fila: tuple[Contas, str], relogio: Relogio) -> None:
    contas, org = fila
    contas.avisar_da_margem(org, 1, relogio.agora)
    (aviso,) = contas.avisos_vencidos(relogio.agora)
    contas.avisar_da_margem(org, 2, relogio.agora)
    contas.aviso_enviado(aviso, relogio.agora)
    (resto,) = contas.avisos_vencidos(relogio.agora + INTERVALO)
    assert resto.alertas == 2


def test_quem_retira_sai_da_organizacao_ou_da_conta_nao_recebe(
    ligado: Configuracao, relogio: Relogio, smtp: ServidorFalso
) -> None:
    ana = _com_empresa(relogio)
    bia = membro_na_organizacao(ana, relogio)
    _aceitar(ana)
    _aceitar(bia)
    org = str(ana.get("/conta").json()["organizacao"]["id"])
    contas = _servico(ligado)
    contas.avisar_da_margem(org, 1, relogio.agora)
    assert len(contas.avisos_vencidos(relogio.agora)) == 2
    assert bia.post("/organizacao/sair").status_code in (200, 204)
    ana.post("/conta/alerta-por-email/retirar")
    assert _processar(ligado, relogio) == 0 and smtp.mensagens == []
    _aceitar(ana)  # voltar a aceitar não ressuscita o que estava na fila
    assert _processar(ligado, relogio) == 0


def test_mudar_o_texto_do_aviso_suspende_o_envio_ate_o_novo_aceite(
    fila: tuple[Contas, str], ligado: Configuracao, relogio: Relogio, monkeypatch: pytest.MonkeyPatch
) -> None:
    contas, org = fila
    contas.avisar_da_margem(org, 1, relogio.agora)
    monkeypatch.setattr(aviso_email, "VERSAO_AVISO_EMAIL", "2099-01-01")
    assert contas.avisos_vencidos(relogio.agora) == []


def test_quem_se_descadastra_no_meio_do_lote_nao_recebe(
    ligado: Configuracao, relogio: Relogio, monkeypatch: pytest.MonkeyPatch
) -> None:
    ana = _com_empresa(relogio)
    bia = membro_na_organizacao(ana, relogio)
    _aceitar(ana)
    _aceitar(bia)
    contas = _servico(ligado)
    contas.avisar_da_margem(str(ana.get("/conta").json()["organizacao"]["id"]), 1, relogio.agora)
    chegaram = []

    def enviar(_cfg: Configuracao, m: email.message.EmailMessage) -> None:
        chegaram.append(m["To"])
        for c in (ana, bia):  # as duas param enquanto o primeiro e-mail sai
            c.post("/conta/alerta-por-email/retirar")

    monkeypatch.setattr(correio, "enviar", enviar)
    assert _processar(ligado, relogio) == 1 and len(chegaram) == 1


def test_a_gravacao_que_falha_depois_do_envio_nao_repete_o_email(
    fila: tuple[Contas, str],
    ligado: Configuracao,
    relogio: Relogio,
    smtp: ServidorFalso,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    contas, org = fila
    contas.avisar_da_margem(org, 1, relogio.agora)

    def quebra(*_: object) -> None:
        raise sqlite3.OperationalError("disk full")

    monkeypatch.setattr(Contas, "aviso_enviado", quebra)
    with pytest.raises(sqlite3.OperationalError):
        _processar(ligado, relogio)
    relogio.andar(minutes=30)
    assert _processar(ligado, relogio) == 0 and len(smtp.mensagens) == 1


def test_aceitar_a_versao_nova_nao_manda_os_alertas_antigos(
    fila: tuple[Contas, str], ligado: Configuracao, relogio: Relogio
) -> None:
    contas, org = fila
    contas.avisar_da_margem(org, 5, relogio.agora)
    with contas.banco.transacao(escrita=True) as b:
        usuario = b.execute("SELECT id FROM usuarios").fetchone()[0]
        b.execute("UPDATE usuarios SET alerta_email_versao = '2020-01-01'")
    contas.aceitar_alerta_por_email(usuario, VERSAO_AVISO_EMAIL, relogio.agora)
    assert _processar(ligado, relogio) == 0


def test_aceitar_de_novo_a_mesma_versao_nao_perde_a_fila(
    fila: tuple[Contas, str], ligado: Configuracao, relogio: Relogio
) -> None:
    contas, org = fila
    contas.avisar_da_margem(org, 5, relogio.agora)
    with contas.banco.transacao() as b:
        usuario = b.execute("SELECT id FROM usuarios").fetchone()[0]
    contas.aceitar_alerta_por_email(usuario, VERSAO_AVISO_EMAIL, relogio.agora)
    assert _processar(ligado, relogio) == 1


@pytest.mark.parametrize("falhou", [False, True])
def test_retirar_aceitar_e_receber_outro_durante_o_envio_nao_mexe_no_novo(
    fila: tuple[Contas, str], relogio: Relogio, falhou: bool
) -> None:
    contas, org = fila
    contas.avisar_da_margem(org, 3, relogio.agora)
    (vencido,) = contas.avisos_vencidos(relogio.agora)
    aviso = contas.reservar_aviso(vencido, relogio.agora)
    assert aviso is not None
    relogio.andar(seconds=5)
    contas.retirar_alerta_por_email(aviso.usuario_id)
    contas.aceitar_alerta_por_email(aviso.usuario_id, VERSAO_AVISO_EMAIL, relogio.agora)
    contas.avisar_da_margem(org, 2, relogio.agora)
    if falhou:
        contas.aviso_falhou(aviso, relogio.agora)
    else:
        contas.aviso_enviado(aviso, relogio.agora)
    (resto,) = contas.avisos_vencidos(relogio.agora + INTERVALO)
    assert (resto.alertas, resto.tentativas) == (2, 0)


def test_as_esperas_contam_do_fim_de_cada_envio(
    fila: tuple[Contas, str], ligado: Configuracao, relogio: Relogio, monkeypatch: pytest.MonkeyPatch
) -> None:
    contas, org = fila
    contas.avisar_da_margem(org, 1, relogio.agora)

    def lento(*_: object) -> None:
        relogio.andar(minutes=3)
        raise TimeoutError

    monkeypatch.setattr(correio, "enviar", lento)
    _processar(ligado, relogio)
    assert contas.avisos_vencidos(relogio.agora) == []


def test_parar_a_api_no_meio_do_lote_nao_comeca_outro_envio(
    ligado: Configuracao, relogio: Relogio, monkeypatch: pytest.MonkeyPatch
) -> None:
    ana = _com_empresa(relogio)
    bia = membro_na_organizacao(ana, relogio)
    _aceitar(ana)
    _aceitar(bia)
    contas = _servico(ligado)
    contas.avisar_da_margem(str(ana.get("/conta").json()["organizacao"]["id"]), 1, relogio.agora)
    comecou, pode_acabar = threading.Event(), threading.Event()
    chegaram = []

    def enviar(_cfg: Configuracao, m: email.message.EmailMessage) -> None:
        comecou.set()
        assert pode_acabar.wait(5)
        chegaram.append(m["To"])

    monkeypatch.setattr(correio, "enviar", enviar)
    monkeypatch.setattr(correio, "agora_utc", relogio)

    async def roda() -> None:
        tarefa = asyncio.create_task(correio.laco(contas, ligado))
        assert await asyncio.to_thread(comecou.wait, 5)
        tarefa.cancel()
        with pytest.raises(asyncio.CancelledError):
            await tarefa
        pode_acabar.set()

    asyncio.run(roda())  # espera a thread do envio em curso
    assert len(chegaram) == 1


@pytest.mark.parametrize("com_email", [True, False])
def test_a_api_no_ar_roda_a_fila_so_com_o_envio_ligado(
    com_email: bool, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    cfg = _cfg(banco=tmp_path / "contaai.db", **({} if com_email else {"smtp_host": None}))
    monkeypatch.setattr(principal, "configuracao", lambda: cfg)
    rodou = threading.Event()
    monkeypatch.setattr(correio, "processar", lambda *_: rodou.set())

    async def roda() -> None:
        async with principal.ciclo_de_vida(app):
            await asyncio.to_thread(rodou.wait, 2 if com_email else 0.2)

    asyncio.run(roda())
    assert rodou.is_set() is com_email


def test_o_quit_malcriado_depois_do_aceite_nao_e_falha(
    fila: tuple[Contas, str], ligado: Configuracao, relogio: Relogio, smtp: ServidorFalso
) -> None:
    contas, org = fila
    smtp.resposta_quit = "421 ocupado"
    contas.avisar_da_margem(org, 1, relogio.agora)
    assert _processar(ligado, relogio) == 1


@pytest.mark.parametrize("para", ["(1)vitima@exemplo.com.br", '"vitima"@exemplo.com.br'])
def test_o_endereco_que_o_envio_alteraria_e_recusado(para: str) -> None:
    """Várias contas com o mesmo endereço disfarçado somariam um e-mail por hora cada uma."""
    with pytest.raises(ValueError, match="alteraria"):
        correio.mensagem(_cfg(), para, 1, "c" * 43)


def test_o_corpo_vai_em_ascii_com_linhas_curtas() -> None:
    bruta = correio.mensagem(_cfg(), ANA, 1, "c" * 43).as_bytes()
    corpo = bruta.split(b"\r\n\r\n", 1)[1]
    assert corpo.isascii() and max(map(len, corpo.split(b"\r\n"))) <= 76
    assert f"{ENDERECO}/descadastro#{'c' * 43}" in _texto(bruta)


@pytest.mark.parametrize("remetente", ["ContaAI, Ltda <a@b.example>", "x,a@b.example", "(x)a@b.example"])
def test_o_remetente_que_o_envio_leria_errado_nao_sobe(remetente: str) -> None:
    with pytest.raises(ValidationError):
        _cfg(smtp_remetente=remetente)


@pytest.mark.parametrize(
    "remetente", ["a@b.example", "Avisos do ContaAÍ <a@b.example>", '"ContaAI, Ltda" <a@b.example>']
)
def test_o_remetente_certo_sobe(remetente: str) -> None:
    assert _cfg(smtp_remetente=remetente).smtp_remetente == remetente


def test_o_laco_sobrevive_a_um_erro_e_para_quando_cancelado(
    ligado: Configuracao, monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    vezes = []

    def processar(*_: object) -> int:
        vezes.append(1)
        if len(vezes) == 1:
            raise sqlite3.OperationalError("database is locked")
        return 0

    monkeypatch.setattr(correio, "processar", processar)
    monkeypatch.setattr(correio, "INTERVALO_DA_FILA_S", 0.01)

    async def rodar() -> None:
        tarefa = asyncio.create_task(correio.laco(_servico(ligado), ligado))
        async with asyncio.timeout(5):
            while len(vezes) < 3:
                await asyncio.sleep(0.01)
        tarefa.cancel()
        with pytest.raises(asyncio.CancelledError):
            await tarefa

    asyncio.run(rodar())
    assert "OperationalError" in caplog.text


# -- SMTP -----------------------------------------------------------------------------------------------------


def test_sem_starttls_no_servidor_nada_e_enviado(smtp: ServidorFalso, monkeypatch: pytest.MonkeyPatch) -> None:
    """O padrão é STARTTLS obrigatório: um servidor (ou alguém no meio) que não o ofereça não recebe a senha."""
    cfg = _cfg(smtp.porta, smtp_seguranca="starttls", smtp_usuario="u", smtp_senha=SEGREDO)
    with pytest.raises(OSError):
        correio.enviar(cfg, correio.mensagem(cfg, ANA, 1, "a" * 43))
    assert smtp.credenciais == [] and smtp.mensagens == []


def test_o_certificado_que_nao_e_de_confianca_e_recusado(tmp_path: Path) -> None:
    chave = ec.generate_private_key(ec.SECP256R1())
    nome = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "localhost")])
    hoje = datetime.now(UTC)
    certificado = (
        x509.CertificateBuilder()
        .subject_name(nome)
        .issuer_name(nome)
        .public_key(chave.public_key())
        .serial_number(1)
        .not_valid_before(hoje - timedelta(days=1))
        .not_valid_after(hoje + timedelta(days=1))
        .add_extension(x509.SubjectAlternativeName([x509.DNSName("localhost")]), critical=False)
        .sign(chave, hashes.SHA256())
    )
    arquivo = tmp_path / "par.pem"
    arquivo.write_bytes(
        chave.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption())
        + certificado.public_bytes(serialization.Encoding.PEM)
    )
    contexto = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    contexto.load_cert_chain(arquivo)
    with servidor_smtp(contexto) as falso:
        cfg = _cfg(falso.porta, smtp_host="localhost", smtp_seguranca="tls", smtp_usuario="u", smtp_senha=SEGREDO)
        with pytest.raises(ssl.SSLCertVerificationError):
            correio.enviar(cfg, correio.mensagem(cfg, ANA, 1, "a" * 43))
        assert falso.credenciais == []


def test_a_senha_vai_ao_servidor_e_nao_ao_log(
    fila: tuple[Contas, str], relogio: Relogio, smtp: ServidorFalso, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.DEBUG)
    contas, org = fila
    cfg = _cfg(smtp.porta, smtp_usuario="u", smtp_senha=SecretStr(SEGREDO))
    contas.avisar_da_margem(org, 1, relogio.agora)
    assert correio.processar(contas, cfg, relogio) == 1
    assert smtp.credenciais == [f"\0u\0{SEGREDO}"]
    assert SEGREDO not in caplog.text and ANA not in caplog.text


# -- descadastro ----------------------------------------------------------------------------------------------


def _codigo(cfg: Configuracao) -> str:
    with _servico(cfg).banco.transacao() as b:
        return str(b.execute("SELECT alerta_email_codigo FROM usuarios WHERE email = ?", (ANA,)).fetchone()[0])


def test_o_descadastro_vale_sem_entrar_e_pode_repetir(ligado: Configuracao, relogio: Relogio) -> None:
    c = com_conta(relogio, ANA)
    _aceitar(c)
    codigo = _codigo(ligado)
    # Como o programa de e-mail pede (RFC 8058): formulário, sem Origin e sem cookie.
    for _ in range(2):
        r = TestClient(app).post(
            f"/email/descadastrar?codigo={codigo}",
            content="List-Unsubscribe=One-Click",
            headers={"Content-Type": "application/x-www-form-urlencoded"},
        )
        assert r.status_code == 204, r.text
    assert c.get("/conta").json()["alertaPorEmail"]["aceite"] is None
    _aceitar(c)
    assert _codigo(ligado) == codigo  # o link de um e-mail antigo continua servindo


def test_abrir_o_link_nao_descadastra(ligado: Configuracao, relogio: Relogio) -> None:
    """Os antivírus de e-mail abrem os links (GET): só o POST descadastra."""
    c = com_conta(relogio, ANA)
    _aceitar(c)
    assert TestClient(app).get(f"/email/descadastrar?codigo={_codigo(ligado)}").status_code == 405
    assert c.get("/conta").json()["alertaPorEmail"]["aceite"] is not None


@pytest.mark.parametrize(("codigo", "status"), [("b" * 43, 404), ("curto", 422), ("", 422)])
def test_o_codigo_que_nao_existe_nao_muda_nada(
    ligado: Configuracao, relogio: Relogio, codigo: str, status: int
) -> None:
    c = com_conta(relogio, ANA)
    _aceitar(c)
    assert TestClient(app).post(f"/email/descadastrar?codigo={codigo}").status_code == status
    assert c.get("/conta").json()["alertaPorEmail"]["aceite"] is not None


def test_o_descadastro_vale_com_o_envio_desligado(ligado: Configuracao, relogio: Relogio) -> None:
    c = com_conta(relogio, ANA)
    _aceitar(c)
    app.dependency_overrides[configuracao] = lambda: Configuracao(modo="real")
    assert TestClient(app).post(f"/email/descadastrar?codigo={_codigo(ligado)}").status_code == 204


def test_o_descadastro_tem_limite_por_ip() -> None:
    from app.api.middlewares import ROTAS_LIMITADAS

    assert "/email/descadastrar".startswith(ROTAS_LIMITADAS)


# -- migração -------------------------------------------------------------------------------------------------


def test_a_migracao_0007_nao_inscreve_quem_ja_tinha_conta(tmp_path: Path) -> None:
    antigas = tmp_path / "migracoes"
    antigas.mkdir()
    for arquivo in sorted(PASTA_MIGRACOES.glob("000[1-6]_*.sql")):
        shutil.copy(arquivo, antigas / arquivo.name)
    caminho = tmp_path / "contas.db"
    Banco(caminho, antigas).migrar()
    with sqlite3.connect(caminho) as b:
        b.execute("INSERT INTO organizacoes VALUES ('o1', 'Org', '2026-11-01')")
        b.execute(
            "INSERT INTO usuarios (id, email, senha_hash, situacao, criado_em) VALUES ('u1', 'a@b.cd', 'h', 'ativa', 'x')"
        )
        b.execute("INSERT INTO membros VALUES ('o1', 'u1', 'dono', '2026-11-01')")
    contas = Contas(caminho)
    agora = datetime(2026, 12, 22, tzinfo=UTC)
    contas.avisar_da_margem("o1", 1, agora)
    assert contas.avisos_vencidos(agora) == []
