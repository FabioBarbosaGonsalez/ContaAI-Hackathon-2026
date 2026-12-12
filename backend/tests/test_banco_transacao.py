"""A unidade de trabalho do SQLite (app.persistencia.banco): um ROLLBACK que falha não esconde o erro original (#148)."""

from __future__ import annotations

import sqlite3
from pathlib import Path

import pytest

from app.persistencia.banco import Banco


class _ConexaoQueNaoDesfaz:
    """Uma conexão de verdade, mas o ROLLBACK falha (disco cheio, conexão quebrada)."""

    def __init__(self, conexao: sqlite3.Connection) -> None:
        self._conexao = conexao

    def execute(self, sql: str, *args: object) -> sqlite3.Cursor:
        if sql == "ROLLBACK":
            raise sqlite3.OperationalError("disk I/O error")
        return self._conexao.execute(sql, *args)

    def __getattr__(self, nome: str) -> object:
        return getattr(self._conexao, nome)


@pytest.fixture
def banco(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Banco:
    pasta = tmp_path / "migracoes"
    pasta.mkdir()
    (pasta / "0001_inicio.sql").write_text("CREATE TABLE t (x INTEGER);\n", encoding="utf-8")
    b = Banco(tmp_path / "b.db", pasta)
    b.migrar()
    conectar = b._conectar
    monkeypatch.setattr(b, "_conectar", lambda: _ConexaoQueNaoDesfaz(conectar()))
    return b


def test_rollback_que_falha_nao_esconde_o_erro_da_transacao(banco: Banco) -> None:
    with pytest.raises(ValueError, match="o erro de verdade"), banco.transacao(escrita=True) as c:
        c.execute("INSERT INTO t VALUES (1)")
        raise ValueError("o erro de verdade")


def test_rollback_que_falha_nao_esconde_o_erro_da_migracao(banco: Banco) -> None:
    (banco.pasta_migracoes / "0002_quebrada.sql").write_text("CREATE TABLE u (x INTEGER);\nSELEC 1;\n", "utf-8")
    with pytest.raises(sqlite3.OperationalError, match="syntax error"):
        banco.migrar()
