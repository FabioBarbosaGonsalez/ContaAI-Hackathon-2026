"""As peças das contas que todas as partes do serviço usam (#185): limites e tempos, erros, tipos, apoio e a base
das partes. O serviço (app.contas.servico) junta as partes numa classe só, Contas, e reexporta estes nomes."""

from __future__ import annotations

import base64
import hashlib
import secrets
import sqlite3
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from app.contas.cifra import Cifra
    from app.contas.servico import _Reserva
    from app.persistencia.banco import Banco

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
    # O aceite do alerta de margem por e-mail (L6, #116): a versão e quando; None sem aceite (ou retirado).
    alerta_email: tuple[str, datetime] | None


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
    alerta_email: tuple[str, datetime] | None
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


# -- base das partes --------------------------------------------------------------------------------------


class BaseDasContas:
    """O que uma parte do serviço usa de outra, só para a checagem de tipos: o banco, a cifra do segundo fator e os
    métodos que moram em outra parte (as tentativas e a limpeza, no servico.py; a sessão nova; as organizações da
    pessoa). Em tempo de execução, Contas junta todas as partes e cada método existe uma vez só."""

    banco: Banco
    _cifra: Cifra

    if TYPE_CHECKING:

        def _limpar(self, c: sqlite3.Connection, agora: datetime) -> None: ...

        def _apagar_usuario(self, c: sqlite3.Connection, usuario_id: str) -> list[str]: ...

        def _falha_sem_conta(self, email: str, agora: datetime) -> None: ...

        def _barrar_conta(
            self, c: sqlite3.Connection, usuario_id: str, origem: str | None, agora: datetime
        ) -> None: ...

        def _falhou(self, c: sqlite3.Connection, usuario_id: str, origem: str | None, agora: datetime) -> None: ...

        def _entrou(self, c: sqlite3.Connection, usuario_id: str, origem: str | None, agora: datetime) -> None: ...

        def _reservar_falha(
            self, c: sqlite3.Connection, usuario_id: str, origem: str | None, agora: datetime
        ) -> _Reserva: ...

        def _devolver_falha(self, c: sqlite3.Connection, usuario_id: str, reserva: _Reserva) -> None: ...

        def _abrir_sessao(self, c: sqlite3.Connection, usuario_id: str, agora: datetime) -> NovaSessao: ...

        def organizacoes_da_pessoa(self, usuario_id: str) -> list[OrganizacaoDaConta]: ...
