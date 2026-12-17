"""Sugestões do contador (3c-B, ADR 0019). O contador só sugere (decisão 3): ele cria; quem edita a empresa (o dono
ou o membro, PAPEIS_QUE_EDITAM) aceita ou recusa. Só com a conta: a demonstração e os espaços de avaliação não têm
contador. Ler as sugestões vale para todo integrante da organização, como ler o catálogo."""

from __future__ import annotations

import asyncio

from fastapi import APIRouter, Query

from app import sugestoes
from app.api import respostas
from app.api.dependencias import (
    Cfg,
    Dados,
    Estado,
    SessaoCookie,
    abrir_estado,
    contas,
    exigir_papel,
    exigir_permissao_para_mudar,
    exigir_sessao,
    recusar_sem_sessao,
    so_no_modo_real,
)
from app.cadastro import Recusado
from app.classificacao.candidatos import FORA_DAS_CANDIDATAS, classificacao_valida
from app.cnpj import PADRAO_CNPJ
from app.config import Configuracao
from app.contas.servico import SessaoAtiva
from app.contrato import (
    DecidirSugestaoRequisicao,
    IdSorteado,
    Sugestao,
    SugestaoRequisicao,
    SugestoesResposta,
)
from app.nfe import consultas
from app.nfe.importacao import agora_utc
from app.persistencia.repositorio import SugestaoRegistro

rotas = APIRouter(tags=["sugestoes"])

PAPEIS_QUE_SUGEREM = frozenset({"contador"})
RECUSA_SUGERIR = "Só o contador sugere. Quem edita a empresa muda o preço e a classificação direto."

COMUNS: respostas.Respostas = {
    **respostas.SO_MODO_REAL,
    **respostas.LIMITE,
    401: {"description": "Sem sessão, ou sessão encerrada ou expirada."},
    404: {"description": "Empresa, item ou sugestão fora do alcance da organização da sessão."},
}
DECIDIR: respostas.Respostas = {
    **COMUNS,
    **respostas.MOTOR,
    **respostas.PAPEL,
    409: {"description": "Sugestão já decidida, preço igual ao atual ou item que já tem a classificação."},
}


def _da_conta(cfg: Configuracao, sessao_token: str | None) -> tuple[Estado, SessaoAtiva]:
    """O banco da organização da sessão (o header do espaço não vale aqui: o espaço não tem contador). Sem cookie, o
    401 sai antes de abrir o estado, que cairia no banco da demonstração (#183, BK-2)."""
    if sessao_token is None:
        recusar_sem_sessao()
    estado = abrir_estado(cfg, None, sessao_token)
    return estado, exigir_sessao(estado.sessao)


def _quem_e(cfg: Configuracao) -> sugestoes.QuemE:
    return contas(cfg).email_de


@rotas.post(
    "/sugestoes",
    status_code=201,
    response_model=Sugestao,
    responses={
        **COMUNS,
        **respostas.MOTOR,
        403: {"description": "Só o contador sugere (quem edita muda direto)."},
        409: {"description": "A empresa já tem o máximo de sugestões pendentes."},
        422: {"description": "Entrada fora do contrato, ou classificação fora das candidatas para a NCM do item."},
    },
)
async def sugerir(cfg: Cfg, da: Dados, req: SugestaoRequisicao, sessao: SessaoCookie = None) -> Sugestao:
    """O contador sugere um preço de venda ou uma classificação para um item, com o motivo. Nada muda na empresa
    até alguém que edita aceitar."""
    so_no_modo_real(cfg)
    estado, quem = await asyncio.to_thread(_da_conta, cfg, sessao)
    exigir_papel(quem, PAPEIS_QUE_SUGEREM, RECUSA_SUGERIR)
    estado.exigir_empresa(req.cnpj)
    lido = await asyncio.to_thread(consultas.item_da_empresa, estado.repositorio, req.cnpj, req.itemId)
    if (
        req.cClassTrib is not None
        and await classificacao_valida(da, lido.item.ncm, req.cClassTrib, lido.empresa.cenario.data) is None
    ):
        raise Recusado(FORA_DAS_CANDIDATAS)
    return await asyncio.to_thread(sugestoes.criar, estado.repositorio, req, quem.usuario_id, agora_utc(), _quem_e(cfg))


@rotas.get("/sugestoes", response_model=SugestoesResposta, responses=COMUNS)
def listar(cfg: Cfg, cnpj: str = Query(pattern=PADRAO_CNPJ), sessao: SessaoCookie = None) -> SugestoesResposta:
    """As sugestões do contador para a empresa, as pendentes primeiro."""
    so_no_modo_real(cfg)
    estado, _ = _da_conta(cfg, sessao)
    estado.exigir_empresa(cnpj)
    return sugestoes.listar(estado.repositorio, cnpj, _quem_e(cfg))


async def _para_decidir(
    cfg: Configuracao, sessao: str | None, cnpj: str, sugestao_id: str
) -> tuple[Estado, SugestaoRegistro]:
    estado, _ = await asyncio.to_thread(_da_conta, cfg, sessao)
    exigir_permissao_para_mudar(cfg, None, estado)  # PAPEIS_QUE_EDITAM, lida na hora (o dono e o membro)
    estado.exigir_empresa(cnpj)
    achada = await asyncio.to_thread(sugestoes.pendente, estado.repositorio, cnpj, sugestao_id)
    return estado, achada


@rotas.post("/sugestoes/{sugestao_id}/aceitar", response_model=Sugestao, responses=DECIDIR)
async def aceitar(
    cfg: Cfg, da: Dados, sugestao_id: IdSorteado, req: DecidirSugestaoRequisicao, sessao: SessaoCookie = None
) -> Sugestao:
    """Aceita a sugestão: o preço ou a classificação é lançado como na tela, e a sugestão fica aceita, numa
    transação só. A classificação é conferida de novo nos dados abertos do motor RR."""
    so_no_modo_real(cfg)
    estado, achada = await _para_decidir(cfg, sessao, req.cnpj, sugestao_id)
    escolhida = None
    if achada.tipo == "classificacao" and achada.cclasstrib is not None:
        lido = await asyncio.to_thread(consultas.item_da_empresa, estado.repositorio, req.cnpj, achada.item_id)
        escolhida = await classificacao_valida(da, lido.item.ncm, achada.cclasstrib, lido.empresa.cenario.data)
    return await asyncio.to_thread(sugestoes.aceitar, estado.repositorio, achada, escolhida, agora_utc(), _quem_e(cfg))


@rotas.post(
    "/sugestoes/{sugestao_id}/recusar",
    response_model=Sugestao,
    responses={k: v for k, v in DECIDIR.items() if k not in (502, 503)},  # recusar não consulta o motor
)
async def recusar(
    cfg: Cfg, sugestao_id: IdSorteado, req: DecidirSugestaoRequisicao, sessao: SessaoCookie = None
) -> Sugestao:
    """Recusa a sugestão. Nada muda na empresa."""
    so_no_modo_real(cfg)
    estado, achada = await _para_decidir(cfg, sessao, req.cnpj, sugestao_id)
    return await asyncio.to_thread(sugestoes.recusar, estado.repositorio, achada, agora_utc(), _quem_e(cfg))
