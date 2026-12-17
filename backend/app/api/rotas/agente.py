"""Agente (E2): chat com tool use. As ações voltam como propostas; nada é aplicado sem o clique do usuário."""

from __future__ import annotations

import asyncio
import logging
from datetime import datetime
from functools import lru_cache

from fastapi import APIRouter, Request, Response

from app import mocks
from app.agente.cota import (
    AVISO_IA_FALHOU,
    AVISO_SEM_ACEITE,
    AVISO_SEM_COTA,
    AVISO_SEM_CREDITO,
    PAUSA_SEM_CREDITO,
    Cota,
    Reserva,
    Tetos,
    em_microdolares,
)
from app.agente.custo import Consumo, ProvedorMedido
from app.agente.ferramentas import Ambiente
from app.agente.loop import responder_chat
from app.agente.provedor import ProvedorFalhou, ProvedorLLM, ProvedorNaoConfigurado, criar_provedor
from app.agente.provedores.claude import MODELO_PADRAO, SemCredito
from app.agente.provedores.roteiro import Roteiro
from app.api import respostas
from app.api.dependencias import (
    Cfg,
    Dados,
    EspacoId,
    Motores,
    SessaoCookie,
    abrir_estado,
    contas,
    http_interno,
    marcar_mock,
)
from app.config import Configuracao
from app.contas.aviso_ia import VERSAO_AVISO_IA
from app.contas.servico import Contas
from app.contrato import ChatRequisicao, ChatResposta
from app.nfe.importacao import agora_utc
from app.seguranca import pessoa_do_ip

rotas = APIRouter(tags=["agente"])
log = logging.getLogger("contaai.agente")


@rotas.post("/chat", response_model=ChatResposta, responses=respostas.CHAT)
async def chat(
    req: ChatRequisicao,
    request: Request,
    cfg: Cfg,
    response: Response,
    motores: Motores,
    da: Dados,
    espaco: EspacoId = None,
    sessao: SessaoCookie = None,
) -> ChatResposta:
    """Agente com tool use (E2). As ações voltam como propostas: nada é aplicado sem o clique do usuário.

    O chat não pede o token da demonstração (2026-11-30): todo visitante usa a IA da instalação. Com X-ContaAI-Espaco,
    as ferramentas leem os alertas daquele espaço (ADR 0010).

    Com a IA real (3c-B, ADR 0019): cada pergunta conta na cota do dia (a da conta; sem conta, a da pessoa, pelo IP, e a
    da demonstração somada), no teto de perguntas do dia de todos juntos e no gasto do dia em dólares. Sem cota, sem
    crédito ou com a IA fora do ar, o roteiro responde, e `avisoIa` diz por quê."""
    if cfg.modo == "mock":
        marcar_mock(response)
        return mocks.carregar().chat
    estado = await asyncio.to_thread(abrir_estado, cfg, espaco, sessao)
    amb = Ambiente(motores, da, req.contexto, repositorio=estado.repositorio, cnpjs=estado.cnpjs)
    if cfg.llm_provedor == "roteiro":
        return await _responder(req, cfg, amb, roteiro=True)
    conta = estado.sessao.usuario_id if estado.sessao is not None and estado.espaco is None else None
    if not await _aceitou_aviso_ia(req, cfg, conta):
        return await _responder(req, cfg, amb, roteiro=True, aviso=AVISO_SEM_ACEITE)
    cota = cota_do_chat(cfg)
    agora = agora_utc()
    if cota.sem_credito(agora):
        return await _responder(req, cfg, amb, roteiro=True, aviso=AVISO_SEM_CREDITO)
    # O IP da conexão: no deploy, o uvicorn já o trocou pelo do X-Forwarded-For do nosso proxy (app.seguranca).
    pessoa = pessoa_do_ip(request.client.host if request.client else "desconhecido") if conta is None else None
    reserva = await asyncio.to_thread(cota.reservar, conta, _tetos_do_chat(cfg, conta), agora, pessoa=pessoa)
    if reserva is None:
        return await _responder(req, cfg, amb, roteiro=True, aviso=AVISO_SEM_COTA, restantes=0)
    return await _responder_com_ia(req, cfg, amb, cota, reserva, agora)


async def _aceitou_aviso_ia(req: ChatRequisicao, cfg: Configuracao, conta: str | None) -> bool:
    """O consentimento (LGPD, art. 33, VIII): com a conta, o aceite gravado; sem conta, a caixa marcada nesta conversa."""
    if conta is not None:
        return await asyncio.to_thread(contas(cfg).aceite_ia, conta) == VERSAO_AVISO_IA
    return req.aceiteIa == VERSAO_AVISO_IA


def _tetos_do_chat(cfg: Configuracao, conta: str | None) -> Tetos:
    """Os tetos da pergunta: o do grupo (a conta, ou a demonstração somada), o de todos, o gasto do dia e, sem conta,
    o da pessoa."""
    return Tetos(
        grupo=cfg.cota_chat_por_dia if conta is not None else cfg.cota_chat_demo_por_dia,
        total=cfg.cota_chat_total_por_dia,
        microdolares=em_microdolares(cfg.cota_chat_orcamento_dia_usd),
        por_pessoa=None if conta is not None else cfg.cota_chat_por_pessoa_por_dia,
    )


async def _responder_com_ia(
    req: ChatRequisicao, cfg: Configuracao, amb: Ambiente, cota: Cota, reserva: Reserva, agora: datetime
) -> ChatResposta:
    """A pergunta com a IA real, já com a cota reservada: devolve a reserva se a IA não responder e cobra o consumo."""
    consumo = Consumo()
    try:
        return await _responder(req, cfg, amb, roteiro=False, restantes=reserva.restantes, consumo=consumo)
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
    finally:
        # Os tokens das respostas que vieram foram cobrados, com ou sem falha depois delas.
        if consumo.microdolares > 0:
            await asyncio.to_thread(cota.gastar, reserva, consumo.microdolares)
            # Sem dado pessoal e sem a conversa: o custo medido de cada pergunta (P10).
            log.info("chat: custo US$ %.4f em %d respostas da IA", consumo.microdolares / 1_000_000, consumo.respostas)


async def _responder(
    req: ChatRequisicao,
    cfg: Configuracao,
    amb: Ambiente,
    *,
    roteiro: bool,
    aviso: str | None = None,
    restantes: int | None = None,
    consumo: Consumo | None = None,
) -> ChatResposta:
    async with http_interno(cfg.llm_timeout_s) as http:
        provedor: ProvedorLLM = Roteiro() if roteiro else criar_provedor(cfg, http)
        if consumo is not None:
            provedor = ProvedorMedido(provedor, consumo, cfg.llm_modelo or MODELO_PADRAO)
        resposta = await responder_chat(req, provedor, cfg, amb)
    return resposta.model_copy(update={"avisoIa": aviso, "perguntasRestantes": restantes})


@lru_cache
def _cota(servico: Contas) -> Cota:
    return Cota(servico)


def cota_do_chat(cfg: Configuracao) -> Cota:
    """Uma por processo e por contas.db (o crédito esgotado fica marcado na memória do processo)."""
    return _cota(contas(cfg))
