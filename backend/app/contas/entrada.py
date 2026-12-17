"""Cadastro e primeira etapa da entrada (a senha), parte do serviço de contas (#185, app.contas.servico)."""

from __future__ import annotations

from datetime import datetime

from app.contas import senha as regras
from app.contas import totp
from app.contas.comum import (
    PASSE,
    PENDENTE,
    BaseDasContas,
    Cadastro,
    CadastroRecusado,
    Entrada,
    EntradaRecusada,
    _novo_id,
    _novo_token,
    _resumo,
    _t,
    normalizar_email,
)


class ParteDaEntrada(BaseDasContas):
    """O cadastro (pendente até o primeiro código) e a senha, que devolve o passe para o segundo fator."""

    # -- cadastro ---------------------------------------------------------------------------------------

    def cadastrar(self, email: str, senha: str, organizacao: str, termos_versao: str, agora: datetime) -> Cadastro:
        """Cria a pessoa (pendente) e a organização dela, com o segredo do TOTP e a versão dos termos de uso
        aceita (o contrato já conferiu que é a atual). A conta só vale depois de confirmar o primeiro código."""
        email = normalizar_email(email)
        try:
            normalizada = regras.conferir_nova(senha, email)
        except regras.SenhaRecusada as e:
            raise CadastroRecusado(str(e), 422) from None
        senha_hash = regras.gerar_hash(normalizada)
        segredo = totp.novo_segredo()
        passe = _novo_token()
        expira = agora + PASSE
        with self.banco.transacao(escrita=True) as c:
            self._limpar(c, agora)
            if c.execute("SELECT 1 FROM usuarios WHERE email = ?", (email,)).fetchone():
                # Sem confirmação de e-mail (decisão 2), o cadastro não consegue esconder que o e-mail já tem
                # conta: qualquer resposta falsa se denuncia na ativação (ADR 0015). A entrada esconde.
                raise CadastroRecusado("Este e-mail já tem uma conta. Entre com a senha e o código.", 409)
            usuario_id, organizacao_id = _novo_id(), _novo_id()
            c.execute(
                "INSERT INTO organizacoes (id, nome, criada_em) VALUES (?, ?, ?)",
                (organizacao_id, organizacao, _t(agora)),
            )
            c.execute(
                "INSERT INTO usuarios "
                "(id, email, senha_hash, situacao, pendente_ate, criado_em, termos_versao, termos_aceitos_em) "
                "VALUES (?, ?, ?, 'pendente', ?, ?, ?, ?)",
                (usuario_id, email, senha_hash, _t(agora + PENDENTE), _t(agora), termos_versao, _t(agora)),
            )
            c.execute(
                "INSERT INTO membros (organizacao_id, usuario_id, papel, desde) VALUES (?, ?, 'dono', ?)",
                (organizacao_id, usuario_id, _t(agora)),
            )
            c.execute(
                "INSERT INTO segundo_fator (usuario_id, segredo) VALUES (?, ?)",
                (usuario_id, self._cifra.cifrar(segredo, usuario_id)),
            )
            c.execute(
                "INSERT INTO passes (hash, usuario_id, tipo, expira_em) VALUES (?, ?, 'ativacao', ?)",
                (_resumo(passe), usuario_id, _t(expira)),
            )
        return Cadastro(passe, segredo, totp.endereco(segredo, email), expira)

    # -- entrada ----------------------------------------------------------------------------------------

    def entrar(self, email: str, senha: str, agora: datetime, *, origem: str | None = None) -> Entrada:
        """Primeira etapa: confere a senha e devolve o passe para a segunda (o código).

        Conta pendente com a senha certa (o passe da ativação venceu antes do primeiro código): sai um passe novo
        de ativação, com um segredo novo, e a pessoa volta ao passo do QR. Sem isso, o e-mail ficaria preso até o
        cadastro pendente vencer (o cadastro de novo dá 409). A senha é exigida, então ninguém de fora assume o
        cadastro, e a resposta só difere depois da senha certa: a entrada continua sem dizer se o e-mail existe.
        O segredo muda porque o antigo já foi entregue uma vez ("o segredo não aparece de novo").

        `origem`: de onde a pessoa chega. Se ela já entrou de lá, a espera é a do par conta e origem (#180)."""
        email = normalizar_email(email)
        with self.banco.transacao(escrita=True) as c:
            self._limpar(c, agora)
            linha = c.execute(
                "SELECT id, senha_hash, situacao FROM usuarios WHERE email = ? AND situacao IN ('ativa', 'pendente')",
                (email,),
            ).fetchone()
            # A falha é somada antes do hash e ainda com a escrita do contas.db presa (#147); o e-mail sem conta, em
            # memória, também: a transação de escrita põe uma entrada atrás da outra.
            if linha is None:
                self._falha_sem_conta(email, agora)
            else:
                reserva = self._reservar_falha(c, linha["id"], origem, agora)
        if linha is None:
            regras.confere(regras.hash_de_mentira(), senha)  # o mesmo trabalho de uma conta que existe
            raise EntradaRecusada
        if not regras.confere(linha["senha_hash"], senha):
            raise EntradaRecusada
        passe = _novo_token()
        expira = agora + PASSE
        pendente = linha["situacao"] == "pendente"
        with self.banco.transacao(escrita=True) as c:
            self._devolver_falha(c, linha["id"], reserva)
            if regras.precisa_refazer(linha["senha_hash"]):
                c.execute(
                    "UPDATE usuarios SET senha_hash = ? WHERE id = ?",
                    (regras.gerar_hash(regras.normalizar(senha)), linha["id"]),
                )
            if not pendente:
                c.execute(
                    "INSERT INTO passes (hash, usuario_id, tipo, expira_em) VALUES (?, ?, 'entrada', ?)",
                    (_resumo(passe), linha["id"], _t(expira)),
                )
                return Entrada(passe, expira)
            segredo = totp.novo_segredo()
            # Só o passe novo vale; o cadastro pendente dura mais 30 min a partir daqui (não some no meio do passe).
            pendente_ate = _t(agora + PENDENTE)
            c.execute("DELETE FROM passes WHERE usuario_id = ?", (linha["id"],))
            c.execute(
                "UPDATE segundo_fator SET segredo = ?, ultimo_passo = 0 WHERE usuario_id = ?",
                (self._cifra.cifrar(segredo, linha["id"]), linha["id"]),
            )
            c.execute("UPDATE usuarios SET pendente_ate = ? WHERE id = ?", (pendente_ate, linha["id"]))
            c.execute(
                "INSERT INTO passes (hash, usuario_id, tipo, expira_em) VALUES (?, ?, 'ativacao', ?)",
                (_resumo(passe), linha["id"], _t(expira)),
            )
        return Entrada(passe, expira, Cadastro(passe, segredo, totp.endereco(segredo, email), expira))
