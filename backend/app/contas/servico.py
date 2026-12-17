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
"""

from __future__ import annotations

import base64
import hashlib
import secrets
import sqlite3
from collections import OrderedDict
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from pathlib import Path

from pydantic import SecretStr

from app.contas import senha as regras
from app.contas import totp
from app.contas.cifra import Cifra, cifrado
from app.persistencia.banco import Banco

PASTA_MIGRACOES = Path(__file__).with_name("migracoes")

SESSAO_OCIOSA = timedelta(minutes=30)
SESSAO_TOTAL = timedelta(hours=8)
PASSE = timedelta(minutes=5)
PENDENTE = timedelta(minutes=30)
# Gravar o último uso no máximo uma vez por minuto: cada GET não vira uma escrita.
ATUALIZAR_USO = timedelta(minutes=1)

FALHAS_PARA_ESPERAR = 5
FALHAS_PARA_BLOQUEAR = 100
ESPERA_INICIAL_S = 30
ESPERA_MAXIMA_S = 3600
CODIGOS_RECUPERACAO = 10
MAX_DESCONHECIDOS = 10_000
# Origens conhecidas (#180): números nossos, sem norma por trás. Poucas por conta (casa, trabalho, celular) e um teto de
# contas, como o dos e-mails sem conta, para a memória não crescer sem fim.
MAX_ORIGENS_POR_CONTA = 5
MAX_CONTAS_COM_ORIGEM = 10_000

# Convites (3c-B, decisão D2): uso único, 7 dias, presos ao e-mail convidado. O teto de pessoas conta os convites
# pendentes; é um número nosso, sem norma por trás, e segura uma organização que gere links sem parar.
CONVITE = timedelta(days=7)
MAX_INTEGRANTES = 20
PAPEIS_CONVIDAVEIS = ("membro", "contador")
# Quem segura uma organização: com a saída da última pessoa destes papéis, a organização sai junto. O contador não
# segura (decisão 3: ele só sugere, e a empresa é do cliente).
PAPEIS_QUE_SEGURAM = ("dono", "membro")
INTEGRANTE_NAO_ENCONTRADO = "Integrante não encontrado."
CONVITE_NAO_ACHADO = "Convite não encontrado, já usado ou vencido. Peça um link novo a quem convidou."

MENSAGEM_ENTRADA = "E-mail, senha ou código incorretos."
MENSAGEM_BLOQUEADA = (
    "Conta bloqueada depois de muitas tentativas erradas. Peça o desbloqueio ao administrador do ContaAI."
)


# -- erros ------------------------------------------------------------------------------------------------


class EntradaRecusada(Exception):
    """401. A mensagem não diz o que estava errado (e-mail, senha, código ou passe)."""

    def __init__(self, mensagem: str = MENSAGEM_ENTRADA) -> None:
        super().__init__(mensagem)
        self.mensagem = mensagem


class AguardeParaTentar(Exception):
    """429 com Retry-After: espera crescente depois de falhas seguidas, ou conta bloqueada."""

    def __init__(self, espera_s: int, mensagem: str | None = None) -> None:
        super().__init__(mensagem or "Muitas tentativas erradas. Espere um pouco e tente de novo.")
        self.espera_s = espera_s
        self.mensagem = str(self)


class ContaBloqueada(AguardeParaTentar):
    """429 da conta bloqueada (100 falhas): só um administrador desbloqueia, e esperar não adianta. Sai com o tipo
    /problemas/conta-bloqueada, para a tela não mostrar uma contagem. O Retry-After (1 h) fica, para um cliente
    automático não insistir. Um e-mail sem conta também chega a este bloqueio (contador em memória), então a
    resposta não revela se o e-mail tem conta."""

    def __init__(self) -> None:
        super().__init__(ESPERA_MAXIMA_S, MENSAGEM_BLOQUEADA)


class CadastroRecusado(Exception):
    """409 (e-mail já usado) ou 422 (senha recusada)."""

    def __init__(self, mensagem: str, status: int) -> None:
        super().__init__(mensagem)
        self.mensagem = mensagem
        self.status = status


class PosseNaoTransferida(Exception):
    """409: a única dona de uma organização com outros membros precisa passar a posse antes de sair."""


class RecusaNaOrganizacao(Exception):
    """Convites, integrantes, posse e troca de organização (3c-B, ADR 0019). `status`: 404 (convite, integrante ou
    organização fora do alcance, sem dizer se existe), 409 (conflito com o estado) ou 422 (regra do papel)."""

    def __init__(self, mensagem: str, status: int) -> None:
        super().__init__(mensagem)
        self.mensagem = mensagem
        self.status = status


# -- tipos ------------------------------------------------------------------------------------------------


@dataclass(frozen=True)
class Cadastro:
    passe: str
    segredo: str
    endereco: str
    expira_em: datetime


@dataclass(frozen=True)
class Entrada:
    """O resultado da primeira etapa. `ativacao` vem só para a conta pendente: o segredo novo do segundo fator,
    porque a pessoa ainda não confirmou o primeiro código (plano v2.1, C2b, decisão 1)."""

    passe: str
    expira_em: datetime
    ativacao: Cadastro | None = None


@dataclass(frozen=True)
class NovaSessao:
    token: str
    expira_em: datetime


@dataclass(frozen=True)
class SessaoAtiva:
    usuario_id: str
    organizacao_id: str
    email: str
    papel: str
    expira_em: datetime


@dataclass(frozen=True)
class Conta:
    email: str
    criada_em: datetime
    organizacao_id: str
    organizacao_nome: str
    papel: str
    empresas: list[str]
    codigos_restantes: int
    eventos: list[tuple[str, datetime]]
    # A versão dos termos de uso aceita no cadastro e quando; None para conta de antes da migração 0002.
    termos: tuple[str, datetime] | None
    # Todas as organizações da pessoa, para o seletor (3c-B, decisão D5), a mais antiga primeiro.
    organizacoes: list[OrganizacaoDaConta]
    # O aceite do aviso do chat com IA (3c-B, decisão 1): a versão e quando; None sem aceite (ou retirado).
    aceite_ia: tuple[str, datetime] | None


@dataclass(frozen=True)
class Exclusao:
    """As organizações que saíram junto com a pessoa (as que só tinham ela): os bancos delas também saem."""

    organizacoes_apagadas: list[str]


@dataclass(frozen=True)
class ConviteNovo:
    """O token sai uma vez só, aqui; o banco guarda o SHA-256."""

    id: str
    token: str
    email: str
    papel: str
    expira_em: datetime


@dataclass(frozen=True)
class ConvitePendente:
    id: str
    email: str
    papel: str
    criado_em: datetime
    expira_em: datetime


@dataclass(frozen=True)
class ConviteAberto:
    """O que a pessoa convidada vê antes de aceitar: só depois de entrar com o e-mail do convite."""

    organizacao_nome: str
    papel: str
    expira_em: datetime


@dataclass(frozen=True)
class Integrante:
    id: str  # o id da pessoa (sorteado, 128 bits): só o dono da organização o vê
    email: str
    papel: str
    desde: datetime


@dataclass(frozen=True)
class OrganizacaoDaConta:
    """Uma das organizações da pessoa, para o seletor (3c-B, decisão D5)."""

    id: str
    nome: str
    papel: str
    empresas: list[str]


@dataclass(frozen=True)
class OrganizacaoDaPessoa:
    id: str
    nome: str
    criada_em: datetime
    papel: str
    desde: datetime
    acessos: list[tuple[str, datetime]]  # (CNPJ, desde)


@dataclass(frozen=True)
class DadosDaPessoa:
    """O que o contas.db guarda da pessoa, para o arquivo dos dados (LGPD, art. 19). Sem a senha, o segredo do TOTP
    e os hashes (de senha, token e código)."""

    email: str
    criada_em: datetime
    situacao: str
    termos: tuple[str, datetime] | None
    aceite_ia: tuple[str, datetime] | None
    segundo_fator_confirmado_em: datetime | None
    codigos_restantes: int
    tentativas: tuple[int, datetime | None, bool] | None  # (falhas seguidas, espera até, bloqueada)
    eventos: list[tuple[str, datetime]]
    sessoes: list[tuple[datetime, datetime, datetime, bool]]  # (criada, último uso, expira, é a atual)
    organizacoes: list[OrganizacaoDaPessoa]


# -- apoio ------------------------------------------------------------------------------------------------


def _t(quando: datetime) -> str:
    """Sempre o mesmo formato (UTC, microssegundos), para comparar datas como texto, igual no PostgreSQL."""
    return quando.astimezone(UTC).isoformat(timespec="microseconds")


def _d(texto: str) -> datetime:
    return datetime.fromisoformat(texto)


def _resumo(token: str) -> str:
    """O SHA-256 do texto. Em UTF-8, e não em ASCII: um cookie (ou passe) com um caractere fora do ASCII só não acha
    nada (sessão ausente), em vez de um UnicodeEncodeError (500). Para os tokens que o ContaAI gera, todos ASCII, o
    resumo é o mesmo de antes."""
    return hashlib.sha256(token.encode("utf-8", "surrogatepass")).hexdigest()


def _novo_id() -> str:
    return secrets.token_hex(16)


def _novo_token() -> str:
    return secrets.token_urlsafe(32)


def _novo_codigo_recuperacao() -> str:
    """65 bits: 13 caracteres de base32 (A a Z e 2 a 7, sem 0, 1, 8 e 9), em 3 grupos para ler e digitar. O NIST
    (4.2) pede pelo menos 64 bits."""
    corpo = base64.b32encode(secrets.token_bytes(9)).decode("ascii")[:13]  # 72 bits sorteados, 65 usados
    return f"{corpo[:4]}-{corpo[4:8]}-{corpo[8:]}"


def normalizar_codigo_recuperacao(codigo: str) -> str:
    limpo = "".join(c for c in codigo.upper() if c.isalnum())
    return f"{limpo[:4]}-{limpo[4:8]}-{limpo[8:]}"


def normalizar_email(email: str) -> str:
    return email.strip().lower()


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


class Contas:
    def __init__(self, caminho: Path, chave_totp: SecretStr | None = None) -> None:
        self.banco = Banco(caminho, PASTA_MIGRACOES)
        self.banco.migrar()
        self._cifra = Cifra(chave_totp)
        self._preparar_segredos()
        self._desconhecidos = _FalhasDesconhecidas()
        self._origens = _OrigensConhecidas()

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

    def _entrou(self, c: sqlite3.Connection, usuario_id: str, origem: str | None, agora: datetime) -> None:
        """Entrada completa: zera as falhas das origens da conta (menos as de uma origem com a espera correndo), e a
        origem fica conhecida (#180). As da conta zeram também, menos quando a espera dela está correndo: isso só acontece quando a pessoa entra de uma origem
        conhecida enquanto alguém erra de fora, e zerar daria a quem erra 4 tentativas livres a cada entrada dela.
        Antes do #180, durante a espera, nem a dona entrava."""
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
        c.execute("DELETE FROM sessoes WHERE expira_em <= ? OR ultimo_uso <= ?", (t, _t(agora - SESSAO_OCIOSA)))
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

    # -- cadastro e ativação ----------------------------------------------------------------------------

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
                desconhecido = self._desconhecidos.de(email)
                _barrar(desconhecido, agora)
                _somar_falha(desconhecido, agora)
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

    # -- sessão -----------------------------------------------------------------------------------------

    def _abrir_sessao(self, c: sqlite3.Connection, usuario_id: str, agora: datetime) -> NovaSessao:
        organizacao = c.execute(
            "SELECT organizacao_id FROM membros WHERE usuario_id = ? ORDER BY desde LIMIT 1", (usuario_id,)
        ).fetchone()
        token = _novo_token()
        expira = agora + SESSAO_TOTAL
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
        if expira <= agora or ultimo + SESSAO_OCIOSA <= agora:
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

    # -- conta ------------------------------------------------------------------------------------------

    def conta(self, sessao: SessaoAtiva) -> Conta:
        with self.banco.transacao() as c:
            usuario = c.execute(
                "SELECT criado_em, termos_versao, termos_aceitos_em, ia_aviso_versao, ia_aceita_em FROM usuarios WHERE id = ?",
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
                "SELECT email, criado_em, situacao, termos_versao, termos_aceitos_em, ia_aviso_versao, ia_aceita_em "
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

    def email_de(self, usuario_id: str) -> str | None:
        """O e-mail de uma pessoa pelo id (o autor de uma sugestão do contador), ou None se a conta não existe mais."""
        with self.banco.transacao() as c:
            linha = c.execute("SELECT email FROM usuarios WHERE id = ?", (usuario_id,)).fetchone()
        return None if linha is None else str(linha["email"])

    def organizacoes(self) -> frozenset[str]:
        """Os ids das organizações que existem (a limpeza dos bancos órfãos, na subida)."""
        with self.banco.transacao() as c:
            return frozenset(r["id"] for r in c.execute("SELECT id FROM organizacoes"))

    # -- organizações da pessoa, convites, integrantes e posse (3c-B, ADR 0019) -------------------------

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
                (atual["criada_em"], atual["expira_em"]) if atual else (_t(agora), _t(agora + SESSAO_TOTAL))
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

    # -- administração ----------------------------------------------------------------------------------

    def desbloquear(self, email: str) -> bool:
        with self.banco.transacao(escrita=True) as c:
            linha = c.execute("SELECT id FROM usuarios WHERE email = ?", (normalizar_email(email),)).fetchone()
            if linha is None:
                return False
            c.execute("DELETE FROM tentativas WHERE usuario_id = ?", (linha["id"],))
        return True
