"""Loop de tool use do agente (E2-01), igual para qualquer provedor.

1. Manda ao provedor as instruções, a conversa e as ferramentas.
2. Executa as chamadas pedidas (validadas e limitadas) e devolve os resultados.
3. Repete até vir texto sem chamadas, ou até o limite de rodadas (a última vai sem ferramentas).
4. Verifica o texto (verificador.py). Se citar número sem fonte, pede uma reescrita uma vez; se
   falhar de novo, troca por uma resposta segura.
5. Monta as ações para o usuário confirmar a partir dos RESULTADOS das ferramentas, nunca do texto.

Registra em log cada chamada (nome, duração, ok) e o total por mensagem, sem o conteúdo da conversa.
"""

from __future__ import annotations

import asyncio
import logging
import time
from dataclasses import dataclass, field
from typing import Any, Literal

from app.agente import ferramentas
from app.agente.ferramentas import Ambiente
from app.agente.prompt import instrucoes
from app.agente.provedor import ProvedorFalhou, ProvedorLLM
from app.agente.tipos import PREFIXO_VERIFICACAO, ChamadaFerramenta, Mensagem, Pedido, ResultadoFerramenta
from app.agente.verificador import verificar
from app.classificacao.candidatos import classificacoes_da_ncm
from app.config import Configuracao
from app.contrato import (
    AVISO_LEGAL,
    AcaoAplicarPreco,
    AcaoConfirmarClassificacao,
    AcaoCorrigirClassificacao,
    AcaoProposta,
    BuscaNcmResposta,
    ChatRequisicao,
    ChatResposta,
    ClassificacaoCandidata,
    ContextoChat,
    ErroMotor,
    MensagemChat,
    Premissa,
)
from app.motores.cliente import FalhaMotor

log = logging.getLogger("contaai.agente")

ERROS_DE_CLASSIFICACAO = {"REG-011", "VSN-047"}
MAX_CANDIDATAS = 3
RESPOSTA_SEGURA = (
    "Não consegui escrever uma resposta com todos os números conferidos nas calculadoras oficiais. "
    "Os resultados estão nos cartões e na tabela da tela."
)
AVISO_SEM_CLASSIFICACOES = (
    "A calculadora oficial não respondeu quando buscamos as classificações possíveis, e por isso falta aqui o cartão "
    "para corrigir a classificação. Pergunte de novo em instantes ou corrija pelo Catálogo."
)
RESPOSTA_LIMITE = "O pedido precisou de mais consultas do que o limite por mensagem. Tente dividir a pergunta."
PEDIDO_REESCRITA = (
    PREFIXO_VERIFICACAO + " A resposta anterior foi recusada: {motivo}. Reescreva usando só "
    "valores que aparecem nos resultados das ferramentas, sem recomendar regime."
)


@dataclass
class Rastro:
    """Tudo que as ferramentas devolveram nesta mensagem (fontes do verificador e das ações)."""

    chamadas: list[tuple[ChamadaFerramenta, ResultadoFerramenta]] = field(default_factory=list)

    @property
    def nomes(self) -> list[str]:
        return [c.nome for c, _ in self.chamadas]

    def fontes(self) -> list[dict[str, Any]]:
        saida: list[dict[str, Any]] = []
        for chamada, resultado in self.chamadas:
            saida.append(resultado.conteudo)
            if resultado.erro:
                saida.append(chamada.argumentos)
        return saida


async def _executar(chamada: ChamadaFerramenta, amb: Ambiente) -> ResultadoFerramenta:
    inicio = time.perf_counter()
    conteudo, erro = await ferramentas.executar(chamada.nome, chamada.argumentos, amb)
    log.info("ferramenta %s ok=%s %.0f ms", chamada.nome, not erro, (time.perf_counter() - inicio) * 1000)
    return ResultadoFerramenta(id=chamada.id, nome=chamada.nome, conteudo=conteudo, erro=erro)


async def _conversar(
    provedor: ProvedorLLM, cfg: Configuracao, sistema: str, mensagens: list[Mensagem], amb: Ambiente, rastro: Rastro
) -> tuple[str, dict[str, Any]]:
    """O texto final e os `extras` da resposta que o trouxe (para a reescrita do verificador seguir a conversa)."""
    definicoes = ferramentas.definicoes()
    for rodada in range(cfg.llm_max_rodadas):
        ultima = rodada == cfg.llm_max_rodadas - 1 or len(rastro.chamadas) >= cfg.llm_max_chamadas
        resposta = await provedor.responder(
            Pedido(
                sistema=sistema,
                mensagens=mensagens,
                ferramentas=[] if ultima else definicoes,
                max_tokens=cfg.llm_max_tokens,
            )
        )
        if not resposta.chamadas:
            return resposta.texto.strip(), resposta.extras
        if ultima:
            log.warning(
                "chat: o provedor %s pediu ferramentas na última rodada (%d chamadas); vai a resposta do limite",
                provedor.nome,
                len(rastro.chamadas),
            )
            return RESPOSTA_LIMITE, {}  # o provedor ignorou a ausência de ferramentas
        chamadas = resposta.chamadas[: cfg.llm_max_chamadas - len(rastro.chamadas)]
        resultados = [await _executar(c, amb) for c in chamadas]
        rastro.chamadas += list(zip(chamadas, resultados, strict=True))
        mensagens += [
            Mensagem(papel="assistente", texto=resposta.texto, chamadas=tuple(chamadas), extras=resposta.extras),
            Mensagem(papel="ferramenta", resultados=tuple(resultados)),
        ]
    log.warning(
        "chat: limite de %d rodadas atingido (provedor=%s, %d chamadas); vai a resposta do limite",
        cfg.llm_max_rodadas,
        provedor.nome,
        len(rastro.chamadas),
    )
    return RESPOSTA_LIMITE, {}


async def _candidatas_para(amb: Ambiente, ncm: str, atual: str) -> list[ClassificacaoCandidata] | None:
    """As outras classificações da NCM, para o botão de corrigir. None: a calculadora falhou. Sem ela não há botão, e a
    resposta do chat segue, com a falha no log (#183, BK-9) e o aviso à pessoa (avisoClassificacoes, revisão da L4)."""
    try:
        todas = await classificacoes_da_ncm(amb.dados_abertos, ncm, amb.data)
    except FalhaMotor as e:
        log.warning("Chat: classificações da NCM %s indisponíveis, sem o botão de corrigir: %s", ncm, e.mensagem)
        return None
    outras = [c for c in todas if c.cClassTrib != atual]
    # Primeiro as específicas do produto, depois a tributação integral.
    outras.sort(key=lambda c: (not c.especificaDoProduto, c.cClassTrib))
    return outras[:MAX_CANDIDATAS]


def _acao_buscar_ncm(conteudo: dict[str, Any], vistos: set[tuple[str, str]]) -> list[AcaoProposta]:
    busca = BuscaNcmResposta.model_validate(conteudo)
    if not busca.candidatos or ("buscar", busca.consulta) in vistos:
        return []
    vistos.add(("buscar", busca.consulta))
    return [
        AcaoConfirmarClassificacao(
            tipo="confirmar_classificacao", itemDescricao=busca.consulta, candidatos=busca.candidatos
        )
    ]


async def _acoes_calcular_carrinho(
    conteudo: dict[str, Any], ctx: ContextoChat, amb: Ambiente, vistos: set[tuple[str, str]]
) -> tuple[list[AcaoProposta], bool]:
    """As correções propostas, e se faltou alguma porque a calculadora falhou."""
    acoes: list[AcaoProposta] = []
    faltou = False
    for item in conteudo.get("itens", []):
        erro = next((e for e in item.get("erros", []) if e.get("codigo") in ERROS_DE_CLASSIFICACAO), None)
        original = next((i for i in ctx.itens if i.id == item.get("id")), None)
        if erro is None or original is None or original.ncm is None or ("corrigir", original.id) in vistos:
            continue
        vistos.add(("corrigir", original.id))
        candidatas = await _candidatas_para(amb, original.ncm, original.cClassTrib)
        if candidatas is None:
            faltou = True
        elif candidatas:
            acoes.append(
                AcaoCorrigirClassificacao(
                    tipo="corrigir_classificacao",
                    itemId=original.id,
                    erro=ErroMotor.model_validate(erro),
                    ncm=original.ncm,
                    candidatas=candidatas,
                )
            )
    return acoes, faltou


def _acao_preco_alvo(conteudo: dict[str, Any], ctx: ContextoChat, vistos: set[tuple[str, str]]) -> list[AcaoProposta]:
    item_id = conteudo["itemId"]
    if ("preco", item_id) in vistos:
        return []
    vistos.add(("preco", item_id))
    original = next((i for i in ctx.itens if i.id == item_id), None)
    return [
        AcaoAplicarPreco(
            tipo="aplicar_preco",
            itemId=item_id,
            valorUnitarioAtual=original.valorUnitario if original else None,
            valorUnitarioSugerido=conteudo["valorUnitario"],
            precoCliente=conteudo["precoCliente"],
            margemAlvoPct=conteudo["margemAlvoPct"],
            margemObtidaPct=conteudo["margemObtidaPct"],
        )
    ]


async def _acoes(rastro: Rastro, amb: Ambiente) -> tuple[list[AcaoProposta], bool]:
    """As ações da resposta, e se faltou o cartão de corrigir de algum item porque a calculadora falhou."""
    acoes: list[AcaoProposta] = []
    faltou = False
    vistos: set[tuple[str, str]] = set()
    ctx = amb.contexto
    for chamada, resultado in rastro.chamadas:
        if resultado.erro:
            continue
        if chamada.nome == "buscar_ncm":
            acoes += _acao_buscar_ncm(resultado.conteudo, vistos)
        elif chamada.nome == "calcular_carrinho" and ctx is not None:
            correcoes, faltou_aqui = await _acoes_calcular_carrinho(resultado.conteudo, ctx, amb, vistos)
            acoes += correcoes
            faltou = faltou or faltou_aqui
        elif chamada.nome == "preco_alvo" and ctx is not None:
            acoes += _acao_preco_alvo(resultado.conteudo, ctx, vistos)
    return acoes, faltou


def _simulacao(rastro: Rastro) -> tuple[bool, str | None, list[Premissa]]:
    simulado, aviso, premissas, vistas = False, None, [], set()
    for _, resultado in rastro.chamadas:
        c = resultado.conteudo
        if resultado.erro or not isinstance(c, dict):
            continue
        if c.get("simulado"):
            simulado = True
            aviso = aviso or c.get("avisoSimulacao")
        for p in c.get("premissas", []):
            chave = (p.get("nome"), p.get("valor"))
            if chave not in vistas:
                vistas.add(chave)
                premissas.append(Premissa.model_validate(p))
    return simulado, aviso, premissas


def _recorte(req: ChatRequisicao, teto: int) -> list[MensagemChat]:
    """As mensagens mais recentes que cabem em `teto` caracteres (revisão por funcionalidade, S2): o custo de cada
    pergunta não cresce com a conversa. A última (do usuário, pelo contrato) vai sempre; o recorte começa numa mensagem
    do usuário, como a API do provedor pede."""
    escolhidas: list[MensagemChat] = []
    total = 0
    for m in reversed(req.mensagens):
        if escolhidas and total + len(m.texto) > teto:
            break
        escolhidas.append(m)
        total += len(m.texto)
    escolhidas.reverse()
    while escolhidas[0].papel != "usuario":
        escolhidas.pop(0)
    return escolhidas


async def responder_chat(req: ChatRequisicao, provedor: ProvedorLLM, cfg: Configuracao, amb: Ambiente) -> ChatResposta:
    inicio = time.perf_counter()
    sistema = instrucoes(req.contexto)
    mensagens = [Mensagem(papel=m.papel, texto=m.texto) for m in _recorte(req, cfg.llm_max_caracteres_conversa)]
    rastro = Rastro()
    verificacao_final: Literal["aprovada", "resposta_segura"] = "aprovada"
    try:
        async with asyncio.timeout(cfg.llm_tempo_total_s):
            texto, extras = await _conversar(provedor, cfg, sistema, mensagens, amb, rastro)
            v = verificar(texto, rastro.fontes())
            if not v.aprovada:
                log.warning(
                    "resposta recusada pelo verificador (%d sem fonte, %d proibidas)",
                    len(v.sem_fonte),
                    len(v.proibidas),
                )
                mensagens += [
                    Mensagem(papel="assistente", texto=texto, extras=extras),
                    Mensagem(papel="usuario", texto=PEDIDO_REESCRITA.format(motivo=v.motivo())),
                ]
                texto, _ = await _conversar(provedor, cfg, sistema, mensagens, amb, rastro)
                if not verificar(texto, rastro.fontes()).aprovada:
                    texto, verificacao_final = RESPOSTA_SEGURA, "resposta_segura"
            if not texto:  # revisão da L4, R1-15: antes saía a resposta segura marcada como aprovada, sem log
                log.warning("chat: o provedor respondeu sem texto; vai a resposta segura")
                texto, verificacao_final = RESPOSTA_SEGURA, "resposta_segura"
    except TimeoutError:
        raise ProvedorFalhou("A resposta demorou mais que o limite. Tente de novo.") from None

    simulado, aviso_sim, premissas = _simulacao(rastro)
    acoes, faltou_classificacao = await _acoes(rastro, amb)
    resposta = ChatResposta(
        resposta=texto,
        acoesPropostas=acoes,
        ferramentasChamadas=rastro.nomes,
        provedor=provedor.nome,
        verificacao=verificacao_final,
        simulado=simulado,
        avisoSimulacao=aviso_sim,
        premissas=premissas,
        aviso=AVISO_LEGAL,
        avisoClassificacoes=AVISO_SEM_CLASSIFICACOES if faltou_classificacao else None,
    )
    log.info(
        "chat provedor=%s ferramentas=%d verificacao=%s %.0f ms",
        provedor.nome,
        len(rastro.chamadas),
        verificacao_final,
        (time.perf_counter() - inicio) * 1000,
    )
    return resposta
