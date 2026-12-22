"""O alerta de margem por e-mail (L6, #116; ADR 0023), parte do serviço de contas: o consentimento, o descadastro e a
fila. O envio fica em app.correio.

A fila é uma linha por pessoa e organização, com quantos alertas ainda não foram avisados: os que chegam antes do
próximo e-mail se somam nela. Assim uma leva de notas vira um e-mail só, e quem cadastrar o endereço de outra pessoa
(o e-mail não é verificado no cadastro) não consegue encher a caixa dela.

Cada envio começa por reservar a linha (`reservar_aviso`): o consentimento é conferido de novo, e a próxima saída já
fica marcada para dali a uma hora. Se a gravação do resultado falhar, o e-mail não se repete a cada passada.

O envio é "pelo menos uma vez": se o processo morrer entre o servidor aceitar o e-mail e a fila saber disso, ele sai de
novo uma hora depois. A fila supõe um processo só da API, como o deploy roda; dois mandariam o mesmo aviso."""

from __future__ import annotations

import sqlite3
from dataclasses import dataclass
from datetime import datetime, timedelta

from app.contas import aviso_email
from app.contas.comum import BaseDasContas, _novo_token, _t

# Números nossos, sem norma por trás. O intervalo vale entre dois e-mails à mesma pessoa sobre a mesma organização; as
# esperas, depois de cada falha seguida (acabaram: o ContaAI desiste, e o alerta continua no Painel).
INTERVALO = timedelta(hours=1)
ESPERAS = (
    timedelta(minutes=1),
    timedelta(minutes=5),
    timedelta(minutes=15),
    timedelta(hours=1),
    timedelta(hours=4),
)
LOTE_DA_FILA = 20


@dataclass(frozen=True)
class AvisoPendente:
    organizacao_id: str
    usuario_id: str
    email: str
    codigo: str
    alertas: int
    tentativas: int
    # O resultado do envio só vale para este aceite: quem retirou e aceitou de novo no meio tem uma contagem nova.
    aceito_em: str


def _aviso(r: sqlite3.Row) -> AvisoPendente:
    return AvisoPendente(
        organizacao_id=r["organizacao_id"],
        usuario_id=r["usuario_id"],
        email=r["email"],
        codigo=r["alerta_email_codigo"],
        alertas=r["alertas"],
        tentativas=r["tentativas"],
        aceito_em=r["alerta_email_aceito_em"],
    )


class ParteDosAvisos(BaseDasContas):
    """O consentimento do alerta por e-mail, o descadastro pelo link e a fila do envio."""

    def aceitar_alerta_por_email(self, usuario_id: str, versao: str, agora: datetime) -> None:
        with self.banco.transacao(escrita=True) as c:
            # Os alertas parados sob uma versão antiga do aviso não saem agora, como se fossem novos.
            c.execute(
                "UPDATE avisos_de_margem SET alertas = 0, tentativas = 0 WHERE usuario_id = ? "
                "AND EXISTS (SELECT 1 FROM usuarios WHERE id = usuario_id AND alerta_email_versao IS NOT ?)",
                (usuario_id, versao),
            )
            c.execute(
                "UPDATE usuarios SET alerta_email_versao = ?, alerta_email_aceito_em = ?, "
                "alerta_email_codigo = COALESCE(alerta_email_codigo, ?) WHERE id = ?",
                (versao, _t(agora), _novo_token(), usuario_id),
            )

    def retirar_alerta_por_email(self, usuario_id: str) -> None:
        """A revogação (LGPD, art. 8º, § 5º). O que estava na fila não sai mais; a linha fica, zerada, para que
        desligar e ligar de novo não fure o intervalo entre dois e-mails."""
        with self.banco.transacao(escrita=True) as c:
            c.execute(
                "UPDATE usuarios SET alerta_email_versao = NULL, alerta_email_aceito_em = NULL WHERE id = ?",
                (usuario_id,),
            )
            c.execute("UPDATE avisos_de_margem SET alertas = 0, tentativas = 0 WHERE usuario_id = ?", (usuario_id,))

    def descadastrar_pelo_codigo(self, codigo: str) -> bool:
        """O link do e-mail, sem entrar. Repetir não muda nada. False: o código não existe (ou a conta já saiu)."""
        with self.banco.transacao() as c:
            linha = c.execute("SELECT id FROM usuarios WHERE alerta_email_codigo = ?", (codigo,)).fetchone()
        if linha is None:
            return False
        self.retirar_alerta_por_email(linha["id"])
        return True

    def avisar_da_margem(self, organizacao_id: str, alertas: int, agora: datetime) -> None:
        """Põe os alertas novos na fila de quem optou, em qualquer papel (todo integrante lê os alertas)."""
        with self.banco.transacao(escrita=True) as c:
            c.execute(
                "INSERT INTO avisos_de_margem (organizacao_id, usuario_id, alertas, tentativas, proxima_em) "
                "SELECT m.organizacao_id, m.usuario_id, ?, 0, ? FROM membros m JOIN usuarios u ON u.id = m.usuario_id "
                "WHERE m.organizacao_id = ? AND u.situacao = 'ativa' AND u.alerta_email_versao = ? "
                "ON CONFLICT (organizacao_id, usuario_id) DO UPDATE SET "
                "alertas = avisos_de_margem.alertas + excluded.alertas",
                (alertas, _t(agora), organizacao_id, aviso_email.VERSAO_AVISO_EMAIL),
            )

    def avisos_vencidos(self, agora: datetime) -> list[AvisoPendente]:
        """O que já pode sair, o mais antigo primeiro. Cada um ainda passa por `reservar_aviso` antes do envio."""
        with self.banco.transacao() as c:
            linhas = c.execute(
                "SELECT a.organizacao_id, a.usuario_id, a.alertas, a.tentativas, u.email, u.alerta_email_codigo, "
                "u.alerta_email_aceito_em FROM avisos_de_margem a JOIN usuarios u ON u.id = a.usuario_id "
                "WHERE a.alertas > 0 AND a.proxima_em <= ? AND u.situacao = 'ativa' AND u.alerta_email_versao = ? "
                "ORDER BY a.proxima_em, a.organizacao_id, a.usuario_id LIMIT ?",
                (_t(agora), aviso_email.VERSAO_AVISO_EMAIL, LOTE_DA_FILA),
            )
            return [_aviso(r) for r in linhas]

    def reservar_aviso(self, aviso: AvisoPendente, agora: datetime) -> AvisoPendente | None:
        """Logo antes de cada envio: relê a linha e adia a próxima saída. None: a pessoa retirou o aceite, saiu da
        organização ou excluiu a conta depois que a fila foi lida."""
        with self.banco.transacao(escrita=True) as c:
            reservou = c.execute(
                "UPDATE avisos_de_margem SET proxima_em = ? "
                "WHERE organizacao_id = ? AND usuario_id = ? AND alertas > 0 AND proxima_em <= ? AND EXISTS "
                "(SELECT 1 FROM usuarios WHERE id = usuario_id AND situacao = 'ativa' AND alerta_email_versao = ?)",
                (
                    _t(agora + INTERVALO),
                    aviso.organizacao_id,
                    aviso.usuario_id,
                    _t(agora),
                    aviso_email.VERSAO_AVISO_EMAIL,
                ),
            ).rowcount
            if not reservou:
                return None
            return _aviso(
                c.execute(
                    "SELECT a.organizacao_id, a.usuario_id, a.alertas, a.tentativas, u.email, u.alerta_email_codigo, "
                    "u.alerta_email_aceito_em FROM avisos_de_margem a JOIN usuarios u ON u.id = a.usuario_id "
                    "WHERE a.organizacao_id = ? AND a.usuario_id = ?",
                    (aviso.organizacao_id, aviso.usuario_id),
                ).fetchone()
            )

    def aviso_enviado(self, aviso: AvisoPendente, agora: datetime) -> None:
        """Tira só os alertas que o e-mail contou: os que chegaram durante o envio ficam para o próximo."""
        self._encerrar(aviso, agora)

    def aviso_falhou(self, aviso: AvisoPendente, agora: datetime, *, definitivo: bool = False) -> bool:
        """Marca a próxima tentativa. True: desistiu (a recusa é definitiva ou as tentativas acabaram)."""
        if definitivo or aviso.tentativas >= len(ESPERAS):
            self._encerrar(aviso, agora)
            return True
        with self.banco.transacao(escrita=True) as c:
            c.execute(
                "UPDATE avisos_de_margem SET tentativas = tentativas + 1, proxima_em = ? "
                "WHERE organizacao_id = ? AND usuario_id = ? "
                "AND EXISTS (SELECT 1 FROM usuarios WHERE id = usuario_id AND alerta_email_aceito_em = ?)",
                (_t(agora + ESPERAS[aviso.tentativas]), aviso.organizacao_id, aviso.usuario_id, aviso.aceito_em),
            )
        return False

    def _encerrar(self, aviso: AvisoPendente, agora: datetime) -> None:
        with self.banco.transacao(escrita=True) as c:
            c.execute(
                "UPDATE avisos_de_margem SET alertas = alertas - ?, tentativas = 0, proxima_em = ? "
                "WHERE organizacao_id = ? AND usuario_id = ? "
                "AND EXISTS (SELECT 1 FROM usuarios WHERE id = usuario_id AND alerta_email_aceito_em = ?)",
                (aviso.alertas, _t(agora + INTERVALO), aviso.organizacao_id, aviso.usuario_id, aviso.aceito_em),
            )
