"""Contrato da API: peças comuns a todos os domínios (tipos de entrada, operação, premissas e saídas)."""

from __future__ import annotations

from datetime import date
from decimal import Decimal
from enum import StrEnum
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.motores.requisicoes import CST_IS_SEM_INCIDENCIA

AVISO_LEGAL = "Estimativa baseada nas calculadoras oficiais. Não é parecer fiscal e não substitui o contador."

Anexo = Literal["I", "II", "III", "IV", "V"]
Porcentagem = Decimal

# Limites de sanidade das entradas (ADR 0011). Sem eles, "1e999999" no valor derrubava o cálculo com erro 500
# (o arredondamento ao centavo estoura), e "1e-999999" ia ao motor. As casas decimais seguem o leitor da NF-e
# (app/nfe/leitor.py: até 10 casas); o teto (R$ 1 bilhão por unidade, 1 bilhão de unidades, 1.000 pontos
# percentuais no IS) é escolha de projeto, não regra fiscal: só recusa número que nenhuma venda real tem.
TETO_ENTRADA = Decimal("1000000000")
ValorEntrada = Annotated[Decimal, Field(le=TETO_ENTRADA, decimal_places=10)]
QuantidadeEntrada = Annotated[Decimal, Field(le=TETO_ENTRADA, decimal_places=4)]
PorcentagemEntrada = Annotated[Decimal, Field(decimal_places=4)]


class _Modelo(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Regime(StrEnum):
    SIMPLES_TRADICIONAL = "simples_tradicional"
    SIMPLES_HIBRIDO = "simples_hibrido"


class Motor(StrEnum):
    REGIME_REGULAR = "regime_regular"
    SIMPLES_NACIONAL = "simples_nacional"


class EstadoItem(StrEnum):
    """União dos estados dos dois motores (RR tem CALCULO_SIMULADO; SN tem NAO_CALCULADO)."""

    CALCULADO = "CALCULADO"
    CALCULO_SIMULADO = "CALCULO_SIMULADO"
    NAO_CALCULADO = "NAO_CALCULADO"
    INCONSISTENCIA_ENTRADA = "INCONSISTENCIA_ENTRADA"
    NAO_IMPLEMENTADO = "NAO_IMPLEMENTADO"
    FALHA_TECNICA = "FALHA_TECNICA"


# ---------------------------------------------------------------------------
# Entradas comuns


class AliquotasNominais(_Modelo):
    """Premissas de alíquota do usuário. Obrigatórias a partir de 2027 e proibidas antes (P6)."""

    cbs: PorcentagemEntrada = Field(ge=0, lt=100)
    ibsEstadual: PorcentagemEntrada = Field(ge=0, lt=100)
    ibsMunicipal: PorcentagemEntrada = Field(ge=0, lt=100)
    impostoSeletivoAdValorem: PorcentagemEntrada | None = Field(
        default=None,
        ge=0,
        le=1000,
        description="Exigida pelo motor para NCM sujeita ao IS, mesmo na revenda (REG-035).",
    )
    fonte: str | None = Field(
        default=None,
        max_length=200,
        description="De onde veio a premissa (ex.: o rótulo do preset escolhido). Sai impressa nas premissas.",
    )


class PremissasDas(_Modelo):
    """Linha de alíquotas efetivas do Simples do contribuinte (premissa rotulada, P8 e ADR 0001)."""

    anexo: Anexo
    cAtivSN: str = Field(pattern=r"^[0-9]{2}$", description="Código de atividade do Simples (ex.: 01, revenda).")
    pCBSSN: PorcentagemEntrada = Field(ge=0, lt=100)
    pIBSSN: PorcentagemEntrada = Field(ge=0, lt=100)
    fonte: str | None = Field(
        default=None,
        max_length=200,
        description="De onde veio a premissa (ex.: o rótulo do preset escolhido). Sai impressa nas premissas.",
    )


class ImpostoSeletivoEntrada(_Modelo):
    cst: str = Field(pattern=r"^[0-9]{3}$")
    cClassTrib: str = Field(pattern=r"^[0-9]{6}$")
    litrosPorUnidade: QuantidadeEntrada | None = Field(default=None, gt=0)


class ItemBase(_Modelo):
    """Produto já classificado e confirmado pelo usuário (P3)."""

    id: str = Field(min_length=1, max_length=64)
    descricao: str = Field(min_length=1, max_length=200)
    ncm: str | None = Field(default=None, pattern=r"^[0-9]{8}$")
    nbs: str | None = Field(default=None, pattern=r"^[0-9]{9}$")
    cst: str = Field(pattern=r"^[0-9]{3}$")
    cClassTrib: str = Field(pattern=r"^[0-9]{6}$")
    impostoSeletivo: ImpostoSeletivoEntrada | None = None
    unidade: str = Field(min_length=1, max_length=6)

    @model_validator(mode="after")
    def validar_ncm_ou_nbs(self) -> ItemBase:
        if (self.ncm is None) == (self.nbs is None):
            raise ValueError("Informe NCM ou NBS, nunca os dois.")
        return self


class ItemEntrada(ItemBase):
    quantidade: QuantidadeEntrada = Field(gt=0)
    valorUnitario: ValorEntrada = Field(gt=0, description="Valor do produto por unidade (vUnCom).")
    custoUnitario: ValorEntrada | None = Field(
        default=None,
        ge=0,
        description="Valor pago ao fornecedor por unidade, sem CBS/IBS por fora (vUnCom da compra). Ausente: sem margem.",
    )
    creditoCompraUnitario: ValorEntrada | None = Field(
        default=None,
        ge=0,
        description="CBS + IBS da compra por unidade, lida do grupo IBSCBS da NF-e. No carrinho e no preço para a meta só é "
        "usada no Simples tradicional, onde entra no custo; na comparação de regimes é o crédito das compras do "
        "híbrido. Ausente: o backend calcula no motor RR sobre o custo, na data e com as alíquotas da operação, com "
        "a hipótese exibida de fornecedor no regime regular.",
    )


RECUSA_TRADICIONAL_2026 = (
    "O Simples tradicional só é calculado a partir de 2027: em 2026 o motor do Simples não calcula a NF-e "
    "(erro VSN-015, conferido no motor SN 1.0.2). Use uma data de 2027 ou o Simples híbrido."
)


def validar_data_do_tradicional(data: date) -> None:
    """Recusa clara antes de chamar o motor, em vez do erro cru do VSN-015 (ADR 0004 e ADR 0007)."""
    if data.year < 2027:
        raise ValueError(RECUSA_TRADICIONAL_2026)


def validar_itens_do_tradicional(itens: list[ItemEntrada] | list[ItemBase]) -> None:
    """Casos que o lado tradicional ainda não trata (ADR 0004): recusa clara em vez de número errado."""
    for item in itens:
        if item.nbs is not None:
            raise ValueError(
                f"Item {item.id}: serviço (NBS) no Simples tradicional ainda não é suportado. O ContaAI envia ao "
                "motor do Simples uma NF-e de mercadorias (tpDoc 55)."
            )
        if item.impostoSeletivo is not None and item.impostoSeletivo.cst != CST_IS_SEM_INCIDENCIA:
            raise ValueError(
                f"Item {item.id}: Imposto Seletivo com incidência (CST do IS {item.impostoSeletivo.cst}) no Simples "
                "tradicional ainda não é suportado. Só o IS sem nova incidência (CST 200, ex.: revenda 200007)."
            )


class Operacao(_Modelo):
    data: date = Field(description="Data do fato gerador. Rege as vigências nos dois motores.")
    uf: str = Field(pattern=r"^[A-Z]{2}$")
    municipio: int = Field(description="Código IBGE do município.")
    aliquotasNominais: AliquotasNominais | None = None
    premissasDas: PremissasDas | None = None

    @model_validator(mode="after")
    def validar_premissas_por_ano(self) -> Operacao:
        if self.data.year >= 2027 and self.aliquotasNominais is None:
            raise ValueError("A partir de 2027 as alíquotas são premissas do usuário: informe aliquotasNominais (P6).")
        if self.data.year < 2027 and self.aliquotasNominais is not None:
            raise ValueError("Antes de 2027 o motor usa as alíquotas de referência: não informe aliquotasNominais.")
        return self


# ---------------------------------------------------------------------------
# Saídas comuns


class Premissa(_Modelo):
    """Toda premissa aparece impressa junto do resultado (P6, P7, P8)."""

    nome: str
    valor: str
    fonte: str


class ErroMotor(_Modelo):
    codigo: str = Field(description="Ex.: REG-011, VSN-047.")
    titulo: str
    campo: str | None = Field(default=None, description="JSON Pointer do campo com problema.")
    detalhe: str | None = None


class Tributos(_Modelo):
    cbs: Decimal | None = None
    ibs: Decimal | None = None
    impostoSeletivo: Decimal | None = None


class AliquotaEfetiva(_Modelo):
    """Como o motor devolve: RR separa IBS estadual e municipal; SN traz o IBS inteiro."""

    cbs: Porcentagem | None = None
    ibsUF: Porcentagem | None = None
    ibsMun: Porcentagem | None = None
    ibs: Porcentagem | None = None


class Versoes(_Modelo):
    motorRegimeRegular: str | None = None
    motorSimplesNacional: str | None = None
    banco: str | None = None


class _Simulacao(_Modelo):
    simulado: bool = Field(description="Verdadeiro quando há alíquota premissa (2027 em diante ou DAS informado).")
    avisoSimulacao: str | None = Field(default=None, description="Frase de estado para o título da tela.")
    premissas: list[Premissa]


# Os itens de um pedido de cálculo e do contexto do chat. O catálogo de uma empresa tem o mesmo teto
# (cadastro.ITENS_POR_EMPRESA, 3c-b, decisão G): o catálogo inteiro sempre cabe num cálculo e no chat.
MAX_ITENS_POR_PEDIDO = 200


class EmpresaResumo(_Modelo):
    cnpj: str
    razaoSocial: str
    regimeAtual: Regime
    uf: str
    municipio: int
    municipioNome: str
    dataCenario: date


# Id de item do catálogo (data/demo): vai no caminho das rotas do catálogo, por isso só letras minúsculas,
# dígitos e hífen. Os itens que a tela cadastra pelo chat (ItemBase.id) não passam por estas rotas.
PADRAO_ID_ITEM = r"^[a-z0-9][a-z0-9-]{0,63}$"
