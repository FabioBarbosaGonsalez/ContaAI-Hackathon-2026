"""A "tomada" da IA (ADR 0006): uma interface e um registro de adaptadores.

Para ligar um provedor (Claude, Gemini, um compatível com a API da OpenAI etc.):
1. criar app/agente/provedores/<nome>.py com uma classe que implemente ProvedorLLM (traduzir
   Pedido → API do provedor → RespostaModelo), usando o httpx recebido (sem SDK do fornecedor);
2. registrar a fábrica em PROVEDORES abaixo;
3. configurar no backend/.env: CONTAAI_LLM_PROVEDOR, CONTAAI_LLM_MODELO, CONTAAI_LLM_CHAVE
   (e CONTAAI_LLM_URL, se o provedor precisar);
4. rodar tests/test_rotas_e2.py::test_todo_provedor_registrado_segue_a_interface (vale para todo adaptador
   registrado), os testes próprios do adaptador (ex.: tests/test_provedor_claude.py, com httpx.MockTransport) e a bateria de
   perguntas com o provedor real (uv run pytest -m llm), que gasta crédito.

Nada mais muda: ferramentas, loop, verificador e contrato são os mesmos para todos.
"""

from __future__ import annotations

from collections.abc import Callable
from typing import Protocol

import httpx

from app.agente.tipos import Pedido, RespostaModelo
from app.config import Configuracao


class ProvedorFalhou(Exception):
    """Falha do provedor (rede, limite, chave, formato). A mensagem vai ao usuário: sem chave nem URL.

    `gasto`: os tokens que a resposta recusada ou cortada consumiu, quando houve resposta (app/agente/custo.py)."""

    def __init__(self, mensagem: str, *, gasto: RespostaModelo | None = None) -> None:
        super().__init__(mensagem)
        self.mensagem = mensagem
        self.gasto = gasto


class ProvedorNaoConfigurado(ProvedorFalhou):
    pass


class ProvedorLLM(Protocol):
    nome: str

    async def responder(self, pedido: Pedido) -> RespostaModelo: ...


Fabrica = Callable[[Configuracao, httpx.AsyncClient], ProvedorLLM]


def _roteiro(cfg: Configuracao, http: httpx.AsyncClient) -> ProvedorLLM:
    from app.agente.provedores.roteiro import Roteiro

    return Roteiro()


def _claude(cfg: Configuracao, http: httpx.AsyncClient) -> ProvedorLLM:
    from app.agente.provedores.claude import Claude

    return Claude(cfg, http)


# Provedores disponíveis (ADR 0006). O Claude entrou na 3c-B (ADR 0019); o Gemini ficou de fora: o nível gratuito usa
# o conteúdo para melhorar os produtos do Google, com revisão humana, e pede que nada confidencial seja enviado.
PROVEDORES: dict[str, Fabrica] = {"roteiro": _roteiro, "claude": _claude}


def criar_provedor(cfg: Configuracao, http: httpx.AsyncClient) -> ProvedorLLM:
    fabrica = PROVEDORES.get(cfg.llm_provedor)
    if fabrica is None:
        raise ProvedorNaoConfigurado(
            f"Provedor de IA '{cfg.llm_provedor}' não está disponível. Opções: {', '.join(sorted(PROVEDORES))}."
        )
    return fabrica(cfg, http)
