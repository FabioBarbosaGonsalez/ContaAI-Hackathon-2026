"""Contrato da API: dados e exclusão (C3-B, etapa 7; LGPD), com o arquivo exportado."""

from __future__ import annotations

from datetime import datetime
from decimal import Decimal
from typing import Any, Literal

from pydantic import Field

from app.contrato.comum import _Modelo
from app.contrato.contas import (
    AceiteDoAlertaPorEmail,
    AceiteIaDaConta,
    EventoSeguranca,
    PapelNaOrganizacao,
    SenhaEntrada,
    TermosDaConta,
)
from app.contrato.empresa import CnpjEmpresa

# ---------------------------------------------------------------------------
# Dados e exclusão (C3-B, etapa 7; LGPD, arts. 18 II, V e VI, e 19): o arquivo com os dados da conta e das empresas
# da organização, e excluir a empresa sem excluir a conta.

DocumentoGravado = dict[str, Any]
"""Um documento JSON como está gravado no banco (empresa, cenário, item, cliente, alerta ou recibo), sem
transformação: o arquivo é a cópia do que o ContaAI guarda."""


class ContaDadosRequisicao(_Modelo):
    """O arquivo leva tudo o que a conta guarda: a senha de novo, como na exclusão da conta."""

    senha: SenhaEntrada


class EmpresaExcluirRequisicao(_Modelo):
    """Excluir a empresa é definitivo: a senha de novo e o CNPJ digitado para confirmar."""

    senha: SenhaEntrada
    cnpjConfirmacao: CnpjEmpresa = Field(description="O CNPJ da empresa, digitado de novo (o mesmo do caminho).")


class SessaoExportada(_Modelo):
    criadaEm: datetime
    ultimoUso: datetime
    expiraEm: datetime
    atual: bool = Field(description="A sessão que pediu o arquivo.")


class TentativasExportadas(_Modelo):
    falhasSeguidas: int
    esperaAte: datetime | None
    bloqueada: bool


class DadosDaPessoa(_Modelo):
    email: str
    criadaEm: datetime
    situacao: Literal["pendente", "ativa"]
    termos: TermosDaConta | None
    aceiteIa: AceiteIaDaConta | None
    alertaPorEmail: AceiteDoAlertaPorEmail | None = Field(description="O aceite do alerta de margem por e-mail.")
    segundoFatorConfirmadoEm: datetime | None
    codigosRecuperacaoRestantes: int = Field(description="Só a quantidade: os códigos não ficam guardados.")
    tentativas: TentativasExportadas | None = Field(description="Falhas seguidas de entrada, se houver.")
    eventos: list[EventoSeguranca] = Field(description="Todos, os mais recentes primeiro.")
    sessoes: list[SessaoExportada]


class ItemExportado(_Modelo):
    itemId: str
    ncm: str
    unidade: str
    arquivadoEm: datetime | None
    item: DocumentoGravado


class CodigoFornecedorExportado(_Modelo):
    cnpjFornecedor: str
    codigo: str
    itemId: str


class NotaExportada(_Modelo):
    """A nota importada: o ContaAI não guarda o XML, só o resumo dele (sha256) e o recibo da importação."""

    id: int
    cnpjEmitente: str
    serie: str
    numero: str
    dataEmissao: datetime
    sha256: str
    importadaEm: datetime
    recibo: DocumentoGravado


class CustoExportado(_Modelo):
    id: int
    itemId: str
    notaId: int
    data: datetime
    quantidade: Decimal
    custoUnitario: Decimal
    creditoUnitario: Decimal | None
    fonteCredito: Literal["nfe", "motor"] | None


class PrecoExportado(_Modelo):
    id: int
    itemId: str
    valorUnitario: Decimal
    vigenteDesde: datetime
    origem: Literal["semente", "alerta", "tela"]
    alertaId: str | None


class AlertaExportado(_Modelo):
    id: str
    itemId: str
    notaId: int
    criadoEm: datetime
    aplicadoEm: datetime | None
    alerta: DocumentoGravado


class ClassificacaoExportada(_Modelo):
    id: int
    itemId: str
    cst: str
    cClassTrib: str
    fonte: str
    vigenteDesde: datetime
    origem: Literal["tela"]


class ClienteExportado(_Modelo):
    cnpjCliente: str
    cliente: DocumentoGravado = Field(description="Com a razão social do cliente, que pode ser dado pessoal.")


class SugestaoExportada(_Modelo):
    id: str
    itemId: str
    tipo: str
    valorUnitario: str | None
    cClassTrib: str | None
    motivo: str
    criadaEm: str
    situacao: str
    decididaEm: str | None


class EmpresaExportada(_Modelo):
    """Uma empresa da organização. `empresa` vazio: o acesso ficou sem a empresa no banco (uma falha no meio de
    uma exclusão); o recadastro aceita esse caso."""

    cnpj: str
    acessoDesde: datetime
    empresa: DocumentoGravado | None
    cenario: DocumentoGravado | None
    itens: list[ItemExportado] = Field(description="Inclusive os arquivados.")
    codigosFornecedor: list[CodigoFornecedorExportado]
    notas: list[NotaExportada]
    custos: list[CustoExportado]
    precos: list[PrecoExportado]
    alertas: list[AlertaExportado]
    classificacoes: list[ClassificacaoExportada]
    clientesB2B: list[ClienteExportado]
    sugestoes: list[SugestaoExportada] = Field(
        description="As sugestões do contador (o autor fica de fora: é dado dele)."
    )


class OrganizacaoExportada(_Modelo):
    """Uma organização da pessoa, com as empresas dela. Os outros integrantes não aparecem (nem o e-mail deles)."""

    id: str
    nome: str
    criadaEm: datetime
    papel: PapelNaOrganizacao
    desde: datetime
    empresas: list[EmpresaExportada] = Field(
        description="Vazio para o contador: as empresas são do cliente, e o arquivo leva os dados de quem pede."
    )


class ContaDadosResposta(_Modelo):
    """A cópia dos dados (LGPD, art. 19, I e §3º): em formato simplificado, na hora, e num formato que permite
    usar de novo (JSON). Não leva a senha, o segredo do segundo fator nem nenhum hash de senha, token ou código."""

    formato: Literal["contaai-dados-1"] = Field(description="Versão do formato deste arquivo.")
    geradoEm: datetime
    conta: DadosDaPessoa
    organizacoes: list[OrganizacaoExportada]
    naoIncluido: list[str] = Field(description="O que o ContaAI guarda e não vai no arquivo, e por quê.")
    aviso: str
