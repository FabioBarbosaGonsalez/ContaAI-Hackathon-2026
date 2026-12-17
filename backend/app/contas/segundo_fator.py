"""Segundo fator (TOTP e códigos de recuperação), parte do serviço de contas (#185, app.contas.servico)."""

from __future__ import annotations

import sqlite3
from datetime import datetime

from app.contas import totp
from app.contas.cifra import cifrado
from app.contas.comum import (
    CODIGOS_RECUPERACAO,
    BaseDasContas,
    EntradaRecusada,
    NovaSessao,
    _novo_codigo_recuperacao,
    _novo_id,
    _resumo,
    _t,
    normalizar_codigo_recuperacao,
)


class ParteDoSegundoFator(BaseDasContas):
    """Os segredos do TOTP cifrados, o primeiro código (ativação) e a segunda etapa da entrada."""

    def _preparar_segredos(self) -> None:
        """Na subida: com a chave, cifra os segredos do segundo fator que ainda estão em texto e confere que ela
        decifra os já cifrados. Sem a chave e com algum segredo cifrado, ou com a chave errada, a API não sobe
        (ChaveDoSegundoFatorAusente ou ChaveDoSegundoFatorErrada), em vez de falhar na entrada de cada pessoa."""
        with self.banco.transacao(escrita=True) as c:
            for linha in c.execute("SELECT usuario_id, segredo FROM segundo_fator").fetchall():
                if cifrado(linha["segredo"]):
                    self._cifra.decifrar(linha["segredo"], linha["usuario_id"])
                elif self._cifra.ligada:
                    c.execute(
                        "UPDATE segundo_fator SET segredo = ? WHERE usuario_id = ?",
                        (self._cifra.cifrar(linha["segredo"], linha["usuario_id"]), linha["usuario_id"]),
                    )

    # -- ativação ---------------------------------------------------------------------------------------

    def ativar(
        self, passe: str, codigo: str, agora: datetime, *, origem: str | None = None
    ) -> tuple[NovaSessao, list[str]]:
        """Confirma o primeiro código: a conta passa a valer, nascem os códigos de recuperação e a sessão. `origem`: de
        onde a pessoa chega (app.seguranca.origem_da_conexao), que fica conhecida (#180)."""
        usuario_id = self._usuario_do_passe(passe, "ativacao", agora)
        codigos = [_novo_codigo_recuperacao() for _ in range(CODIGOS_RECUPERACAO)]
        # Conferir e gravar o passo na mesma transação de escrita: duas requisições com o mesmo código não
        # passam as duas.
        with self.banco.transacao(escrita=True) as c:
            self._barrar_conta(c, usuario_id, origem, agora)
            fator = c.execute("SELECT segredo, ultimo_passo FROM segundo_fator WHERE usuario_id = ?", (usuario_id,))
            linha = fator.fetchone()
            segredo = self._cifra.decifrar(linha["segredo"], usuario_id)
            usado = totp.conferir(segredo, codigo, agora.timestamp(), linha["ultimo_passo"])
            if usado is not None:
                sessao = self._ativar(c, usuario_id, usado, codigos, agora)
                self._entrou(c, usuario_id, origem, agora)
            else:
                self._falhou(c, usuario_id, origem, agora)
        if usado is None:
            raise EntradaRecusada
        return sessao, codigos

    def _ativar(
        self, c: sqlite3.Connection, usuario_id: str, usado: int, codigos: list[str], agora: datetime
    ) -> NovaSessao:
        c.execute("UPDATE usuarios SET situacao = 'ativa', pendente_ate = NULL WHERE id = ?", (usuario_id,))
        c.execute(
            "UPDATE segundo_fator SET ultimo_passo = ?, confirmado_em = ? WHERE usuario_id = ?",
            (usado, _t(agora), usuario_id),
        )
        c.executemany(
            "INSERT INTO codigos_recuperacao (hash, usuario_id, criado_em) VALUES (?, ?, ?)",
            [(_resumo(x), usuario_id, _t(agora)) for x in codigos],
        )
        c.execute("DELETE FROM passes WHERE usuario_id = ?", (usuario_id,))
        return self._abrir_sessao(c, usuario_id, agora)

    # -- segunda etapa da entrada -----------------------------------------------------------------------

    def confirmar_codigo(
        self, passe: str, codigo: str | None, recuperacao: str | None, agora: datetime, *, origem: str | None = None
    ) -> tuple[NovaSessao, str | None]:
        """Segunda etapa: o código do aplicativo ou um código de recuperação. Com o de recuperação, ele deixa de
        valer, nasce outro no lugar (devolvido aqui, uma vez só) e a pessoa é avisada (NIST 4.2)."""
        usuario_id = self._usuario_do_passe(passe, "entrada", agora)
        with self.banco.transacao(escrita=True) as c:
            self._barrar_conta(c, usuario_id, origem, agora)
            novo = None
            if recuperacao is not None:
                resumo = _resumo(normalizar_codigo_recuperacao(recuperacao))
                apagado = c.execute(
                    "DELETE FROM codigos_recuperacao WHERE hash = ? AND usuario_id = ?", (resumo, usuario_id)
                ).rowcount
                certo = apagado == 1
                if certo:
                    novo = _novo_codigo_recuperacao()
                    c.execute(
                        "INSERT INTO codigos_recuperacao (hash, usuario_id, criado_em) VALUES (?, ?, ?)",
                        (_resumo(novo), usuario_id, _t(agora)),
                    )
                    c.execute(
                        "INSERT INTO eventos_seguranca (id, usuario_id, tipo, em) VALUES (?, ?, ?, ?)",
                        (_novo_id(), usuario_id, "codigo-recuperacao-usado", _t(agora)),
                    )
            else:
                linha = c.execute(
                    "SELECT segredo, ultimo_passo FROM segundo_fator WHERE usuario_id = ?", (usuario_id,)
                ).fetchone()
                segredo = self._cifra.decifrar(linha["segredo"], usuario_id)
                usado = totp.conferir(segredo, codigo or "", agora.timestamp(), linha["ultimo_passo"])
                certo = usado is not None
                if certo:
                    c.execute("UPDATE segundo_fator SET ultimo_passo = ? WHERE usuario_id = ?", (usado, usuario_id))
            if certo:
                c.execute("DELETE FROM passes WHERE usuario_id = ?", (usuario_id,))
                sessao = self._abrir_sessao(c, usuario_id, agora)
                self._entrou(c, usuario_id, origem, agora)
            else:
                self._falhou(c, usuario_id, origem, agora)
        if not certo:
            raise EntradaRecusada
        return sessao, novo

    def _usuario_do_passe(self, passe: str, tipo: str, agora: datetime) -> str:
        with self.banco.transacao() as c:
            linha = c.execute(
                "SELECT usuario_id FROM passes WHERE hash = ? AND tipo = ? AND expira_em > ?",
                (_resumo(passe), tipo, _t(agora)),
            ).fetchone()
        if linha is None:
            raise EntradaRecusada("O tempo para digitar o código acabou, ou o passo anterior não foi feito.")
        return str(linha["usuario_id"])
