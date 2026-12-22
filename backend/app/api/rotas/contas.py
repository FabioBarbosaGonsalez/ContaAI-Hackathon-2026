"""Contas (C1, ADR 0015): cadastro com segundo fator, entrada em duas etapas, sessão, saída e exclusão.

A sessão e o passe só andam em cookies HttpOnly, Secure, SameSite=Strict e com o prefixo __Host-: o JavaScript da
tela não os lê, e outro site não os envia. A tela e a API ficam na mesma origem (proxy /api do Vite, ADR 0015).
"""

from __future__ import annotations

import asyncio
from datetime import datetime

from fastapi import APIRouter, HTTPException, Response

from app import dados_da_conta
from app.api import respostas
from app.api.dependencias import (
    COOKIE_PASSE,
    COOKIE_SESSAO,
    Cfg,
    OrigemDaConexao,
    PasseCookie,
    SessaoCookie,
    apagar_banco_da_organizacao,
    banco_da_organizacao,
    contas,
    cookie_apagado,
    sessao_exigida,
    so_no_modo_real,
)
from app.config import Configuracao
from app.contas.aviso_email import TEXTO_AVISO_EMAIL, VERSAO_AVISO_EMAIL
from app.contas.aviso_ia import TEXTO_AVISO_IA, VERSAO_AVISO_IA
from app.contas.servico import (
    AguardeParaTentar,
    CadastroRecusado,
    ContaBloqueada,
    EntradaRecusada,
    NovaSessao,
    PosseNaoTransferida,
)
from app.contas.servico import Conta as ContaServico
from app.contas.termos import VERSAO_TERMOS
from app.contrato import (
    AceitarAlertaPorEmailRequisicao,
    AceitarIaRequisicao,
    AceitarTermosRequisicao,
    AceiteDoAlertaPorEmail,
    AceiteIaDaConta,
    AlertaPorEmailDaConta,
    AtivacaoResposta,
    CadastroRequisicao,
    CadastroResposta,
    CodigoRequisicao,
    ContaDadosRequisicao,
    ContaDadosResposta,
    ContaResposta,
    EntrarAtivacaoResposta,
    EntrarRequisicao,
    EntrarResposta,
    EventoSeguranca,
    ExcluirContaRequisicao,
    OrganizacaoDaConta,
    OrganizacaoNoSeletor,
    RespostaDaEntrada,
    SegundaEtapaRequisicao,
    SegundaEtapaResposta,
    TermosDaConta,
)
from app.nfe.importacao import agora_utc

rotas = APIRouter(tags=["contas"])

ENTRADA: respostas.Respostas = {
    **respostas.SO_MODO_REAL,
    401: {"description": "E-mail, senha ou código incorretos, ou passe vencido. A frase não diz qual."},
    429: {
        "description": "Espera depois de falhas seguidas na conta ou limite por IP (header Retry-After), ou conta "
        "bloqueada depois de 100 falhas (/problemas/conta-bloqueada: só o administrador desbloqueia)."
    },
}
SESSAO: respostas.Respostas = {
    **respostas.SO_MODO_REAL,
    401: {"description": "Sem sessão, ou sessão encerrada ou expirada (o cookie é apagado na resposta)."},
}


AVISO_DO_SEGREDO = (
    "Leia o QR code (ou digite o segredo) num aplicativo autenticador e envie o primeiro código. "
    "O segredo não aparece de novo."
)


def _gravar_cookie(response: Response, nome: str, valor: str, ate: datetime, agora: datetime) -> None:
    response.set_cookie(
        nome,
        valor,
        max_age=max(1, int((ate - agora).total_seconds())),
        path="/",
        secure=True,
        httponly=True,
        samesite="strict",
    )


def _apagar_cookie(response: Response, nome: str) -> None:
    response.headers.append("Set-Cookie", cookie_apagado(nome))


def recusa(e: EntradaRecusada | AguardeParaTentar | CadastroRecusado) -> Exception:
    if isinstance(e, ContaBloqueada):
        return e  # tratado em app.api.problemas: /problemas/conta-bloqueada
    if isinstance(e, AguardeParaTentar):
        return HTTPException(status_code=429, detail=e.mensagem, headers={"Retry-After": str(e.espera_s)})
    if isinstance(e, CadastroRecusado):
        return HTTPException(status_code=e.status, detail=e.mensagem)
    return HTTPException(status_code=401, detail=e.mensagem)


def _conta(cfg: Configuracao, c: ContaServico, expira: datetime) -> ContaResposta:
    return ContaResposta(
        email=c.email,
        criadaEm=c.criada_em,
        organizacao=OrganizacaoDaConta(id=c.organizacao_id, nome=c.organizacao_nome, papel=c.papel),
        termos=TermosDaConta(versao=c.termos[0], aceitosEm=c.termos[1]) if c.termos else None,
        termosAtuais=c.termos is not None and c.termos[0] == VERSAO_TERMOS,
        aceiteIa=AceiteIaDaConta(versao=c.aceite_ia[0], aceitoEm=c.aceite_ia[1])
        if c.aceite_ia and c.aceite_ia[0] == VERSAO_AVISO_IA
        else None,
        avisoIa=TEXTO_AVISO_IA,
        alertaPorEmail=AlertaPorEmailDaConta(
            disponivel=cfg.email_ligado,
            aceite=AceiteDoAlertaPorEmail(versao=c.alerta_email[0], aceitoEm=c.alerta_email[1])
            if c.alerta_email and c.alerta_email[0] == VERSAO_AVISO_EMAIL
            else None,
            aviso=TEXTO_AVISO_EMAIL,
        ),
        empresas=c.empresas,
        organizacoes=[
            OrganizacaoNoSeletor(id=o.id, nome=o.nome, papel=o.papel, empresas=o.empresas) for o in c.organizacoes
        ],
        codigosRecuperacaoRestantes=c.codigos_restantes,
        eventos=[EventoSeguranca(tipo=t, em=em) for t, em in c.eventos],
        sessaoExpiraEm=expira,
    )


def sessao_aberta(cfg: Cfg, response: Response, nova: NovaSessao, agora: datetime) -> ContaResposta:
    _gravar_cookie(response, COOKIE_SESSAO, nova.token, nova.expira_em, agora)
    _apagar_cookie(response, COOKIE_PASSE)
    servico = contas(cfg)
    sessao = servico.sessao(nova.token, agora)
    if sessao is None:  # acabou de ser criada: só falha se o banco sumir no meio
        # Erro interno como os outros (#183): o tipo e o local no log, a frase padrão para quem usa (app.api.problemas).
        raise RuntimeError("Sessão não encontrada logo depois de criada.")
    return _conta(cfg, servico.conta(sessao), sessao.expira_em)


@rotas.post(
    "/contas",
    status_code=201,
    response_model=CadastroResposta,
    responses={
        **respostas.SO_MODO_REAL,
        **respostas.LIMITE,
        409: {"description": "Este e-mail já tem uma conta (sem confirmação de e-mail, o cadastro não esconde isso)."},
        422: {"description": "Senha recusada (curta, longa ou comum) ou entrada fora do contrato."},
    },
)
async def cadastrar(cfg: Cfg, req: CadastroRequisicao, response: Response) -> CadastroResposta:
    """Cria a conta (pendente) e a organização dela, e devolve o segredo do segundo fator. A conta só vale
    depois de POST /contas/ativar com o primeiro código do aplicativo, dentro do prazo."""
    so_no_modo_real(cfg)
    agora = agora_utc()
    try:
        feito = await asyncio.to_thread(
            contas(cfg).cadastrar, req.email, req.senha, req.organizacao.strip(), req.termosAceitos, agora
        )
    except CadastroRecusado as e:
        raise recusa(e) from None
    _gravar_cookie(response, COOKIE_PASSE, feito.passe, feito.expira_em, agora)
    return CadastroResposta(
        otpauth=feito.endereco,
        segredo=feito.segredo,
        expiraEm=feito.expira_em,
        aviso=AVISO_DO_SEGREDO,
    )


@rotas.post("/contas/ativar", response_model=AtivacaoResposta, responses=ENTRADA)
async def ativar(
    cfg: Cfg, req: CodigoRequisicao, response: Response, origem: OrigemDaConexao, passe: PasseCookie = None
) -> AtivacaoResposta:
    """Confirma o primeiro código: a conta passa a valer, a sessão começa e saem os 10 códigos de recuperação."""
    so_no_modo_real(cfg)
    agora = agora_utc()
    try:
        sessao, codigos = await asyncio.to_thread(contas(cfg).ativar, passe or "", req.codigo, agora, origem=origem)
    except (EntradaRecusada, AguardeParaTentar) as e:
        raise recusa(e) from None
    conta = await asyncio.to_thread(sessao_aberta, cfg, response, sessao, agora)
    return AtivacaoResposta(
        conta=conta,
        codigosRecuperacao=codigos,
        aviso="Guarde os códigos de recuperação fora do celular. Cada um vale uma vez, no lugar do código do "
        "aplicativo, e eles não aparecem de novo.",
    )


@rotas.post("/sessoes", response_model=RespostaDaEntrada, responses={**respostas.LIMITE, **ENTRADA})
async def entrar(
    cfg: Cfg, req: EntrarRequisicao, response: Response, origem: OrigemDaConexao
) -> EntrarResposta | EntrarAtivacaoResposta:
    """Primeira etapa: e-mail e senha. Certos, o passe vai no cookie e falta o código (POST /sessoes/codigo).
    Numa conta que ainda não confirmou o primeiro código, sai um segredo novo (`etapa: "ativacao"`) e o próximo
    passo é POST /contas/ativar."""
    so_no_modo_real(cfg)
    agora = agora_utc()
    try:
        feito = await asyncio.to_thread(contas(cfg).entrar, req.email, req.senha, agora, origem=origem)
    except (EntradaRecusada, AguardeParaTentar) as e:
        raise recusa(e) from None
    _gravar_cookie(response, COOKIE_PASSE, feito.passe, feito.expira_em, agora)
    if feito.ativacao is None:
        return EntrarResposta(etapa="codigo", expiraEm=feito.expira_em)
    return EntrarAtivacaoResposta(
        etapa="ativacao",
        otpauth=feito.ativacao.endereco,
        segredo=feito.ativacao.segredo,
        expiraEm=feito.expira_em,
        aviso=AVISO_DO_SEGREDO,
    )


@rotas.post("/sessoes/codigo", response_model=SegundaEtapaResposta, responses=ENTRADA)
async def segunda_etapa(
    cfg: Cfg, req: SegundaEtapaRequisicao, response: Response, origem: OrigemDaConexao, passe: PasseCookie = None
) -> SegundaEtapaResposta:
    """Segunda etapa: o código do aplicativo ou um código de recuperação. Certo, a sessão começa (token novo a
    cada entrada). O código de recuperação usado deixa de valer e outro entra no lugar."""
    so_no_modo_real(cfg)
    agora = agora_utc()
    try:
        sessao, novo = await asyncio.to_thread(
            contas(cfg).confirmar_codigo, passe or "", req.codigo, req.codigoRecuperacao, agora, origem=origem
        )
    except (EntradaRecusada, AguardeParaTentar) as e:
        raise recusa(e) from None
    conta = await asyncio.to_thread(sessao_aberta, cfg, response, sessao, agora)
    aviso = None
    if novo is not None:
        aviso = "Você entrou com um código de recuperação, que deixou de valer. Guarde o novo código no lugar dele."
    return SegundaEtapaResposta(conta=conta, novoCodigoRecuperacao=novo, aviso=aviso)


@rotas.get("/conta", response_model=ContaResposta, responses=SESSAO)
def conta(cfg: Cfg, sessao_token: SessaoCookie = None) -> ContaResposta:
    """Quem entrou: e-mail, organização e papel, empresas, códigos de recuperação restantes e avisos."""
    so_no_modo_real(cfg)
    sessao = sessao_exigida(cfg, sessao_token)
    return _conta(cfg, contas(cfg).conta(sessao), sessao.expira_em)


@rotas.delete("/sessoes/atual", status_code=204, responses=SESSAO)
def sair(cfg: Cfg, response: Response, sessao_token: SessaoCookie = None) -> None:
    """Sai neste aparelho: a sessão é apagada no servidor, e não só o cookie."""
    so_no_modo_real(cfg)
    if sessao_token is not None:
        contas(cfg).sair(sessao_token)
    _apagar_cookie(response, COOKIE_SESSAO)


@rotas.delete("/sessoes", status_code=204, responses=SESSAO)
def sair_de_todos(cfg: Cfg, response: Response, sessao_token: SessaoCookie = None) -> None:
    """Sai em todos os aparelhos: apaga todas as sessões da conta."""
    so_no_modo_real(cfg)
    sessao = sessao_exigida(cfg, sessao_token)
    contas(cfg).sair_de_todas(sessao.usuario_id)
    _apagar_cookie(response, COOKIE_SESSAO)


@rotas.post(
    "/conta/excluir",
    status_code=204,
    responses={
        **SESSAO,
        **respostas.LIMITE,
        409: {"description": "A única dona de uma organização com outros membros precisa passar a posse antes."},
        429: {
            "description": "Espera depois de falhas seguidas (header Retry-After), ou conta bloqueada "
            "(/problemas/conta-bloqueada)."
        },
    },
)
async def excluir(
    cfg: Cfg,
    req: ExcluirContaRequisicao,
    response: Response,
    origem: OrigemDaConexao,
    sessao_token: SessaoCookie = None,
) -> None:
    """Apaga a conta (LGPD, art. 18 VI), com a senha de novo. Se a pessoa é a única integrante da organização, a
    organização e os dados dela vão junto, inclusive o banco de estado."""
    so_no_modo_real(cfg)
    sessao = await asyncio.to_thread(sessao_exigida, cfg, sessao_token)
    try:
        feito = await asyncio.to_thread(contas(cfg).excluir, sessao, req.senha, agora_utc(), origem=origem)
    except (EntradaRecusada, AguardeParaTentar) as e:
        raise recusa(e) from None
    except PosseNaoTransferida:
        raise HTTPException(
            status_code=409, detail="Passe a posse da organização a outro membro antes de excluir a conta."
        ) from None
    for organizacao in feito.organizacoes_apagadas:
        await asyncio.to_thread(apagar_banco_da_organizacao, cfg, organizacao)
    _apagar_cookie(response, COOKIE_SESSAO)


SENHA_DE_NOVO: respostas.Respostas = {
    **SESSAO,
    **respostas.LIMITE,
    401: {"description": "Sem sessão, sessão encerrada ou expirada, ou senha incorreta."},
    429: {
        "description": "Espera depois de falhas seguidas (header Retry-After), ou conta bloqueada "
        "(/problemas/conta-bloqueada)."
    },
}


@rotas.post("/conta/dados", response_model=ContaDadosResposta, responses=SENHA_DE_NOVO)
async def baixar_dados(
    cfg: Cfg, req: ContaDadosRequisicao, response: Response, origem: OrigemDaConexao, sessao_token: SessaoCookie = None
) -> ContaDadosResposta:
    """O arquivo com os dados da conta e das empresas das organizações dela (LGPD, arts. 18 II e V e 19), com a
    senha de novo. Vai como anexo (Content-Disposition) e sem cache. Não leva a senha, o segredo do segundo fator
    nem nenhum hash; os outros integrantes da organização não aparecem. Só com a conta: a demonstração e os
    espaços de avaliação não têm dado pessoal."""
    so_no_modo_real(cfg)
    sessao = await asyncio.to_thread(sessao_exigida, cfg, sessao_token)
    agora = agora_utc()
    try:
        await asyncio.to_thread(contas(cfg).conferir_senha, sessao.usuario_id, req.senha, agora, origem=origem)
    except (EntradaRecusada, AguardeParaTentar) as e:
        raise recusa(e) from None
    arquivo = await asyncio.to_thread(
        dados_da_conta.montar,
        contas(cfg),
        lambda organizacao: banco_da_organizacao(cfg, organizacao),
        sessao.usuario_id,
        sessao_token or "",
        agora,
    )
    response.headers["Content-Disposition"] = f'attachment; filename="{dados_da_conta.nome_do_arquivo(agora)}"'
    response.headers["Cache-Control"] = "no-store"
    return arquivo


# -- termos novos e o aviso do chat com IA (3c-B, ADR 0019) -------------------------------------------------


@rotas.post("/conta/termos", response_model=ContaResposta, responses={**SESSAO, **respostas.LIMITE})
def aceitar_termos(cfg: Cfg, req: AceitarTermosRequisicao, sessao_token: SessaoCookie = None) -> ContaResposta:
    """Aceita a versão atual dos termos de uso (quando ela muda, o GET /conta traz `termosAtuais: false`)."""
    so_no_modo_real(cfg)
    sessao = sessao_exigida(cfg, sessao_token)
    contas(cfg).aceitar_termos(sessao.usuario_id, req.termosAceitos, agora_utc())
    return _conta(cfg, contas(cfg).conta(sessao), sessao.expira_em)


@rotas.post("/conta/ia", response_model=ContaResposta, responses={**SESSAO, **respostas.LIMITE})
def aceitar_ia(cfg: Cfg, req: AceitarIaRequisicao, sessao_token: SessaoCookie = None) -> ContaResposta:
    """O consentimento para o chat com a IA real (LGPD, art. 33, VIII): a pergunta e os dados da empresa vão à
    Anthropic, nos EUA. Fica gravada a versão do aviso e quando (art. 8º, § 2º)."""
    so_no_modo_real(cfg)
    sessao = sessao_exigida(cfg, sessao_token)
    contas(cfg).aceitar_ia(sessao.usuario_id, req.aceiteIa, agora_utc())
    return _conta(cfg, contas(cfg).conta(sessao), sessao.expira_em)


@rotas.post("/conta/ia/retirar", response_model=ContaResposta, responses={**SESSAO, **respostas.LIMITE})
def retirar_ia(cfg: Cfg, sessao_token: SessaoCookie = None) -> ContaResposta:
    """Retira o consentimento (LGPD, art. 8º, § 5º): a partir daqui, o chat responde pelo roteiro."""
    so_no_modo_real(cfg)
    sessao = sessao_exigida(cfg, sessao_token)
    contas(cfg).retirar_ia(sessao.usuario_id)
    return _conta(cfg, contas(cfg).conta(sessao), sessao.expira_em)


# -- o alerta de margem por e-mail (L6, #116; ADR 0023) -----------------------------------------------------


@rotas.post(
    "/conta/alerta-por-email",
    response_model=ContaResposta,
    responses={**SESSAO, **respostas.LIMITE, 409: {"description": "O envio de e-mail está desligado neste servidor."}},
)
def aceitar_alerta_por_email(
    cfg: Cfg, req: AceitarAlertaPorEmailRequisicao, sessao_token: SessaoCookie = None
) -> ContaResposta:
    """O consentimento para receber o alerta de margem por e-mail (LGPD, art. 7º, I). Ficam gravadas a versão do aviso
    e a data (art. 8º, § 2º)."""
    so_no_modo_real(cfg)
    sessao = sessao_exigida(cfg, sessao_token)
    if not cfg.email_ligado:  # ninguém aceita o que não vai acontecer
        raise HTTPException(status_code=409, detail="O ContaAI ainda não envia e-mails.")
    contas(cfg).aceitar_alerta_por_email(sessao.usuario_id, req.aceite, agora_utc())
    return _conta(cfg, contas(cfg).conta(sessao), sessao.expira_em)


@rotas.post("/conta/alerta-por-email/retirar", response_model=ContaResposta, responses={**SESSAO, **respostas.LIMITE})
def retirar_alerta_por_email(cfg: Cfg, sessao_token: SessaoCookie = None) -> ContaResposta:
    """Retira o consentimento (LGPD, art. 8º, § 5º), também com o envio desligado. O que estava na fila não sai."""
    so_no_modo_real(cfg)
    sessao = sessao_exigida(cfg, sessao_token)
    contas(cfg).retirar_alerta_por_email(sessao.usuario_id)
    return _conta(cfg, contas(cfg).conta(sessao), sessao.expira_em)
