"""O custo de cada pergunta à IA, pelos tokens que a resposta informa (2026-11-30).

O crédito da API é em dólares, e uma pergunta pode custar de 1 a 30 centavos (a quantidade de rodadas, o raciocínio e
os resultados das ferramentas mudam muito de uma para outra). Por isso o gasto do dia é contado em dólares
(app/agente/cota.py, `cota_chat_orcamento_dia_usd`), além da contagem de perguntas.

Preços, em dólares por milhão de tokens, que é o mesmo número em microdólares por token:
- entrada e saída: página de preços da Anthropic (conferida em 2026-11-28, ADR 0019) e a tabela da skill claude-api
  (2026-11-03): Opus 5.5 US$ 4 e US$ 20; Sonnet 5.5 US$ 2 e US$ 10; Haiku 5.5 US$ 0,10 e US$ 0,50 (até 100 mil tokens
  no pedido; o ContaAI fica bem abaixo disso, com a conversa recortada em 16 mil caracteres);
- ler do cache: 5% da entrada no Opus 5.5 e no Sonnet 5.5 (página de preços e skill); no Haiku 5.5, 10%, a regra
  geral da skill (**não conferido** na página de preços);
- gravar no cache por 5 minutos (o do ContaAI): 1,25 vez a entrada (skill, prompt caching).

Um modelo fora da tabela conta pelo maior preço da tabela da skill (US$ 10 e US$ 50, o Fable 5 e o 5.1): o gasto fica
acima do real, nunca abaixo. Trocar de modelo (CONTAAI_LLM_MODELO) pede conferir o preço dele e pô-lo aqui.
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from decimal import Decimal

from app.agente.provedor import ProvedorFalhou, ProvedorLLM
from app.agente.tipos import Pedido, RespostaModelo


@dataclass(frozen=True)
class Preco:
    """Dólares por milhão de tokens (= microdólares por token)."""

    entrada: Decimal
    saida: Decimal
    cache_leitura: Decimal
    cache_escrita: Decimal


def _preco(entrada: str, saida: str, leitura: str) -> Preco:
    e = Decimal(entrada)
    return Preco(entrada=e, saida=Decimal(saida), cache_leitura=e * Decimal(leitura), cache_escrita=e * Decimal("1.25"))


PRECOS: dict[str, Preco] = {
    "claude-opus-5-5": _preco("4", "20", "0.05"),
    "claude-sonnet-5-5": _preco("2", "10", "0.05"),
    "claude-haiku-5-5": _preco("0.10", "0.50", "0.10"),
}
PRECO_DESCONHECIDO = _preco("10", "50", "0.10")


def microdolares(resposta: RespostaModelo, modelo: str | None) -> int:
    """O custo de uma resposta, arredondado para cima. Sem tokens informados (o roteiro), zero."""
    preco = PRECOS.get(modelo or "", PRECO_DESCONHECIDO)
    total = (
        (resposta.tokens_entrada or 0) * preco.entrada
        + (resposta.tokens_cache_escrita or 0) * preco.cache_escrita
        + (resposta.tokens_cache_leitura or 0) * preco.cache_leitura
        + (resposta.tokens_saida or 0) * preco.saida
    )
    return math.ceil(total)


class Consumo:
    """O que uma pergunta gastou, somado rodada a rodada (também as rodadas de uma pergunta que falhou no meio)."""

    def __init__(self) -> None:
        self.microdolares = 0
        self.respostas = 0


class ProvedorMedido:
    """Põe na conta do `Consumo` o custo de cada resposta do provedor. O resto passa sem mudança."""

    def __init__(self, provedor: ProvedorLLM, consumo: Consumo, modelo: str | None) -> None:
        self.nome = provedor.nome
        self._provedor = provedor
        self._consumo = consumo
        self._modelo = modelo

    async def responder(self, pedido: Pedido) -> RespostaModelo:
        try:
            resposta = await self._provedor.responder(pedido)
        except ProvedorFalhou as e:
            if e.gasto is not None:  # a resposta veio, recusada ou cortada: os tokens foram cobrados
                self._somar(e.gasto)
            raise
        self._somar(resposta)
        return resposta

    def _somar(self, resposta: RespostaModelo) -> None:
        modelo = resposta.extras.get("modelo")
        self._consumo.microdolares += microdolares(resposta, modelo if isinstance(modelo, str) else self._modelo)
        self._consumo.respostas += 1
