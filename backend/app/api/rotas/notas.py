"""Estado (E4, ADR 0008): NF-e de compra, alertas de margem, catálogo e painel do contador. Desde a E5 (ADR 0011),
também o preço e a classificação que o usuário escolhe na tela.

Toda rota aceita o header X-ContaAI-Espaco (ADR 0010): com ele, lê e grava no espaço de avaliação do visitante.
Sem ele, com o cookie da sessão, no banco da organização de quem entrou (ADR 0015); sem os dois, na demonstração
compartilhada. Só a demonstração compartilhada exige o token nas rotas que mudam o estado.

Toda rota só enxerga as empresas de quem chama (`Estado.cnpjs`): um CNPJ fora do alcance responde o mesmo 404 de
um CNPJ que não existe (ADR 0015).
"""

from __future__ import annotations

import asyncio
import logging
import sqlite3
from typing import Annotated

from fastapi import APIRouter, File, HTTPException, Path, Query, Response, UploadFile

from app import mocks
from app.api import respostas
from app.api.dependencias import (
    Cfg,
    Dados,
    EspacoId,
    Estado,
    Motores,
    SessaoCookie,
    Token,
    abrir_estado,
    abrir_estado_para_ler,
    abrir_estado_para_mudar,
    banco_da_organizacao,
    contas,
    marcar_mock,
    so_no_modo_real,
)
from app.cadastro import Recusado
from app.classificacao.candidatos import FORA_DAS_CANDIDATAS_NA_CORRECAO, classificacao_valida
from app.cnpj import PADRAO_CNPJ
from app.config import Configuracao
from app.contrato import (
    PADRAO_ID_ITEM,
    AlertasResposta,
    AplicarAlertaRequisicao,
    AplicarAlertaResposta,
    AplicarPrecoRequisicao,
    AplicarPrecoResposta,
    CatalogoResposta,
    CorrigirClassificacaoRequisicao,
    CorrigirClassificacaoResposta,
    NfeImportarResposta,
    NotasResposta,
    PainelContadorResposta,
    Problema,
    ProblemaMotor,
    ReciboDaNotaResposta,
)
from app.nfe import consultas
from app.nfe.importacao import agora_utc, importar_nota
from app.persistencia.repositorio import Repositorio

rotas = APIRouter(tags=["notas"])
log = logging.getLogger("contaai")

TIPOS_XML = {"application/xml", "text/xml", "application/octet-stream", ""}
CNPJ = Annotated[
    str, Query(pattern=PADRAO_CNPJ, description="CNPJ da empresa: 14 posições, sem pontos, barra nem traço.")
]


@rotas.post("/nfe/importar", response_model=NfeImportarResposta, responses=respostas.NFE)
async def nfe_importar(
    cfg: Cfg,
    response: Response,
    motores: Motores,
    arquivo: Annotated[UploadFile, File(description="XML da NF-e de compra (modelo 55, leiaute 4.00)")],
    token: Token = None,
    espaco: EspacoId = None,
    sessao: SessaoCookie = None,
) -> NfeImportarResposta:
    """Lê a nota, casa os itens, grava o histórico de custo e gera os alertas de margem (E4, plano 11.3)."""
    estado = None
    if cfg.modo == "mock":
        marcar_mock(response)
    else:
        estado = await asyncio.to_thread(abrir_estado_para_mudar, cfg, token, espaco, sessao)
    if (arquivo.content_type or "").split(";")[0].strip().lower() not in TIPOS_XML:
        raise HTTPException(status_code=415, detail="Envie o arquivo XML da NF-e.")
    # Lê no máximo o limite + 1 byte: não depende de UploadFile.size nem carrega mais que isso em memória.
    conteudo = await arquivo.read(cfg.tamanho_max_nfe_bytes + 1)
    if len(conteudo) > cfg.tamanho_max_nfe_bytes:
        raise HTTPException(status_code=413, detail="Arquivo maior que o limite para uma NF-e.")
    if estado is None:
        return mocks.carregar().nfe_importar
    resposta = await importar_nota(conteudo, estado.repositorio, motores, cnpjs=estado.cnpjs)
    if cfg.email_ligado and resposta.alertas and not resposta.jaImportada:
        await asyncio.to_thread(_avisar_por_email, cfg, estado, len(resposta.alertas))
    return resposta


def _avisar_por_email(cfg: Configuracao, estado: Estado, alertas: int) -> None:
    """Só na empresa própria (L6, #116). A nota já está gravada, noutro banco: se a fila falhar, a importação continua
    certa, o alerta está no Painel e só o e-mail se perde."""
    if estado.sessao is None or not estado.na_empresa_propria:
        return
    try:
        contas(cfg).avisar_da_margem(estado.sessao.organizacao_id, alertas, agora_utc())
    except sqlite3.Error as e:
        log.warning("O alerta de margem não entrou na fila de e-mail (%s).", type(e).__name__)


@rotas.get("/alertas", response_model=AlertasResposta, responses=respostas.ESTADO)
def listar_alertas(
    cfg: Cfg,
    response: Response,
    cnpj: Annotated[str | None, Query(pattern=PADRAO_CNPJ, description="Só os desta empresa.")] = None,
    abertos: Annotated[
        bool | None, Query(description="true: só os sem preço aplicado; false: só os aplicados.")
    ] = None,
    espaco: EspacoId = None,
    sessao: SessaoCookie = None,
) -> AlertasResposta:
    """Alertas de margem gerados pelas notas de compra, do mais recente para o mais antigo. Sem `cnpj`, os de
    todas as empresas que quem chama alcança."""
    if cfg.modo == "mock":
        marcar_mock(response)
        return mocks.carregar().alertas
    estado = abrir_estado_para_ler(cfg, espaco_id=espaco, token_sessao=sessao, cnpj=cnpj)
    todos = consultas.alertas(estado.repositorio, cnpj, abertos)
    return AlertasResposta(alertas=[a for a in todos if a.cnpj in estado.cnpjs])


@rotas.post(
    "/alertas/{alerta_id}/aplicar",
    response_model=AplicarAlertaResposta,
    responses={
        **respostas.ESTADO,
        **respostas.SO_MODO_REAL,
        **respostas.PAPEL,
        409: {"description": "Já aplicado, alerta sem preço sugerido, ou o preço digitado já é o atual."},
    },
)
def aplicar_alerta(
    cfg: Cfg,
    alerta_id: Annotated[str, Path(pattern=r"^alerta-[0-9a-f]{16}$")],
    req: AplicarAlertaRequisicao,
    token: Token = None,
    espaco: EspacoId = None,
    sessao: SessaoCookie = None,
) -> AplicarAlertaResposta:
    """Resolve o alerta com o preço que a pessoa digitou (etapa 8, #129): o ContaAI só sugere o preço que volta à meta.
    Só com o clique do usuário (P3). Um alerta de empresa fora do alcance de quem chama responde como inexistente."""
    so_no_modo_real(cfg)
    estado = abrir_estado_para_mudar(cfg, token, espaco, sessao)
    return consultas.aplicar(estado.repositorio, alerta_id, req.valorUnitario, agora_utc(), estado.cnpjs)


ItemId = Annotated[str, Path(pattern=PADRAO_ID_ITEM, description="Id do item no catálogo da empresa.")]
RESPOSTAS_TELA: respostas.Respostas = {
    **respostas.ESTADO,
    **respostas.SO_MODO_REAL,
    **respostas.PAPEL,
    409: {"description": "O valor pedido já é o atual, ou o item mudou durante a conferência."},
}


@rotas.post("/catalogo/{item_id}/preco", response_model=AplicarPrecoResposta, responses=RESPOSTAS_TELA)
def aplicar_preco(
    cfg: Cfg,
    item_id: ItemId,
    req: AplicarPrecoRequisicao,
    token: Token = None,
    espaco: EspacoId = None,
    sessao: SessaoCookie = None,
) -> AplicarPrecoResposta:
    """Lança o preço de venda escolhido na tela (ex.: a ação "aplicar_preco" do chat). Só com o clique do
    usuário (P3). O preço é decisão dele: o backend só confere o formato e o teto de sanidade."""
    so_no_modo_real(cfg)
    estado = abrir_estado_para_mudar(cfg, token, espaco, sessao, req.cnpj)
    return consultas.aplicar_preco(estado.repositorio, req.cnpj, item_id, req.valorUnitario, agora_utc())


@rotas.post(
    "/catalogo/{item_id}/classificacao",
    response_model=CorrigirClassificacaoResposta,
    responses={
        **RESPOSTAS_TELA,
        **respostas.MOTOR,
        422: {
            "model": ProblemaMotor | Problema,
            "description": "Classificação fora das candidatas para a NCM do item, recusa do motor "
            "(/problemas/motor-recusou) ou entrada fora do contrato (/problemas/entrada-invalida).",
        },
    },
)
async def corrigir_classificacao(
    cfg: Cfg,
    da: Dados,
    item_id: ItemId,
    req: CorrigirClassificacaoRequisicao,
    token: Token = None,
    espaco: EspacoId = None,
    sessao: SessaoCookie = None,
) -> CorrigirClassificacaoResposta:
    """Grava a classificação que o usuário confirmou (correção do REG-011 ou do VSN-047, P3). Só aceita uma
    das candidatas para a NCM do item nos dados abertos do motor RR (ADR 0003), na data do cenário da empresa;
    o CST é o da fundamentação oficial. Depois disso, catálogo, alertas e explicação usam a nova."""
    so_no_modo_real(cfg)
    estado = await asyncio.to_thread(abrir_estado_para_mudar, cfg, token, espaco, sessao, req.cnpj)
    lido = await asyncio.to_thread(consultas.item_da_empresa, estado.repositorio, req.cnpj, item_id)
    escolhida = await classificacao_valida(da, lido.item.ncm, req.cClassTrib, lido.empresa.cenario.data)
    if escolhida is None:
        raise Recusado(FORA_DAS_CANDIDATAS_NA_CORRECAO)  # a mesma regra do cadastro, com o mesmo problema
    return await asyncio.to_thread(
        consultas.corrigir_classificacao, estado.repositorio, req.cnpj, lido.item, escolhida, agora_utc()
    )


@rotas.get("/catalogo", response_model=CatalogoResposta, responses=respostas.ESTADO)
def catalogo(
    cfg: Cfg, response: Response, cnpj: CNPJ, espaco: EspacoId = None, sessao: SessaoCookie = None
) -> CatalogoResposta:
    """Itens da empresa com o preço de venda e o custo atuais e o histórico de custo. Não chama os motores:
    a margem de cada item sai do POST /carrinho/calcular com estes valores."""
    if cfg.modo == "mock":
        marcar_mock(response)
        return mocks.carregar().catalogo
    estado = abrir_estado_para_ler(cfg, espaco_id=espaco, token_sessao=sessao, cnpj=cnpj)
    return consultas.catalogo(estado.repositorio, cnpj, estado.aviso)


@rotas.get("/notas", response_model=NotasResposta, responses=respostas.ESTADO)
def listar_notas(
    cfg: Cfg,
    response: Response,
    cnpj: CNPJ,
    limite: Annotated[int, Query(ge=1, le=200, description="Quantas notas, no máximo.")] = 50,
    espaco: EspacoId = None,
    sessao: SessaoCookie = None,
) -> NotasResposta:
    """NF-e de compra já importadas pela empresa, da emissão mais recente para a mais antiga, com os itens
    casados e sem par e os alertas que cada uma gerou. Não chama os motores."""
    if cfg.modo == "mock":
        marcar_mock(response)
        return mocks.carregar().notas
    estado = abrir_estado_para_ler(cfg, espaco_id=espaco, token_sessao=sessao, cnpj=cnpj)
    return consultas.notas(estado.repositorio, cnpj, limite, estado.aviso)


CnpjEmitente = Annotated[str, Path(pattern=PADRAO_CNPJ, description="CNPJ do fornecedor que emitiu a nota.")]
SerieDaNota = Annotated[str, Path(pattern=r"^[0-9]{1,3}$", description="Série da nota (serie).")]
NumeroDaNota = Annotated[str, Path(pattern=r"^[1-9][0-9]{0,8}$", description="Número da nota (nNF).")]
RECIBO: respostas.Respostas = {
    **respostas.ESTADO,
    404: {
        "description": "Empresa não encontrada, espaço de avaliação inexistente ou expirado "
        "(/problemas/espaco-inexistente), ou nota deste fornecedor com esta série e este número que a empresa não "
        "importou."
    },
}


@rotas.get("/notas/{cnpj_emitente}/{serie}/{numero}", response_model=ReciboDaNotaResposta, responses=RECIBO)
def recibo_da_nota(
    cfg: Cfg,
    response: Response,
    cnpj_emitente: CnpjEmitente,
    serie: SerieDaNota,
    numero: NumeroDaNota,
    cnpj: CNPJ,
    espaco: EspacoId = None,
    sessao: SessaoCookie = None,
) -> ReciboDaNotaResposta:
    """O recibo de uma nota já importada, sem enviar o XML de novo: as linhas sem par dela se cadastram a partir
    daqui (POST /catalogo/itens com `daNota`). Não chama os motores nem grava."""
    if cfg.modo == "mock":
        marcar_mock(response)
        achado = next(
            (
                r
                for r in mocks.carregar().recibos
                if (r.recibo.nota.emitente.cnpj, r.recibo.nota.serie, r.recibo.nota.numero)
                == (cnpj_emitente, serie, numero)
                and r.recibo.nota.destinatario is not None
                and r.recibo.nota.destinatario.cnpj == cnpj
            ),
            None,
        )
        if achado is None:
            raise consultas.NaoEncontrado(consultas.NOTA_NAO_ENCONTRADA)
        return achado
    estado = abrir_estado_para_ler(cfg, espaco_id=espaco, token_sessao=sessao, cnpj=cnpj)
    return consultas.recibo_da_nota(estado.repositorio, cnpj, cnpj_emitente, serie, numero)


@rotas.get("/contador/painel", response_model=PainelContadorResposta, responses=respostas.ESPACO)
def contador_painel(
    cfg: Cfg, response: Response, espaco: EspacoId = None, sessao: SessaoCookie = None
) -> PainelContadorResposta:
    """Painel do contador (D1): as empresas que quem chama alcança, com os alertas abertos, a mais urgente
    primeiro."""
    if cfg.modo == "mock":
        marcar_mock(response)
        return mocks.carregar().contador_painel
    estado = abrir_estado(cfg, espaco, sessao)
    if estado.sessao is None or estado.espaco is not None:
        return consultas.painel(estado.repositorio, estado.cnpjs, estado.aviso)
    return _painel_da_carteira(cfg, estado.sessao.usuario_id, estado.aviso)


def _painel_da_carteira(cfg: Configuracao, usuario_id: str, aviso: str) -> PainelContadorResposta:
    """Com a conta (3c-B, etapa 6): um painel por organização da pessoa, cada um no banco dela e só com os CNPJs
    que ela alcança, juntos numa lista. O banco de uma organização sem empresa não é aberto (abrir cria o
    arquivo)."""
    linhas = []
    for org in contas(cfg).organizacoes_da_pessoa(usuario_id):
        if not org.empresas:
            continue
        repo = Repositorio(banco_da_organizacao(cfg, org.id))
        for linha in consultas.painel(repo, frozenset(org.empresas), aviso).empresas:
            linhas.append(linha.model_copy(update={"organizacao": org.id, "papel": org.papel}))
    linhas.sort(key=lambda e: (-e.alertasAbertos, e.empresa.razaoSocial, e.organizacao or ""))
    return PainelContadorResposta(empresas=linhas, aviso=aviso)
