"""Contrato da API: importação de NF-e, alertas e notas importadas."""

from __future__ import annotations

from datetime import datetime
from decimal import Decimal
from typing import Literal

from pydantic import Field

from app.contrato.comum import TETO_ENTRADA, EmpresaResumo, Porcentagem, Regime, _Modelo, _Simulacao

# ---------------------------------------------------------------------------
# POST /nfe/importar e GET /alertas


class Emitente(_Modelo):
    cnpj: str
    nome: str


class NotaResumo(_Modelo):
    serie: str | None = None
    numero: str
    dataEmissao: datetime
    emitente: Emitente
    destinatario: Emitente | None = Field(default=None, description="A empresa cadastrada que recebeu a nota.")
    homologacao: bool = Field(default=False, description="Nota de ambiente de homologação (tpAmb 2), como as da demo.")
    temGrupoIbsCbs: bool


class ItemNotaCasado(_Modelo):
    nItem: int | None = None
    itemId: str
    codigoFornecedor: str
    ncm: str
    descricaoNota: str = Field(description="xProd da nota: texto do fornecedor, tratado como dado não confiável.")
    quantidade: Decimal
    custoAnterior: Decimal | None
    custoNovo: Decimal
    variacaoPct: Porcentagem | None
    atualizaCusto: bool = Field(
        default=True,
        description="Falso quando a nota é mais antiga que o custo atual: entra no histórico sem mudar o custo.",
    )
    creditoCompraUnitario: Decimal | None
    fonteCredito: Literal["nfe", "motor"] | None


CausaSemPar = Literal["semCadastro", "repetido", "ncm", "unidade", "monofasico"]


class ItemNotaSemPar(_Modelo):
    """Item que não casou com o catálogo: vira pergunta ao usuário (plano 11.3). Desde a C3b, o recibo guarda também
    a unidade, a quantidade, o custo e o crédito da linha, para o item ser cadastrado a partir da nota com o custo
    dela (POST /catalogo/itens com `daNota`). Nos recibos anteriores, esses campos ficam vazios."""

    nItem: int | None = None
    codigoFornecedor: str
    ncm: str
    descricaoNota: str = Field(description="xProd da nota: texto do fornecedor, tratado como dado não confiável.")
    motivo: str | None = Field(
        default=None,
        description="Por que não casou, em português (código sem cadastro, item repetido, NCM, unidade ou tributação "
        "monofásica; o código da causa está em `causa`).",
    )
    causa: CausaSemPar | None = Field(
        default=None,
        description="semCadastro: o código deste fornecedor não está no catálogo (o único caso que se cadastra a "
        "partir da nota); repetido, ncm, unidade e monofasico: o item existe, ou a tributação não é suportada. Vazio "
        "nos recibos anteriores à C3b.",
    )
    unidade: str | None = Field(default=None, description="uCom da nota, em maiúsculas.")
    quantidade: Decimal | None = Field(default=None, description="qCom da nota.")
    custoUnitario: Decimal | None = Field(default=None, description="vUnCom da nota.")
    valorTotal: Decimal | None = Field(default=None, description="vProd da nota.")
    creditoCompraUnitario: Decimal | None = Field(
        default=None, description="Do grupo IBSCBS da linha (vCBS + vIBS ÷ qCom); vazio sem o grupo."
    )
    itemCadastrado: str | None = Field(
        default=None, description="Id do item cadastrado a partir desta linha (o custo dela entrou no histórico)."
    )


class OrigemAlerta(_Modelo):
    tipo: Literal["nfe"]
    numero: str
    dataEmissao: datetime
    emitente: str


class Alerta(_Simulacao):
    id: str
    cnpj: str | None = Field(default=None, description="Empresa do alerta (painel do contador, D1).")
    itemId: str
    descricaoItem: str
    regime: Regime
    margemAntesPct: Porcentagem
    margemDepoisPct: Porcentagem
    margemAlvoPct: Porcentagem
    custoAnterior: Decimal | None = None
    custoNovo: Decimal | None = None
    precoAtual: Decimal
    precoSugerido: Decimal | None = Field(
        description="Preço para a meta (POST /item/preco-alvo) com o custo novo. Vazio quando a margem-alvo é impossível."
    )
    motivoSemPreco: str | None = None
    origem: OrigemAlerta
    criadoEm: datetime
    aplicadoEm: datetime | None = Field(default=None, description="Quando o preço sugerido foi aplicado.")


class NfeImportarResposta(_Simulacao):
    jaImportada: bool = Field(
        default=False, description="A mesma nota (mesmo arquivo) já tinha sido importada: nada foi gravado de novo."
    )
    nota: NotaResumo
    itensCasados: list[ItemNotaCasado]
    itensSemPar: list[ItemNotaSemPar]
    alertas: list[Alerta]


class AlertasResposta(_Modelo):
    alertas: list[Alerta]


class AplicarAlertaRequisicao(_Modelo):
    """O preço que a pessoa digitou para resolver o alerta (etapa 8, #129). O ContaAI só sugere o preço que volta à
    meta (precoSugerido); quem escolhe e digita o novo preço é a pessoa (P3)."""

    valorUnitario: Decimal = Field(
        gt=0, le=TETO_ENTRADA, decimal_places=2, description="O novo preço de venda por unidade, digitado na tela."
    )


class AplicarAlertaResposta(_Modelo):
    """O preço digitado pela pessoa virou o preço de venda do item (lançamento de preço com origem no alerta)."""

    alerta: Alerta
    precoAnterior: Decimal
    precoNovo: Decimal


# ---------------------------------------------------------------------------
# GET /notas (E5, PR 3b)


class NotaImportada(_Modelo):
    """Uma NF-e de compra já importada. O resumo e as contagens de itens vêm do recibo gravado na importação;
    as de alertas, do estado atual (um alerta aplicado depois deixa de contar como aberto)."""

    nota: NotaResumo
    importadaEm: datetime = Field(description="Quando a nota entrou no sistema (UTC).")
    itensCasados: int = Field(ge=0)
    itensSemPar: int = Field(ge=0, description="Itens sem par que ainda não foram cadastrados a partir da nota.")
    alertasGerados: int = Field(ge=0)
    alertasAbertos: int = Field(ge=0, description="Alertas desta nota ainda sem o preço sugerido aplicado.")


class ReciboDaNotaResposta(_Modelo):
    """O recibo de uma nota já importada, como foi gravado, sem a importar de novo (C3b). As linhas sem par que já
    viraram item citam o item (`itemCadastrado`); os alertas trazem o estado atual (`aplicadoEm`)."""

    importadaEm: datetime = Field(description="Quando a nota entrou no sistema (UTC).")
    recibo: NfeImportarResposta


class NotasResposta(_Modelo):
    """Notas de compra da empresa, da emissão mais recente para a mais antiga."""

    empresa: EmpresaResumo
    notas: list[NotaImportada]
    aviso: str = Field(
        description="Na demonstração e nos espaços, dados fictícios (P10); na empresa da conta, o aviso de simulação."
    )
