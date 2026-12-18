"""Contrato da API: catálogo, painel do contador, espaço de avaliação e restauração da demonstração."""

from __future__ import annotations

from datetime import datetime
from decimal import Decimal
from typing import Literal

from pydantic import Field

from app.cnpj import PADRAO_CNPJ
from app.contrato.comum import TETO_ENTRADA, EmpresaResumo, ItemBase, Operacao, Porcentagem, _Modelo
from app.contrato.consultas import ClassificacaoCandidata
from app.contrato.nfe import Alerta

# ---------------------------------------------------------------------------
# GET /catalogo, GET /contador/painel e POST /demo/restaurar (E4, ADR 0008)


class LancamentoCustoSaida(_Modelo):
    data: datetime = Field(description="Emissão da nota de compra.")
    notaNumero: str | None = None
    custoUnitario: Decimal
    creditoCompraUnitario: Decimal | None
    fonteCredito: Literal["nfe", "motor"] | None


class FornecedorDoItem(_Modelo):
    """De quem a empresa compra o item. A nota casa com o item pelo CNPJ do emitente, o código (cProd), a NCM e a
    unidade (ADR 0008)."""

    cnpj: str = Field(pattern=PADRAO_CNPJ)
    codigo: str = Field(min_length=1, max_length=60, description="cProd do item na NF-e do fornecedor.")


class ItemCatalogoEstado(ItemBase):
    """O item com o estado atual: preço de venda e custo vêm do último lançamento de cada um."""

    fornecedor: FornecedorDoItem = Field(description="O fornecedor e o código dele, os que o PATCH muda (C3b).")
    ncmDescricaoOficial: str
    classificacaoFonte: str
    margemAlvoPct: Porcentagem
    precoVenda: Decimal = Field(description="Preço de venda atual por unidade (vUnCom).")
    custoAtual: LancamentoCustoSaida | None = Field(description="Último custo pela data da nota; vazio sem compra.")
    historicoCusto: list[LancamentoCustoSaida] = Field(description="Do mais recente para o mais antigo (até 10).")


class CenarioEmpresa(_Modelo):
    """O cenário que a empresa usa em todo cálculo: o mesmo dos alertas (ADR 0011). A tela monta o carrinho,
    o preço para a meta, a comparação de regimes, a explicação e o contexto do chat com `operacao`, sem repetir
    nenhuma alíquota no próprio código (P6: são premissas, impressas nas respostas)."""

    descricao: str = Field(description='Ex.: "Simulação de março de 2027".')
    operacao: Operacao
    cargaAtualPct: Porcentagem | None = Field(
        default=None, description="Carga atual informada pelo usuário, só como número de comparação."
    )


class ItemCompraMensal(_Modelo):
    itemId: str
    quantidade: Decimal = Field(gt=0)


class ClienteB2BEstado(_Modelo):
    """Um cliente empresa e a compra mensal dele: a venda que a decisão de regime compara (E3, ADR 0011)."""

    cnpj: str
    nome: str
    regime: Literal["regime_regular"]
    uf: str
    municipio: int
    compraMensalDescricao: str
    compraMensal: list[ItemCompraMensal]


class CatalogoResposta(_Modelo):
    empresa: EmpresaResumo
    cenario: CenarioEmpresa
    clientesB2B: list[ClienteB2BEstado] = Field(
        description="Clientes empresa desta empresa (fictícios na demonstração)."
    )
    loteReferencia: int = Field(
        description="Unidades por cálculo de item no catálogo, na explicação e no preço para a meta (CBS/IBS a cada "
        "N unidades). A tela usa este número, nunca uma cópia própria."
    )
    itens: list[ItemCatalogoEstado]
    aviso: str = Field(
        description="Na demonstração e nos espaços, dados fictícios (P10); na empresa da conta, o aviso de simulação."
    )


class EmpresaNoPainel(_Modelo):
    empresa: EmpresaResumo
    alertasAbertos: int
    alertasAplicados: int
    ultimaNota: datetime | None
    alertaMaisRecente: Alerta | None
    organizacao: str | None = Field(
        default=None,
        description="Com a conta: a organização da empresa (o seletor troca para ela, POST /conta/organizacao). "
        "Vazio na demonstração e no espaço de avaliação.",
    )
    papel: Literal["dono", "membro", "contador"] | None = Field(
        default=None, description="Com a conta: o papel de quem pede nessa organização (o contador só sugere)."
    )


class PainelContadorResposta(_Modelo):
    """Painel do contador (D1): as empresas da carteira, a que tem mais alertas abertos primeiro. Com a conta, as de
    todas as organizações da pessoa (as dela e as dos clientes que a convidaram, 3c-B)."""

    empresas: list[EmpresaNoPainel]
    aviso: str


class EspacoResposta(_Modelo):
    """Espaço de avaliação (ADR 0010): cópia própria dos dados fictícios da demonstração. Envie `id` no header
    X-ContaAI-Espaco nas rotas de notas, alertas, catálogo, painel, restauração e chat. O id é a chave do espaço:
    guarde-o só no navegador de quem avalia."""

    id: str = Field(pattern=r"^[0-9a-f]{32}$")
    criadoEm: datetime
    expiraEm: datetime
    aviso: str


class RestaurarResposta(_Modelo):
    empresas: int
    notasImportadas: list[str] = Field(description="Número de cada nota inicial importada.")
    alertas: int


# ---------------------------------------------------------------------------
# POST /catalogo/{itemId}/preco e POST /catalogo/{itemId}/classificacao (E5, ADR 0011)


class AplicarPrecoRequisicao(_Modelo):
    """Preço de venda novo, escolhido pelo usuário na tela (ex.: a ação "aplicar_preco" do chat, P3)."""

    cnpj: str = Field(pattern=PADRAO_CNPJ)
    valorUnitario: Decimal = Field(
        gt=0, le=TETO_ENTRADA, decimal_places=2, description="Valor do produto por unidade (vUnCom), em centavos."
    )


class AplicarPrecoResposta(_Modelo):
    """O preço virou o preço de venda do item (lançamento de preço com origem na tela). Alertas abertos do
    item continuam abertos: eles fecham só pelo POST /alertas/{id}/aplicar."""

    itemId: str
    precoAnterior: Decimal
    precoNovo: Decimal
    vigenteDesde: datetime


class CorrigirClassificacaoRequisicao(_Modelo):
    """A classificação que o usuário confirmou (P3). O CST não vem da tela: o backend usa o da fundamentação
    oficial da classificação escolhida, e só aceita uma classificação válida para a NCM do item."""

    cnpj: str = Field(pattern=PADRAO_CNPJ)
    cClassTrib: str = Field(pattern=r"^[0-9]{6}$")


class CorrigirClassificacaoResposta(_Modelo):
    cstAnterior: str
    cClassTribAnterior: str
    classificacao: ClassificacaoCandidata
    item: ItemCatalogoEstado
    vigenteDesde: datetime
