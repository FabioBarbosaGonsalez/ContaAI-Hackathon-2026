"""Contrato da API: contas (C1, ADR 0015) e organização (3c-B)."""

from __future__ import annotations

from datetime import datetime
from typing import Annotated, Literal

from pydantic import AfterValidator, Field, model_validator

from app.contas import aviso_email
from app.contas.termos import VERSAO_TERMOS, conferir_versao
from app.contrato.chat import AceiteIa
from app.contrato.comum import _Modelo

# ---------------------------------------------------------------------------
# Contas (C1, ADR 0015): cadastro com segundo fator (TOTP), entrada em duas etapas, sessão em cookie e exclusão.
# A sessão e o passe vão só em cookies HttpOnly; nenhum token aparece no corpo.

PADRAO_EMAIL = r"^[^@\s:]{1,64}@[^@\s:]+\.[^@\s:]+$"
PADRAO_CODIGO = r"^[0-9]{6}$"
PADRAO_RECUPERACAO = r"^[A-Za-z2-7]{4}-?[A-Za-z2-7]{4}-?[A-Za-z2-7]{5}$"
Email = Annotated[str, Field(pattern=PADRAO_EMAIL, max_length=254, description="E-mail de quem entra.")]
# O teto do contrato só evita corpo absurdo; a regra (8 a 128 caracteres, lista de senhas comuns) fica em
# app/contas/senha.py e responde com a frase dela.
SenhaEntrada = Annotated[str, Field(min_length=1, max_length=256)]


def _nome_com_texto(nome: str) -> str:
    """O nome sem os espaços das pontas (str.strip, que tira também os de Unicode). Só com espaços, ele ficaria
    vazio e passaria pelo min_length, que confere antes: a organização nasceria sem nome (achado da C2b)."""
    limpo = nome.strip()
    if not limpo:
        raise ValueError("Informe o nome da organização.")
    return limpo


NomeDaOrganizacao = Annotated[
    str,
    Field(min_length=1, max_length=120, description="Nome da organização (escritório ou empresa)."),
    AfterValidator(_nome_com_texto),
]
# A versão dos termos que a pessoa aceitou ao marcar a caixa do cadastro. O enum leva a versão ao tipo gerado da
# tela; o validador dá a frase em português para uma aba aberta com a versão antiga.
TermosAceitos = Annotated[
    str,
    AfterValidator(conferir_versao),
    Field(
        json_schema_extra={"enum": [VERSAO_TERMOS]},
        description="A versão dos termos de uso aceita ao marcar a caixa do cadastro (a atual, e só ela).",
    ),
]


class CadastroRequisicao(_Modelo):
    email: Email
    senha: SenhaEntrada = Field(
        description="De 8 a 128 caracteres, sem regra de composição. Senhas comuns, o "
        "e-mail e o nome do produto são recusados."
    )
    organizacao: NomeDaOrganizacao
    termosAceitos: TermosAceitos


class CadastroResposta(_Modelo):
    """O segredo do segundo fator. A conta só vale depois de POST /contas/ativar com o primeiro código, dentro de
    `expiraEm` (o passe vai no cookie)."""

    otpauth: str = Field(description="Endereço otpauth:// para o QR code do aplicativo autenticador.")
    segredo: str = Field(description="O mesmo segredo, em base32, para digitar à mão no aplicativo.")
    expiraEm: datetime
    aviso: str


class CodigoRequisicao(_Modelo):
    codigo: str = Field(pattern=PADRAO_CODIGO, description="Os 6 dígitos do aplicativo autenticador.")


class EntrarRequisicao(_Modelo):
    email: Email
    senha: SenhaEntrada


class EntrarResposta(_Modelo):
    """Senha certa: falta o código (POST /sessoes/codigo, com o passe que foi no cookie)."""

    etapa: Literal["codigo"]
    expiraEm: datetime


class EntrarAtivacaoResposta(_Modelo):
    """Senha certa numa conta que ainda não confirmou o primeiro código: um segredo novo do segundo fator e o passe
    da ativação no cookie. O próximo passo é POST /contas/ativar, como no cadastro. O segredo antigo deixa de
    valer."""

    etapa: Literal["ativacao"]
    otpauth: str = Field(description="Endereço otpauth:// para o QR code do aplicativo autenticador.")
    segredo: str = Field(description="O mesmo segredo, em base32, para digitar à mão no aplicativo.")
    expiraEm: datetime
    aviso: str


RespostaDaEntrada = Annotated[EntrarResposta | EntrarAtivacaoResposta, Field(discriminator="etapa")]


class SegundaEtapaRequisicao(_Modelo):
    codigo: str | None = Field(default=None, pattern=PADRAO_CODIGO, description="Código do aplicativo.")
    codigoRecuperacao: str | None = Field(
        default=None, pattern=PADRAO_RECUPERACAO, description="Um dos códigos de recuperação (uso único)."
    )

    @model_validator(mode="after")
    def um_dos_dois(self) -> SegundaEtapaRequisicao:
        if (self.codigo is None) == (self.codigoRecuperacao is None):
            raise ValueError("Envie o código do aplicativo ou um código de recuperação (um dos dois).")
        return self


# ---------------------------------------------------------------------------
# Organização (3c-B, ADR 0019): o seletor, os convites, os integrantes e a posse. O contador só sugere (decisão 3).

PADRAO_ID_SORTEADO = r"^[0-9a-f]{32}$"
# secrets.token_urlsafe(32): 32 bytes em base64 para URL, sem o '=' do fim (43 caracteres).
PADRAO_CODIGO_CONVITE = r"^[A-Za-z0-9_-]{43}$"

IdSorteado = Annotated[str, Field(pattern=PADRAO_ID_SORTEADO, description="Id sorteado (128 bits, em hexadecimal).")]
CodigoDoConvite = Annotated[
    str, Field(pattern=PADRAO_CODIGO_CONVITE, description="O código do link do convite (vale uma vez, por 7 dias).")
]
PapelNaOrganizacao = Literal["dono", "membro", "contador"]
PapelDoConvite = Literal["membro", "contador"]


class OrganizacaoNoSeletor(_Modelo):
    id: str
    nome: str
    papel: PapelNaOrganizacao
    empresas: list[str] = Field(description="CNPJs que a organização acessa.")


class TrocarOrganizacaoRequisicao(_Modelo):
    organizacao: IdSorteado = Field(description="Uma das organizações de GET /conta.")


class ConviteRequisicao(_Modelo):
    email: Email
    papel: PapelDoConvite = Field(
        description="membro: lê e muda os dados da empresa; contador: lê e só sugere (preço e classificação)."
    )


class ConviteCriadoResposta(_Modelo):
    """O código sai uma vez só: o banco guarda o SHA-256 dele. Quem convidou manda o link por conta própria (o
    ContaAI não envia e-mail)."""

    id: str
    email: str
    papel: PapelDoConvite
    expiraEm: datetime
    codigo: str = Field(description="O código do link. Não aparece de novo.")
    aviso: str


class ConvitePendente(_Modelo):
    id: str
    email: str
    papel: PapelDoConvite
    criadoEm: datetime
    expiraEm: datetime


class ConvitesResposta(_Modelo):
    convites: list[ConvitePendente] = Field(description="Os pendentes, o mais novo primeiro. Sem o código.")


class CodigoDoConviteRequisicao(_Modelo):
    """O código vai no corpo, nunca no caminho: assim ele não entra em log de acesso nem em histórico de proxy."""

    codigo: CodigoDoConvite


class ConviteAbertoResposta(_Modelo):
    organizacao: str = Field(description="O nome da organização que convida.")
    papel: PapelDoConvite
    expiraEm: datetime


class IntegranteDaOrganizacao(_Modelo):
    id: str
    email: str
    papel: PapelNaOrganizacao
    desde: datetime
    voce: bool = Field(description="A pessoa que pediu a lista.")


class IntegrantesResposta(_Modelo):
    integrantes: list[IntegranteDaOrganizacao] = Field(description="O mais antigo primeiro.")


class PosseRequisicao(_Modelo):
    integrante: IdSorteado = Field(description="O id de um membro (GET /organizacao/integrantes).")


class OrganizacaoDaConta(_Modelo):
    """A organização que a sessão vê agora (o seletor troca: POST /conta/organizacao)."""

    id: str
    nome: str
    papel: PapelNaOrganizacao


class EventoSeguranca(_Modelo):
    tipo: Literal["codigo-recuperacao-usado"]
    em: datetime


class TermosDaConta(_Modelo):
    versao: str
    aceitosEm: datetime


class AceiteIaDaConta(_Modelo):
    """O consentimento para o chat com a IA real (LGPD, art. 33, VIII), com a versão do aviso e quando."""

    versao: str
    aceitoEm: datetime


class AceiteDoAlertaPorEmail(_Modelo):
    """O consentimento para o alerta de margem por e-mail (LGPD, art. 7º, I), com a versão do aviso e quando."""

    versao: str
    aceitoEm: datetime


class AlertaPorEmailDaConta(_Modelo):
    disponivel: bool = Field(
        description="O servidor tem o envio de e-mail ligado. Se não, dá só para retirar o aceite."
    )
    aceite: AceiteDoAlertaPorEmail | None = Field(
        description="Vazio sem aceite, depois de retirado ou se o aviso mudou desde o aceite."
    )
    aviso: str = Field(description="O texto atual do aviso (o da versão de POST /conta/alerta-por-email).")


class AceitarAlertaPorEmailRequisicao(_Modelo):
    aceite: Annotated[
        str,
        AfterValidator(aviso_email.conferir_versao),
        Field(
            json_schema_extra={"enum": [aviso_email.VERSAO_AVISO_EMAIL]},
            description="A versão atual do aviso do alerta por e-mail.",
        ),
    ]


class AceitarTermosRequisicao(_Modelo):
    termosAceitos: TermosAceitos


class AceitarIaRequisicao(_Modelo):
    aceiteIa: AceiteIa


class ContaResposta(_Modelo):
    email: str
    criadaEm: datetime
    organizacao: OrganizacaoDaConta
    termos: TermosDaConta | None = Field(
        description="A versão dos termos de uso aceita e quando. Vazio para conta de antes do aceite."
    )
    termosAtuais: bool = Field(description="A versão aceita é a atual. Se não, a tela pede o aceite de novo (3c-B).")
    aceiteIa: AceiteIaDaConta | None = Field(
        description="O aceite do aviso do chat com IA. Vazio sem aceite ou depois de retirado (3c-B)."
    )
    avisoIa: str = Field(description="O texto atual do aviso do chat com IA (o da versão de POST /conta/ia).")
    alertaPorEmail: AlertaPorEmailDaConta = Field(description="O alerta de margem por e-mail (L6).")
    empresas: list[str] = Field(description="CNPJs que a organização da sessão acessa.")
    organizacoes: list[OrganizacaoNoSeletor] = Field(
        description="Todas as organizações da pessoa, a mais antiga primeiro (o seletor, 3c-B)."
    )
    codigosRecuperacaoRestantes: int
    eventos: list[EventoSeguranca] = Field(description="Os mais recentes primeiro (ex.: código de recuperação usado).")
    sessaoExpiraEm: datetime = Field(description="Limite total da sessão (8 h). Sem uso por 30 min, ela acaba antes.")


class AtivacaoResposta(_Modelo):
    conta: ContaResposta
    codigosRecuperacao: list[str] = Field(description="Mostrados uma vez só. Cada um vale uma vez.")
    aviso: str


class SegundaEtapaResposta(_Modelo):
    conta: ContaResposta
    novoCodigoRecuperacao: str | None = Field(
        default=None, description="Com um código de recuperação: o código que entra no lugar dele (mostrado uma vez)."
    )
    aviso: str | None = None


class ExcluirContaRequisicao(_Modelo):
    senha: SenhaEntrada
