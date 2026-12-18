"""Contrato da API: erros em Problem Details (RFC 9457, ADR 0009)."""

from __future__ import annotations

from typing import Literal

from pydantic import Field

from app.contrato.comum import ErroMotor, Motor, _Modelo

# ---------------------------------------------------------------------------
# Erros: Problem Details da RFC 9457 (application/problem+json), ADR 0009


class Problema(_Modelo):
    """Corpo de toda resposta de erro (4xx e 5xx). `type` identifica o problema: "about:blank" quando o
    código HTTP basta (title = frase do código), ou /problemas/<nome> (GET nesse caminho descreve o tipo).
    `detail` é para a pessoa ler, não para o frontend interpretar. Nunca traz URL, host, caminho do
    servidor nem corpo dos motores ou do provedor de IA."""

    type: str = Field(default="about:blank", description="URI do tipo do problema (relativa à API).")
    title: str = Field(description="Resumo do tipo do problema; não muda entre ocorrências.")
    status: int = Field(description="O mesmo código HTTP da resposta.")
    detail: str | None = Field(default=None, description="Explicação desta ocorrência, para a pessoa ler.")


OrigemCampo = Literal["body", "query", "path", "header", "cookie"]


class CampoInvalido(_Modelo):
    origem: OrigemCampo
    campo: str = Field(description='JSON Pointer do campo dentro da origem (ex.: "#/itens/0/ncm"); "#" = inteiro.')
    detalhe: str


class ProblemaValidacao(Problema):
    """422 /problemas/entrada-invalida: a requisição não passou na validação do contrato."""

    campos: list[CampoInvalido]


class ProblemaMotor(Problema):
    """Falha de um motor oficial: 422 /problemas/motor-recusou (com os erros do motor, ex.: VSN-015),
    502 /problemas/motor-resposta-invalida ou 503 /problemas/motor-indisponivel."""

    motor: Motor
    erros: list[ErroMotor] = []


class ProblemaCalculo(Problema):
    """422 /problemas/calculo-recusado: o cálculo pedido não tem resposta (margem impossível, item que o
    motor não calcula, preço para a meta que não converge). Traz os erros do motor quando eles explicam a recusa."""

    erros: list[ErroMotor] = []


class ClienteQueCompra(_Modelo):
    cnpj: str
    nome: str


class ProblemaItemEmUso(Problema):
    """409 /problemas/item-em-uso: o item está na compra mensal de clientes B2B e não pode sair do catálogo (C3-B,
    ADR 0017). `clientes` diz quais, para a tela levar a pessoa até eles."""

    clientes: list[ClienteQueCompra]


class TipoProblema(_Modelo):
    """Descrição de um tipo de problema (GET /problemas/{nome}), como pede a RFC 9457 para tipos novos."""

    type: str
    title: str
    status: list[int] = Field(description="Códigos HTTP em que o tipo aparece.")
    descricao: str
