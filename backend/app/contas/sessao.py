"""Sessões (abrir, conferir e encerrar), parte do serviço de contas (#185, app.contas.servico)."""

from __future__ import annotations

import sqlite3
from datetime import datetime

from app.contas import comum
from app.contas.comum import (
    ATUALIZAR_USO,
    BaseDasContas,
    NovaSessao,
    SessaoAtiva,
    _d,
    _novo_token,
    _resumo,
    _t,
)


class ParteDaSessao(BaseDasContas):
    """A sessão em cookie: 30 min sem uso e 8 h no total, token novo a cada entrada. Os tempos são lidos de comum.py
    na hora (comum.SESSAO_OCIOSA, comum.SESSAO_TOTAL), uma fonte só para todas as partes (revisão da L4, R1-3)."""

    def _abrir_sessao(self, c: sqlite3.Connection, usuario_id: str, agora: datetime) -> NovaSessao:
        organizacao = c.execute(
            "SELECT organizacao_id FROM membros WHERE usuario_id = ? ORDER BY desde LIMIT 1", (usuario_id,)
        ).fetchone()
        token = _novo_token()
        expira = agora + comum.SESSAO_TOTAL
        c.execute(
            "INSERT INTO sessoes (hash, usuario_id, organizacao_id, criada_em, ultimo_uso, expira_em) "
            "VALUES (?, ?, ?, ?, ?, ?)",
            (_resumo(token), usuario_id, organizacao["organizacao_id"], _t(agora), _t(agora), _t(expira)),
        )
        return NovaSessao(token, expira)

    def sessao(self, token: str, agora: datetime) -> SessaoAtiva | None:
        """A sessão válida deste token, ou None (desconhecida, sem uso há 30 min ou com mais de 8 h)."""
        resumo = _resumo(token)
        with self.banco.transacao() as c:
            linha = c.execute(
                "SELECT s.usuario_id, s.organizacao_id, s.ultimo_uso, s.expira_em, u.email, m.papel "
                "FROM sessoes s JOIN usuarios u ON u.id = s.usuario_id "
                "JOIN membros m ON m.usuario_id = s.usuario_id AND m.organizacao_id = s.organizacao_id "
                "WHERE s.hash = ?",
                (resumo,),
            ).fetchone()
        if linha is None:
            return None
        ultimo, expira = _d(linha["ultimo_uso"]), _d(linha["expira_em"])
        if expira <= agora or ultimo + comum.SESSAO_OCIOSA <= agora:
            with self.banco.transacao(escrita=True) as c:
                c.execute("DELETE FROM sessoes WHERE hash = ?", (resumo,))
            return None
        if agora - ultimo >= ATUALIZAR_USO:
            with self.banco.transacao(escrita=True) as c:
                c.execute("UPDATE sessoes SET ultimo_uso = ? WHERE hash = ?", (_t(agora), resumo))
        return SessaoAtiva(linha["usuario_id"], linha["organizacao_id"], linha["email"], linha["papel"], expira)

    def sair(self, token: str) -> None:
        with self.banco.transacao(escrita=True) as c:
            c.execute("DELETE FROM sessoes WHERE hash = ?", (_resumo(token),))

    def sair_de_todas(self, usuario_id: str) -> int:
        with self.banco.transacao(escrita=True) as c:
            return int(c.execute("DELETE FROM sessoes WHERE usuario_id = ?", (usuario_id,)).rowcount)
