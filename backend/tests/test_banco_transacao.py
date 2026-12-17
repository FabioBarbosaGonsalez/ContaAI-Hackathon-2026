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


# -- esvaziar o WAL depois de uma exclusão (LGPD; revisão da L4, R1-13 e R1-14) ----------------------------------


class _CheckpointOcupado:
    """O checkpoint volta com busy=1: outro acesso segurou o WAL além do busy_timeout."""

    def __init__(self, conexao: sqlite3.Connection) -> None:
        self._conexao = conexao

    def execute(self, sql: str, *args: object) -> object:
        if "wal_checkpoint" in sql:
            return self._conexao.execute("SELECT 1, 0, 0")
        return self._conexao.execute(sql, *args)

    def __getattr__(self, nome: str) -> object:
        return getattr(self._conexao, nome)


@pytest.fixture
def banco_wal(tmp_path: Path) -> Banco:
    pasta = tmp_path / "migracoes"
    pasta.mkdir()
    (pasta / "0001_inicio.sql").write_text("CREATE TABLE t (x INTEGER);\n", encoding="utf-8")
    b = Banco(tmp_path / "b.db", pasta)
    b.migrar()
    return b


def test_esvaziar_o_wal_devolve_true_sem_log(banco_wal: Banco, caplog: pytest.LogCaptureFixture) -> None:
    with banco_wal.transacao(escrita=True) as c:
        c.execute("INSERT INTO t VALUES (1)")
    with caplog.at_level("WARNING", logger="contaai.banco"):
        assert banco_wal.esvaziar_wal() is True
    assert caplog.text == ""


def test_checkpoint_ocupado_vai_para_o_log(
    banco_wal: Banco, monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    """Antes o False voltava sem log e ninguém olhava: os dados apagados ficavam no WAL sem registro."""
    conectar = banco_wal._conectar
    monkeypatch.setattr(banco_wal, "_conectar", lambda: _CheckpointOcupado(conectar()))
    with caplog.at_level("WARNING", logger="contaai.banco"):
        assert banco_wal.esvaziar_wal() is False
    assert "WAL" in caplog.text and "ocupado" in caplog.text
    assert "b.db" not in caplog.text  # o nome do arquivo pode ser a chave de um espaço: fica fora do log


def test_checkpoint_que_falha_nao_lanca_e_vai_para_o_log(
    banco_wal: Banco, monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    """A exclusão já foi gravada: um erro do SQLite aqui não pode virar 500 nem parar quem chama no meio."""

    def quebrada() -> sqlite3.Connection:
        raise sqlite3.OperationalError("disk I/O error")

    monkeypatch.setattr(banco_wal, "_conectar", quebrada)
    with caplog.at_level("WARNING", logger="contaai.banco"):
        assert banco_wal.esvaziar_wal() is False
    assert "OperationalError" in caplog.text
