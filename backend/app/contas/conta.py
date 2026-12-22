"""A conta da pessoa (dados, aceites e empresas da organização), parte do serviço de contas (#185)."""

from __future__ import annotations

from datetime import datetime

from app.contas.comum import BaseDasContas, Conta, SessaoAtiva, _d, _t


class ParteDaConta(BaseDasContas):
    """O que a tela da conta mostra, os aceites (termos e IA) e as empresas que a organização alcança."""

    def conta(self, sessao: SessaoAtiva) -> Conta:
        with self.banco.transacao() as c:
            usuario = c.execute(
                "SELECT criado_em, termos_versao, termos_aceitos_em, ia_aviso_versao, ia_aceita_em, "
                "alerta_email_versao, alerta_email_aceito_em FROM usuarios WHERE id = ?",
                (sessao.usuario_id,),
            ).fetchone()
            org = c.execute("SELECT nome FROM organizacoes WHERE id = ?", (sessao.organizacao_id,)).fetchone()
            empresas = [
                r["cnpj"]
                for r in c.execute(
                    "SELECT cnpj FROM acessos_empresa WHERE organizacao_id = ? ORDER BY cnpj", (sessao.organizacao_id,)
                )
            ]
            restantes = c.execute(
                "SELECT count(*) AS n FROM codigos_recuperacao WHERE usuario_id = ?", (sessao.usuario_id,)
            ).fetchone()["n"]
            eventos = [
                (r["tipo"], _d(r["em"]))
                for r in c.execute(
                    "SELECT tipo, em FROM eventos_seguranca WHERE usuario_id = ? ORDER BY em DESC LIMIT 20",
                    (sessao.usuario_id,),
                )
            ]
        return Conta(
            sessao.email,
            _d(usuario["criado_em"]),
            sessao.organizacao_id,
            org["nome"],
            sessao.papel,
            empresas,
            restantes,
            eventos,
            (usuario["termos_versao"], _d(usuario["termos_aceitos_em"])) if usuario["termos_versao"] else None,
            self.organizacoes_da_pessoa(sessao.usuario_id),
            (usuario["ia_aviso_versao"], _d(usuario["ia_aceita_em"])) if usuario["ia_aviso_versao"] else None,
            (usuario["alerta_email_versao"], _d(usuario["alerta_email_aceito_em"]))
            if usuario["alerta_email_versao"]
            else None,
        )

    def aceitar_termos(self, usuario_id: str, versao: str, agora: datetime) -> None:
        """A versão nova dos termos (o contrato já conferiu que é a atual), com a data do aceite."""
        with self.banco.transacao(escrita=True) as c:
            c.execute(
                "UPDATE usuarios SET termos_versao = ?, termos_aceitos_em = ? WHERE id = ?",
                (versao, _t(agora), usuario_id),
            )

    def aceitar_ia(self, usuario_id: str, versao: str, agora: datetime) -> None:
        """O consentimento para o chat com a IA real (LGPD, art. 33, VIII): a versão do aviso e quando."""
        with self.banco.transacao(escrita=True) as c:
            c.execute(
                "UPDATE usuarios SET ia_aviso_versao = ?, ia_aceita_em = ? WHERE id = ?",
                (versao, _t(agora), usuario_id),
            )

    def retirar_ia(self, usuario_id: str) -> None:
        """A revogação do consentimento (LGPD, art. 8º, § 5º): o chat volta ao roteiro na hora."""
        with self.banco.transacao(escrita=True) as c:
            c.execute("UPDATE usuarios SET ia_aviso_versao = NULL, ia_aceita_em = NULL WHERE id = ?", (usuario_id,))

    def aceite_ia(self, usuario_id: str) -> str | None:
        """A versão do aviso do chat com IA aceita pela pessoa, ou None."""
        with self.banco.transacao() as c:
            linha = c.execute("SELECT ia_aviso_versao FROM usuarios WHERE id = ?", (usuario_id,)).fetchone()
        return None if linha is None else linha["ia_aviso_versao"]

    def empresas(self, organizacao_id: str) -> frozenset[str]:
        with self.banco.transacao() as c:
            return frozenset(
                r["cnpj"]
                for r in c.execute("SELECT cnpj FROM acessos_empresa WHERE organizacao_id = ?", (organizacao_id,))
            )

    def vincular_empresa(self, organizacao_id: str, cnpj: str, agora: datetime) -> None:
        """A organização passa a alcançar o CNPJ (C3-B, ADR 0017). O mesmo CNPJ pode estar em outra organização:
        não há como provar quem é o dono, e um CNPJ único deixaria alguém bloquear a empresa de outra pessoa
        cadastrando-a antes; os dados de cada organização ficam separados (plano v2.1, decisão 5 da C3)."""
        with self.banco.transacao(escrita=True) as c:
            c.execute(
                # Um acesso que sobrou (a empresa saiu do banco da organização numa falha) não trava o recadastro.
                "INSERT INTO acessos_empresa (organizacao_id, cnpj, desde) VALUES (?, ?, ?)"
                " ON CONFLICT (organizacao_id, cnpj) DO NOTHING",
                (organizacao_id, cnpj, _t(agora)),
            )

    def desvincular_empresa(self, organizacao_id: str, cnpj: str) -> None:
        with self.banco.transacao(escrita=True) as c:
            c.execute("DELETE FROM acessos_empresa WHERE organizacao_id = ? AND cnpj = ?", (organizacao_id, cnpj))

    def email_de(self, usuario_id: str) -> str | None:
        """O e-mail de uma pessoa pelo id (o autor de uma sugestão do contador), ou None se a conta não existe mais."""
        with self.banco.transacao() as c:
            linha = c.execute("SELECT email FROM usuarios WHERE id = ?", (usuario_id,)).fetchone()
        return None if linha is None else str(linha["email"])

    def organizacoes(self) -> frozenset[str]:
        """Os ids das organizações que existem (a limpeza dos bancos órfãos, na subida)."""
        with self.banco.transacao() as c:
            return frozenset(r["id"] for r in c.execute("SELECT id FROM organizacoes"))
