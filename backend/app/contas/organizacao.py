"""Organizações da pessoa, convites, integrantes e posse (3c-B, ADR 0019), parte do serviço de contas (#185)."""

from __future__ import annotations

import sqlite3
from datetime import datetime

from app.contas import comum
from app.contas.comum import (
    CONVITE,
    CONVITE_NAO_ACHADO,
    INTEGRANTE_NAO_ENCONTRADO,
    MAX_INTEGRANTES,
    PAPEIS_CONVIDAVEIS,
    PAPEIS_QUE_SEGURAM,
    BaseDasContas,
    ConviteAberto,
    ConviteNovo,
    ConvitePendente,
    EntradaRecusada,
    Integrante,
    NovaSessao,
    OrganizacaoDaConta,
    PosseNaoTransferida,
    RecusaNaOrganizacao,
    SessaoAtiva,
    _d,
    _novo_id,
    _novo_token,
    _resumo,
    _t,
    normalizar_email,
)


class ParteDaOrganizacao(BaseDasContas):
    """O seletor de organizações, os convites (uso único, 7 dias), os integrantes e a posse."""

    def organizacoes_da_pessoa(self, usuario_id: str) -> list[OrganizacaoDaConta]:
        """As organizações da pessoa, com o papel e os CNPJs de cada uma, a mais antiga primeiro (o seletor)."""
        with self.banco.transacao() as c:
            linhas = c.execute(
                "SELECT o.id, o.nome, m.papel FROM membros m JOIN organizacoes o ON o.id = m.organizacao_id "
                "WHERE m.usuario_id = ? ORDER BY m.desde, o.id",
                (usuario_id,),
            ).fetchall()
            return [
                OrganizacaoDaConta(
                    r["id"],
                    r["nome"],
                    r["papel"],
                    [
                        e["cnpj"]
                        for e in c.execute(
                            "SELECT cnpj FROM acessos_empresa WHERE organizacao_id = ? ORDER BY cnpj", (r["id"],)
                        )
                    ],
                )
                for r in linhas
            ]

    def trocar_organizacao(self, token: str, organizacao_id: str, agora: datetime) -> NovaSessao:
        """O seletor (decisão D5): a sessão passa a ver outra organização da pessoa. O token muda (OWASP, Session
        Management: token novo quando muda o que a sessão alcança) e o limite total da sessão continua o mesmo: a
        troca não estica as 8 h. Organização de que a pessoa não faz parte: o 404 de uma que não existe."""
        resumo = _resumo(token)
        with self.banco.transacao(escrita=True) as c:
            atual = c.execute(
                "SELECT usuario_id, criada_em, expira_em FROM sessoes WHERE hash = ?", (resumo,)
            ).fetchone()
            if atual is None:
                raise EntradaRecusada("Sessão encerrada ou expirada. Entre de novo.")
            faz_parte = c.execute(
                "SELECT 1 FROM membros WHERE organizacao_id = ? AND usuario_id = ?",
                (organizacao_id, atual["usuario_id"]),
            ).fetchone()
            if faz_parte is None:
                raise RecusaNaOrganizacao("Organização não encontrada.", 404)
            novo = _novo_token()
            c.execute("DELETE FROM sessoes WHERE hash = ?", (resumo,))
            c.execute(
                "INSERT INTO sessoes (hash, usuario_id, organizacao_id, criada_em, ultimo_uso, expira_em) "
                "VALUES (?, ?, ?, ?, ?, ?)",
                (_resumo(novo), atual["usuario_id"], organizacao_id, atual["criada_em"], _t(agora), atual["expira_em"]),
            )
        return NovaSessao(novo, _d(atual["expira_em"]))

    def convidar(self, sessao: SessaoAtiva, email: str, papel: str, agora: datetime) -> ConviteNovo:
        """O dono convida alguém para a organização da sessão (decisão D2). Um convite novo para o mesmo e-mail
        substitui o anterior, cujo link deixa de valer. Quem já faz parte não é convidado de novo."""
        if papel not in PAPEIS_CONVIDAVEIS:
            raise RecusaNaOrganizacao("Papel de convite inválido.", 422)
        email = normalizar_email(email)
        if email == sessao.email:
            raise RecusaNaOrganizacao("Você já faz parte desta organização.", 409)
        token = _novo_token()
        convite_id = _novo_id()
        expira = agora + CONVITE
        with self.banco.transacao(escrita=True) as c:
            self._limpar_convites(c, agora)
            ja_faz_parte = c.execute(
                "SELECT 1 FROM membros m JOIN usuarios u ON u.id = m.usuario_id "
                "WHERE m.organizacao_id = ? AND u.email = ?",
                (sessao.organizacao_id, email),
            ).fetchone()
            if ja_faz_parte:
                raise RecusaNaOrganizacao("Esta pessoa já faz parte da organização.", 409)
            c.execute("DELETE FROM convites WHERE organizacao_id = ? AND email = ?", (sessao.organizacao_id, email))
            pendentes = c.execute(
                "SELECT count(*) AS n FROM convites WHERE organizacao_id = ?", (sessao.organizacao_id,)
            ).fetchone()["n"]
            integrantes = c.execute(
                "SELECT count(*) AS n FROM membros WHERE organizacao_id = ?", (sessao.organizacao_id,)
            ).fetchone()["n"]
            if integrantes + pendentes >= MAX_INTEGRANTES:
                raise RecusaNaOrganizacao(
                    f"A organização chegou ao limite de {MAX_INTEGRANTES} pessoas, contando os convites pendentes.", 409
                )
            c.execute(
                "INSERT INTO convites (id, organizacao_id, hash, email, papel, criado_por, criado_em, expira_em) "
                "VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                (
                    convite_id,
                    sessao.organizacao_id,
                    _resumo(token),
                    email,
                    papel,
                    sessao.usuario_id,
                    _t(agora),
                    _t(expira),
                ),
            )
        return ConviteNovo(convite_id, token, email, papel, expira)

    def _limpar_convites(self, c: sqlite3.Connection, agora: datetime) -> None:
        c.execute("DELETE FROM convites WHERE expira_em <= ?", (_t(agora),))

    def _sem_vencidos(self, agora: datetime) -> None:
        with self.banco.transacao(escrita=True) as c:
            self._limpar_convites(c, agora)

    def convites(self, organizacao_id: str, agora: datetime) -> list[ConvitePendente]:
        """Os convites pendentes da organização, o mais novo primeiro. Sem o token, que nem o banco tem."""
        with self.banco.transacao(escrita=True) as c:
            self._limpar_convites(c, agora)
            return [
                ConvitePendente(r["id"], r["email"], r["papel"], _d(r["criado_em"]), _d(r["expira_em"]))
                for r in c.execute(
                    "SELECT id, email, papel, criado_em, expira_em FROM convites WHERE organizacao_id = ? "
                    "ORDER BY criado_em DESC, id",
                    (organizacao_id,),
                )
            ]

    def cancelar_convite(self, organizacao_id: str, convite_id: str) -> None:
        with self.banco.transacao(escrita=True) as c:
            apagado = c.execute(
                "DELETE FROM convites WHERE id = ? AND organizacao_id = ?", (convite_id, organizacao_id)
            ).rowcount
        if apagado != 1:
            raise RecusaNaOrganizacao("Convite não encontrado.", 404)

    def _convite_da_pessoa(
        self, c: sqlite3.Connection, sessao: SessaoAtiva, token: str, agora: datetime
    ) -> sqlite3.Row:
        """O convite do token, se ainda vale e é para o e-mail de quem entrou. Qualquer outro caso tem a mesma
        resposta (404): o link vazado para outra pessoa não revela nem a organização. Os vencidos saem antes, numa
        transação própria (_sem_vencidos): o 404 desfaz a transação em que ele acontece."""
        linha: sqlite3.Row | None = c.execute(
            "SELECT v.id, v.organizacao_id, v.email, v.papel, v.expira_em, o.nome FROM convites v "
            "JOIN organizacoes o ON o.id = v.organizacao_id WHERE v.hash = ?",
            (_resumo(token),),
        ).fetchone()
        if linha is None or linha["email"] != sessao.email:
            raise RecusaNaOrganizacao(CONVITE_NAO_ACHADO, 404)
        return linha

    def abrir_convite(self, sessao: SessaoAtiva, token: str, agora: datetime) -> ConviteAberto:
        self._sem_vencidos(agora)
        with self.banco.transacao(escrita=True) as c:
            linha = self._convite_da_pessoa(c, sessao, token, agora)
        return ConviteAberto(linha["nome"], linha["papel"], _d(linha["expira_em"]))

    def aceitar_convite(self, sessao: SessaoAtiva, token: str, agora: datetime) -> str:
        """A pessoa entra na organização com o papel do convite, e o link deixa de valer. Devolve o id da
        organização (a rota troca a sessão para ela). Quem já faz parte só gasta o link, sem mudar de papel."""
        self._sem_vencidos(agora)
        with self.banco.transacao(escrita=True) as c:
            linha = self._convite_da_pessoa(c, sessao, token, agora)
            c.execute("DELETE FROM convites WHERE id = ?", (linha["id"],))
            c.execute(
                "INSERT INTO membros (organizacao_id, usuario_id, papel, desde) VALUES (?, ?, ?, ?) "
                "ON CONFLICT (organizacao_id, usuario_id) DO NOTHING",
                (linha["organizacao_id"], sessao.usuario_id, linha["papel"], _t(agora)),
            )
        return str(linha["organizacao_id"])

    def integrantes(self, organizacao_id: str) -> list[Integrante]:
        """Quem faz parte da organização, o mais antigo primeiro. Só o dono vê (a rota confere)."""
        with self.banco.transacao() as c:
            return [
                Integrante(r["id"], r["email"], r["papel"], _d(r["desde"]))
                for r in c.execute(
                    "SELECT u.id, u.email, m.papel, m.desde FROM membros m JOIN usuarios u ON u.id = m.usuario_id "
                    "WHERE m.organizacao_id = ? ORDER BY m.desde, u.id",
                    (organizacao_id,),
                )
            ]

    def remover_integrante(self, sessao: SessaoAtiva, usuario_id: str) -> None:
        """O dono tira alguém da organização: o acesso e as sessões da pessoa nela acabam na hora (antes, a sessão
        só deixava de valer com um 401 no pedido seguinte). Para sair por conta própria, sair_da_organizacao."""
        if usuario_id == sessao.usuario_id:
            raise RecusaNaOrganizacao("Para sair da organização, use Sair desta organização.", 409)
        with self.banco.transacao(escrita=True) as c:
            apagado = c.execute(
                "DELETE FROM membros WHERE organizacao_id = ? AND usuario_id = ? AND papel <> 'dono'",
                (sessao.organizacao_id, usuario_id),
            ).rowcount
            if apagado != 1:
                raise RecusaNaOrganizacao(INTEGRANTE_NAO_ENCONTRADO, 404)
            c.execute(
                "DELETE FROM sessoes WHERE organizacao_id = ? AND usuario_id = ?", (sessao.organizacao_id, usuario_id)
            )

    def sair_da_organizacao(self, sessao: SessaoAtiva, token: str, agora: datetime) -> NovaSessao:
        """A pessoa sai da organização da sessão (a sessão nela acaba). Não sai: da última organização que tem (a
        conta ficaria sem lugar para entrar; exclua a conta), nem a única pessoa que segura a organização (exclua a
        empresa ou a conta), nem a única dona com outro membro (passe a posse antes). A sessão que pediu passa
        para a organização mais antiga que sobra, com um token novo e o mesmo limite total."""
        with self.banco.transacao(escrita=True) as c:
            minhas = c.execute(
                "SELECT count(*) AS n FROM membros WHERE usuario_id = ?", (sessao.usuario_id,)
            ).fetchone()["n"]
            if minhas <= 1:
                raise RecusaNaOrganizacao("Esta é a sua única organização. Para sair dela, exclua a conta.", 409)
            outros_que_seguram = c.execute(
                "SELECT count(*) AS n FROM membros WHERE organizacao_id = ? AND usuario_id <> ? "
                "AND papel IN ('dono', 'membro')",
                (sessao.organizacao_id, sessao.usuario_id),
            ).fetchone()["n"]
            if sessao.papel in PAPEIS_QUE_SEGURAM and outros_que_seguram == 0:
                raise RecusaNaOrganizacao(
                    "Você é a única pessoa que mantém esta organização. Exclua a empresa ou a conta.", 409
                )
            if sessao.papel == "dono":
                outros_donos = c.execute(
                    "SELECT count(*) AS n FROM membros WHERE organizacao_id = ? AND usuario_id <> ? AND papel = 'dono'",
                    (sessao.organizacao_id, sessao.usuario_id),
                ).fetchone()["n"]
                if outros_donos == 0:
                    raise PosseNaoTransferida
            c.execute(
                "DELETE FROM membros WHERE organizacao_id = ? AND usuario_id = ?",
                (sessao.organizacao_id, sessao.usuario_id),
            )
            atual = c.execute("SELECT criada_em, expira_em FROM sessoes WHERE hash = ?", (_resumo(token),)).fetchone()
            c.execute(
                "DELETE FROM sessoes WHERE organizacao_id = ? AND usuario_id = ?",
                (sessao.organizacao_id, sessao.usuario_id),
            )
            destino = c.execute(
                "SELECT organizacao_id FROM membros WHERE usuario_id = ? ORDER BY desde, organizacao_id LIMIT 1",
                (sessao.usuario_id,),
            ).fetchone()["organizacao_id"]
            criada, expira = (
                (atual["criada_em"], atual["expira_em"]) if atual else (_t(agora), _t(agora + comum.SESSAO_TOTAL))
            )
            novo = _novo_token()
            c.execute(
                "INSERT INTO sessoes (hash, usuario_id, organizacao_id, criada_em, ultimo_uso, expira_em) "
                "VALUES (?, ?, ?, ?, ?, ?)",
                (_resumo(novo), sessao.usuario_id, destino, criada, _t(agora), expira),
            )
        return NovaSessao(novo, _d(expira))

    def transferir_posse(self, sessao: SessaoAtiva, usuario_id: str) -> None:
        """O dono passa a posse a um membro e vira membro. O contador não recebe a posse (decisão 3: ele só
        sugere); para isso, convide a pessoa como membro."""
        with self.banco.transacao(escrita=True) as c:
            alvo = c.execute(
                "SELECT papel FROM membros WHERE organizacao_id = ? AND usuario_id = ?",
                (sessao.organizacao_id, usuario_id),
            ).fetchone()
            if alvo is None or usuario_id == sessao.usuario_id:
                raise RecusaNaOrganizacao(INTEGRANTE_NAO_ENCONTRADO, 404)
            if alvo["papel"] != "membro":
                raise RecusaNaOrganizacao(
                    "Só um membro recebe a posse. O contador só sugere; convide a pessoa como membro.", 422
                )
            c.execute(
                "UPDATE membros SET papel = 'dono' WHERE organizacao_id = ? AND usuario_id = ?",
                (sessao.organizacao_id, usuario_id),
            )
            c.execute(
                "UPDATE membros SET papel = 'membro' WHERE organizacao_id = ? AND usuario_id = ?",
                (sessao.organizacao_id, sessao.usuario_id),
            )

    def remover_contadores(self, organizacao_id: str) -> int:
        """A organização ficou sem empresa: o contador perde o acesso (decisão da exclusão, item 6), e as sessões
        dele nela acabam. Os convites de contador pendentes também saem."""
        with self.banco.transacao(escrita=True) as c:
            contadores = [
                r["usuario_id"]
                for r in c.execute(
                    "SELECT usuario_id FROM membros WHERE organizacao_id = ? AND papel = 'contador'", (organizacao_id,)
                )
            ]
            for usuario_id in contadores:
                c.execute(
                    "DELETE FROM membros WHERE organizacao_id = ? AND usuario_id = ?", (organizacao_id, usuario_id)
                )
                c.execute(
                    "DELETE FROM sessoes WHERE organizacao_id = ? AND usuario_id = ?", (organizacao_id, usuario_id)
                )
            c.execute("DELETE FROM convites WHERE organizacao_id = ? AND papel = 'contador'", (organizacao_id,))
        return len(contadores)
