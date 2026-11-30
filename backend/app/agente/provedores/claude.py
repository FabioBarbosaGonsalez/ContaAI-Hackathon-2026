"""Adaptador do Claude (3c-B, ADR 0019): a API de Mensagens da Anthropic por HTTP, com o httpx do backend e sem o SDK
do fornecedor (ADR 0006).

Fontes (lidas em 2026-11-28; a referência da skill claude-api é de 2026-11-03):
- formato do pedido e da resposta, tool use: platform.claude.com/docs (Messages API, tool use; exemplos em cURL);
- erros: platform.claude.com/docs/en/api/errors (402 billing_error; 429 rate_limit_error com
  `error.details.error_code = "enforced_spend_limit_reached"` no teto mensal do nível de uso; 400 no teto de gasto que
  a conta define; 529 overloaded_error; relida em 2026-11-30);
- raciocínio preservado do Claude Opus 5.5: os blocos de raciocínio voltam como vieram, e o `system`, as `tools` e as
  mensagens anteriores não podem mudar dentro da conversa (senão a API recusa com 400 nas contas novas). Por isso:
  * a resposta do modelo é guardada inteira em `extras["conteudo"]` e devolvida sem mudança na rodada seguinte;
  * a lista de ferramentas é a da primeira rodada; na última rodada (o loop pede "só texto" com a lista vazia), a
    mesma lista vai com `tool_choice: {"type": "none"}`, que não invalida os blocos;
- `anthropic-version: 2026-10-21` (sem temperature, top_p nem top_k, que nesta versão dão 400);
- cache do prompt (a skill claude-api, prompt-caching): a ordem é tools → system → messages. Um marcador explícito no
  fim das ferramentas (iguais para todo mundo) e o cache automático no topo do pedido (o marcador anda com a conversa).
  As instruções mudam com o contexto de cada pergunta, então ficam no cache só dentro da mesma pergunta. Ler do cache
  custa 5% da entrada no Sonnet 5.5 e no Opus 5.5 (página de preços); gravar, 1,25 vez. A economia não foi medida.

O crédito pré-pago esgotado (relido em 2026-11-30): a página de erros não o cita. Numa issue do SDK da Anthropic
(github.com/anthropics/anthropic-sdk-typescript/issues/618), quem chama a API por HTTP relatou em 2026-09-17 um 400
`invalid_request_error` com a mensagem "Your credit balance is too low to access the Anthropic API...", e um
colaborador do repositório disse em 2026-04-27 que a API passou a devolver um erro de cobrança próprio (o 402). Nenhuma
das duas fontes é a documentação: tratamos os dois. A página de erros diz ainda que o teto de gasto que a própria conta
define (organização ou workspace) devolve um 400, sem dizer a mensagem: esse cai em ProvedorFalhou, e o roteiro
responde do mesmo jeito, só sem a pausa.

Tratamos como "sem crédito" o 402 (billing_error), o 429 com `enforced_spend_limit_reached` (o teto mensal do nível
de uso) e o 400 com "credit balance is too low" na mensagem; os três tiram o Claude do ar por um tempo e o chat
responde pelo roteiro (app/agente/cota.py).
"""

from __future__ import annotations

import json
from dataclasses import replace
from typing import Any

import httpx

from app.agente.provedor import ProvedorFalhou, ProvedorNaoConfigurado
from app.agente.tipos import ChamadaFerramenta, DefinicaoFerramenta, Mensagem, Pedido, RespostaModelo
from app.config import Configuracao

URL_PADRAO = "https://api.anthropic.com"
VERSAO_DA_API = "2026-10-21"
# Escolha do usuário (2026-11-28): o Sonnet 5.5 custa metade do Opus 5.5 por token, com qualidade próxima; o Haiku 5.5
# estica o crédito, e a troca é uma linha no .env (CONTAAI_LLM_MODELO). O custo por pergunta ainda não foi medido.
MODELO_PADRAO = "claude-sonnet-5-5"
CACHE = {"type": "ephemeral"}  # 5 minutos (o padrão da API)
BETA_FALLBACK = "server-side-fallback-2026-07-01"
NAO_EXECUTADA = {"erro": "Chamada não executada: o limite de chamadas por mensagem foi atingido."}
# O 400 do crédito pré-pago esgotado (ver o docstring): o trecho da mensagem, em minúsculas.
TEXTO_SEM_CREDITO = "credit balance is too low"


class SemCredito(ProvedorFalhou):
    """O crédito ou o teto de gasto da conta da API acabou. O chat passa ao roteiro (app/agente/cota.py)."""


class Claude:
    nome = "claude"

    def __init__(self, cfg: Configuracao, http: httpx.AsyncClient) -> None:
        if cfg.llm_chave is None or not cfg.llm_chave.get_secret_value():
            raise ProvedorNaoConfigurado("O provedor de IA 'claude' precisa de CONTAAI_LLM_CHAVE no backend/.env.")
        self._chave = cfg.llm_chave.get_secret_value()
        self._http = http
        self._url = (cfg.llm_url or URL_PADRAO).rstrip("/") + "/v1/messages"
        self._modelo = cfg.llm_modelo or MODELO_PADRAO
        self._esforco = cfg.llm_esforco
        self._fallbacks = cfg.llm_fallbacks
        self._cache = cfg.llm_cache
        self._ferramentas: list[DefinicaoFerramenta] | None = None  # as da primeira rodada (ver o docstring)

    def corpo(self, pedido: Pedido) -> dict[str, Any]:
        """O corpo do POST /v1/messages (público para os testes)."""
        if self._ferramentas is None and pedido.ferramentas:
            self._ferramentas = list(pedido.ferramentas)
        corpo: dict[str, Any] = {
            "model": self._modelo,
            "max_tokens": pedido.max_tokens,
            "system": pedido.sistema,
            "messages": _mensagens(pedido.mensagens),
            "output_config": {"effort": self._esforco},
        }
        if self._ferramentas:
            corpo["tools"] = [
                {"name": f.nome, "description": f.descricao, "input_schema": f.esquema} for f in self._ferramentas
            ]
            if self._cache:  # as ferramentas são iguais para todos: o cache delas vale entre perguntas
                corpo["tools"][-1]["cache_control"] = CACHE
            if not pedido.ferramentas:
                corpo["tool_choice"] = {"type": "none"}
        if self._fallbacks:
            corpo["fallbacks"] = "default"
        if self._cache:  # automático: cada rodada relê do cache o que a anterior mandou
            corpo["cache_control"] = CACHE
        return corpo

    async def responder(self, pedido: Pedido) -> RespostaModelo:
        cabecalhos = {
            "x-api-key": self._chave,
            "anthropic-version": VERSAO_DA_API,
            "content-type": "application/json",
        }
        if self._fallbacks:
            cabecalhos["anthropic-beta"] = BETA_FALLBACK
        try:
            r = await self._http.post(self._url, headers=cabecalhos, content=json.dumps(self.corpo(pedido)))
        except httpx.TimeoutException:
            raise ProvedorFalhou("A IA demorou mais que o limite. Tente de novo.") from None
        except httpx.HTTPError:
            raise ProvedorFalhou("Não foi possível falar com a IA agora. Tente de novo.") from None
        if r.status_code != 200:
            raise _falha(r)
        try:
            dados = r.json()
            return _resposta(dados)
        except (ValueError, KeyError, TypeError):
            raise ProvedorFalhou("A IA devolveu uma resposta que o ContaAI não reconhece.") from None


def _falha(r: httpx.Response) -> ProvedorFalhou:
    """A frase vai ao usuário: sem a chave, sem a URL e sem o texto do provedor."""
    try:
        erro = r.json().get("error", {})
    except ValueError:
        erro = {}
    codigo = (erro.get("details") or {}).get("error_code")
    if (
        r.status_code == 402
        or (r.status_code == 429 and codigo == "enforced_spend_limit_reached")
        or (r.status_code == 400 and TEXTO_SEM_CREDITO in str(erro.get("message") or "").lower())
    ):
        return SemCredito("O crédito da IA acabou.")
    if r.status_code in (401, 403):
        return ProvedorFalhou("A chave da IA foi recusada. Avise quem administra o ContaAI.")
    if r.status_code == 429:
        return ProvedorFalhou("A IA recebeu pedidos demais agora. Tente de novo em instantes.")
    if r.status_code in (500, 529) or r.status_code >= 502:
        return ProvedorFalhou("A IA está indisponível agora. Tente de novo em instantes.")
    return ProvedorFalhou("A IA recusou o pedido.")


def _resposta(dados: dict[str, Any]) -> RespostaModelo:
    conteudo = dados["content"]
    parada = dados.get("stop_reason")
    uso = dados.get("usage") or {}
    # Os tokens de uma resposta recusada ou cortada também são cobrados: vão junto da falha (app/agente/custo.py).
    gasto = RespostaModelo(
        tokens_entrada=uso.get("input_tokens"),
        tokens_saida=uso.get("output_tokens"),
        tokens_cache_escrita=uso.get("cache_creation_input_tokens"),
        tokens_cache_leitura=uso.get("cache_read_input_tokens"),
        extras={"modelo": dados.get("model")},
    )
    if parada == "refusal":
        raise ProvedorFalhou("A IA não respondeu a esta pergunta. Reformule ou use as telas do ContaAI.", gasto=gasto)
    texto = "".join(b.get("text", "") for b in conteudo if b.get("type") == "text")
    chamadas = tuple(
        ChamadaFerramenta(id=b["id"], nome=b["name"], argumentos=dict(b.get("input") or {}))
        for b in conteudo
        if b.get("type") == "tool_use"
    )
    if parada == "max_tokens" and not chamadas and not texto.strip():
        raise ProvedorFalhou(
            "A resposta da IA passou do limite de tamanho. Tente uma pergunta mais curta.", gasto=gasto
        )
    return replace(
        gasto,
        texto=texto,
        chamadas=chamadas,
        extras={"conteudo": conteudo, "modelo": dados.get("model"), "parada": parada},
    )


def _mensagens(mensagens: list[Mensagem]) -> list[dict[str, Any]]:
    saida: list[dict[str, Any]] = []
    pendentes: list[str] = []  # tool_use da última mensagem do assistente que ainda esperam resultado
    for m in mensagens:
        if m.papel == "usuario":
            saida.append({"role": "user", "content": m.texto})
        elif m.papel == "assistente":
            bruto = m.extras.get("conteudo")
            if isinstance(bruto, list):
                blocos = bruto  # como veio (os blocos de raciocínio não podem mudar)
            else:
                blocos = ([{"type": "text", "text": m.texto}] if m.texto else []) + [
                    {"type": "tool_use", "id": c.id, "name": c.nome, "input": c.argumentos} for c in m.chamadas
                ]
            pendentes = [b["id"] for b in blocos if isinstance(b, dict) and b.get("type") == "tool_use"]
            saida.append({"role": "assistant", "content": blocos})
        else:
            resultados = [
                {
                    "type": "tool_result",
                    "tool_use_id": r.id,
                    "content": json.dumps(r.conteudo, ensure_ascii=False),
                    "is_error": r.erro,
                }
                for r in m.resultados
            ]
            # O loop corta as chamadas no limite por mensagem; a API exige um resultado para cada tool_use.
            feitos = {r.id for r in m.resultados}
            resultados += [
                {
                    "type": "tool_result",
                    "tool_use_id": i,
                    "content": json.dumps(NAO_EXECUTADA, ensure_ascii=False),
                    "is_error": True,
                }
                for i in pendentes
                if i not in feitos
            ]
            pendentes = []
            saida.append({"role": "user", "content": resultados})
    return saida
