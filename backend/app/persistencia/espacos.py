"""Espaços de avaliação (D2, ADR 0010): um SQLite por visitante, para que vários avaliadores testem ao mesmo
tempo sem mexer nos dados uns dos outros nem no estado da demonstração.

- O espaço nasce como cópia do banco-modelo (as sementes de data/demo já importadas), pela API de backup do
  SQLite (`Banco.copiar_para`): criar um espaço não chama os motores. O modelo é montado uma vez por processo,
  com o mesmo código da restauração, e por isso acompanha as migrações e as sementes da versão em execução.
- O identificador é sorteado pelo servidor (`secrets.token_hex`, 128 bits) e funciona como a chave do espaço:
  quem não o tem não chega aos dados. Ele só vira nome de arquivo depois de conferido pelo padrão.
- Validade fixa a partir da criação e teto de espaços ao mesmo tempo (configuráveis). A limpeza acontece ao
  criar e ao abrir um espaço; não há processo em segundo plano. Um arquivo que não pôde ser apagado (preso no
  Windows) vai para o log e sai numa criação seguinte, que apaga todo arquivo de espaço sem registro.
- O registro (id, criação, validade) fica num SQLite próprio, `registro.db`, na mesma pasta.
"""

from __future__ import annotations

import asyncio
import logging
import re
import secrets
import sqlite3
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from pathlib import Path

from app.motores.cliente import ClienteMotores
from app.persistencia.banco import ESPERA_ESCRITA_MS, Banco, apagar_arquivos
from app.persistencia.repositorio import Repositorio
from app.persistencia.sementes import restaurar

log = logging.getLogger("contaai.espacos")

PADRAO_ID = r"^[0-9a-f]{32}$"
_ID = re.compile(PADRAO_ID)


@dataclass(frozen=True)
class Espaco:
    id: str
    criado_em: datetime
    expira_em: datetime


class EspacoInexistente(Exception):
    """Id fora do padrão, desconhecido ou já expirado. A mensagem não diz qual dos três."""


class EspacosEsgotados(Exception):
    def __init__(self, espera_s: int) -> None:
        super().__init__("Todos os espaços de avaliação estão em uso.")
        self.espera_s = espera_s


def _utc(quando: datetime) -> str:
    return quando.astimezone(UTC).isoformat()


class Espacos:
    def __init__(self, pasta: Path, validade: timedelta, maximo: int, pasta_migracoes: Path | None = None) -> None:
        self.pasta = pasta
        self.validade = validade
        self.maximo = maximo
        self._migracoes = pasta_migracoes
        self.modelo = self._novo_banco(pasta / "modelo.db")
        self._modelo_pronto = False
        self._trava = asyncio.Lock()
        self._presos_avisados: set[str] = set()  # arquivo preso: um aviso só, não um a cada criação (R1-1)

    def _novo_banco(self, caminho: Path) -> Banco:
        return Banco(caminho) if self._migracoes is None else Banco(caminho, self._migracoes)

    # -- banco-modelo -------------------------------------------------------------------------------

    async def garantir_modelo(self, motores: ClienteMotores, pasta_demo: Path) -> None:
        """Monta o modelo na primeira vez que o processo precisa dele (chama os motores, como a restauração)."""
        async with self._trava:
            if self._modelo_pronto:
                return
            await asyncio.to_thread(self.pasta.mkdir, parents=True, exist_ok=True)
            await asyncio.to_thread(self.modelo.migrar)
            await restaurar(Repositorio(self.modelo), motores, pasta_demo)
            self._modelo_pronto = True

    # -- registro -----------------------------------------------------------------------------------

    def _registro(self) -> sqlite3.Connection:
        self.pasta.mkdir(parents=True, exist_ok=True)
        conexao = sqlite3.connect(self.pasta / "registro.db", isolation_level=None, timeout=ESPERA_ESCRITA_MS / 1000)
        conexao.row_factory = sqlite3.Row
        conexao.execute(
            "CREATE TABLE IF NOT EXISTS espacos (id TEXT PRIMARY KEY, criado_em TEXT NOT NULL, expira_em TEXT NOT NULL)"
        )
        return conexao

    def banco(self, espaco_id: str) -> Banco:
        if not _ID.fullmatch(espaco_id):
            raise EspacoInexistente
        return self._novo_banco(self.pasta / f"{espaco_id}.db")

    def _apagar(self, espaco_id: str) -> None:
        """Apaga o arquivo do espaço (e os do WAL). Um arquivo preso (Windows) vai para o log e cada criação seguinte
        tenta de novo, por _orfaos (#183, BK-10: antes a falha era engolida e o arquivo, já sem registro, não saía
        mais). O aviso sai uma vez por espaço, e não a cada tentativa. O log leva só o começo do id: o id inteiro é a
        chave do espaço."""
        presos = apagar_arquivos(self.pasta / f"{espaco_id}.db")
        if not presos:
            self._presos_avisados.discard(espaco_id)
            return
        if espaco_id in self._presos_avisados:
            return
        self._presos_avisados.add(espaco_id)
        for caminho, erro in presos:
            log.warning(
                "Espaço de avaliação %s…: o arquivo %s não foi apagado (%s); cada criação de espaço tenta de novo.",
                espaco_id[:6],
                caminho.name.removeprefix(espaco_id),
                type(erro).__name__,
            )

    def _orfaos(self, conexao: sqlite3.Connection) -> list[str]:
        """Ids com arquivo na pasta e sem registro: o que uma limpeza anterior não conseguiu apagar. Lido com o
        registro travado (BEGIN IMMEDIATE), quando nenhum outro processo está no meio de uma cópia."""
        registrados = {linha["id"] for linha in conexao.execute("SELECT id FROM espacos")}
        no_disco = {
            caminho.name.split(".", 1)[0]
            for caminho in self.pasta.glob("*.db*")
            if caminho.name.endswith((".db", ".db-wal", ".db-shm"))  # os que _apagar apaga
        }
        return sorted(i for i in no_disco - registrados if _ID.fullmatch(i))

    def _tirar_vencidos(self, conexao: sqlite3.Connection, agora: datetime) -> None:
        """Tira do registro os espaços vencidos. Os arquivos deles saem com os órfãos (_orfaos), depois do COMMIT."""
        conexao.execute("DELETE FROM espacos WHERE julianday(expira_em) <= julianday(?)", (_utc(agora),))

    def criar(self, agora: datetime) -> Espaco:
        """Novo espaço com a cópia do modelo. Chame garantir_modelo antes."""
        if not self._modelo_pronto:
            raise RuntimeError("Banco-modelo dos espaços ainda não montado.")
        conexao = self._registro()
        try:
            conexao.execute("BEGIN IMMEDIATE")
            try:
                self._tirar_vencidos(conexao, agora)
                a_apagar = self._orfaos(conexao)  # os que acabaram de vencer e os que ficaram presos antes
                em_uso = conexao.execute("SELECT count(*) AS n, min(expira_em) AS proximo FROM espacos").fetchone()
                resultado: Espaco | EspacosEsgotados
                if em_uso["n"] >= self.maximo:
                    # Sem vaga, a limpeza vale do mesmo jeito (revisão da L4, R1-1): antes o ROLLBACK a desfazia.
                    proximo = datetime.fromisoformat(em_uso["proximo"])
                    resultado = EspacosEsgotados(max(1, int((proximo - agora).total_seconds()) + 1))
                else:
                    espaco = Espaco(secrets.token_hex(16), agora, agora + self.validade)
                    try:
                        self.modelo.copiar_para(self.banco(espaco.id))
                        conexao.execute(
                            "INSERT INTO espacos (id, criado_em, expira_em) VALUES (?, ?, ?)",
                            (espaco.id, _utc(espaco.criado_em), _utc(espaco.expira_em)),
                        )
                    except BaseException:
                        self._apagar(espaco.id)
                        raise
                    resultado = espaco
                conexao.execute("COMMIT")
            except BaseException:
                conexao.execute("ROLLBACK")
                raise
        finally:
            conexao.close()
        for espaco_id in a_apagar:
            self._apagar(espaco_id)
        if isinstance(resultado, EspacosEsgotados):
            raise resultado
        return resultado

    def abrir(self, espaco_id: str, agora: datetime) -> Espaco:
        """O espaço válido com este id. Um espaço vencido é apagado aqui mesmo."""
        if not _ID.fullmatch(espaco_id):
            raise EspacoInexistente
        conexao = self._registro()
        try:
            linha = conexao.execute(
                "SELECT id, criado_em, expira_em FROM espacos WHERE id = ?", (espaco_id,)
            ).fetchone()
            if linha is not None and datetime.fromisoformat(linha["expira_em"]) <= agora:
                conexao.execute("DELETE FROM espacos WHERE id = ?", (espaco_id,))
                linha = None
                vencido = True
            else:
                vencido = False
        finally:
            conexao.close()
        if vencido:
            self._apagar(espaco_id)
        if linha is None or not (self.pasta / f"{espaco_id}.db").exists():
            raise EspacoInexistente
        return Espaco(
            linha["id"], datetime.fromisoformat(linha["criado_em"]), datetime.fromisoformat(linha["expira_em"])
        )

    def restaurar(self, espaco_id: str) -> None:
        """Volta o espaço à cópia do modelo (sem chamar os motores). Chame garantir_modelo antes."""
        if not self._modelo_pronto:
            raise RuntimeError("Banco-modelo dos espaços ainda não montado.")
        self.modelo.copiar_para(self.banco(espaco_id))
