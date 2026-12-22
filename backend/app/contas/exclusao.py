"""Exclusão da conta e os dados da pessoa (LGPD, arts. 18 e 19), parte do serviço de contas (#185)."""

from __future__ import annotations

from datetime import datetime

from app.contas import senha as regras
from app.contas.comum import (
    BaseDasContas,
    DadosDaPessoa,
    EntradaRecusada,
    Exclusao,
    OrganizacaoDaPessoa,
    PosseNaoTransferida,
    SessaoAtiva,
    _d,
    _resumo,
)


class ParteDaExclusao(BaseDasContas):
    """A senha de novo antes do que não tem volta, a exclusão da pessoa e o arquivo com os dados dela."""

    def conferir_senha(self, usuario_id: str, senha: str, agora: datetime, *, origem: str | None = None) -> None:
        """A senha de novo, antes de uma ação definitiva (excluir a conta ou a empresa) ou de baixar os dados. A
        senha errada conta como falha de entrada: a mesma espera e o mesmo bloqueio da entrada (NIST 3.2.2)."""
        with self.banco.transacao(escrita=True) as c:
            linha = c.execute("SELECT senha_hash FROM usuarios WHERE id = ?", (usuario_id,)).fetchone()
            if linha is None:  # a pessoa saiu no meio tempo: não há contador para somar (a FK recusaria a linha)
                raise EntradaRecusada("Senha incorreta.")
            reserva = self._reservar_falha(c, usuario_id, origem, agora)  # antes do hash, como na entrada (#147)
        if not regras.confere(linha["senha_hash"], senha):
            raise EntradaRecusada("Senha incorreta.")
        with self.banco.transacao(escrita=True) as c:
            self._devolver_falha(c, usuario_id, reserva)

    def excluir(self, sessao: SessaoAtiva, senha: str, agora: datetime, *, origem: str | None = None) -> Exclusao:
        """Apaga a pessoa (LGPD, art. 18 VI). As organizações em que ela é a única integrante vão junto, todas (e
        não só a da sessão); se é a única dona de uma organização com outros membros, precisa passar a posse
        antes."""
        self.conferir_senha(sessao.usuario_id, senha, agora, origem=origem)
        with self.banco.transacao(escrita=True) as c:
            # Presa: a única dona de uma organização com outro membro (que pode receber a posse). Com só contadores ao
            # lado, a organização sai junto (_apagar_usuario).
            presa = c.execute(
                "SELECT 1 FROM membros m WHERE m.usuario_id = ? AND m.papel = 'dono' "
                "AND EXISTS (SELECT 1 FROM membros o WHERE o.organizacao_id = m.organizacao_id "
                "AND o.papel = 'membro') "
                "AND (SELECT count(*) FROM membros d WHERE d.organizacao_id = m.organizacao_id "
                "AND d.papel = 'dono') = 1",
                (sessao.usuario_id,),
            ).fetchone()
            if presa:
                raise PosseNaoTransferida
            apagadas = self._apagar_usuario(c, sessao.usuario_id)
        self.banco.esvaziar_wal()  # o e-mail, o hash da senha e o segredo do TOTP saem também do WAL (S4)
        return Exclusao(apagadas)

    def dados_da_pessoa(self, usuario_id: str, token: str) -> DadosDaPessoa:
        """Tudo o que o contas.db guarda da pessoa, numa leitura só. `token`: o da sessão que pede, para marcá-la."""
        atual = _resumo(token)
        with self.banco.transacao() as c:
            u = c.execute(
                "SELECT email, criado_em, situacao, termos_versao, termos_aceitos_em, ia_aviso_versao, ia_aceita_em, "
                "alerta_email_versao, alerta_email_aceito_em "
                "FROM usuarios WHERE id = ?",
                (usuario_id,),
            ).fetchone()
            fator = c.execute("SELECT confirmado_em FROM segundo_fator WHERE usuario_id = ?", (usuario_id,)).fetchone()
            restantes = c.execute(
                "SELECT count(*) AS n FROM codigos_recuperacao WHERE usuario_id = ?", (usuario_id,)
            ).fetchone()["n"]
            t = c.execute(
                "SELECT falhas_seguidas, espera_ate, bloqueada FROM tentativas WHERE usuario_id = ?", (usuario_id,)
            ).fetchone()
            eventos = [
                (r["tipo"], _d(r["em"]))
                for r in c.execute(
                    "SELECT tipo, em FROM eventos_seguranca WHERE usuario_id = ? ORDER BY em DESC, id", (usuario_id,)
                )
            ]
            sessoes = [
                (_d(r["criada_em"]), _d(r["ultimo_uso"]), _d(r["expira_em"]), r["hash"] == atual)
                for r in c.execute(
                    "SELECT hash, criada_em, ultimo_uso, expira_em FROM sessoes WHERE usuario_id = ? "
                    "ORDER BY criada_em DESC",
                    (usuario_id,),
                )
            ]
            organizacoes = []
            for o in c.execute(
                "SELECT o.id, o.nome, o.criada_em, m.papel, m.desde FROM membros m "
                "JOIN organizacoes o ON o.id = m.organizacao_id WHERE m.usuario_id = ? ORDER BY m.desde, o.id",
                (usuario_id,),
            ).fetchall():
                acessos = [
                    (r["cnpj"], _d(r["desde"]))
                    for r in c.execute(
                        "SELECT cnpj, desde FROM acessos_empresa WHERE organizacao_id = ? ORDER BY cnpj", (o["id"],)
                    )
                ]
                organizacoes.append(
                    OrganizacaoDaPessoa(o["id"], o["nome"], _d(o["criada_em"]), o["papel"], _d(o["desde"]), acessos)
                )
        return DadosDaPessoa(
            email=u["email"],
            criada_em=_d(u["criado_em"]),
            situacao=u["situacao"],
            termos=(u["termos_versao"], _d(u["termos_aceitos_em"])) if u["termos_versao"] else None,
            aceite_ia=(u["ia_aviso_versao"], _d(u["ia_aceita_em"])) if u["ia_aviso_versao"] else None,
            alerta_email=(u["alerta_email_versao"], _d(u["alerta_email_aceito_em"]))
            if u["alerta_email_versao"]
            else None,
            segundo_fator_confirmado_em=_d(fator["confirmado_em"]) if fator and fator["confirmado_em"] else None,
            codigos_restantes=restantes,
            tentativas=(
                (t["falhas_seguidas"], _d(t["espera_ate"]) if t["espera_ate"] else None, bool(t["bloqueada"]))
                if t
                else None
            ),
            eventos=eventos,
            sessoes=sessoes,
            organizacoes=organizacoes,
        )
