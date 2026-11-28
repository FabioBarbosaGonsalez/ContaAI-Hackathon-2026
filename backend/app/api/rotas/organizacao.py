"""Organização (3c-B, ADR 0019): o seletor, os convites, os integrantes e a posse.

- O seletor troca a organização que a sessão vê, com um token novo (decisão D5).
- O convite é um link de uso único, por 7 dias e preso ao e-mail convidado (decisão D2). O ContaAI não manda e-mail:
  quem convida copia o link. O código vai sempre no corpo, nunca no caminho, para não entrar em log nem em
  histórico de proxy.
- Convidar, ver e tirar integrantes e passar a posse é do dono (PAPEIS_QUE_ADMINISTRAM). Sair é de cada um.
- O contador entra por convite e só sugere (decisão 3): ele não está em PAPEIS_QUE_EDITAM.

Tudo aqui é só do modo real e só com a conta: a demonstração e os espaços de avaliação não têm organização.
"""

from __future__ import annotations

import asyncio

from fastapi import APIRouter, HTTPException, Response

from app.api import respostas
from app.api.dependencias import (
    PAPEIS_QUE_ADMINISTRAM,
    Cfg,
    SessaoCookie,
    contas,
    exigir_papel,
    so_no_modo_real,
)
from app.api.rotas.contas import SESSAO, _exigir_sessao, _sessao_aberta
from app.contas.servico import EntradaRecusada, PosseNaoTransferida, RecusaNaOrganizacao, SessaoAtiva
from app.contrato import (
    CodigoDoConviteRequisicao,
    ContaResposta,
    ConviteAbertoResposta,
    ConviteCriadoResposta,
    ConvitePendente,
    ConviteRequisicao,
    ConvitesResposta,
    IdSorteado,
    IntegranteDaOrganizacao,
    IntegrantesResposta,
    PosseRequisicao,
    TrocarOrganizacaoRequisicao,
)
from app.nfe.importacao import agora_utc

rotas = APIRouter(tags=["organizacao"])

RECUSA_ADMINISTRAR = "Só o dono da organização convida, vê e tira integrantes e passa a posse."
AVISO_DO_CONVITE = (
    "Copie o link e mande à pessoa por conta própria: ele aparece só agora. Vale uma vez, por 7 dias, e só para "
    "a conta com este e-mail."
)

DONO: respostas.Respostas = {
    **SESSAO,
    **respostas.LIMITE,
    403: {"description": "Só o dono da organização convida, vê e tira integrantes e passa a posse."},
}
CONVITE: respostas.Respostas = {
    **SESSAO,
    **respostas.LIMITE,
    404: {
        "description": "Convite inexistente, já usado, vencido ou para outro e-mail (a mesma resposta nos quatro casos)."
    },
}


def _recusa(e: RecusaNaOrganizacao) -> HTTPException:
    return HTTPException(status_code=e.status, detail=e.mensagem)


def _do_dono(cfg: Cfg, token: str | None) -> SessaoAtiva:
    sessao = _exigir_sessao(cfg, token)
    exigir_papel(sessao, PAPEIS_QUE_ADMINISTRAM, RECUSA_ADMINISTRAR)
    return sessao


# -- o seletor --------------------------------------------------------------------------------------------


@rotas.post(
    "/conta/organizacao",
    response_model=ContaResposta,
    responses={**SESSAO, **respostas.LIMITE, 404: {"description": "Organização de que a pessoa não faz parte."}},
)
async def trocar_organizacao(
    cfg: Cfg, req: TrocarOrganizacaoRequisicao, response: Response, sessao_token: SessaoCookie = None
) -> ContaResposta:
    """O seletor de empresa (decisão D5): a sessão passa a ver outra organização da pessoa. O cookie leva um token
    novo; o limite total da sessão (8 h) continua o mesmo."""
    so_no_modo_real(cfg)
    await asyncio.to_thread(_exigir_sessao, cfg, sessao_token)
    agora = agora_utc()
    try:
        nova = await asyncio.to_thread(contas(cfg).trocar_organizacao, sessao_token or "", req.organizacao, agora)
    except RecusaNaOrganizacao as e:
        raise _recusa(e) from None
    except EntradaRecusada as e:
        raise HTTPException(status_code=401, detail=e.mensagem) from None
    return await asyncio.to_thread(_sessao_aberta, cfg, response, nova, agora)


# -- convites (dono) --------------------------------------------------------------------------------------


@rotas.get("/organizacao/convites", response_model=ConvitesResposta, responses=DONO)
def listar_convites(cfg: Cfg, sessao_token: SessaoCookie = None) -> ConvitesResposta:
    """Os convites pendentes da organização da sessão. O código não aparece: o banco só tem o SHA-256 dele."""
    so_no_modo_real(cfg)
    sessao = _do_dono(cfg, sessao_token)
    return ConvitesResposta(
        convites=[
            ConvitePendente(id=v.id, email=v.email, papel=v.papel, criadoEm=v.criado_em, expiraEm=v.expira_em)
            for v in contas(cfg).convites(sessao.organizacao_id, agora_utc())
        ]
    )


@rotas.post(
    "/organizacao/convites",
    status_code=201,
    response_model=ConviteCriadoResposta,
    responses={
        **DONO,
        409: {"description": "A pessoa já faz parte, ou a organização chegou ao limite de convites ou de pessoas."},
    },
)
async def convidar(cfg: Cfg, req: ConviteRequisicao, sessao_token: SessaoCookie = None) -> ConviteCriadoResposta:
    """Convida alguém como membro ou contador (decisão D2). Um convite novo para o mesmo e-mail substitui o
    anterior. O código sai uma vez só; quem convida manda o link."""
    so_no_modo_real(cfg)
    sessao = await asyncio.to_thread(_do_dono, cfg, sessao_token)
    try:
        feito = await asyncio.to_thread(contas(cfg).convidar, sessao, req.email, req.papel, agora_utc())
    except RecusaNaOrganizacao as e:
        raise _recusa(e) from None
    return ConviteCriadoResposta(
        id=feito.id,
        email=feito.email,
        papel=feito.papel,
        expiraEm=feito.expira_em,
        codigo=feito.token,
        aviso=AVISO_DO_CONVITE,
    )


@rotas.post(
    "/organizacao/convites/{convite_id}/cancelar",
    status_code=204,
    response_class=Response,
    responses={**DONO, 404: {"description": "Convite não encontrado nesta organização."}},
)
def cancelar_convite(cfg: Cfg, convite_id: IdSorteado, sessao_token: SessaoCookie = None) -> None:
    """O link do convite deixa de valer."""
    so_no_modo_real(cfg)
    sessao = _do_dono(cfg, sessao_token)
    try:
        contas(cfg).cancelar_convite(sessao.organizacao_id, convite_id)
    except RecusaNaOrganizacao as e:
        raise _recusa(e) from None


# -- convites (quem foi convidado) ------------------------------------------------------------------------


@rotas.post("/convites/abrir", response_model=ConviteAbertoResposta, responses=CONVITE)
def abrir_convite(cfg: Cfg, req: CodigoDoConviteRequisicao, sessao_token: SessaoCookie = None) -> ConviteAbertoResposta:
    """Quem convida e com que papel, para a pessoa decidir. Só com a conta do e-mail convidado: o link vazado para
    outra pessoa dá o mesmo 404 de um código que não existe."""
    so_no_modo_real(cfg)
    sessao = _exigir_sessao(cfg, sessao_token)
    try:
        aberto = contas(cfg).abrir_convite(sessao, req.codigo, agora_utc())
    except RecusaNaOrganizacao as e:
        raise _recusa(e) from None
    return ConviteAbertoResposta(organizacao=aberto.organizacao_nome, papel=aberto.papel, expiraEm=aberto.expira_em)


@rotas.post("/convites/aceitar", response_model=ContaResposta, responses=CONVITE)
async def aceitar_convite(
    cfg: Cfg, req: CodigoDoConviteRequisicao, response: Response, sessao_token: SessaoCookie = None
) -> ContaResposta:
    """A pessoa entra na organização com o papel do convite, o link deixa de valer e a sessão passa a ver a
    organização nova (token novo, o mesmo limite total)."""
    so_no_modo_real(cfg)
    sessao = await asyncio.to_thread(_exigir_sessao, cfg, sessao_token)
    agora = agora_utc()
    try:
        organizacao = await asyncio.to_thread(contas(cfg).aceitar_convite, sessao, req.codigo, agora)
        nova = await asyncio.to_thread(contas(cfg).trocar_organizacao, sessao_token or "", organizacao, agora)
    except RecusaNaOrganizacao as e:
        raise _recusa(e) from None
    return await asyncio.to_thread(_sessao_aberta, cfg, response, nova, agora)


# -- integrantes e posse ----------------------------------------------------------------------------------


@rotas.get("/organizacao/integrantes", response_model=IntegrantesResposta, responses=DONO)
def listar_integrantes(cfg: Cfg, sessao_token: SessaoCookie = None) -> IntegrantesResposta:
    """Quem faz parte da organização da sessão. Só o dono vê a lista com os e-mails."""
    so_no_modo_real(cfg)
    sessao = _do_dono(cfg, sessao_token)
    return IntegrantesResposta(
        integrantes=[
            IntegranteDaOrganizacao(
                id=i.id, email=i.email, papel=i.papel, desde=i.desde, voce=i.id == sessao.usuario_id
            )
            for i in contas(cfg).integrantes(sessao.organizacao_id)
        ]
    )


@rotas.post(
    "/organizacao/integrantes/{integrante_id}/remover",
    status_code=204,
    response_class=Response,
    responses={
        **DONO,
        404: {"description": "Integrante não encontrado nesta organização (o dono não é tirado)."},
        409: {"description": "O dono não tira a si mesmo: ele sai pela rota de sair."},
    },
)
def remover_integrante(cfg: Cfg, integrante_id: IdSorteado, sessao_token: SessaoCookie = None) -> None:
    """Tira alguém da organização: o acesso e as sessões da pessoa nela acabam na hora."""
    so_no_modo_real(cfg)
    sessao = _do_dono(cfg, sessao_token)
    try:
        contas(cfg).remover_integrante(sessao, integrante_id)
    except RecusaNaOrganizacao as e:
        raise _recusa(e) from None


@rotas.post(
    "/organizacao/posse",
    status_code=204,
    response_class=Response,
    responses={
        **DONO,
        404: {"description": "Integrante não encontrado nesta organização."},
        422: {"description": "Só um membro recebe a posse (o contador só sugere)."},
    },
)
def transferir_posse(cfg: Cfg, req: PosseRequisicao, sessao_token: SessaoCookie = None) -> None:
    """Passa a posse a um membro: ele vira dono, e quem passou vira membro."""
    so_no_modo_real(cfg)
    sessao = _do_dono(cfg, sessao_token)
    try:
        contas(cfg).transferir_posse(sessao, req.integrante)
    except RecusaNaOrganizacao as e:
        raise _recusa(e) from None


@rotas.post(
    "/organizacao/sair",
    response_model=ContaResposta,
    responses={
        **SESSAO,
        **respostas.LIMITE,
        409: {
            "description": "Última organização da pessoa, única pessoa que mantém a organização, ou única dona com "
            "outro membro (passe a posse antes)."
        },
    },
)
async def sair_da_organizacao(cfg: Cfg, response: Response, sessao_token: SessaoCookie = None) -> ContaResposta:
    """Sai da organização da sessão. A sessão passa para a organização mais antiga que sobra."""
    so_no_modo_real(cfg)
    sessao = await asyncio.to_thread(_exigir_sessao, cfg, sessao_token)
    agora = agora_utc()
    try:
        nova = await asyncio.to_thread(contas(cfg).sair_da_organizacao, sessao, sessao_token or "", agora)
    except RecusaNaOrganizacao as e:
        raise _recusa(e) from None
    except PosseNaoTransferida:
        raise HTTPException(status_code=409, detail="Passe a posse a outro membro antes de sair.") from None
    return await asyncio.to_thread(_sessao_aberta, cfg, response, nova, agora)
