"""Contrato da API: cálculo do carrinho, preço para a meta e comparação de regimes."""

from __future__ import annotations

from datetime import date
from decimal import Decimal
from typing import Literal

from pydantic import Field, model_validator

from app.contrato.comum import (
    MAX_ITENS_POR_PEDIDO,
    AliquotaEfetiva,
    ErroMotor,
    EstadoItem,
    ItemBase,
    ItemEntrada,
    Motor,
    Operacao,
    Porcentagem,
    PorcentagemEntrada,
    Regime,
    Tributos,
    ValorEntrada,
    Versoes,
    _Modelo,
    _Simulacao,
    validar_data_do_tradicional,
    validar_itens_do_tradicional,
)

# ---------------------------------------------------------------------------
# POST /carrinho/calcular


class CarrinhoRequisicao(Operacao):
    regime: Regime
    itens: list[ItemEntrada] = Field(min_length=1, max_length=MAX_ITENS_POR_PEDIDO)
    cargaAtualPct: PorcentagemEntrada | None = Field(
        default=None,
        ge=0,
        lt=100,
        description="Carga de tributos que o usuário diz pagar hoje, em % do preço. Só para comparação: volta "
        "impressa, sem entrar em nenhuma conta.",
    )

    @model_validator(mode="after")
    def validar_das_no_tradicional(self) -> CarrinhoRequisicao:
        ids = [i.id for i in self.itens]
        if len(set(ids)) != len(ids):
            raise ValueError("Os itens do carrinho precisam ter id único.")
        if self.regime == Regime.SIMPLES_TRADICIONAL:
            if self.premissasDas is None:
                raise ValueError("No Simples tradicional informe premissasDas (alíquotas efetivas do anexo).")
            validar_data_do_tradicional(self.data)
            validar_itens_do_tradicional(self.itens)
        return self


class ItemCalculado(_Modelo):
    id: str
    descricao: str
    motor: Motor
    estado: EstadoItem
    motivoEstado: str | None = None
    quantidade: Decimal
    valorUnitario: Decimal
    valorProdutos: Decimal = Field(description="quantidade × valorUnitario.")
    tributos: Tributos
    reducaoPct: Porcentagem | None = None
    aliquotaEfetiva: AliquotaEfetiva | None = None
    precoCliente: Decimal | None = Field(
        default=None,
        description="Total pago pelo cliente na linha: valorProdutos no tradicional; mais CBS/IBS no híbrido.",
    )
    custoEfetivo: Decimal | None = Field(
        default=None, description="Custo da linha: com o crédito da compra no tradicional; sem ele no híbrido."
    )
    margemPct: Porcentagem | None = None
    memoria: dict[str, str] | None = None
    erros: list[ErroMotor] = []


class Totais(_Modelo):
    """Somam só os itens calculados, como os motores."""

    valorProdutos: Decimal
    tributos: Tributos
    precoCliente: Decimal
    itensCalculados: int
    itensComErro: int


class CarrinhoResposta(_Simulacao):
    regime: Regime
    data: date
    itens: list[ItemCalculado]
    totais: Totais
    cargaAtualPct: Porcentagem | None = Field(
        default=None, description="A carga atual informada pelo usuário, devolvida para comparação."
    )
    versoes: Versoes


# ---------------------------------------------------------------------------
# POST /item/preco-alvo


class PrecoAlvoRequisicao(Operacao):
    regime: Regime
    item: ItemBase
    custoUnitario: ValorEntrada = Field(ge=0)
    creditoCompraUnitario: ValorEntrada | None = Field(
        default=None,
        ge=0,
        description="CBS + IBS da compra por unidade (grupo IBSCBS da NF-e). Só usada no Simples tradicional; "
        "ausente, vem do motor RR sobre o custo, com a hipótese exibida.",
    )
    margemAlvoPct: PorcentagemEntrada = Field(gt=0, lt=100)

    @model_validator(mode="after")
    def validar_das_no_tradicional(self) -> PrecoAlvoRequisicao:
        if self.regime == Regime.SIMPLES_TRADICIONAL:
            if self.premissasDas is None:
                raise ValueError("No Simples tradicional informe premissasDas (alíquotas efetivas do anexo).")
            validar_data_do_tradicional(self.data)
            validar_itens_do_tradicional([self.item])
        return self


class PrecoAlvoResposta(_Simulacao):
    regime: Regime
    itemId: str
    valorUnitario: Decimal = Field(
        description="Valor do produto por unidade a cobrar (vUnCom), arredondado ao centavo acima."
    )
    precoCliente: Decimal = Field(
        description="Total pago pelo cliente por unidade (igual ao valorUnitario no tradicional)."
    )
    tributosUnitarios: Tributos
    custoEfetivoUnitario: Decimal
    margemAlvoPct: Porcentagem
    margemObtidaPct: Porcentagem
    loteReferencia: int = Field(
        description="Quantidade usada nas chamadas ao motor, para reduzir o efeito do arredondamento."
    )
    chamadas: int = Field(
        description="Avaliações do motor usadas pelo método (as respondidas pelo cache contam): 3 no ajuste afim."
    )
    metodo: Literal["afim", "bissecao"]
    memoria: dict[str, str] | None = None


# ---------------------------------------------------------------------------
# POST /regime/comparar


class ClienteB2B(_Modelo):
    nome: str
    regime: Literal["regime_regular"]


class RegimeCompararRequisicao(Operacao):
    """Venda a um cliente do regime regular, comparada nos dois lados do Simples (plano 11.2, ADR 0007).

    O crédito das compras vem de creditoCompraUnitario (grupo IBSCBS da NF-e; desde a E4, o GET /catalogo
    traz o da última nota de cada item) ou, ausente, do motor RR sobre o custo. Por isso todo item precisa do custo.
    """

    cliente: ClienteB2B
    itens: list[ItemEntrada] = Field(
        min_length=1,
        max_length=200,
        description="A venda. valorUnitario é o preço total cobrado do cliente (igual nos dois regimes). "
        "custoUnitario é obrigatório: sem ele não há crédito das compras.",
    )

    @model_validator(mode="after")
    def validar_comparacao(self) -> RegimeCompararRequisicao:
        if self.data.year < 2027:
            raise ValueError(
                "A comparação de regimes começa em 2027: em 2026 o motor do Simples não calcula a NF-e (VSN-015), "
                "então não há lado tradicional."
            )
        if self.premissasDas is None:
            raise ValueError("Informe premissasDas: sem elas não há lado tradicional para comparar.")
        ids = [i.id for i in self.itens]
        if len(set(ids)) != len(ids):
            raise ValueError("Os itens da venda precisam ter id único.")
        sem_custo = [i.id for i in self.itens if i.custoUnitario is None]
        if sem_custo:
            raise ValueError(
                f"Informe custoUnitario dos itens {', '.join(sem_custo)}: sem o custo não há crédito das compras e o "
                "lado híbrido sairia pior do que é."
            )
        validar_itens_do_tradicional(self.itens)
        return self


class LadoTradicional(_Modelo):
    precoCliente: Decimal
    tributo: Decimal = Field(description="CBS + IBS dentro do DAS sobre a venda (motor SN).")
    creditoCliente: Decimal = Field(description="Igual ao tributo pago no Simples (LC 214/2025, art. 47, §9º, II).")
    custoLiquidoCliente: Decimal = Field(description="precoCliente − creditoCliente.")


class LadoHibrido(_Modelo):
    precoCliente: Decimal = Field(description="valorProdutos + débito + impostoSeletivo.")
    valorProdutos: Decimal = Field(
        description="Base de cada linha achada para que base + CBS/IBS + IS dê o preço da venda (ajuste afim)."
    )
    debito: Decimal = Field(description="CBS + IBS por fora sobre a venda (motor RR).")
    impostoSeletivo: Decimal = Field(
        description="IS devolvido pelo motor RR. Entra no preço, mas não no débito nem no crédito do cliente (ADR 0007)."
    )
    creditoCompras: Decimal = Field(description="CBS + IBS das compras dos itens vendidos (NF-e ou motor RR).")
    tributoLiquido: Decimal = Field(description="debito − creditoCompras.")
    creditoCliente: Decimal = Field(description="Igual ao débito: CBS + IBS destacados (crédito integral).")
    custoLiquidoCliente: Decimal = Field(description="precoCliente − creditoCliente.")


class ItemComparado(_Modelo):
    """Uma linha da venda nos dois regimes. Os totais dos lados são a soma destas linhas."""

    id: str
    descricao: str
    quantidade: Decimal
    valorVenda: Decimal = Field(description="quantidade × valorUnitario: o preço total da linha ao cliente.")
    tributoTradicional: Decimal = Field(description="CBS + IBS dentro do DAS da linha (motor SN).")
    valorProdutosHibrido: Decimal
    debitoHibrido: Decimal = Field(description="CBS + IBS por fora da linha (motor RR).")
    impostoSeletivoHibrido: Decimal
    precoClienteHibrido: Decimal
    creditoCompras: Decimal = Field(description="CBS + IBS da compra das unidades vendidas.")
    fonteCredito: Literal["nfe", "motor", "custo_zero"] = Field(
        description="nfe: creditoCompraUnitario informado (grupo IBSCBS da nota); motor: motor RR sobre o custo, "
        "com a hipótese de fornecedor no regime regular; custo_zero: custo informado como zero."
    )


class EmpateTradicional(_Modelo):
    """Preço no Simples tradicional que dá ao cliente o mesmo custo líquido de um concorrente do regime
    regular que cobra o mesmo preço total (plano 11.2, "argumento de venda"; ADR 0007)."""

    hipotese: str
    precoCliente: Decimal = Field(description="Preço total no tradicional que empata o custo líquido do cliente.")
    descontoNecessario: Decimal = Field(
        description="valorVenda − precoCliente. Positivo: quanto o tradicional precisa baixar o preço."
    )
    tributo: Decimal = Field(description="CBS + IBS dentro do DAS sobre o preço de empate (motor SN).")
    creditoCliente: Decimal
    custoLiquidoCliente: Decimal = Field(description="precoCliente − creditoCliente.")
    custoLiquidoAlvo: Decimal = Field(description="O custo líquido do cliente no concorrente (= hibrido).")


class RegimeCompararResposta(_Simulacao):
    criterio: Literal["mesmo_preco_total_ao_cliente"]
    cliente: ClienteB2B
    data: date
    valorVenda: Decimal
    tradicional: LadoTradicional
    hibrido: LadoHibrido
    diferencaCaixa: Decimal = Field(
        description="Caixa no híbrido − caixa no tradicional, a preço igual = tributo tradicional − tributo líquido "
        "híbrido. Positivo: o híbrido deixa mais dinheiro com a empresa."
    )
    diferencaPrecoCliente: Decimal = Field(
        description="hibrido.precoCliente − valorVenda: centavos que sobram do arredondamento da base de cada linha."
    )
    itens: list[ItemComparado]
    empateTradicional: EmpateTradicional | None = Field(
        default=None,
        description="Ausente quando o preço de empate não fecha no motor SN dentro da tolerância por linha.",
    )
    fonteTradicional: Literal["motor"] = Field(
        description="Sempre o motor SN (ADR 0001); a premissa fica em premissas."
    )
    simplificacoes: list[str]
    versoes: Versoes
