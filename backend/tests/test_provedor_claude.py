"""O adaptador do Claude e a cota do chat (3c-B, etapa 8; ADR 0019). Sem rede: httpx.MockTransport com respostas no
formato da documentação da API de Mensagens. Nenhum teste aqui gasta crédito (a bateria com a IA real é a `-m llm`)."""

from __future__ import annotations

import asyncio
import json
import logging
from collections.abc import Callable
from contextlib import asynccontextmanager
from datetime import timedelta
from decimal import Decimal
from typing import Any

import httpx
import pytest
from fastapi.testclient import TestClient

from app.agente.cota import AVISO_IA_FALHOU, AVISO_SEM_ACEITE, AVISO_SEM_COTA, AVISO_SEM_CREDITO, dia_de_brasilia
from app.agente.custo import PRECOS, microdolares
from app.agente.provedor import ProvedorFalhou
from app.agente.provedores.claude import MODELO_PADRAO, NAO_EXECUTADA, VERSAO_DA_API, Claude, SemCredito
from app.agente.tipos import (
    ChamadaFerramenta,
    DefinicaoFerramenta,
    Mensagem,
    Pedido,
    RespostaModelo,
    ResultadoFerramenta,
)
from app.api import dependencias
from app.api.problemas import MENSAGEM_IA_NAO_CONFIGURADA
from app.api.rotas import agente as rotas_agente
from app.config import Configuracao, configuracao
from app.contas.aviso_ia import TEXTO_AVISO_IA, VERSAO_AVISO_IA
from app.main import app
from tests.test_contas import INICIO, Relogio
from tests.test_empresa_propria import com_conta

CHAVE = "chave-de-teste-nunca-real"
FERRAMENTA = DefinicaoFerramenta("listar_alertas", "Lista os alertas.", {"type": "object", "properties": {}})
RACIOCINIO = {"type": "thinking", "thinking": "", "signature": "assinatura-opaca"}


def _pedido(mensagens: list[Mensagem], ferramentas: list[DefinicaoFerramenta] | None = None) -> Pedido:
    return Pedido(
        sistema="instruções",
        mensagens=mensagens,
        ferramentas=[FERRAMENTA] if ferramentas is None else ferramentas,
        max_tokens=4096,
    )


def _texto(texto: str, **kw: Any) -> dict[str, Any]:
    return {
        "id": "msg_1",
        "type": "message",
        "role": "assistant",
        "model": MODELO_PADRAO,
        "content": [RACIOCINIO, {"type": "text", "text": texto}],
        "stop_reason": "end_turn",
        "usage": {"input_tokens": 100, "output_tokens": 20},
    } | kw


def _ferramenta() -> dict[str, Any]:
    return _texto("") | {
        "content": [RACIOCINIO, {"type": "tool_use", "id": "toolu_1", "name": "listar_alertas", "input": {}}],
        "stop_reason": "tool_use",
    }


def _claude(handler: Callable[[httpx.Request], httpx.Response], **cfg: Any) -> tuple[Claude, httpx.AsyncClient]:
    http = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    return Claude(Configuracao(llm_provedor="claude", llm_chave=CHAVE, **cfg), http), http


def _rodar(provedor: Claude, http: httpx.AsyncClient, pedido: Pedido):  # type: ignore[no-untyped-def]
    async def uma() -> Any:
        async with http:
            return await provedor.responder(pedido)

    return asyncio.run(uma())


# -- o formato do pedido ----------------------------------------------------------------------------------


def test_o_pedido_segue_a_api_de_mensagens() -> None:
    vistos: list[httpx.Request] = []

    def handler(r: httpx.Request) -> httpx.Response:
        vistos.append(r)
        return httpx.Response(200, json=_texto("Olá."))

    provedor, http = _claude(handler)
    resposta = _rodar(provedor, http, _pedido([Mensagem(papel="usuario", texto="oi")]))
    assert resposta.texto == "Olá." and resposta.tokens_entrada == 100
    pedido = vistos[0]
    assert str(pedido.url) == "https://api.anthropic.com/v1/messages"
    assert pedido.headers["x-api-key"] == CHAVE and pedido.headers["anthropic-version"] == VERSAO_DA_API
    assert "anthropic-beta" not in pedido.headers  # os fallbacks ficam desligados por padrão
    corpo = json.loads(pedido.content)
    assert corpo["model"] == "claude-sonnet-5-5" and corpo["system"] == "instruções" and corpo["max_tokens"] == 4096
    assert corpo["output_config"] == {"effort": "medium"} and "fallbacks" not in corpo
    assert corpo["messages"] == [{"role": "user", "content": "oi"}]
    # O cache: um marcador no fim das ferramentas (iguais para todos) e o automático no topo.
    assert corpo["tools"] == [
        {
            "name": "listar_alertas",
            "description": "Lista os alertas.",
            "input_schema": FERRAMENTA.esquema,
            "cache_control": {"type": "ephemeral"},
        }
    ]
    assert corpo["cache_control"] == {"type": "ephemeral"}
    # A versão 2026-10-21 recusa temperature, top_p e top_k; e nada de "thinking" desligado (400 nos modelos 5.5).
    assert not {"temperature", "top_p", "top_k", "thinking", "tool_choice"} & set(corpo)


def test_a_conversa_volta_sem_mudar_e_a_ultima_rodada_usa_tool_choice_none() -> None:
    """Raciocínio preservado: os blocos voltam como vieram e as ferramentas não mudam dentro da conversa."""
    corpos: list[dict[str, Any]] = []
    respostas = iter([_ferramenta(), _texto("Nenhum alerta aberto.")])

    def handler(r: httpx.Request) -> httpx.Response:
        corpos.append(json.loads(r.content))
        return httpx.Response(200, json=next(respostas))

    provedor, http = _claude(handler)

    async def conversa() -> None:
        async with http:
            primeira = await provedor.responder(_pedido([Mensagem(papel="usuario", texto="alertas?")]))
            assert primeira.chamadas == (ChamadaFerramenta("toolu_1", "listar_alertas", {}),)
            historico = [
                Mensagem(papel="usuario", texto="alertas?"),
                Mensagem(papel="assistente", chamadas=primeira.chamadas, extras=primeira.extras),
                Mensagem(
                    papel="ferramenta", resultados=(ResultadoFerramenta("toolu_1", "listar_alertas", {"alertas": []}),)
                ),
            ]
            await provedor.responder(_pedido(historico, ferramentas=[]))  # a última rodada: "só texto"

    asyncio.run(conversa())
    segunda = corpos[1]
    assert segunda["messages"][1] == {"role": "assistant", "content": _ferramenta()["content"]}  # como veio
    assert segunda["messages"][2]["content"] == [
        {"type": "tool_result", "tool_use_id": "toolu_1", "content": '{"alertas": []}', "is_error": False}
    ]
    assert segunda["tools"] == corpos[0]["tools"] and segunda["tool_choice"] == {"type": "none"}
    assert segunda["system"] == corpos[0]["system"]


def test_chamada_cortada_pelo_limite_recebe_um_resultado_de_erro() -> None:
    """O loop corta as chamadas no limite por mensagem; a API exige um tool_result para cada tool_use."""
    duas = [RACIOCINIO] + [
        {"type": "tool_use", "id": f"toolu_{i}", "name": "listar_alertas", "input": {}} for i in (1, 2)
    ]
    provedor, _ = _claude(lambda r: httpx.Response(200, json=_texto("ok")))
    corpo = provedor.corpo(
        _pedido(
            [
                Mensagem(papel="usuario", texto="x"),
                Mensagem(papel="assistente", extras={"conteudo": duas}),
                Mensagem(papel="ferramenta", resultados=(ResultadoFerramenta("toolu_1", "listar_alertas", {}),)),
            ]
        )
    )
    resultados = corpo["messages"][2]["content"]
    assert [(r["tool_use_id"], r["is_error"]) for r in resultados] == [("toolu_1", False), ("toolu_2", True)]
    assert json.loads(resultados[1]["content"]) == NAO_EXECUTADA


def test_a_configuracao_muda_o_modelo_o_esforco_os_fallbacks_e_o_cache() -> None:
    provedor, _ = _claude(
        lambda r: httpx.Response(200),
        llm_modelo="claude-haiku-5-5",
        llm_esforco="low",
        llm_fallbacks=True,
        llm_cache=False,
    )
    corpo = provedor.corpo(_pedido([Mensagem(papel="usuario", texto="x")]))
    assert corpo["model"] == "claude-haiku-5-5" and corpo["output_config"] == {"effort": "low"}
    assert corpo["fallbacks"] == "default"
    assert "cache_control" not in corpo and "cache_control" not in corpo["tools"][0]


# -- as falhas ---------------------------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("status", "corpo", "sem_credito", "trecho"),
    [
        (402, {"type": "error", "error": {"type": "billing_error", "message": "x"}}, True, "crédito"),
        (
            429,
            {
                "type": "error",
                "error": {
                    "type": "rate_limit_error",
                    "message": "x",
                    "details": {"error_code": "enforced_spend_limit_reached"},
                },
            },
            True,
            "crédito",
        ),
        (429, {"type": "error", "error": {"type": "rate_limit_error", "message": "x"}}, False, "pedidos demais"),
        (401, {"type": "error", "error": {"type": "authentication_error", "message": "x"}}, False, "chave"),
        (529, {"type": "error", "error": {"type": "overloaded_error", "message": "x"}}, False, "indisponível"),
        (400, {"type": "error", "error": {"type": "invalid_request_error", "message": CHAVE}}, False, "recusou"),
        # O crédito pré-pago esgotado, como relatado na issue 618 do SDK da Anthropic (ver o docstring do adaptador).
        (
            400,
            {
                "type": "error",
                "error": {
                    "type": "invalid_request_error",
                    "message": "Your credit balance is too low to access the Anthropic API. Please go to Plans & "
                    "Billing to upgrade or purchase credits.",
                },
            },
            True,
            "crédito",
        ),
        (500, "não é JSON", False, "indisponível"),
    ],
)
def test_as_falhas_viram_frases_sem_a_chave(status: int, corpo: Any, sem_credito: bool, trecho: str) -> None:
    def handler(r: httpx.Request) -> httpx.Response:
        return httpx.Response(status, json=corpo) if isinstance(corpo, dict) else httpx.Response(status, text=corpo)

    provedor, http = _claude(handler)
    with pytest.raises(ProvedorFalhou) as erro:
        _rodar(provedor, http, _pedido([Mensagem(papel="usuario", texto="x")]))
    assert isinstance(erro.value, SemCredito) is sem_credito
    assert trecho in erro.value.mensagem
    assert CHAVE not in erro.value.mensagem and "anthropic.com" not in erro.value.mensagem


@pytest.mark.parametrize(
    ("resposta", "trecho"),
    [
        (_texto("") | {"stop_reason": "refusal", "content": []}, "não respondeu"),
        (_texto("") | {"stop_reason": "max_tokens", "content": [RACIOCINIO]}, "limite de tamanho"),
        ({"sem": "conteudo"}, "não reconhece"),
    ],
)
def test_recusa_resposta_cortada_e_formato_estranho(resposta: dict[str, Any], trecho: str) -> None:
    provedor, http = _claude(lambda r: httpx.Response(200, json=resposta))
    with pytest.raises(ProvedorFalhou) as erro:
        _rodar(provedor, http, _pedido([Mensagem(papel="usuario", texto="x")]))
    assert trecho in erro.value.mensagem


def test_rede_fora_e_tempo_esgotado() -> None:
    def cai(r: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("sem rede", request=r)

    def demora(r: httpx.Request) -> httpx.Response:
        raise httpx.ReadTimeout("devagar", request=r)

    for handler, trecho in ((cai, "Não foi possível"), (demora, "demorou")):
        provedor, http = _claude(handler)
        with pytest.raises(ProvedorFalhou) as erro:
            _rodar(provedor, http, _pedido([Mensagem(papel="usuario", texto="x")]))
        assert trecho in erro.value.mensagem


# -- a cota no chat ---------------------------------------------------------------------------------------


class Api:
    """O Claude falso: conta as chamadas e responde com o que o teste mandar."""

    def __init__(self) -> None:
        self.chamadas = 0
        self.corpos: list[dict[str, Any]] = []
        self.resposta: Callable[[], httpx.Response] = lambda: httpx.Response(200, json=_texto("Resposta da IA."))

    def handler(self, r: httpx.Request) -> httpx.Response:
        self.chamadas += 1
        self.corpos.append(json.loads(r.content))
        return self.resposta()


@pytest.fixture
def ia(motores_falsos, monkeypatch: pytest.MonkeyPatch) -> tuple[Api, Relogio]:
    api, relogio = Api(), Relogio()
    cfg = Configuracao(
        modo="real", llm_provedor="claude", llm_chave=CHAVE, cota_chat_por_dia=3, cota_chat_demo_por_dia=2
    )
    app.dependency_overrides[configuracao] = lambda: cfg

    @asynccontextmanager
    async def http_falso(_timeout: float):  # type: ignore[no-untyped-def]
        async with httpx.AsyncClient(transport=httpx.MockTransport(api.handler)) as http:
            yield http

    monkeypatch.setattr(rotas_agente, "http_interno", http_falso)
    for modulo in (rotas_agente, dependencias):
        monkeypatch.setattr(modulo, "agora_utc", relogio)
    from app.api.rotas import contas as rotas_contas

    monkeypatch.setattr(rotas_contas, "agora_utc", relogio)
    assert TestClient(app).post("/demo/restaurar").status_code == 200
    return api, relogio


def com_ia(relogio: Relogio, email: str = "ana@exemplo.com.br") -> TestClient:
    """Uma conta que aceitou o aviso do chat com IA (LGPD, art. 33, VIII)."""
    c = com_conta(relogio, email)
    assert c.post("/conta/ia", json={"aceiteIa": VERSAO_AVISO_IA}).status_code == 200
    return c


def _chat(c: TestClient, aceite: str | None = VERSAO_AVISO_IA) -> dict[str, Any]:
    corpo: dict[str, Any] = {"mensagens": [{"papel": "usuario", "texto": "Tem algum alerta?"}]}
    if aceite is not None:
        corpo["aceiteIa"] = aceite  # vale só sem conta; com a conta, o aceite gravado
    r = c.post("/chat", json=corpo)
    assert r.status_code == 200, r.text
    return dict(r.json())


def test_a_conta_tem_a_cota_do_dia_e_depois_o_roteiro_responde(ia) -> None:
    api, relogio = ia
    ana = com_ia(relogio)
    vistas = [_chat(ana) for _ in range(4)]
    assert [(v["provedor"], v["perguntasRestantes"]) for v in vistas[:3]] == [
        ("claude", 2),
        ("claude", 1),
        ("claude", 0),
    ]
    assert (vistas[3]["provedor"], vistas[3]["avisoIa"], vistas[3]["perguntasRestantes"]) == (
        "roteiro",
        AVISO_SEM_COTA,
        0,
    )
    assert api.chamadas == 3
    # A meia-noite de Brasília (03:00 UTC) devolve a cota; a de UTC, não.
    assert dia_de_brasilia(INICIO) == "2026-11-26"
    relogio.agora = INICIO.replace(hour=23, minute=59) + timedelta(hours=3)  # 02:59 UTC do dia 27 = 23:59 em Brasília
    assert _chat(com_ia(relogio, "bia@exemplo.com.br"))["provedor"] == "claude"  # outra pessoa tem a cota dela
    relogio.andar(minutes=2)
    ana = com_ia(relogio, "caio@exemplo.com.br")
    assert _chat(ana)["perguntasRestantes"] == 2


def test_a_demonstracao_soma_um_teto_so(ia) -> None:
    api, _ = ia
    anonimo = TestClient(app)
    espaco = anonimo.post("/espacos").json()["id"]
    no_espaco = TestClient(app, headers={"X-ContaAI-Espaco": espaco})
    assert [_chat(anonimo)["provedor"], _chat(no_espaco)["provedor"], _chat(anonimo)["provedor"]] == [
        "claude",
        "claude",
        "roteiro",
    ]
    assert api.chamadas == 2


def test_o_teto_do_dia_soma_todo_mundo(ia) -> None:
    """Criar conta é grátis: contas novas não passam do teto somado do dia (revisão por funcionalidade, S2)."""
    api, relogio = ia
    cfg = app.dependency_overrides[configuracao]().model_copy(update={"cota_chat_total_por_dia": 4})
    app.dependency_overrides[configuracao] = lambda: cfg
    ana, bia = com_ia(relogio), com_ia(relogio, "bia@exemplo.com.br")
    vistas = [_chat(ana), _chat(ana), _chat(bia)]
    assert [(v["provedor"], v["perguntasRestantes"]) for v in vistas] == [("claude", 2), ("claude", 1), ("claude", 1)]
    ultima = _chat(TestClient(app))  # a demonstração entra no mesmo teto
    assert (ultima["provedor"], ultima["perguntasRestantes"]) == ("claude", 0)
    caio = com_ia(relogio, "caio@exemplo.com.br")  # uma conta nova, com a cota dela inteira, e o teto acabou
    assert (_chat(caio)["avisoIa"], _chat(bia)["avisoIa"]) == (AVISO_SEM_COTA, AVISO_SEM_COTA)
    assert api.chamadas == 4
    with dependencias.contas(configuracao()).banco.transacao() as c:
        # As recusas não contam: nem no total, nem na conta do Caio.
        assert tuple(c.execute("SELECT sum(perguntas), count(*) FROM uso_do_chat_total").fetchone()) == (4, 1)
        assert c.execute("SELECT count(*) FROM uso_do_chat WHERE perguntas > 0").fetchone()[0] == 2


def test_o_grupo_sem_cota_nao_gasta_o_teto_do_dia(ia) -> None:
    _, relogio = ia
    ana = com_ia(relogio)
    for _ in range(5):  # 3 da cota da Ana e 2 recusadas
        _chat(ana)
    with dependencias.contas(configuracao()).banco.transacao() as c:
        assert tuple(c.execute("SELECT sum(perguntas), count(*) FROM uso_do_chat_total").fetchone()) == (3, 1)


def _ip(ip: str, **kw: Any) -> TestClient:
    """Um visitante sem conta, vindo de um IP."""
    return TestClient(app, client=(ip, 50000), **kw)


def _cfg(**mudar: Any) -> None:
    cfg = app.dependency_overrides[configuracao]().model_copy(update=mudar)
    app.dependency_overrides[configuracao] = lambda: cfg


def test_sem_conta_cada_pessoa_tem_a_sua_cota_do_dia(ia) -> None:
    """2026-11-30: o chat da demonstração não pede o token; cada IP tem a sua cota, dentro da cota somada."""
    api, relogio = ia
    _cfg(cota_chat_demo_por_dia=10, cota_chat_por_pessoa_por_dia=2)
    ana = _ip("203.0.113.7")
    vistas = [_chat(ana) for _ in range(3)]
    assert [(v["provedor"], v["perguntasRestantes"]) for v in vistas] == [("claude", 1), ("claude", 0), ("roteiro", 0)]
    assert vistas[2]["avisoIa"] == AVISO_SEM_COTA
    # O espaço de avaliação é da mesma pessoa: criar um espaço não dá cota nova.
    espaco = ana.post("/espacos").json()["id"]
    assert _chat(_ip("203.0.113.7", headers={"X-ContaAI-Espaco": espaco}))["provedor"] == "roteiro"
    assert _chat(_ip("203.0.113.8"))["provedor"] == "claude"  # outra pessoa tem a cota dela
    # No IPv6, o bloco /64 é uma pessoa só: trocar de endereço dentro dele não dá cota nova.
    assert [_chat(_ip(f"2001:db8:1:2::{n}"))["provedor"] for n in (1, 2, 3)] == ["claude", "claude", "roteiro"]
    assert _chat(_ip("2001:db8:1:3::1"))["provedor"] == "claude"
    assert api.chamadas == 6
    # A recusa por pessoa não gasta a cota somada nem o teto do dia.
    with dependencias.contas(configuracao()).banco.transacao() as c:
        assert c.execute("SELECT perguntas FROM uso_do_chat_demo").fetchone()[0] == 6
        assert c.execute("SELECT perguntas FROM uso_do_chat_total").fetchone()[0] == 6
    # A meia-noite de Brasília devolve a cota da pessoa.
    relogio.agora = INICIO.replace(hour=3, minute=1) + timedelta(days=1)
    assert _chat(ana)["provedor"] == "claude"


def test_a_cota_da_pessoa_vale_dentro_da_cota_somada_e_nao_vale_para_a_conta(ia) -> None:
    api, relogio = ia  # a demonstração soma 2 por dia; a conta tem 3
    _cfg(cota_chat_por_pessoa_por_dia=5)
    assert [_chat(_ip(f"203.0.113.{n}"))["provedor"] for n in (1, 2, 3)] == ["claude", "claude", "roteiro"]
    # A recusa da cota somada devolve a pergunta da pessoa: a 203.0.113.3 não perdeu nada.
    _cfg(cota_chat_demo_por_dia=3)
    assert _chat(_ip("203.0.113.3"))["perguntasRestantes"] == 0  # a cota somada, e não a da pessoa (4)
    # A conta não tem cota por IP: a da conta vale, mesmo saindo do mesmo IP.
    _cfg(cota_chat_por_pessoa_por_dia=1)
    ana = com_ia(relogio)
    assert [_chat(ana)["provedor"] for _ in range(3)] == ["claude"] * 3
    assert api.chamadas == 6


def test_cota_zero_por_pessoa_desliga_a_ia_sem_conta(ia) -> None:
    api, relogio = ia
    _cfg(cota_chat_por_pessoa_por_dia=0)
    assert _chat(_ip("203.0.113.7"))["avisoIa"] == AVISO_SEM_COTA
    assert _chat(com_ia(relogio))["provedor"] == "claude"
    assert api.chamadas == 1


def test_a_ia_que_falha_devolve_a_pergunta_da_pessoa(ia) -> None:
    api, _ = ia
    _cfg(cota_chat_demo_por_dia=10, cota_chat_por_pessoa_por_dia=1)
    api.resposta = lambda: httpx.Response(
        529, json={"type": "error", "error": {"type": "overloaded_error", "message": "x"}}
    )
    ana = _ip("203.0.113.7")
    assert _chat(ana)["avisoIa"] == AVISO_IA_FALHOU
    api.resposta = lambda: httpx.Response(200, json=_texto("Voltei."))
    assert _chat(ana)["provedor"] == "claude"


# -- o gasto do dia, em dólares ---------------------------------------------------------------------------


def test_o_custo_de_cada_resposta_sai_dos_tokens_e_do_preco_do_modelo() -> None:
    uso = RespostaModelo(tokens_entrada=1000, tokens_saida=500, tokens_cache_escrita=2000, tokens_cache_leitura=10_000)
    # Sonnet 5.5: 1000 × 2 + 2000 × 2,50 + 10000 × 0,10 + 500 × 10 = 13000 microdólares (US$ 0,013).
    assert microdolares(uso, "claude-sonnet-5-5") == 13_000
    # Opus 5.5 custa o dobro do Sonnet 5.5 em tudo; Haiku 5.5: 1000 × 0,10 + 2000 × 0,125 + 10000 × 0,01 + 500 × 0,5.
    assert microdolares(uso, "claude-opus-5-5") == 26_000
    assert microdolares(uso, "claude-haiku-5-5") == 700
    # Um modelo fora da tabela conta pelo maior preço: nunca abaixo do real.
    # 1000 × 10 + 2000 × 12,50 + 10000 × 1 + 500 × 50.
    assert microdolares(uso, "claude-modelo-novo") == 70_000 > max(microdolares(uso, m) for m in PRECOS)
    assert microdolares(RespostaModelo(texto="roteiro"), "claude-sonnet-5-5") == 0
    assert microdolares(RespostaModelo(tokens_saida=1), "claude-haiku-5-5") == 1  # arredonda para cima


def test_o_gasto_do_dia_em_dolares_segura_o_credito(ia, caplog: pytest.LogCaptureFixture) -> None:
    """Cada resposta falsa custa 100 × 2 + 20 × 10 = 400 microdólares no Sonnet 5.5."""
    api, relogio = ia
    _cfg(cota_chat_orcamento_dia_usd=Decimal("0.0005"))
    cota = rotas_agente.cota_do_chat(configuracao())
    ana = com_ia(relogio)
    with caplog.at_level(logging.INFO, logger="contaai.agente"):
        primeira = _chat(ana)
    assert primeira["provedor"] == "claude" and cota.gasto_do_dia(relogio()) == 400
    assert "custo US$ 0.0004 em 1 respostas" in caplog.text and "testclient" not in caplog.text
    assert _chat(_ip("203.0.113.7"))["provedor"] == "claude"  # começou abaixo do teto: vai até o fim
    assert cota.gasto_do_dia(relogio()) == 800
    vistas = [_chat(ana), _chat(_ip("203.0.113.8"))]
    assert [v["avisoIa"] for v in vistas] == [AVISO_SEM_COTA, AVISO_SEM_COTA] and api.chamadas == 2
    with dependencias.contas(configuracao()).banco.transacao() as c:
        assert c.execute("SELECT perguntas FROM uso_do_chat_total").fetchone()[0] == 2  # as recusas não contam
    relogio.agora = INICIO.replace(hour=3, minute=1) + timedelta(days=1)  # o dia novo zera o gasto
    assert _chat(com_ia(relogio, "bia@exemplo.com.br"))["provedor"] == "claude"


def test_a_ia_que_falha_no_meio_devolve_a_pergunta_mas_o_gasto_fica(ia) -> None:
    api, relogio = ia
    respostas = iter(
        [
            httpx.Response(200, json=_ferramenta()),
            httpx.Response(529, json={"type": "error", "error": {"type": "overloaded_error", "message": "x"}}),
        ]
    )
    api.resposta = lambda: next(respostas)
    assert _chat(com_ia(relogio))["avisoIa"] == AVISO_IA_FALHOU
    with dependencias.contas(configuracao()).banco.transacao() as c:
        # A pergunta voltou; os tokens da primeira rodada, que veio, ficam no gasto.
        assert tuple(c.execute("SELECT perguntas, microdolares FROM uso_do_chat_total").fetchone()) == (0, 400)


def test_a_resposta_recusada_tambem_entra_no_gasto(ia) -> None:
    api, relogio = ia
    api.resposta = lambda: httpx.Response(200, json=_texto("") | {"stop_reason": "refusal", "content": []})
    assert _chat(com_ia(relogio))["avisoIa"] == AVISO_IA_FALHOU
    assert rotas_agente.cota_do_chat(configuracao()).gasto_do_dia(relogio()) == 400


def test_orcamento_zero_desliga_a_ia(ia) -> None:
    api, relogio = ia
    _cfg(cota_chat_orcamento_dia_usd=Decimal("0"))
    assert _chat(com_ia(relogio))["avisoIa"] == AVISO_SEM_COTA and api.chamadas == 0


def test_a_ia_que_falha_devolve_a_pergunta_ao_teto_do_dia(ia) -> None:
    api, relogio = ia
    api.resposta = lambda: httpx.Response(
        529, json={"type": "error", "error": {"type": "overloaded_error", "message": "x"}}
    )
    _chat(com_ia(relogio))
    with dependencias.contas(configuracao()).banco.transacao() as c:
        assert c.execute("SELECT coalesce(sum(perguntas), 0) FROM uso_do_chat_total").fetchone()[0] == 0


def test_a_conversa_longa_vai_recortada_a_ia(ia) -> None:
    """50 mensagens de 4000 caracteres não vão inteiras: só as recentes que cabem no teto (S2)."""
    api, relogio = ia
    mensagens = [
        {"papel": "usuario" if i % 2 == 0 else "assistente", "texto": f"{i:02d}" + "x" * 3998} for i in range(49)
    ]
    corpo = {"mensagens": mensagens, "aceiteIa": VERSAO_AVISO_IA}
    assert com_ia(relogio).post("/chat", json=corpo).status_code == 200
    enviadas = api.corpos[0]["messages"]
    assert sum(
        len(m["content"]) if isinstance(m["content"], str) else len(m["content"][0]["text"]) for m in enviadas
    ) <= (configuracao().llm_max_caracteres_conversa)
    assert enviadas[0]["role"] == "user" and enviadas[-1]["content"].startswith("48")
    assert len(enviadas) == 3  # 16000 caracteres: cabem 4, e o recorte começa numa do usuário


def test_sem_credito_o_roteiro_responde_sem_insistir_e_a_pergunta_nao_conta(ia) -> None:
    api, relogio = ia
    api.resposta = lambda: httpx.Response(
        402, json={"type": "error", "error": {"type": "billing_error", "message": "x"}}
    )
    ana = com_ia(relogio)
    primeira = _chat(ana)
    assert (primeira["provedor"], primeira["avisoIa"]) == ("roteiro", AVISO_SEM_CREDITO)
    assert _chat(ana)["avisoIa"] == AVISO_SEM_CREDITO and api.chamadas == 1  # não chamou a API de novo
    with dependencias.contas(configuracao()).banco.transacao() as c:
        assert c.execute("SELECT coalesce(sum(perguntas), 0) FROM uso_do_chat").fetchone()[0] == 0
    relogio.andar(hours=1, minutes=1)  # a pausa acabou: a IA é tentada de novo
    api.resposta = lambda: httpx.Response(200, json=_texto("Voltei."))
    bia = com_ia(relogio, "bia@exemplo.com.br")  # a sessão da Ana venceu (30 min sem uso)
    assert _chat(bia)["provedor"] == "claude"


def test_a_ia_fora_do_ar_nao_gasta_a_cota(ia) -> None:
    api, relogio = ia
    api.resposta = lambda: httpx.Response(
        529, json={"type": "error", "error": {"type": "overloaded_error", "message": "x"}}
    )
    ana = com_ia(relogio)
    resposta = _chat(ana)
    assert (resposta["provedor"], resposta["avisoIa"], resposta["perguntasRestantes"]) == (
        "roteiro",
        AVISO_IA_FALHOU,
        3,
    )


def test_sem_chave_continua_503_com_frase_fixa(motores_falsos, caplog: pytest.LogCaptureFixture) -> None:
    """Quem usa não vê o nome da variável nem do arquivo de configuração; quem opera lê o motivo no log (E6b)."""
    app.dependency_overrides[configuracao] = lambda: Configuracao(modo="real", llm_provedor="claude")
    corpo = {"mensagens": [{"papel": "usuario", "texto": "oi"}], "aceiteIa": VERSAO_AVISO_IA}
    with caplog.at_level(logging.ERROR, logger="contaai"):
        r = TestClient(app).post("/chat", json=corpo)
    assert r.status_code == 503 and r.json()["detail"] == MENSAGEM_IA_NAO_CONFIGURADA
    assert "CONTAAI" not in r.text and ".env" not in r.text
    assert "CONTAAI_LLM_CHAVE" in caplog.text


def test_a_cota_sai_junto_com_a_conta(ia) -> None:
    _, relogio = ia
    ana = com_ia(relogio)
    _chat(ana)
    assert ana.post("/conta/excluir", json={"senha": "cavalo bateria grampo"}).status_code == 204
    with dependencias.contas(configuracao()).banco.transacao() as c:
        assert c.execute("SELECT count(*) FROM uso_do_chat").fetchone()[0] == 0


# -- o consentimento e o token ------------------------------------------------------------------------------


def test_sem_o_aceite_nada_vai_a_ia(ia) -> None:
    api, relogio = ia
    ana = com_conta(relogio)  # sem o aceite gravado; a caixa da demonstração não vale para a conta
    r = _chat(ana)
    assert (r["provedor"], r["avisoIa"]) == ("roteiro", AVISO_SEM_ACEITE)
    assert _chat(TestClient(app), aceite=None)["avisoIa"] == AVISO_SEM_ACEITE
    assert api.chamadas == 0
    # Aceitar e retirar (LGPD, art. 8º, § 5º): vale na hora.
    conta = ana.post("/conta/ia", json={"aceiteIa": VERSAO_AVISO_IA}).json()
    assert conta["aceiteIa"]["versao"] == VERSAO_AVISO_IA and conta["avisoIa"] == TEXTO_AVISO_IA
    assert _chat(ana)["provedor"] == "claude"
    assert ana.post("/conta/ia/retirar").json()["aceiteIa"] is None
    assert _chat(ana)["provedor"] == "roteiro" and api.chamadas == 1
    r = ana.post("/conta/ia", json={"aceiteIa": "2020-01-01"})
    assert r.status_code == 422


def test_o_chat_nao_precisa_do_token_da_demonstracao(motores_falsos, monkeypatch: pytest.MonkeyPatch) -> None:
    """Nem com a conta, nem sem ela, nem no espaço (2026-11-30). O token segue para mudar a demonstração."""
    from pydantic import SecretStr

    relogio = Relogio()
    for modulo in (rotas_agente, dependencias):
        monkeypatch.setattr(modulo, "agora_utc", relogio)
    from app.api.rotas import contas as rotas_contas

    monkeypatch.setattr(rotas_contas, "agora_utc", relogio)
    app.dependency_overrides[configuracao] = lambda: Configuracao(modo="real", token_demo=SecretStr("segredo-da-demo"))
    assert TestClient(app).post("/demo/restaurar", headers={"X-ContaAI-Token": "segredo-da-demo"}).status_code == 200
    ana = com_conta(relogio)
    assert ana.post("/chat", json={"mensagens": [{"papel": "usuario", "texto": "oi"}]}).status_code == 200
    anonimo = TestClient(app)
    assert anonimo.post("/chat", json={"mensagens": [{"papel": "usuario", "texto": "oi"}]}).status_code == 200
    espaco = anonimo.post("/espacos").json()["id"]
    r = ana.post(
        "/chat", json={"mensagens": [{"papel": "usuario", "texto": "oi"}]}, headers={"X-ContaAI-Espaco": espaco}
    )
    assert r.status_code == 200  # no espaço vale a regra da demonstração, que também não pede o token
    assert anonimo.post("/demo/restaurar").status_code == 401
