"""Sugestões do contador (3c-B, ADR 0019).

O contador só sugere (decisão 3 do plano v2.1): um preço de venda ou uma classificação para um item da empresa do
cliente. Nada muda até alguém que edita (o dono ou o membro) aceitar. Aceitar lança o preço ou a classificação do
mesmo jeito que a tela (origem 'tela', P3: o clique é de quem decide) e marca a sugestão na mesma transação: ou as
duas coisas acontecem, ou nenhuma.

A classificação sugerida passa pela mesma conferência da correção na tela: só uma classificação válida para a NCM
do item nos dados abertos do motor RR, na data do cenário da empresa, e o CST da fundamentação oficial. A rota
confere ao criar e confere de novo ao aceitar (os dados abertos podem ter mudado de versão no meio).
"""

from __future__ import annotations

import secrets
from collections.abc import Callable
from datetime import datetime
from decimal import Decimal

from app.contrato import ClassificacaoCandidata, Sugestao, SugestaoRequisicao, SugestoesResposta
from app.nfe.consultas import (
    EMPRESA_NAO_CADASTRADA,
    ITEM_NAO_ENCONTRADO,
    PRECO_JA_E_O_ATUAL,
    SUGESTAO_NAO_ENCONTRADA,
    Conflito,
    NaoEncontrado,
    fonte_da_correcao,
)
from app.persistencia.repositorio import Repositorio, SugestaoRegistro

# Número nosso, sem norma: segura um contador que gere sugestões sem parar na empresa de um cliente.
MAX_PENDENTES = 50
AUTOR_QUE_SAIU = "Contador que saiu do ContaAI"
AVISO = "Sugestões do contador: nada muda até alguém que edita a empresa aceitar."

# Quem é o autor: o id da pessoa no contas.db → o e-mail, ou None se a conta não existe mais.
QuemE = Callable[[str], str | None]


def criar(repo: Repositorio, req: SugestaoRequisicao, autor_id: str, agora: datetime, quem_e: QuemE) -> Sugestao:
    """Grava a sugestão pendente. A classificação já chega conferida pela rota."""
    novo = SugestaoRegistro(
        id=secrets.token_hex(16),
        cnpj=req.cnpj,
        item_id=req.itemId,
        tipo="preco" if req.valorUnitario is not None else "classificacao",
        valor_unitario=req.valorUnitario,
        cclasstrib=req.cClassTrib,
        motivo=req.motivo,
        autor_id=autor_id,
        criada_em=agora,
    )
    with repo.escrita() as s:
        if s.item(req.cnpj, req.itemId) is None:
            raise NaoEncontrado(ITEM_NAO_ENCONTRADO)
        if s.contar_sugestoes_pendentes(req.cnpj) >= MAX_PENDENTES:
            raise Conflito(f"Já há {MAX_PENDENTES} sugestões pendentes nesta empresa. Espere o cliente decidir.")
        s.inserir_sugestao(novo)
    return _saida(novo, quem_e)


def listar(repo: Repositorio, cnpj: str, quem_e: QuemE) -> SugestoesResposta:
    with repo.leitura() as s:
        if s.empresa(cnpj) is None:
            raise NaoEncontrado(EMPRESA_NAO_CADASTRADA)
        registros = s.sugestoes(cnpj)
    return SugestoesResposta(sugestoes=[_saida(r, quem_e) for r in registros], aviso=AVISO)


def pendente(repo: Repositorio, cnpj: str, sugestao_id: str) -> SugestaoRegistro:
    with repo.leitura() as s:
        achada = s.sugestao(cnpj, sugestao_id)
    if achada is None:
        raise NaoEncontrado(SUGESTAO_NAO_ENCONTRADA)
    if achada.situacao != "pendente":
        raise Conflito("Esta sugestão já foi decidida.")
    return achada


def aceitar(
    repo: Repositorio,
    sugestao: SugestaoRegistro,
    escolhida: ClassificacaoCandidata | None,
    agora: datetime,
    quem_e: QuemE,
) -> Sugestao:
    """Lança o preço ou a classificação e marca a sugestão como aceita, numa transação só. `escolhida`: a
    classificação conferida de novo pela rota (None para o preço)."""
    cnpj, item_id = sugestao.cnpj, sugestao.item_id
    with repo.escrita() as s:
        reg = s.empresa(cnpj)
        item = s.item(cnpj, item_id)
        if reg is None or item is None:
            raise NaoEncontrado("O item da sugestão não está mais no catálogo (foi arquivado ou excluído).")
        if not s.decidir_sugestao(cnpj, sugestao.id, "aceita", agora):
            raise Conflito("Esta sugestão já foi decidida.")
        if sugestao.tipo == "preco":
            valor: Decimal = sugestao.valor_unitario  # type: ignore[assignment]  # o CHECK do banco garante
            if (s.preco_atual(cnpj, item_id) or item.precoVenda) == valor:
                raise Conflito(PRECO_JA_E_O_ATUAL)
            s.lancar_preco(cnpj, item_id, valor, agora, "tela")
        else:
            if escolhida is None:
                raise Conflito("A classificação sugerida não é mais válida para a NCM do item.")
            if (item.cst, item.cClassTrib) == (escolhida.cst, escolhida.cClassTrib):
                raise Conflito("O item já tem esta classificação.")
            fonte = fonte_da_correcao(escolhida, reg.cenario.data, agora) + " Sugerida pelo contador."
            s.lancar_classificacao(cnpj, item_id, escolhida.cst, escolhida.cClassTrib, fonte, agora)
        decidida = s.sugestao(cnpj, sugestao.id)
    if decidida is None:  # acabou de ser gravada na mesma transação
        raise NaoEncontrado(SUGESTAO_NAO_ENCONTRADA)
    return _saida(decidida, quem_e)


def recusar(repo: Repositorio, sugestao: SugestaoRegistro, agora: datetime, quem_e: QuemE) -> Sugestao:
    with repo.escrita() as s:
        if not s.decidir_sugestao(sugestao.cnpj, sugestao.id, "recusada", agora):
            raise Conflito("Esta sugestão já foi decidida.")
        decidida = s.sugestao(sugestao.cnpj, sugestao.id)
    if decidida is None:
        raise NaoEncontrado(SUGESTAO_NAO_ENCONTRADA)
    return _saida(decidida, quem_e)


def _saida(r: SugestaoRegistro, quem_e: QuemE) -> Sugestao:
    return Sugestao(
        id=r.id,
        itemId=r.item_id,
        tipo=r.tipo,
        valorUnitario=r.valor_unitario,
        cClassTrib=r.cclasstrib,
        motivo=r.motivo,
        autor=quem_e(r.autor_id) or AUTOR_QUE_SAIU,
        criadaEm=r.criada_em,
        situacao=r.situacao,
        decididaEm=r.decidida_em,
    )
