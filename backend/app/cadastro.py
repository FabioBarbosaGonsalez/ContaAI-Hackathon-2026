"""Empresa própria (C3-B, ADR 0017): referências oficiais, cadastro, configurações, catálogo e clientes B2B
editáveis.

Tudo o que é dado oficial vem dos motores, na versão fixada (P5), e nunca da tela:
- UF e município (código do IBGE e nome): dados abertos do motor RR;
- atividade do Simples e o anexo dela: motor SN, com a admissibilidade na NF-e (modelo 55);
- NCM (descrição oficial e Imposto Seletivo) e as classificações válidas: dados abertos do motor RR (P3).

O cenário da empresa própria é o mesmo da demonstração (data/demo), rotulado como simulação (decisão 2 da C3). As
alíquotas efetivas do Simples da própria empresa entram nas configurações (P8).
"""

from __future__ import annotations

import secrets
from dataclasses import dataclass
from datetime import date, datetime
from decimal import Decimal
from pathlib import Path

from app.classificacao.candidatos import FORA_DAS_CANDIDATAS, classificacao_valida, fonte_da_classificacao
from app.cnpj import cnpj_valido
from app.contas.servico import Contas
from app.contrato import (
    MAX_ITENS_POR_PEDIDO,
    AtividadeDaEmpresa,
    AtividadeSimples,
    AtividadesResposta,
    ClienteAlteracaoRequisicao,
    ClienteExcluidoResposta,
    ClienteNovoRequisicao,
    ClienteQueCompra,
    ClienteResposta,
    EmpresaCadastroRequisicao,
    EmpresaConfiguracaoRequisicao,
    EmpresaResposta,
    ItemAlteracaoRequisicao,
    ItemArquivadoResposta,
    ItemCatalogoEstado,
    ItemDaCompraMensal,
    ItemNotaSemPar,
    ItemNovoRequisicao,
    ItemResposta,
    MunicipioReferencia,
    MunicipiosResposta,
    NfeImportarResposta,
    UfReferencia,
    UfsResposta,
)
from app.dados_demo import AtividadeSimples as AtividadeDoCadastro
from app.dados_demo import Cenario, Cliente, ClienteB2B, CompraMensal, Empresa, ItemCatalogo, carregar_distribuidora
from app.dados_demo import ItemCompraMensal as ItemDaCompraGravado
from app.motores.cliente import ClienteMotores
from app.motores.dados_abertos import DadosAbertos
from app.nfe.consultas import (
    CLIENTE_NAO_ENCONTRADO,
    ITEM_NAO_ENCONTRADO,
    NOTA_NAO_ENCONTRADA,
    Conflito,
    NaoEncontrado,
    _empresa,
    _item_estado,
    cenario_empresa,
    cliente_estado,
    resumo_empresa,
)
from app.nfe.importacao import creditos_pelo_motor
from app.persistencia.repositorio import (
    EmpresaRegistro,
    FonteCredito,
    LancamentoCusto,
    NotaRegistro,
    Repositorio,
    Sessao,
)

# Tetos de produto, não regra fiscal: só evitam que uma conta cresça sem limite no disco do servidor.
EMPRESAS_POR_ORGANIZACAO = 10
# O mesmo teto do cálculo e do contexto do chat (MAX_ITENS_POR_PEDIDO): era 500, e um catálogo com mais de 200 itens
# quebrava o cálculo do Painel e do Catálogo (422) e ficava sem contexto no chat (3c-b, decisão G).
ITENS_POR_EMPRESA = MAX_ITENS_POR_PEDIDO
CLIENTES_POR_EMPRESA = 50
TP_DOC_NFE = "55"
ANEXOS = ("I", "II", "III", "IV", "V")
MENSAGEM_CNPJ = "CNPJ inválido: confira os dígitos verificadores."
CNPJ_FORNECEDOR_INVALIDO = "CNPJ do fornecedor inválido: confira os dígitos verificadores."
# Os dados abertos do motor RR trazem "EX" (EXTERIOR, município 9999999), o código das operações com o exterior. Não
# é uma UF onde a empresa fica: sai da lista do cadastro.
UF_EXTERIOR = "EX"


class Recusado(Exception):
    """A entrada segue o contrato, mas não passa numa regra que depende dos dados (422)."""

    def __init__(self, mensagem: str) -> None:
        super().__init__(mensagem)
        self.mensagem = mensagem


class ItemEmUso(Conflito):
    """O item está na compra mensal de clientes B2B (409 /problemas/item-em-uso). Sem esta trava, a venda desses
    clientes apontaria para um item fora do catálogo e a comparação de regimes deles ficaria sem venda."""

    def __init__(self, clientes: list[ClienteQueCompra]) -> None:
        super().__init__(
            "O item está na compra mensal de clientes desta empresa. Tire-o da compra deles antes de arquivar."
        )
        self.clientes = clientes


@dataclass(frozen=True)
class Versoes:
    rr: str
    sn: str


# -- referências ------------------------------------------------------------------------------------------


def cenario_padrao(pasta_demo: Path) -> Cenario:
    """O cenário de data/demo (data, alíquotas e premissas rotuladas), como simulação da empresa própria."""
    return carregar_distribuidora(pasta_demo).cenario.model_copy(
        update={"origem": "empresa_propria", "cargaAtualPct": None}
    )


# As fontes que a tela imprime (#183): a calculadora oficial e a versão, sem rota nem nome de motor.
def _fonte_rr(versao: str) -> str:
    return f"Dados abertos da calculadora oficial do regime regular, versão {versao}."


def _fonte_atividades(data: date, versao: str) -> str:
    return (
        f"Dados abertos da calculadora oficial do Simples Nacional, versão {versao}: atividades admissíveis na NF-e "
        f"em {data.isoformat()}."
    )


async def ufs(da: DadosAbertos, versoes: Versoes) -> UfsResposta:
    lista = sorted((u for u in await da.ufs() if u.sigla != UF_EXTERIOR), key=lambda u: u.sigla)
    return UfsResposta(
        ufs=[UfReferencia(sigla=u.sigla, nome=u.nome, codigo=u.codigo) for u in lista],
        fonte=_fonte_rr(versoes.rr),
    )


# A UF que a calculadora oficial não tem: 404 na lista de municípios, 422 no cadastro (a frase é a mesma).
UF_DESCONHECIDA = "A calculadora oficial não tem esta UF. Escolha uma UF da lista."


async def _uf_existe(da: DadosAbertos, uf: str) -> bool:
    """A UF está nos dados abertos da calculadora oficial (o exterior não conta)."""
    return uf != UF_EXTERIOR and uf in {u.sigla for u in await da.ufs()}


async def municipios(da: DadosAbertos, uf: str, versoes: Versoes) -> MunicipiosResposta:
    if not await _uf_existe(da, uf):
        raise NaoEncontrado(UF_DESCONHECIDA)
    lista = await da.municipios(uf)
    return MunicipiosResposta(
        uf=uf,
        municipios=[MunicipioReferencia(codigo=m.codigo, nome=m.nome) for m in lista],
        fonte=_fonte_rr(versoes.rr),
    )


async def atividades(da: DadosAbertos, data: date, versoes: Versoes) -> AtividadesResposta:
    """As atividades que o ContaAI calcula: admissíveis na NF-e e disponíveis na data, com anexo e sem fator R
    (o fator R depende da folha de salários, que o ContaAI não recebe)."""
    validas = [
        AtividadeSimples(cAtivSN=a.codigo, descricao=a.descricao, anexo=a.anexoSemFatorR)
        for a in await da.atividades_simples(data, TP_DOC_NFE)
        if a.disponivel and a.admissivelNoDocumento and not a.sujeitaFatorR and a.anexoSemFatorR in ANEXOS
    ]
    return AtividadesResposta(data=data, atividades=validas, fonte=_fonte_atividades(data, versoes.sn))


# -- empresa ----------------------------------------------------------------------------------------------


async def _local(da: DadosAbertos, uf: str, municipio: int) -> str:
    """O nome oficial do município, conferido na UF."""
    if not await _uf_existe(da, uf):
        raise Recusado(UF_DESCONHECIDA)
    achado = next((m for m in await da.municipios(uf) if m.codigo == municipio), None)
    if achado is None:
        raise Recusado("A calculadora oficial não tem este município nesta UF. Escolha um município da lista.")
    return achado.nome


async def _atividade(da: DadosAbertos, data: date, codigo: str, versoes: Versoes) -> AtividadeDoCadastro:
    lista = await atividades(da, data, versoes)
    achada = next((a for a in lista.atividades if a.cAtivSN == codigo), None)
    if achada is None:
        raise Recusado(
            "Atividade do Simples que o ContaAI não calcula: use uma das admissíveis na NF-e (GET "
            "/referencias/atividades)."
        )
    return AtividadeDoCadastro(
        anexo=achada.anexo, cAtivSN=achada.cAtivSN, descricaoAtividade=achada.descricao, fonte=lista.fonte
    )


async def montar_empresa(
    da: DadosAbertos, req: EmpresaCadastroRequisicao, base: Cenario, versoes: Versoes
) -> tuple[Empresa, Cenario]:
    if not cnpj_valido(req.cnpj):
        raise Recusado(MENSAGEM_CNPJ)
    nome = await _local(da, req.uf, req.municipio)
    atividade = await _atividade(da, base.data, req.cAtivSN, versoes)
    empresa = Empresa(
        razaoSocial=req.razaoSocial,
        cnpj=req.cnpj,
        regimeAtual=req.regimeAtual,
        uf=req.uf,
        municipio=req.municipio,
        municipioNome=nome,
        simples=atividade,
    )
    cenario = base.model_copy(update={"premissasDas": base.premissasDas.model_copy(update={"anexo": atividade.anexo})})
    return empresa, cenario


def resposta_da_empresa(reg: EmpresaRegistro, aviso: str) -> EmpresaResposta:
    s = reg.empresa.simples
    return EmpresaResposta(
        empresa=resumo_empresa(reg),
        atividade=AtividadeDaEmpresa(cAtivSN=s.cAtivSN, descricao=s.descricaoAtividade, anexo=s.anexo, fonte=s.fonte),
        cenario=cenario_empresa(reg),
        premissasDasOrigem=reg.cenario.premissasDas.origem,
        aviso=aviso,
    )


def cadastrar_empresa(
    repo: Repositorio,
    contas: Contas,
    organizacao_id: str,
    empresa: Empresa,
    cenario: Cenario,
    agora: datetime,
    aviso: str,
) -> EmpresaResposta:
    """Grava no banco da organização e depois dá o acesso no banco das contas. Se o acesso falhar, a empresa sai
    do banco da organização: os dois bancos não têm transação em comum."""
    with repo.escrita() as s:
        if s.empresa(empresa.cnpj) is not None:
            raise Conflito("Esta empresa já está cadastrada na sua conta.")
        if len(s.empresas()) >= EMPRESAS_POR_ORGANIZACAO:
            raise Conflito(f"A conta já tem {EMPRESAS_POR_ORGANIZACAO} empresas, o limite por conta.")
        s.inserir_empresa(empresa, cenario)
    try:
        contas.vincular_empresa(organizacao_id, empresa.cnpj, agora)
    except BaseException:
        with repo.escrita() as s:
            s.apagar_empresa(empresa.cnpj)
        raise
    return resposta_da_empresa(EmpresaRegistro(empresa, cenario), aviso)


def excluir_empresa(repo: Repositorio, contas: Contas, organizacao_id: str, cnpj: str) -> None:
    """De vez, sem excluir a conta (C3-B, etapa 7). Primeiro a empresa sai do banco da organização, e tudo dela vai
    junto em cascata (itens, códigos de fornecedor, notas, custos, preços, alertas, classificações e clientes); depois
    sai o acesso no banco das contas, e o contador deixa de alcançá-la. Os dois bancos não têm transação em comum: uma
    falha no meio deixa só o acesso, sem dado nenhum, e o recadastro aceita esse caso (Contas.vincular_empresa). Um
    acesso que já tinha sobrado assim também sai por aqui.

    Sem empresa nenhuma, a organização deixa de ter contador (3c-B): ele e as sessões dele nela saem."""
    with repo.escrita() as s:
        s.apagar_empresa(cnpj)
    repo.banco.esvaziar_wal()  # o que saiu da empresa sai também do WAL (S4)
    contas.desvincular_empresa(organizacao_id, cnpj)
    if not contas.empresas(organizacao_id):
        contas.remover_contadores(organizacao_id)


def ler_empresa(repo: Repositorio, cnpj: str, aviso: str) -> EmpresaResposta:
    with repo.leitura() as s:
        return resposta_da_empresa(_empresa(s, cnpj), aviso)


async def configurar_empresa(
    da: DadosAbertos,
    repo: Repositorio,
    cnpj: str,
    req: EmpresaConfiguracaoRequisicao,
    base: Cenario,
    versoes: Versoes,
    aviso: str,
) -> EmpresaResposta:
    """Só o que veio muda. As consultas aos motores ficam fora da transação; a gravação confere que a empresa
    ainda é a mesma que foi lida (checagem otimista, como na correção da classificação)."""
    with repo.leitura() as s:
        lido = _empresa(s, cnpj)
    empresa, cenario = lido.empresa, lido.cenario
    enviados = req.model_fields_set
    mudancas: dict[str, object] = {}
    if "razaoSocial" in enviados:
        mudancas["razaoSocial"] = req.razaoSocial
    if "regimeAtual" in enviados:
        mudancas["regimeAtual"] = req.regimeAtual
    if "uf" in enviados and req.uf is not None and req.municipio is not None:
        mudancas |= {"uf": req.uf, "municipio": req.municipio, "municipioNome": await _local(da, req.uf, req.municipio)}
    premissas = cenario.premissasDas
    if "cAtivSN" in enviados and req.cAtivSN is not None:
        atividade = await _atividade(da, cenario.data, req.cAtivSN, versoes)
        mudancas["simples"] = atividade
        premissas = premissas.model_copy(update={"anexo": atividade.anexo})
    if "premissasDas" in enviados:
        if req.premissasDas is None:  # volta aos valores da simulação, no anexo da atividade
            premissas = base.premissasDas.model_copy(update={"anexo": premissas.anexo})
        else:
            premissas = premissas.model_copy(
                update={
                    "pCBSSN": req.premissasDas.pCBSSN,
                    "pIBSSN": req.premissasDas.pIBSSN,
                    "fonte": "Configurações da empresa (P8).",
                    "origem": "usuario",
                }
            )
    atualizacao_cenario: dict[str, object] = {"premissasDas": premissas}
    if "cargaAtualPct" in enviados:
        atualizacao_cenario["cargaAtualPct"] = req.cargaAtualPct
    nova_empresa = empresa.model_copy(update=mudancas)
    novo_cenario = cenario.model_copy(update=atualizacao_cenario)
    # Revalida (model_copy não valida): o que entrou passou pelo contrato, mas o modelo gravado é outro.
    nova_empresa = Empresa.model_validate(nova_empresa.model_dump())
    novo_cenario = Cenario.model_validate(novo_cenario.model_dump())
    with repo.escrita() as s:
        atual = _empresa(s, cnpj)
        if (atual.empresa, atual.cenario) != (empresa, cenario):
            raise Conflito("A empresa mudou enquanto as configurações eram conferidas. Tente de novo.")
        s.atualizar_empresa(nova_empresa, novo_cenario)
    return resposta_da_empresa(EmpresaRegistro(nova_empresa, novo_cenario), aviso)


# -- catálogo ---------------------------------------------------------------------------------------------


async def criar_item(
    da: DadosAbertos,
    motores: ClienteMotores,
    repo: Repositorio,
    req: ItemNovoRequisicao,
    exigir_digito: bool,
    agora: datetime,
) -> ItemResposta:
    """O item com a classificação que o usuário escolheu entre as válidas para a NCM (P3). Itens sujeitos ao
    Imposto Seletivo ficam para depois: a classificação do IS e os litros por unidade não têm, por enquanto, uma
    fonte oficial que o ContaAI consulte, e o ContaAI não inventa (ADR 0017).

    Com `daNota`, o item nasce de uma linha sem par de uma nota já importada (C3b): o custo daquela linha entra no
    histórico, e a linha do recibo passa a citar o item (reimportar a nota devolve o recibo com o par)."""
    if exigir_digito and not cnpj_valido(req.cnpjFornecedor):
        raise Recusado(CNPJ_FORNECEDOR_INVALIDO)
    with repo.leitura() as s:
        reg = _empresa(s, req.cnpj)
        origem = _linha_da_nota(s, req) if req.daNota is not None else None
    item = await _item_do_pedido(da, req, reg.cenario.data, agora)
    custo = await _custo_da_nota(motores, reg, item, origem) if origem is not None else None
    return ItemResposta(item=_gravar_item_novo(repo, req, item, origem, custo, agora))


async def _item_do_pedido(da: DadosAbertos, req: ItemNovoRequisicao, data: date, agora: datetime) -> ItemCatalogo:
    """O item ainda sem id, com a NCM e a classificação conferidas nos dados oficiais da data do cenário."""
    info = await da.ncm(req.ncm, data)
    if info is None:
        raise Recusado("A calculadora oficial não tem esta NCM na data do cenário. Confira o código da NCM.")
    if info.tributadoPeloImpostoSeletivo:
        raise Recusado(
            "Esta NCM é tributada pelo Imposto Seletivo. O cadastro de itens com Imposto Seletivo ainda não está "
            "disponível na empresa própria."
        )
    escolhida = await classificacao_valida(da, req.ncm, req.cClassTrib, data)
    if escolhida is None:
        raise Recusado(FORA_DAS_CANDIDATAS)
    fonte = fonte_da_classificacao("Escolhida no cadastro do item", escolhida, data, agora)
    return ItemCatalogo(
        id=ID_PROVISORIO,
        descricao=req.descricao,
        ncm=req.ncm,
        ncmDescricaoOficial=info.hierarquia() or req.ncm,
        cst=escolhida.cst,
        cClassTrib=escolhida.cClassTrib,
        classificacaoFonte=fonte,
        impostoSeletivo=None,
        unidade=req.unidade,
        cnpjFornecedor=req.cnpjFornecedor,
        codigoFornecedor=req.codigoFornecedor,
        precoVenda=req.precoVenda,
        margemAlvoPct=req.margemAlvoPct,
    )


def _gravar_item_novo(
    repo: Repositorio,
    req: ItemNovoRequisicao,
    item: ItemCatalogo,
    origem: _LinhaDaNota | None,
    custo: _CustoDaNota | None,
    agora: datetime,
) -> ItemCatalogoEstado:
    """Numa transação: confere os limites, grava o item com o primeiro preço e, se veio de uma nota, o par."""
    with repo.escrita() as s:
        _empresa(s, req.cnpj)
        if s.contar_itens(req.cnpj) >= ITENS_POR_EMPRESA:
            raise Conflito(f"O catálogo já tem {ITENS_POR_EMPRESA} itens, o limite por empresa.")
        if s.item_por_codigo(req.cnpj, req.cnpjFornecedor, req.codigoFornecedor) is not None:
            raise Conflito("Este código do fornecedor já está em outro item do catálogo.")
        item_id = f"item-{secrets.token_hex(6)}"
        while s.existe_item(req.cnpj, item_id):
            item_id = f"item-{secrets.token_hex(6)}"
        item = item.model_copy(update={"id": item_id})
        s.inserir_item(req.cnpj, item)
        s.lancar_preco(req.cnpj, item.id, req.precoVenda, agora, "tela")
        if origem is not None and custo is not None:
            _lancar_par(s, req.cnpj, item.id, origem, custo)
        return _item_estado(s, req.cnpj, item)


ID_PROVISORIO = "item-provisorio"
NOTA_MUDOU = "A nota mudou durante o cadastro (outro cadastro a partir dela ao mesmo tempo). Nada foi gravado."


@dataclass(frozen=True)
class _LinhaDaNota:
    """A linha sem par de onde o item nasce, com o recibo lido (para conferir, na gravação, que ele não mudou)."""

    nota: NotaRegistro
    recibo: NfeImportarResposta
    linha: ItemNotaSemPar


@dataclass(frozen=True)
class _CustoDaNota:
    quantidade: Decimal
    custo: Decimal
    credito: Decimal | None
    fonte: FonteCredito | None


def _linha_da_nota(s: Sessao, req: ItemNovoRequisicao) -> _LinhaDaNota:
    """Confere a linha antes dos motores. A nota é procurada pelo fornecedor do item: uma nota de outro fornecedor,
    ou de outra empresa, responde como inexistente."""
    par = req.daNota
    if par is None:
        raise ValueError("_linha_da_nota sem daNota")
    nota = s.nota(req.cnpj, req.cnpjFornecedor, par.serie, par.numero)
    if nota is None or nota.recibo_json == "{}":
        raise NaoEncontrado(NOTA_NAO_ENCONTRADA)
    recibo = NfeImportarResposta.model_validate_json(nota.recibo_json)
    linha = next((i for i in recibo.itensSemPar if i.nItem == par.nItem), None)
    if linha is None:
        raise NaoEncontrado("Esta nota não tem um item sem par com este número (nItem).")
    if linha.itemCadastrado is not None:
        raise Conflito("Este item da nota já foi cadastrado no catálogo.")
    if linha.causa is None or linha.quantidade is None or linha.custoUnitario is None or linha.valorTotal is None:
        raise Recusado(
            "Esta nota foi importada antes de o ContaAI guardar o custo dos itens sem par. Cadastre o item sem a "
            "nota: o custo entra com a próxima nota do fornecedor."
        )
    if linha.causa != "semCadastro":
        motivo = f" {linha.motivo}" if linha.motivo else ""
        raise Recusado(f"Só o item cujo código não está no catálogo se cadastra a partir da nota.{motivo}")
    if sum(1 for i in recibo.itensSemPar if i.codigoFornecedor == linha.codigoFornecedor) > 1:
        raise Recusado(
            "O mesmo produto aparece mais de uma vez na nota: confira com o fornecedor e cadastre o item sem a nota."
        )
    if linha.codigoFornecedor != req.codigoFornecedor or linha.ncm != req.ncm:
        raise Recusado("O código do fornecedor e a NCM precisam ser os da linha da nota.")
    if linha.unidade != req.unidade:
        raise Recusado(
            f"A unidade da nota ({linha.unidade}) precisa ser a do item, e o cadastro aceita só UN ou KG: sem "
            "conversão automática."
        )
    return _LinhaDaNota(nota, recibo, linha)


async def _custo_da_nota(
    motores: ClienteMotores, reg: EmpresaRegistro, item: ItemCatalogo, origem: _LinhaDaNota
) -> _CustoDaNota:
    """O custo da linha e o crédito: o da própria nota (grupo IBSCBS) ou, sem o grupo, o do motor RR na data da
    nota, como na importação."""
    linha = origem.linha
    if linha.quantidade is None or linha.custoUnitario is None or linha.valorTotal is None:
        raise ValueError("linha conferida em _linha_da_nota")
    if linha.creditoCompraUnitario is not None:
        return _CustoDaNota(linha.quantidade, linha.custoUnitario, linha.creditoCompraUnitario, "nfe")
    data = origem.recibo.nota.dataEmissao.date()
    (credito,) = await creditos_pelo_motor(motores, reg, data, [(item, linha.quantidade, linha.valorTotal)])
    return _CustoDaNota(linha.quantidade, linha.custoUnitario, credito, "motor" if credito is not None else None)


def _lancar_par(s: Sessao, cnpj: str, item_id: str, origem: _LinhaDaNota, custo: _CustoDaNota) -> None:
    """Na mesma transação do item: o custo da linha e a linha do recibo marcada com o item. Se o recibo mudou desde a
    leitura (outro cadastro a partir da mesma nota), nada é gravado."""
    s.lancar_custo(
        cnpj,
        LancamentoCusto(
            item_id=item_id,
            nota_id=origem.nota.id,
            data=origem.recibo.nota.dataEmissao,
            quantidade=custo.quantidade,
            custo_unitario=custo.custo,
            credito_unitario=custo.credito,
            fonte_credito=custo.fonte,
        ),
    )
    linhas = [
        i.model_copy(update={"itemCadastrado": item_id}) if i.nItem == origem.linha.nItem else i
        for i in origem.recibo.itensSemPar
    ]
    novo = origem.recibo.model_copy(update={"itensSemPar": linhas})
    if not s.trocar_recibo(origem.nota.id, origem.nota.recibo_json, novo.model_dump_json()):
        raise Conflito(NOTA_MUDOU)


def alterar_item(repo: Repositorio, item_id: str, req: ItemAlteracaoRequisicao, exigir_digito: bool) -> ItemResposta:
    enviados = req.model_fields_set - {"cnpj"}
    if exigir_digito and req.cnpjFornecedor is not None and not cnpj_valido(req.cnpjFornecedor):
        raise Recusado(CNPJ_FORNECEDOR_INVALIDO)
    with repo.escrita() as s:
        _empresa(s, req.cnpj)
        cat = s.item(req.cnpj, item_id)
        if cat is None:
            raise NaoEncontrado(ITEM_NAO_ENCONTRADO)
        mudancas = {campo: getattr(req, campo) for campo in enviados}
        if "codigoFornecedor" in mudancas:
            outro = s.item_por_codigo(req.cnpj, req.cnpjFornecedor or "", req.codigoFornecedor or "")
            if outro is not None and outro.id != item_id:
                raise Conflito("Este código do fornecedor já está em outro item do catálogo.")
        novo = ItemCatalogo.model_validate(cat.model_copy(update=mudancas).model_dump(by_alias=True))
        if novo == cat:
            raise Conflito("Nada mudou: o item já tem estes valores.")
        # O JSON guarda a classificação do cadastro; a atual (do último lançamento) não vai para ele.
        cadastro = s.item_do_cadastro(req.cnpj, item_id)
        if cadastro is None:
            raise NaoEncontrado(ITEM_NAO_ENCONTRADO)
        s.atualizar_item(req.cnpj, ItemCatalogo.model_validate(cadastro.model_copy(update=mudancas).model_dump()))
        atualizado = s.item(req.cnpj, item_id)
        if atualizado is None:
            raise NaoEncontrado(ITEM_NAO_ENCONTRADO)
        estado = _item_estado(s, req.cnpj, atualizado)
    return ItemResposta(item=estado)


def arquivar_item(repo: Repositorio, cnpj: str, item_id: str, agora: datetime) -> ItemArquivadoResposta:
    """Confere os clientes na mesma transação de escrita (BEGIN IMMEDIATE) que arquiva: um cliente gravado ao mesmo
    tempo não escapa da trava."""
    with repo.escrita() as s:
        _empresa(s, cnpj)
        if s.item(cnpj, item_id) is None:
            raise NaoEncontrado(ITEM_NAO_ENCONTRADO)
        compram = s.clientes_que_compram(cnpj, item_id)
        if compram:
            raise ItemEmUso([ClienteQueCompra(cnpj=c.cliente.cnpj, nome=c.cliente.razaoSocial) for c in compram])
        s.arquivar_item(cnpj, item_id, agora)
    return ItemArquivadoResposta(itemId=item_id, arquivadoEm=agora)


# -- clientes B2B -----------------------------------------------------------------------------------------

# Texto fixo, montado pelo backend: a descrição da compra das sementes (data/demo) deixa de valer quando a pessoa
# muda a compra.
DESCRICAO_DA_COMPRA = "Compra mensal informada no cadastro do cliente."
AVISO_CLIENTE_DEMO = "Dados fictícios de demonstração: empresa, CNPJ e quantidades não são reais."
AVISO_CLIENTE_DA_CONTA = "Cliente cadastrado pela empresa da conta."
MENSAGEM_CLIENTE_DO_SIMPLES = (
    "O ContaAI compara os regimes na venda a um cliente do regime regular. Clientes do Simples Nacional ainda não "
    "entram."
)


def _conferir_compra(s: Sessao, cnpj: str, compra: list[ItemDaCompraMensal]) -> CompraMensal:
    """Cada item precisa estar no catálogo da empresa (sem os arquivados)."""
    if any(s.item(cnpj, i.itemId) is None for i in compra):
        raise Recusado("A compra mensal tem um item que não está no catálogo desta empresa.")
    return CompraMensal(
        descricao=DESCRICAO_DA_COMPRA,
        itens=[ItemDaCompraGravado(itemId=i.itemId, quantidade=i.quantidade) for i in compra],
    )


async def criar_cliente(
    da: DadosAbertos, repo: Repositorio, req: ClienteNovoRequisicao, na_empresa_propria: bool
) -> ClienteResposta:
    """O dígito do CNPJ do cliente é exigido só na empresa da conta, como o do fornecedor (ADR 0017). A consulta do
    município ao motor fica fora da transação."""
    if req.regime != "regime_regular":
        raise Recusado(MENSAGEM_CLIENTE_DO_SIMPLES)
    if na_empresa_propria and not cnpj_valido(req.cnpjCliente):
        raise Recusado("CNPJ do cliente inválido: confira os dígitos verificadores.")
    if req.cnpjCliente == req.cnpj:
        raise Recusado("O cliente não pode ser a própria empresa.")
    await _local(da, req.uf, req.municipio)
    with repo.escrita() as s:
        _empresa(s, req.cnpj)
        if s.cliente_b2b(req.cnpj, req.cnpjCliente) is not None:
            raise Conflito("Este cliente já está cadastrado nesta empresa.")
        if s.contar_clientes_b2b(req.cnpj) >= CLIENTES_POR_EMPRESA:
            raise Conflito(f"A empresa já tem {CLIENTES_POR_EMPRESA} clientes, o limite por empresa.")
        cliente = ClienteB2B(
            aviso=AVISO_CLIENTE_DA_CONTA if na_empresa_propria else AVISO_CLIENTE_DEMO,
            cliente=Cliente(
                razaoSocial=req.razaoSocial,
                cnpj=req.cnpjCliente,
                regime="regime_regular",
                uf=req.uf,
                municipio=req.municipio,
            ),
            compraMensal=_conferir_compra(s, req.cnpj, req.compraMensal),
        )
        s.inserir_cliente_b2b(req.cnpj, cliente)
    return ClienteResposta(cliente=cliente_estado(cliente))


async def alterar_cliente(
    da: DadosAbertos, repo: Repositorio, cnpj_cliente: str, req: ClienteAlteracaoRequisicao
) -> ClienteResposta:
    """Só o que veio muda. A mesma compra mensal reenviada guarda a descrição que já tinha."""
    enviados = req.model_fields_set - {"cnpj"}
    if req.uf is not None and req.municipio is not None:
        await _local(da, req.uf, req.municipio)
    with repo.escrita() as s:
        _empresa(s, req.cnpj)
        atual = s.cliente_b2b(req.cnpj, cnpj_cliente)
        if atual is None:
            raise NaoEncontrado(CLIENTE_NAO_ENCONTRADO)
        dados = atual.cliente.model_copy(
            update={campo: getattr(req, campo) for campo in enviados & {"razaoSocial", "uf", "municipio"}}
        )
        compra = atual.compraMensal
        if req.compraMensal is not None:
            nova = _conferir_compra(s, req.cnpj, req.compraMensal)
            if nova.itens != atual.compraMensal.itens:
                compra = nova
        novo = ClienteB2B.model_validate(
            atual.model_copy(update={"cliente": dados, "compraMensal": compra}).model_dump(by_alias=True)
        )
        if novo == atual:
            raise Conflito("Nada mudou: o cliente já tem estes valores.")
        s.atualizar_cliente_b2b(req.cnpj, novo)
    return ClienteResposta(cliente=cliente_estado(novo))


def excluir_cliente(repo: Repositorio, cnpj: str, cnpj_cliente: str, agora: datetime) -> ClienteExcluidoResposta:
    """De vez, sem histórico (decisão da etapa 6)."""
    with repo.escrita() as s:
        _empresa(s, cnpj)
        if not s.apagar_cliente_b2b(cnpj, cnpj_cliente):
            raise NaoEncontrado(CLIENTE_NAO_ENCONTRADO)
    repo.banco.esvaziar_wal()  # sem histórico também no WAL (S4)
    return ClienteExcluidoResposta(cnpjCliente=cnpj_cliente, excluidoEm=agora)
