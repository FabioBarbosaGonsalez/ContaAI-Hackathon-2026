"""A cota do chat com a IA real e a troca para o roteiro (3c-B, decisão D6; ADR 0019).

- Conta: `cota_chat_por_dia` perguntas por pessoa e por dia de Brasília (10 no começo).
- Demonstração e espaços de avaliação (sem conta): `cota_chat_demo_por_dia`, um teto só, somado; e, dentro dele,
  `cota_chat_por_pessoa_por_dia` para cada pessoa (2026-11-30, quando o chat deixou de pedir o token da demonstração).
- Todo mundo junto (contas, demonstração e espaços): `cota_chat_total_por_dia` perguntas e
  `cota_chat_orcamento_dia_usd` dólares. Criar conta é grátis, então a cota por conta sozinha não segura o gasto
  (revisão por funcionalidade, S2); e o custo de uma pergunta varia muito, então só o teto em dólares segura o crédito
  (app/agente/custo.py).
- A pergunta é reservada antes de chamar a IA (a reserva e a conferência de cada teto do banco são um UPDATE só, na
  mesma transação, então dois pedidos ao mesmo tempo não passam de nenhum teto) e devolvida se a IA falhar. O gasto é
  somado depois da resposta, também quando a IA falhou no meio (os tokens das rodadas que vieram foram cobrados). Uma
  pergunta que começa com o gasto abaixo do teto vai até o fim: o teto pode passar pelo custo de uma pergunta.
- Sem cota, ou com o crédito da IA esgotado, o chat responde pelo roteiro: sem IA, sem custo, e a resposta avisa.
  O crédito esgotado tira a IA do ar no processo por PAUSA_SEM_CREDITO, para não insistir a cada pergunta.

A pessoa sem conta é o IP da conexão (app.seguranca.pessoa_do_ip: no IPv6, o bloco /64, que costuma ser de uma
pessoa só). Quem divide a rede (um Wi-Fi, uma empresa) divide a cota; quem cria uma conta ganha a cota da conta. A
contagem fica só na memória deste processo (o uvicorn do deploy roda um só), com o IP trocado por um resumo com
chave aleatória, que muda a cada dia: nada vai ao disco, e reiniciar o servidor zera a contagem por pessoa (os tetos
somados ficam no banco e continuam valendo).

O dia é o de Brasília: UTC−3 o ano todo (Decreto 9.772/2019, art. 1º, encerrou a hora de verão; a página do Planalto
não tinha nota de revogação em 2026-11-28).
"""

from __future__ import annotations

import hashlib
import secrets
import threading
from collections import OrderedDict
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from decimal import Decimal

from app.contas.servico import Contas

BRASILIA = timezone(timedelta(hours=-3))
PAUSA_SEM_CREDITO = timedelta(hours=1)
MAX_PESSOAS = 10_000  # pessoas contadas no dia; passou disso, as mais antigas saem (como app.seguranca.MAX_IPS)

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


def em_microdolares(dolares: Decimal) -> int:
    return int(dolares * 1_000_000)


@dataclass(frozen=True)
class Tetos:
    """Os tetos de uma pergunta. `por_pessoa` só vale sem conta."""

    grupo: int
    total: int
    microdolares: int
    por_pessoa: int | None = None


@dataclass(frozen=True)
class Reserva:
    """Uma pergunta reservada. `usuario_id` None: a da demonstração; `pessoa`, o resumo do IP de quem não tem conta."""

    usuario_id: str | None
    dia: str
    restantes: int
    pessoa: str | None = None


class _PorPessoa:
    """As perguntas de cada pessoa sem conta no dia, só na memória."""

    def __init__(self) -> None:
        self._dia = ""
        self._chave = b""
        self._usadas: OrderedDict[str, int] = OrderedDict()

    def _virar(self, dia: str) -> None:
        if dia != self._dia:
            self._dia = dia
            self._chave = secrets.token_bytes(32)
            self._usadas.clear()

    def resumo(self, pessoa: str, dia: str) -> str:
        self._virar(dia)
        return hashlib.blake2b(pessoa.encode(), key=self._chave, digest_size=16).hexdigest()

    def reservar(self, resumo: str, dia: str, teto: int) -> int | None:
        """As perguntas que sobram depois desta, ou None se não cabe."""
        self._virar(dia)
        usadas = self._usadas.get(resumo, 0)
        if usadas >= teto:
            return None
        self._usadas[resumo] = usadas + 1
        self._usadas.move_to_end(resumo)
        while len(self._usadas) > MAX_PESSOAS:
            self._usadas.popitem(last=False)
        return teto - usadas - 1

    def devolver(self, resumo: str, dia: str) -> None:
        if dia == self._dia and self._usadas.get(resumo, 0) > 0:
            self._usadas[resumo] -= 1


class Cota:
    def __init__(self, contas: Contas) -> None:
        self._contas = contas
        self._sem_credito_ate: datetime | None = None
        self._por_pessoa = _PorPessoa()
        self._trava = threading.Lock()

    # -- crédito --------------------------------------------------------------------------------------------

    def sem_credito(self, agora: datetime) -> bool:
        with self._trava:
            return self._sem_credito_ate is not None and agora < self._sem_credito_ate

    def marcar_sem_credito(self, agora: datetime) -> None:
        with self._trava:
            self._sem_credito_ate = agora + PAUSA_SEM_CREDITO

    # -- cota -----------------------------------------------------------------------------------------------

    def reservar(
        self, usuario_id: str | None, tetos: Tetos, agora: datetime, *, pessoa: str | None = None
    ) -> Reserva | None:
        """Uma pergunta a mais no dia, se couber em todos os tetos; None se não couber (ou se um dos tetos é 0).

        Sem conta (`usuario_id` None), `pessoa` é quem pergunta (app.seguranca.pessoa_do_ip) e `tetos.por_pessoa`, a
        cota dela; sem os dois, só os tetos somados valem."""
        if tetos.grupo <= 0 or tetos.total <= 0 or tetos.microdolares <= 0:
            return None
        if usuario_id is None and tetos.por_pessoa is not None and tetos.por_pessoa <= 0:
            return None
        dia = dia_de_brasilia(agora)
        resumo: str | None = None
        restantes_da_pessoa: int | None = None
        if usuario_id is None and pessoa is not None and tetos.por_pessoa is not None:
            with self._trava:
                resumo = self._por_pessoa.resumo(pessoa, dia)
                restantes_da_pessoa = self._por_pessoa.reservar(resumo, dia, tetos.por_pessoa)
            if restantes_da_pessoa is None:
                return None
        restantes = self._reservar_no_banco(usuario_id, tetos, dia)
        if restantes is None:
            if resumo is not None:
                with self._trava:
                    self._por_pessoa.devolver(resumo, dia)
            return None
        if restantes_da_pessoa is not None:
            restantes = min(restantes, restantes_da_pessoa)
        return Reserva(usuario_id, dia, restantes, resumo)

    def _reservar_no_banco(self, usuario_id: str | None, tetos: Tetos, dia: str) -> int | None:
        with self._contas.banco.transacao(escrita=True) as c:
            c.execute("DELETE FROM uso_do_chat WHERE dia < ?", (dia,))
            c.execute("DELETE FROM uso_do_chat_demo WHERE dia < ?", (dia,))
            c.execute("DELETE FROM uso_do_chat_total WHERE dia < ?", (dia,))
            c.execute(
                "INSERT INTO uso_do_chat_total (dia, perguntas) VALUES (?, 0) ON CONFLICT (dia) DO NOTHING", (dia,)
            )
            if (
                c.execute(
                    "UPDATE uso_do_chat_total SET perguntas = perguntas + 1 "
                    "WHERE dia = ? AND perguntas < ? AND microdolares < ?",
                    (dia, tetos.total, tetos.microdolares),
                ).rowcount
                != 1
            ):
                return None
            if usuario_id is None:
                c.execute(
                    "INSERT INTO uso_do_chat_demo (dia, perguntas) VALUES (?, 0) ON CONFLICT (dia) DO NOTHING", (dia,)
                )
                feito = c.execute(
                    "UPDATE uso_do_chat_demo SET perguntas = perguntas + 1 WHERE dia = ? AND perguntas < ?",
                    (dia, tetos.grupo),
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
                    (usuario_id, dia, tetos.grupo),
                ).rowcount
                usadas = c.execute(
                    "SELECT perguntas FROM uso_do_chat WHERE usuario_id = ? AND dia = ?", (usuario_id, dia)
                ).fetchone()[0]
            if feito != 1:
                # O grupo não tinha mais: a pergunta não conta no total.
                c.execute("UPDATE uso_do_chat_total SET perguntas = perguntas - 1 WHERE dia = ?", (dia,))
                return None
            usadas_total = c.execute("SELECT perguntas FROM uso_do_chat_total WHERE dia = ?", (dia,)).fetchone()[0]
        return max(0, min(tetos.grupo - int(usadas), tetos.total - int(usadas_total)))

    def devolver(self, reserva: Reserva) -> None:
        """A IA falhou: a pergunta não conta (o gasto, sim: `gastar`)."""
        if reserva.pessoa is not None:
            with self._trava:
                self._por_pessoa.devolver(reserva.pessoa, reserva.dia)
        with self._contas.banco.transacao(escrita=True) as c:
            c.execute(
                "UPDATE uso_do_chat_total SET perguntas = perguntas - 1 WHERE dia = ? AND perguntas > 0", (reserva.dia,)
            )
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

    def gastar(self, reserva: Reserva, microdolares: int) -> None:
        """Soma o custo da pergunta no dia dela. A linha do dia volta se a limpeza de um dia novo já a tirou."""
        if microdolares <= 0:
            return
        with self._contas.banco.transacao(escrita=True) as c:
            c.execute(
                "INSERT INTO uso_do_chat_total (dia, perguntas, microdolares) VALUES (?, 0, ?) "
                "ON CONFLICT (dia) DO UPDATE SET microdolares = uso_do_chat_total.microdolares + excluded.microdolares",
                (reserva.dia, microdolares),
            )

    def gasto_do_dia(self, agora: datetime) -> int:
        """Os microdólares gastos hoje (os testes e o log)."""
        with self._contas.banco.transacao() as c:
            linha = c.execute(
                "SELECT microdolares FROM uso_do_chat_total WHERE dia = ?", (dia_de_brasilia(agora),)
            ).fetchone()
        return int(linha[0]) if linha else 0
