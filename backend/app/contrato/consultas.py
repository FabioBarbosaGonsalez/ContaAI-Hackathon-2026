"""Contrato da API: consultas de apoio (busca de NCM, explicação, erros, presets e saúde)."""

from __future__ import annotations

from typing import Literal

from pydantic import Field, model_validator

from app.contrato.comum import (
    ErroMotor,
    EstadoItem,
    ItemEntrada,
    Motor,
    Operacao,
    Porcentagem,
    Premissa,
    Regime,
    _Modelo,
    validar_data_do_tradicional,
    validar_itens_do_tradicional,
)

# ---------------------------------------------------------------------------
# GET /busca/ncm, GET /explicar/{itemId}, GET /erros/{codigo}


class ClassificacaoCandidata(_Modelo):
    cClassTrib: str
    cst: str
    descricao: str
    reducaoPct: Porcentagem
    especificaDoProduto: bool = Field(
        description="Válida para esta NCM e inválida para uma NCM sem benefício (método do ADR 0003)."
    )
    fundamentacao: str | None = None


class CandidatoNcm(_Modelo):
    ncm: str | None = None
    nbs: str | None = None
    descricao: str = Field(description="Hierarquia oficial dos dados abertos.")
    tributadoPeloImpostoSeletivo: bool
    classificacoes: list[ClassificacaoCandidata]


class BuscaNcmResposta(_Modelo):
    consulta: str
    candidatos: list[CandidatoNcm]
    aviso: str = Field(description="A IA propõe; o usuário confirma (P3).")
    fonte: str | None = Field(
        default=None, description="De onde vieram os candidatos (índice local dos dados abertos e versão do motor)."
    )


class Fundamentacao(_Modelo):
    cClassTrib: str
    textoCurto: str
    texto: str
    referenciaNormativa: str


class ExplicarRequisicao(Operacao):
    """Explicação de um item qualquer (o GET /explicar/{itemId} conhece só o catálogo de demonstração)."""

    regime: Regime
    item: ItemEntrada

    @model_validator(mode="after")
    def validar_das_no_tradicional(self) -> ExplicarRequisicao:
        if self.regime == Regime.SIMPLES_TRADICIONAL:
            if self.premissasDas is None:
                raise ValueError("No Simples tradicional informe premissasDas (alíquotas efetivas do anexo).")
            validar_data_do_tradicional(self.data)
            validar_itens_do_tradicional([self.item])
        return self


class ExplicarResposta(_Modelo):
    itemId: str
    regime: Regime
    motor: Motor
    estado: EstadoItem
    reducaoPct: Porcentagem | None = None
    memoria: dict[str, str] | None = None
    erros: list[ErroMotor] = []
    fundamentacoes: list[Fundamentacao]
    premissas: list[Premissa]
    aviso: str


class ErroDescricao(_Modelo):
    codigo: str
    titulo: str
    descricao: str
    motor: Motor


# ---------------------------------------------------------------------------
# GET /cenarios/presets


class PresetAliquotas(_Modelo):
    """Valores prontos para os campos de alíquota de 2027, cada um com a sua fonte (plano 11.5, P6).

    Os campos de alíquota da tela começam vazios; o preset só preenche o que tem fonte. O que vier
    vazio (null) o usuário informa.
    """

    id: str
    rotulo: str = Field(description="Texto curto para a tela; vai em aliquotasNominais.fonte quando escolhido.")
    cbs: Porcentagem
    ibsEstadual: Porcentagem | None = None
    ibsMunicipal: Porcentagem | None = None
    impostoSeletivoAdValorem: Porcentagem | None = None
    fonte: str
    ressalva: str


class PresetsResposta(_Modelo):
    presets: list[PresetAliquotas]
    aviso: str


# ---------------------------------------------------------------------------
# GET /saude


class SaudeMotor(_Modelo):
    motor: Motor
    ok: bool
    versaoFixada: str
    versaoEmExecucao: str | None = None
    banco: str | None = None
    coerente: bool = Field(description="Versão em execução igual à fixada nos Dockerfiles (P5).")
    detalhe: str | None = None


class SaudeResposta(_Modelo):
    status: Literal["ok", "degradado"]
    modo: Literal["mock", "real"]
    motores: list[SaudeMotor]
    chatComIa: bool = Field(
        description="O chat pode responder com a IA real (modo real e um provedor de IA no lugar do roteiro). Com ele, "
        "a tela pede o aceite do aviso antes da primeira pergunta (LGPD, art. 33, VIII; 3c-b). Sem ele, o roteiro "
        "responde e nada sai do ContaAI."
    )
