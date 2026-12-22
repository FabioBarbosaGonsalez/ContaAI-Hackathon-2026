"""Contas (C1, ADR 0015): cadastro, segundo fator, entrada, sessão, tentativas e exclusão, sobre o contas.db.

Tokens (sessão e passe): 256 bits de `secrets.token_urlsafe`, e só o SHA-256 vai ao banco (OWASP, Session
Management). Quem lê o banco não consegue se passar por ninguém.

Tempos (OWASP, Session Management, e NIST SP 800-63B-4):
- sessão: 30 min sem uso e 8 h no total; token novo a cada entrada, contra sessão fixada;
- passe (entre a senha e o código, e entre o cadastro e a confirmação): 5 min;
- cadastro pendente: 30 min; depois, o e-mail fica livre de novo.

Tentativas (NIST 3.2.2): falhas seguidas por conta, somando senha, código e código de recuperação. Da 5ª em
diante, espera crescente (30 s, dobrando, até 1 h); na 100ª, a conta é bloqueada e só um administrador
desbloqueia (`python -m app.contas desbloquear <e-mail>`). Entrar com sucesso zera as falhas. Um e-mail sem conta
tem o mesmo contador, só em memória, para que a resposta não diga se a conta existe.

Origens conhecidas (#180): quem sabe o e-mail não faz a dona esperar onde ela já entrou. Uma origem (o IP, no IPv6 o
bloco /64) fica conhecida depois de uma entrada completa (senha e código); de lá, a espera é a do par conta e origem,
com a mesma curva. De qualquer outra origem, a espera continua a da conta inteira, como antes: a força bruta
distribuída não ganha nada. O bloqueio em 100 é sempre da conta. As origens ficam só em memória, resumidas com chave
aleatória, e se perdem ao reiniciar (aí vale a espera da conta). Supõem um processo só da API, como o deploy roda.

Divisão (#185): este módulo guarda as tentativas, a limpeza e a administração, e junta as partes numa classe só,
Contas. As partes: entrada.py (cadastro e senha), segundo_fator.py (TOTP e códigos de recuperação), sessao.py,
conta.py, exclusao.py (exclusão e dados da pessoa), organizacao.py (convites, integrantes e posse) e avisos.py (o
alerta por e-mail). Limites,
erros e tipos ficam em comum.py e continuam importáveis daqui.
"""

from __future__ import annotations

import hashlib
import secrets
import sqlite3
from collections import OrderedDict
from dataclasses import dataclass
from datetime import datetime, timedelta
from pathlib import Path

from pydantic import SecretStr

from app.contas import comum
from app.contas.avisos import ParteDosAvisos
from app.contas.cifra import Cifra
from app.contas.comum import (
    ATUALIZAR_USO,
    CODIGOS_RECUPERACAO,
    CONVITE,
    CONVITE_NAO_ACHADO,
    ESPERA_INICIAL_S,
    ESPERA_MAXIMA_S,
    FALHAS_PARA_BLOQUEAR,
    FALHAS_PARA_ESPERAR,
    INTEGRANTE_NAO_ENCONTRADO,
    MAX_CONTAS_COM_ORIGEM,
    MAX_DESCONHECIDOS,
    MAX_INTEGRANTES,
    MAX_ORIGENS_POR_CONTA,
    MENSAGEM_BLOQUEADA,
    MENSAGEM_ENTRADA,
    PAPEIS_CONVIDAVEIS,
    PAPEIS_QUE_SEGURAM,
    PASSE,
    PENDENTE,
    SESSAO_OCIOSA,
    SESSAO_TOTAL,
    AguardeParaTentar,
    Cadastro,
    CadastroRecusado,
    Conta,
    ContaBloqueada,
    ConviteAberto,
    ConviteNovo,
    ConvitePendente,
    DadosDaPessoa,
    Entrada,
    EntradaRecusada,
    Exclusao,
    Integrante,
    NovaSessao,
    OrganizacaoDaConta,
    OrganizacaoDaPessoa,
    PosseNaoTransferida,
    RecusaNaOrganizacao,
    SessaoAtiva,
    _d,
    _resumo,
    _t,
    normalizar_codigo_recuperacao,
    normalizar_email,
)
from app.contas.comum import _novo_codigo_recuperacao as _novo_codigo_recuperacao
from app.contas.conta import ParteDaConta
from app.contas.entrada import ParteDaEntrada
from app.contas.exclusao import ParteDaExclusao
from app.contas.organizacao import ParteDaOrganizacao
from app.contas.segundo_fator import ParteDoSegundoFator
from app.contas.sessao import ParteDaSessao
from app.persistencia.banco import Banco

# Quem importa de app.contas.servico continua importando daqui: os limites, os erros e os tipos moram em comum.py.
__all__ = [
    "ATUALIZAR_USO",
    "CODIGOS_RECUPERACAO",
    "CONVITE",
    "CONVITE_NAO_ACHADO",
    "ESPERA_INICIAL_S",
    "ESPERA_MAXIMA_S",
    "FALHAS_PARA_BLOQUEAR",
    "FALHAS_PARA_ESPERAR",
    "INTEGRANTE_NAO_ENCONTRADO",
    "MAX_CONTAS_COM_ORIGEM",
    "MAX_DESCONHECIDOS",
    "MAX_INTEGRANTES",
    "MAX_ORIGENS_POR_CONTA",
    "MENSAGEM_BLOQUEADA",
    "MENSAGEM_ENTRADA",
    "PAPEIS_CONVIDAVEIS",
    "PAPEIS_QUE_SEGURAM",
    "PASSE",
    "PASTA_MIGRACOES",
    "PENDENTE",
    "SESSAO_OCIOSA",
    "SESSAO_TOTAL",
    "AguardeParaTentar",
    "Cadastro",
    "CadastroRecusado",
    "Conta",
    "ContaBloqueada",
    "Contas",
    "ConviteAberto",
    "ConviteNovo",
    "ConvitePendente",
    "DadosDaPessoa",
    "Entrada",
    "EntradaRecusada",
    "Exclusao",
    "Integrante",
    "NovaSessao",
    "OrganizacaoDaConta",
    "OrganizacaoDaPessoa",
    "PosseNaoTransferida",
    "RecusaNaOrganizacao",
    "SessaoAtiva",
    "normalizar_codigo_recuperacao",
    "normalizar_email",
]

PASTA_MIGRACOES = Path(__file__).with_name("migracoes")

# -- tentativas -------------------------------------------------------------------------------------------

# As constantes das tentativas moram em comum.py, mas as funções abaixo as leem do namespace deste módulo: trocar
# app.contas.servico.FALHAS_PARA_BLOQUEAR (um teste faz isso) continua mudando o bloqueio. A exceção é o Retry-After da
# ContaBloqueada (comum.py), que lê ESPERA_MAXIMA_S de lá.


def _espera(falhas: int) -> int:
    """Segundos de espera depois de `falhas` falhas seguidas (0 antes da 5ª)."""
    if falhas < FALHAS_PARA_ESPERAR:
        return 0
    return min(ESPERA_INICIAL_S * 2 ** (falhas - FALHAS_PARA_ESPERAR), ESPERA_MAXIMA_S)


@dataclass
class _Falhas:
    falhas: int = 0
    espera_ate: datetime | None = None

    @property
    def bloqueada(self) -> bool:
        return self.falhas >= FALHAS_PARA_BLOQUEAR


class _FalhasDesconhecidas:
    """O contador dos e-mails sem conta, em memória e com teto (os mais antigos saem)."""

    def __init__(self, maximo: int = MAX_DESCONHECIDOS) -> None:
        self.maximo = maximo
        self._vistos: OrderedDict[str, _Falhas] = OrderedDict()

    def de(self, email: str) -> _Falhas:
        chave = _resumo(email)
        achado = self._vistos.get(chave)
        if achado is None:
            achado = _Falhas()
            self._vistos[chave] = achado
            while len(self._vistos) > self.maximo:
                self._vistos.popitem(last=False)
        self._vistos.move_to_end(chave)
        return achado


class _OrigensConhecidas:
    """De onde cada conta já entrou (senha e código certos), com as falhas de cada origem (#180). Só em memória: a
    origem vai resumida com uma chave aleatória deste processo, e nada vai ao disco. Poucas origens por conta (sai a
    que entrou há mais tempo) e um teto de contas (sai a conta que entrou há mais tempo). Só uma entrada completa
    acrescenta, então quem só erra senhas não consegue empurrar a origem da dona para fora."""

    def __init__(self, por_conta: int = MAX_ORIGENS_POR_CONTA, contas: int = MAX_CONTAS_COM_ORIGEM) -> None:
        self.por_conta = por_conta
        self.contas = contas
        self._chave = secrets.token_bytes(32)
        self._vistas: OrderedDict[str, OrderedDict[str, _Falhas]] = OrderedDict()

    def _resumo(self, origem: str) -> str:
        return hashlib.blake2b(origem.encode(), key=self._chave, digest_size=16).hexdigest()

    def de(self, usuario_id: str, origem: str | None) -> _Falhas | None:
        """As falhas do par conta e origem, ou None se a origem não é conhecida para a conta."""
        if origem is None:
            return None
        origens = self._vistas.get(usuario_id)
        return None if origens is None else origens.get(self._resumo(origem))

    def entrou(self, usuario_id: str, origem: str | None, agora: datetime) -> None:
        """Entrada completa: a origem fica conhecida, e as falhas das origens da conta zeram, menos as de uma origem
        com a espera correndo. Essa é a de quem divide a rede com a dona (o mesmo IP atrás de um NAT) e erra de lá
        enquanto ela entra de outro lugar; zerar daria a ele 4 tentativas livres a cada entrada dela."""
        antigas = self._vistas.pop(usuario_id, OrderedDict())
        origens = OrderedDict(
            (chave, f if f.espera_ate is not None and f.espera_ate > agora else _Falhas())
            for chave, f in antigas.items()
        )
        if origem is not None:
            chave = self._resumo(origem)
            origens.pop(chave, None)
            origens[chave] = _Falhas()
            while len(origens) > self.por_conta:
                origens.popitem(last=False)
        if origens:
            self._vistas[usuario_id] = origens
            while len(self._vistas) > self.contas:
                self._vistas.popitem(last=False)

    def esquecer(self, usuario_id: str) -> None:
        self._vistas.pop(usuario_id, None)

    def tem(self, usuario_id: str) -> bool:
        """Se a conta tem alguma origem conhecida (para os testes conferirem o teto e o esquecimento)."""
        return usuario_id in self._vistas


def _barrar_espera(falhas: _Falhas, agora: datetime) -> None:
    if falhas.espera_ate is not None and falhas.espera_ate > agora:
        raise AguardeParaTentar(max(1, int((falhas.espera_ate - agora).total_seconds()) + 1))


def _barrar(falhas: _Falhas, agora: datetime, propria: _Falhas | None = None) -> None:
    """O bloqueio (100 falhas) é sempre o da conta. A espera é a do par conta e origem quando a origem é conhecida
    (`propria`, #180), e a da conta nos outros casos."""
    if falhas.bloqueada:
        raise ContaBloqueada
    _barrar_espera(propria if propria is not None else falhas, agora)


def _somar_falha(falhas: _Falhas, agora: datetime) -> None:
    falhas.falhas += 1
    espera = _espera(falhas.falhas)
    falhas.espera_ate = agora + timedelta(seconds=espera) if espera else None


@dataclass(frozen=True)
class _Reserva:
    """A falha somada antes de conferir a senha: a espera de antes e a que a reserva gravou (Contas._reservar_falha),
    na conta e, se a origem é conhecida, no par conta e origem (`propria`)."""

    espera_antes: datetime | None
    espera_reservada: datetime | None
    propria: _Falhas | None = None
    propria_antes: datetime | None = None
    propria_reservada: datetime | None = None


# -- serviço ----------------------------------------------------------------------------------------------


class Contas(
    ParteDaEntrada,
    ParteDoSegundoFator,
    ParteDaSessao,
    ParteDaConta,
    ParteDaExclusao,
    ParteDaOrganizacao,
    ParteDosAvisos,
):
    """O serviço de contas inteiro: as partes (entrada, segundo fator, sessão, conta, exclusão, organização e avisos)
    e, aqui, as tentativas, a limpeza e a administração."""

    def __init__(self, caminho: Path, chave_totp: SecretStr | None = None) -> None:
        self.banco = Banco(caminho, PASTA_MIGRACOES)
        self.banco.migrar()
        self._cifra = Cifra(chave_totp)
        self._preparar_segredos()
        self._desconhecidos = _FalhasDesconhecidas()
        self._origens = _OrigensConhecidas()

    # -- tentativas -------------------------------------------------------------------------------------

    def _falhas(self, c: sqlite3.Connection, usuario_id: str) -> _Falhas:
        linha = c.execute(
            "SELECT falhas_seguidas, espera_ate FROM tentativas WHERE usuario_id = ?", (usuario_id,)
        ).fetchone()
        if linha is None:
            return _Falhas()
        return _Falhas(linha["falhas_seguidas"], _d(linha["espera_ate"]) if linha["espera_ate"] else None)

    def _gravar_falhas(self, c: sqlite3.Connection, usuario_id: str, falhas: _Falhas) -> None:
        c.execute(
            "INSERT INTO tentativas (usuario_id, falhas_seguidas, espera_ate, bloqueada) VALUES (?, ?, ?, ?) "
            "ON CONFLICT (usuario_id) DO UPDATE SET falhas_seguidas = excluded.falhas_seguidas, "
            "espera_ate = excluded.espera_ate, bloqueada = excluded.bloqueada",
            (
                usuario_id,
                falhas.falhas,
                _t(falhas.espera_ate) if falhas.espera_ate else None,
                1 if falhas.bloqueada else 0,
            ),
        )

    def _barrar_conta(self, c: sqlite3.Connection, usuario_id: str, origem: str | None, agora: datetime) -> None:
        _barrar(self._falhas(c, usuario_id), agora, self._origens.de(usuario_id, origem))

    def _falhou(self, c: sqlite3.Connection, usuario_id: str, origem: str | None, agora: datetime) -> None:
        """Soma a falha do código na mesma transação de escrita que conferiu a espera e o código: numa transação à
        parte, uma rajada paralela passaria pela checagem antes de a primeira falha ser somada (a mesma corrida que o
        #147 fechou na senha). Conta na conta e, se a origem é conhecida, no par conta e origem."""
        falhas = self._falhas(c, usuario_id)
        _somar_falha(falhas, agora)
        self._gravar_falhas(c, usuario_id, falhas)
        propria = self._origens.de(usuario_id, origem)
        if propria is not None:
            _somar_falha(propria, agora)

    def _falha_sem_conta(self, email: str, agora: datetime) -> None:
        """Um e-mail sem conta: o contador em memória, com a mesma espera e o mesmo bloqueio de uma conta, para que a
        resposta não diga se a conta existe."""
        desconhecido = self._desconhecidos.de(email)
        _barrar(desconhecido, agora)
        _somar_falha(desconhecido, agora)

    def _entrou(self, c: sqlite3.Connection, usuario_id: str, origem: str | None, agora: datetime) -> None:
        """Entrada completa: zera as falhas das origens da conta (menos as de uma origem com a espera correndo), e a
        origem fica conhecida (#180). As da conta zeram também, menos quando a espera dela está correndo: isso só
        acontece quando a pessoa entra de uma origem conhecida enquanto alguém erra de fora, e zerar daria a quem erra
        4 tentativas livres a cada entrada dela. Antes do #180, durante a espera, nem a dona entrava."""
        espera = self._falhas(c, usuario_id).espera_ate
        if espera is None or espera <= agora:
            c.execute("DELETE FROM tentativas WHERE usuario_id = ?", (usuario_id,))
        self._origens.entrou(usuario_id, origem, agora)

    def _reservar_falha(self, c: sqlite3.Connection, usuario_id: str, origem: str | None, agora: datetime) -> _Reserva:
        """Confere a espera e já soma a falha, na transação de escrita de quem chama, antes de conferir a senha (#147).

        O hash da senha é lento de propósito; conferir a espera, calcular o hash e só então somar deixava uma rajada
        paralela ler o mesmo contador em todos os pedidos e furar a espera. A transação não fica aberta durante o hash
        (ela seguraria a escrita no contas.db para todo mundo): a falha é reservada aqui e devolvida
        (_devolver_falha) quando a senha está certa. O par conta e origem (em memória) segue a mesma regra: a transação
        de escrita também põe uma reserva atrás da outra."""
        falhas = self._falhas(c, usuario_id)
        propria = self._origens.de(usuario_id, origem)
        _barrar(falhas, agora, propria)
        antes = falhas.espera_ate
        _somar_falha(falhas, agora)
        self._gravar_falhas(c, usuario_id, falhas)
        if propria is None:
            return _Reserva(antes, falhas.espera_ate)
        propria_antes = propria.espera_ate
        _somar_falha(propria, agora)
        return _Reserva(antes, falhas.espera_ate, propria, propria_antes, propria.espera_ate)

    def _devolver_falha(self, c: sqlite3.Connection, usuario_id: str, reserva: _Reserva) -> None:
        """A senha estava certa: tira a falha reservada. A espera volta à de antes só se nenhuma outra falha a trocou
        no meio tempo (uma falha de verdade, num pedido paralelo, mantém a espera dela)."""
        falhas = self._falhas(c, usuario_id)
        falhas.falhas = max(0, falhas.falhas - 1)
        if falhas.espera_ate == reserva.espera_reservada:
            falhas.espera_ate = reserva.espera_antes
        self._gravar_falhas(c, usuario_id, falhas)
        propria = reserva.propria
        if propria is not None:
            propria.falhas = max(0, propria.falhas - 1)
            if propria.espera_ate == reserva.propria_reservada:
                propria.espera_ate = reserva.propria_antes

    # -- limpeza ----------------------------------------------------------------------------------------

    def _limpar(self, c: sqlite3.Connection, agora: datetime) -> None:
        t = _t(agora)
        c.execute("DELETE FROM passes WHERE expira_em <= ?", (t,))
        c.execute("DELETE FROM sessoes WHERE expira_em <= ? OR ultimo_uso <= ?", (t, _t(agora - comum.SESSAO_OCIOSA)))
        vencidos = [
            r["id"]
            for r in c.execute("SELECT id FROM usuarios WHERE situacao = 'pendente' AND pendente_ate <= ?", (t,))
        ]
        for usuario_id in vencidos:
            self._apagar_usuario(c, usuario_id)

    def _apagar_usuario(self, c: sqlite3.Connection, usuario_id: str) -> list[str]:
        """Apaga a pessoa e as organizações que ficariam sem ninguém que as segure (dono ou membro): as dela sozinha
        e as em que só sobrariam contadores, que perdem o acesso junto (o contador não segura a empresa do cliente).
        Devolve os ids delas. As origens conhecidas dela saem da memória também (#180)."""
        sozinha = [
            r["organizacao_id"]
            for r in c.execute(
                "SELECT m.organizacao_id FROM membros m WHERE m.usuario_id = ? AND NOT EXISTS ("
                "SELECT 1 FROM membros o WHERE o.organizacao_id = m.organizacao_id AND o.usuario_id <> m.usuario_id "
                "AND o.papel IN ('dono', 'membro'))",
                (usuario_id,),
            )
        ]
        c.execute("DELETE FROM usuarios WHERE id = ?", (usuario_id,))
        c.executemany("DELETE FROM organizacoes WHERE id = ?", [(o,) for o in sozinha])
        self._origens.esquecer(usuario_id)
        return sozinha

    # -- administração ----------------------------------------------------------------------------------

    def desbloquear(self, email: str) -> bool:
        with self.banco.transacao(escrita=True) as c:
            linha = c.execute("SELECT id FROM usuarios WHERE email = ?", (normalizar_email(email),)).fetchone()
            if linha is None:
                return False
            c.execute("DELETE FROM tentativas WHERE usuario_id = ?", (linha["id"],))
        return True
