"""A cota do chat com a IA real e a troca para o roteiro (3c-B, decisão D6; ADR 0019).

- Conta: `cota_chat_por_dia` perguntas por pessoa e por dia de Brasília (10 no começo).
- Demonstração e espaços de avaliação (sem conta): `cota_chat_demo_por_dia`, um teto só, somado.
- A pergunta é reservada antes de chamar a IA (a reserva e a conferência do teto são um UPDATE só, então dois
  pedidos ao mesmo tempo não passam do teto) e devolvida se a IA falhar.
- Sem cota, ou com o crédito da IA esgotado, o chat responde pelo roteiro: sem IA, sem custo, e a resposta avisa.
  O crédito esgotado tira a IA do ar no processo por PAUSA_SEM_CREDITO, para não insistir a cada pergunta.

O dia é o de Brasília: UTC−3 o ano todo (Decreto 9.772/2019, art. 1º, encerrou a hora de verão; a página do Planalto
não tinha nota de revogação em 2026-11-28).
"""

from __future__ import annotations

import threading
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone

from app.contas.servico import Contas

BRASILIA = timezone(timedelta(hours=-3))
PAUSA_SEM_CREDITO = timedelta(hours=1)

AVISO_SEM_COTA = (
    "Acabaram as perguntas de hoje à IA. Esta resposta veio do roteiro do ContaAI (sem IA); a cota volta à meia-noite "
    "de Brasília."
)
AVISO_SEM_CREDITO = "A IA está fora do ar agora. Esta resposta veio do roteiro do ContaAI (sem IA)."
AVISO_IA_FALHOU = "A IA não respondeu agora. Esta resposta veio do roteiro do ContaAI (sem IA)."
AVISO_SEM_ACEITE = (
    "Para responder com a IA, aceite o aviso do envio dos dados à Anthropic (EUA). Esta resposta veio do roteiro do "
    "ContaAI (sem IA), e nada saiu do ContaAI."
)


def dia_de_brasilia(agora: datetime) -> str:
    return agora.astimezone(BRASILIA).date().isoformat()


@dataclass(frozen=True)
class Reserva:
    """Uma pergunta reservada. `usuario_id` None: a da demonstração."""

    usuario_id: str | None
    dia: str
    restantes: int


class Cota:
    def __init__(self, contas: Contas) -> None:
        self._contas = contas
        self._sem_credito_ate: datetime | None = None
        self._trava = threading.Lock()

    # -- crédito --------------------------------------------------------------------------------------------

    def sem_credito(self, agora: datetime) -> bool:
        with self._trava:
            return self._sem_credito_ate is not None and agora < self._sem_credito_ate

    def marcar_sem_credito(self, agora: datetime) -> None:
        with self._trava:
            self._sem_credito_ate = agora + PAUSA_SEM_CREDITO

    # -- cota -----------------------------------------------------------------------------------------------

    def reservar(self, usuario_id: str | None, teto: int, agora: datetime) -> Reserva | None:
        """Uma pergunta a mais no dia, se couber no teto; None se a cota acabou (ou o teto é 0)."""
        if teto <= 0:
            return None
        dia = dia_de_brasilia(agora)
        with self._contas.banco.transacao(escrita=True) as c:
            c.execute("DELETE FROM uso_do_chat WHERE dia < ?", (dia,))
            c.execute("DELETE FROM uso_do_chat_demo WHERE dia < ?", (dia,))
            if usuario_id is None:
                c.execute(
                    "INSERT INTO uso_do_chat_demo (dia, perguntas) VALUES (?, 0) ON CONFLICT (dia) DO NOTHING", (dia,)
                )
                feito = c.execute(
                    "UPDATE uso_do_chat_demo SET perguntas = perguntas + 1 WHERE dia = ? AND perguntas < ?", (dia, teto)
                ).rowcount
                usadas = c.execute("SELECT perguntas FROM uso_do_chat_demo WHERE dia = ?", (dia,)).fetchone()[0]
            else:
                c.execute(
                    "INSERT INTO uso_do_chat (usuario_id, dia, perguntas) VALUES (?, ?, 0) "
                    "ON CONFLICT (usuario_id, dia) DO NOTHING",
                    (usuario_id, dia),
                )
                feito = c.execute(
                    "UPDATE uso_do_chat SET perguntas = perguntas + 1 WHERE usuario_id = ? AND dia = ? AND perguntas < ?",
                    (usuario_id, dia, teto),
                ).rowcount
                usadas = c.execute(
                    "SELECT perguntas FROM uso_do_chat WHERE usuario_id = ? AND dia = ?", (usuario_id, dia)
                ).fetchone()[0]
        if feito != 1:
            return None
        return Reserva(usuario_id, dia, max(0, teto - int(usadas)))

    def devolver(self, reserva: Reserva) -> None:
        """A IA falhou: a pergunta não conta."""
        with self._contas.banco.transacao(escrita=True) as c:
            if reserva.usuario_id is None:
                c.execute(
                    "UPDATE uso_do_chat_demo SET perguntas = perguntas - 1 WHERE dia = ? AND perguntas > 0",
                    (reserva.dia,),
                )
            else:
                c.execute(
                    "UPDATE uso_do_chat SET perguntas = perguntas - 1 WHERE usuario_id = ? AND dia = ? AND perguntas > 0",
                    (reserva.usuario_id, reserva.dia),
                )
