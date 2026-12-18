"""Contrato da API: chat (POST /chat)."""

from __future__ import annotations

from decimal import Decimal
from typing import Annotated, Literal

from pydantic import AfterValidator, Field, model_validator

from app.cnpj import PADRAO_CNPJ
from app.contas import aviso_ia
from app.contrato.comum import (
    MAX_ITENS_POR_PEDIDO,
    ErroMotor,
    ItemEntrada,
    Operacao,
    Porcentagem,
    Premissa,
    Regime,
    _Modelo,
    validar_itens_do_tradicional,
)
from app.contrato.consultas import CandidatoNcm, ClassificacaoCandidata

# ---------------------------------------------------------------------------
# POST /chat


class MensagemChat(_Modelo):
    papel: Literal["usuario", "assistente"]
    texto: str = Field(min_length=1, max_length=4000)


class ContextoChat(Operacao):
    """O que a tela já sabe: a operação, o regime e os itens que o usuário já confirmou (P3).

    O backend não guarda estado: a cada mensagem a tela manda o contexto. O agente só calcula os
    itens daqui, pelo id; um item que só aparece no texto da conversa precisa ser confirmado antes.
    """

    regime: Regime
    itens: list[ItemEntrada] = Field(default=[], max_length=MAX_ITENS_POR_PEDIDO)
    cnpj: str | None = Field(
        default=None, pattern=PADRAO_CNPJ, description="Empresa da tela: os alertas do chat são os dela (E4)."
    )

    @model_validator(mode="after")
    def validar_contexto(self) -> ContextoChat:
        ids = [i.id for i in self.itens]
        if len(set(ids)) != len(ids):
            raise ValueError("Os itens do contexto precisam ter id único.")
        if self.regime == Regime.SIMPLES_TRADICIONAL:
            if self.premissasDas is None:
                raise ValueError("No Simples tradicional informe premissasDas (alíquotas efetivas do anexo).")
            validar_itens_do_tradicional(self.itens)
        return self


# A versão do aviso do chat com IA (app/contas/aviso_ia.py). O enum leva a versão ao tipo gerado da tela.
AceiteIa = Annotated[
    str,
    AfterValidator(aviso_ia.conferir_versao),
    Field(
        json_schema_extra={"enum": [aviso_ia.VERSAO_AVISO_IA]}, description="A versão atual do aviso do chat com IA."
    ),
]


class ChatRequisicao(_Modelo):
    mensagens: list[MensagemChat] = Field(min_length=1, max_length=50)
    contexto: ContextoChat | None = Field(
        default=None, description="Sem contexto, o agente só busca classificações e explica erros (não calcula)."
    )
    aceiteIa: AceiteIa | None = Field(
        default=None,
        description="Sem conta (demonstração e espaço): a caixa do aviso do chat com IA marcada nesta conversa. Sem ela, "
        "o roteiro responde. Com a conta, vale o aceite gravado (POST /conta/ia).",
    )

    @model_validator(mode="after")
    def validar_ultima(self) -> ChatRequisicao:
        if self.mensagens[-1].papel != "usuario":
            raise ValueError("A última mensagem precisa ser do usuário.")
        return self


class AcaoConfirmarClassificacao(_Modelo):
    """O cálculo só acontece depois que o usuário confirma (P3)."""

    tipo: Literal["confirmar_classificacao"]
    itemDescricao: str
    candidatos: list[CandidatoNcm]


class AcaoCorrigirClassificacao(_Modelo):
    """Item que voltou com erro de classificação (REG-011, VSN-047): o usuário escolhe a nova (P3, plano 11.4)."""

    tipo: Literal["corrigir_classificacao"]
    itemId: str
    erro: ErroMotor
    ncm: str
    candidatas: list[ClassificacaoCandidata] = Field(max_length=3)


class AcaoAplicarPreco(_Modelo):
    """Preço para a meta, calculado: a tela aplica no item se o usuário confirmar."""

    tipo: Literal["aplicar_preco"]
    itemId: str
    valorUnitarioAtual: Decimal | None
    valorUnitarioSugerido: Decimal
    precoCliente: Decimal
    margemAlvoPct: Porcentagem
    margemObtidaPct: Porcentagem


AcaoProposta = Annotated[
    AcaoConfirmarClassificacao | AcaoCorrigirClassificacao | AcaoAplicarPreco, Field(discriminator="tipo")
]


class ChatResposta(_Modelo):
    resposta: str
    acoesPropostas: list[AcaoProposta] = Field(
        description="Montadas pelo backend a partir dos resultados das ferramentas, nunca do texto da IA. "
        "Nada é aplicado sem o clique do usuário."
    )
    ferramentasChamadas: list[str]
    provedor: str = Field(description="Quem escreveu a resposta: 'roteiro' (sem IA) ou o provedor de IA configurado.")
    verificacao: Literal["aprovada", "resposta_segura"] = Field(
        description="aprovada: todo R$ e % da resposta existe nos resultados das ferramentas ou na mensagem do "
        "usuário (P2). resposta_segura: a IA citou número sem fonte duas vezes e a resposta foi trocada."
    )
    simulado: bool = Field(description="Algum resultado usado na resposta é simulação (P6).")
    avisoSimulacao: str | None = None
    premissas: list[Premissa] = Field(default=[], description="Premissas dos resultados usados, sem repetição.")
    aviso: str
    avisoIa: str | None = Field(
        default=None,
        description="Com a IA real configurada: por que esta resposta veio do roteiro (cota do dia, crédito ou falha "
        "da IA). Vazio quando a IA respondeu ou quando o ContaAI roda só com o roteiro (3c-B).",
    )
    avisoClassificacoes: str | None = Field(
        default=None,
        description="A calculadora oficial não respondeu ao buscar as classificações de um item a corrigir: por que a "
        "ação corrigir_classificacao dele não veio. Vazio quando não houve falha.",
    )
    perguntasRestantes: int | None = Field(
        default=None, description="Perguntas à IA que ainda restam hoje (dia de Brasília). Vazio sem a IA real."
    )
