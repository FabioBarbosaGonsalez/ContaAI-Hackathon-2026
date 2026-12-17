"""Contrato da API: sugestões do contador (3c-B, ADR 0019)."""

from __future__ import annotations

from datetime import datetime
from decimal import Decimal
from typing import Annotated, Literal

from pydantic import AfterValidator, Field, model_validator

from app.cnpj import PADRAO_CNPJ
from app.contrato.comum import PADRAO_ID_ITEM, TETO_ENTRADA, _Modelo
from app.contrato.empresa import _texto_de_cadastro

# ---------------------------------------------------------------------------
# Sugestões do contador (3c-B, ADR 0019). O contador só sugere (decisão 3): quem edita aceita ou recusa.


class SugestaoRequisicao(_Modelo):
    """Um preço de venda ou uma classificação para um item (um dos dois), com o motivo. A classificação só é aceita
    se for válida para a NCM do item nos dados abertos do motor RR, como na correção feita na tela."""

    cnpj: str = Field(pattern=PADRAO_CNPJ)
    itemId: str = Field(pattern=PADRAO_ID_ITEM)
    valorUnitario: Decimal | None = Field(
        default=None, gt=0, le=TETO_ENTRADA, decimal_places=2, description="O preço de venda sugerido (vUnCom)."
    )
    cClassTrib: str | None = Field(default=None, pattern=r"^[0-9]{6}$", description="A classificação sugerida.")
    motivo: Annotated[
        str,
        Field(min_length=1, max_length=500, description="Por que o contador sugere (aparece para o cliente)."),
        AfterValidator(_texto_de_cadastro),
    ]

    @model_validator(mode="after")
    def um_dos_dois(self) -> SugestaoRequisicao:
        if (self.valorUnitario is None) == (self.cClassTrib is None):
            raise ValueError("Sugira um preço ou uma classificação (um dos dois).")
        return self


class Sugestao(_Modelo):
    id: str
    itemId: str
    tipo: Literal["preco", "classificacao"]
    valorUnitario: Decimal | None
    cClassTrib: str | None
    motivo: str
    autor: str = Field(
        description="O e-mail do contador, ou 'Contador que saiu do ContaAI' se a conta dele não existe mais."
    )
    criadaEm: datetime
    situacao: Literal["pendente", "aceita", "recusada"]
    decididaEm: datetime | None


class SugestoesResposta(_Modelo):
    sugestoes: list[Sugestao] = Field(description="As pendentes primeiro; em cada grupo, a mais nova primeiro.")
    aviso: str


class DecidirSugestaoRequisicao(_Modelo):
    cnpj: str = Field(pattern=PADRAO_CNPJ)
