"""Agente (E2): chat com tool use. As ações voltam como propostas; nada é aplicado sem o clique do usuário."""

from __future__ import annotations

import asyncio
import logging
from functools import lru_cache

from fastapi import APIRouter, Response

from app import mocks
from app.agente.cota import (
    AVISO_IA_FALHOU,
    AVISO_SEM_ACEITE,
    AVISO_SEM_COTA,
    AVISO_SEM_CREDITO,
    PAUSA_SEM_CREDITO,
    Cota,
)
from app.agente.ferramentas import Ambiente
from app.agente.loop import responder_chat
from app.agente.provedor import ProvedorFalhou, ProvedorNaoConfigurado, criar_provedor
from app.agente.provedores.claude import SemCredito
from app.agente.provedores.roteiro import Roteiro
from app.api import respostas
from app.api.dependencias import (
    Cfg,
    Dados,
    EspacoId,
    Motores,
    SessaoCookie,
    Token,
    abrir_estado,
    contas,
    exigir_token,
    http_interno,
    marcar_mock,
)
from app.config import Configuracao
from app.contas.aviso_ia import VERSAO_AVISO_IA
from app.contas.servico import Contas
from app.contrato import ChatRequisicao, ChatResposta
from app.nfe.importacao import agora_utc

rotas = APIRouter(tags=["agente"])
log = logging.getLogger("contaai.agente")


@rotas.post("/chat", response_model=ChatResposta, responses=respostas.CHAT)
async def chat(
    req: ChatRequisicao,
    cfg: Cfg,
    response: Response,
    motores: Motores,
    da: Dados,
    token: Token = None,
    espaco: EspacoId = None,
    sessao: SessaoCookie = None,
) -> ChatResposta:
    """Agente com tool use (E2). As ações voltam como propostas: nada é aplicado sem o clique do usuário.

    O token vale também dentro de um espaço de avaliação: ele protege o crédito do provedor de IA, não o
    estado. Com a conta (sem o header do espaço), o token não é pedido: a sessão e a cota protegem. Com X-ContaAI-Espaco, as ferramentas leem os alertas daquele espaço (ADR 0010).

    Com a IA real (3c-B, ADR 0019): cada pergunta conta na cota do dia (a da conta, ou a da demonstração somada) e no
    teto do dia de todos juntos. Sem cota, sem crédito ou com a IA fora do ar, o roteiro responde, e `avisoIa` diz por
    quê."""
    if cfg.modo == "mock":
        exigir_token(cfg, token)
        marcar_mock(response)
        return mocks.carregar().chat
    estado = await asyncio.to_thread(abrir_estado, cfg, espaco, sessao)
    # O token protege o crédito na demonstração e nos espaços (sem conta). Com a conta, a proteção é a sessão e a cota
    # da pessoa (3c-B, decisão 6; varredura depois da C3, item 7): a tela não manda o token para quem entrou.
    if estado.sessao is None or estado.espaco is not None:
        exigir_token(cfg, token)
    amb = Ambiente(motores, da, req.contexto, repositorio=estado.repositorio, cnpjs=estado.cnpjs)
    if cfg.llm_provedor == "roteiro":
        return await _responder(req, cfg, amb, roteiro=True)
    conta = estado.sessao.usuario_id if estado.sessao is not None and estado.espaco is None else None
    # O consentimento (LGPD, art. 33, VIII): com a conta, o aceite gravado; sem conta, a caixa marcada nesta conversa.
    if conta is not None:
        aceito = await asyncio.to_thread(contas(cfg).aceite_ia, conta) == VERSAO_AVISO_IA
    else:
        aceito = req.aceiteIa == VERSAO_AVISO_IA
    if not aceito:
        return await _responder(req, cfg, amb, roteiro=True, aviso=AVISO_SEM_ACEITE)
    cota = cota_do_chat(cfg)
    agora = agora_utc()
    if cota.sem_credito(agora):
        return await _responder(req, cfg, amb, roteiro=True, aviso=AVISO_SEM_CREDITO)
    teto = cfg.cota_chat_por_dia if conta is not None else cfg.cota_chat_demo_por_dia
    reserva = await asyncio.to_thread(cota.reservar, conta, teto, agora, teto_total=cfg.cota_chat_total_por_dia)
    if reserva is None:
        return await _responder(req, cfg, amb, roteiro=True, aviso=AVISO_SEM_COTA, restantes=0)
    try:
        resposta = await _responder(req, cfg, amb, roteiro=False, restantes=reserva.restantes)
    except SemCredito:
        await asyncio.to_thread(cota.devolver, reserva)
        cota.marcar_sem_credito(agora)
        log.warning("chat: o crédito da IA acabou; o roteiro responde por %s", PAUSA_SEM_CREDITO)
        return await _responder(req, cfg, amb, roteiro=True, aviso=AVISO_SEM_CREDITO)
    except ProvedorNaoConfigurado:
        await asyncio.to_thread(cota.devolver, reserva)
        raise  # erro de configuração (provedor ou chave): 503, como antes, e não uma troca calada para o roteiro
    except ProvedorFalhou as e:
        await asyncio.to_thread(cota.devolver, reserva)
        log.warning("chat: a IA falhou (%s); o roteiro responde", type(e).__name__)
        return await _responder(req, cfg, amb, roteiro=True, aviso=AVISO_IA_FALHOU, restantes=reserva.restantes + 1)
    return resposta


async def _responder(
    req: ChatRequisicao,
    cfg: Configuracao,
    amb: Ambiente,
    *,
    roteiro: bool,
    aviso: str | None = None,
    restantes: int | None = None,
) -> ChatResposta:
    async with http_interno(cfg.llm_timeout_s) as http:
        provedor = Roteiro() if roteiro else criar_provedor(cfg, http)
        resposta = await responder_chat(req, provedor, cfg, amb)
    return resposta.model_copy(update={"avisoIa": aviso, "perguntasRestantes": restantes})


@lru_cache
def _cota(servico: Contas) -> Cota:
    return Cota(servico)


def cota_do_chat(cfg: Configuracao) -> Cota:
    """Uma por processo e por contas.db (o crédito esgotado fica marcado na memória do processo)."""
    return _cota(contas(cfg))
