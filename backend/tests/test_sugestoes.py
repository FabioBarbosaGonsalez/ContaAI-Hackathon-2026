"""As sugestões do contador (3c-B, etapa 7; ADR 0019): o contador só sugere (decisão 3), e quem edita aceita ou
recusa. Aceitar lança o preço ou a classificação e marca a sugestão numa transação só."""

from __future__ import annotations

from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.api.dependencias import RECUSA_EDICAO
from app.api.rotas.sugestoes import RECUSA_SUGERIR
from app.classificacao.candidatos import FORA_DAS_CANDIDATAS
from app.main import app
from app.sugestoes import AUTOR_QUE_SAIU, MAX_PENDENTES
from tests import test_organizacao
from tests.test_contas import SENHA
from tests.test_empresa_propria import NUMERICO, criar_item
from tests.test_organizacao import BIA, _ok

# As fixtures da organização (a Ana com a empresa e a Bia como contadora), as mesmas de test_organizacao.
real = test_organizacao.real
ana_e_bia = test_organizacao.ana_e_bia


def _sugerir(c: TestClient, status: int = 201, **kw: Any) -> dict[str, Any]:
    corpo = {"cnpj": NUMERICO, "motivo": "A margem ficou abaixo da meta com o custo novo."} | kw
    return _ok(c.post("/sugestoes", json=corpo), status)


def _catalogo(c: TestClient) -> dict[str, Any]:
    return {i["id"]: i for i in _ok(c.get("/catalogo", params={"cnpj": NUMERICO}))["itens"]}


def test_o_preco_sugerido_so_muda_quando_a_dona_aceita(ana_e_bia) -> None:
    ana, bia = ana_e_bia
    item = criar_item(ana)["item"]["id"]
    antes = _catalogo(ana)[item]["precoVenda"]
    feita = _sugerir(bia, itemId=item, valorUnitario="9.90")
    assert (feita["situacao"], feita["tipo"], feita["autor"], feita["decididaEm"]) == ("pendente", "preco", BIA, None)
    assert _catalogo(ana)[item]["precoVenda"] == antes  # sugerir não muda nada

    lista = _ok(ana.get("/sugestoes", params={"cnpj": NUMERICO}))
    assert [s["id"] for s in lista["sugestoes"]] == [feita["id"]] and "nada muda" in lista["aviso"]
    aceita = _ok(ana.post(f"/sugestoes/{feita['id']}/aceitar", json={"cnpj": NUMERICO}))
    assert aceita["situacao"] == "aceita" and aceita["decididaEm"] is not None
    assert _catalogo(ana)[item]["precoVenda"] == "9.90"
    r = ana.post(f"/sugestoes/{feita['id']}/aceitar", json={"cnpj": NUMERICO})
    assert r.status_code == 409 and r.json()["detail"] == "Esta sugestão já foi decidida."


def test_aceitar_um_preco_igual_ao_atual_nao_marca_a_sugestao(ana_e_bia) -> None:
    """A transação é uma só: o 409 do preço igual desfaz a marca de aceita."""
    ana, bia = ana_e_bia
    item = criar_item(ana)["item"]
    feita = _sugerir(bia, itemId=item["id"], valorUnitario=item["precoVenda"])
    r = ana.post(f"/sugestoes/{feita['id']}/aceitar", json={"cnpj": NUMERICO})
    assert r.status_code == 409 and "preço de venda atual" in r.json()["detail"]
    assert _ok(ana.get("/sugestoes", params={"cnpj": NUMERICO}))["sugestoes"][0]["situacao"] == "pendente"
    _ok(ana.post(f"/sugestoes/{feita['id']}/recusar", json={"cnpj": NUMERICO}))


def test_a_classificacao_sugerida_passa_pelos_dados_abertos(ana_e_bia) -> None:
    ana, bia = ana_e_bia
    arroz = criar_item(ana, ncm="10063021", cClassTrib="200003", descricao="Arroz 5 kg", codigoFornecedor="ARZ")
    item = arroz["item"]["id"]
    r = bia.post(
        "/sugestoes",
        json={"cnpj": NUMERICO, "itemId": item, "cClassTrib": "999999", "motivo": "Confira a classificação."},
    )
    assert r.status_code == 422 and r.json()["detail"] == FORA_DAS_CANDIDATAS
    feita = _sugerir(bia, itemId=item, cClassTrib="000001")
    _ok(ana.post(f"/sugestoes/{feita['id']}/aceitar", json={"cnpj": NUMERICO}))
    assert _catalogo(ana)[item]["cClassTrib"] == "000001"
    arquivo = _ok(ana.post("/conta/dados", json={"senha": SENHA}))
    empresa = arquivo["organizacoes"][0]["empresas"][0]
    assert "Sugerida pelo contador." in empresa["classificacoes"][-1]["fonte"]
    assert [(s["tipo"], s["situacao"]) for s in empresa["sugestoes"]] == [("classificacao", "aceita")]
    assert "autor" not in empresa["sugestoes"][0]  # o e-mail do contador é dado dele


def test_so_o_contador_sugere_e_so_quem_edita_decide(ana_e_bia) -> None:
    ana, bia = ana_e_bia
    item = criar_item(ana)["item"]["id"]
    r = ana.post("/sugestoes", json={"cnpj": NUMERICO, "itemId": item, "valorUnitario": "7", "motivo": "x"})
    assert (r.status_code, r.json()["detail"]) == (403, RECUSA_SUGERIR)
    feita = _sugerir(bia, itemId=item, valorUnitario="7.50")
    for acao in ("aceitar", "recusar"):
        r = bia.post(f"/sugestoes/{feita['id']}/{acao}", json={"cnpj": NUMERICO})
        assert (r.status_code, r.json()["detail"]) == (403, RECUSA_EDICAO)
    assert _ok(bia.get("/sugestoes", params={"cnpj": NUMERICO}))["sugestoes"][0]["situacao"] == "pendente"
    recusada = _ok(ana.post(f"/sugestoes/{feita['id']}/recusar", json={"cnpj": NUMERICO}))
    assert recusada["situacao"] == "recusada"
    assert _catalogo(ana)[item]["precoVenda"] != "7.50"


def test_sem_cookie_o_401_nao_abre_o_banco_da_demonstracao(real, monkeypatch: pytest.MonkeyPatch) -> None:
    """#183, BK-2: antes, sem cookie, a rota migrava e lia o banco da demonstração só para devolver o 401."""
    from app.api import dependencias

    def nao_chame(*_: object) -> None:
        raise AssertionError("abriu o banco da demonstração")

    monkeypatch.setattr(dependencias, "repositorio", nao_chame)
    r = TestClient(app, base_url="https://testserver").get("/sugestoes", params={"cnpj": NUMERICO})
    assert r.status_code == 401 and r.json()["detail"] == "Entre com a sua conta."


def test_sem_conta_ou_fora_da_empresa_nada_feito(ana_e_bia, real) -> None:
    _, bia = ana_e_bia
    anonimo = TestClient(app, base_url="https://testserver")
    assert anonimo.get("/sugestoes", params={"cnpj": NUMERICO}).status_code == 401
    # O espaço de avaliação não tem contador: o header não muda o banco da rota.
    espaco = TestClient(app).post("/espacos").json()["id"]
    assert anonimo.get("/sugestoes", params={"cnpj": NUMERICO}, headers={"X-ContaAI-Espaco": espaco}).status_code == 401
    r = bia.get("/sugestoes", params={"cnpj": "12ABC34501DE35"})
    assert r.status_code == 404
    r = bia.post("/sugestoes", json={"cnpj": NUMERICO, "itemId": "nao-existe", "valorUnitario": "1", "motivo": "x"})
    assert r.status_code == 404


def test_um_dos_dois_o_motivo_e_o_teto_de_pendentes(ana_e_bia) -> None:
    ana, bia = ana_e_bia
    item = criar_item(ana)["item"]["id"]
    for corpo in ({}, {"valorUnitario": "1", "cClassTrib": "000001"}):
        r = bia.post("/sugestoes", json={"cnpj": NUMERICO, "itemId": item, "motivo": "x"} | corpo)
        assert r.status_code == 422, corpo
    r = bia.post("/sugestoes", json={"cnpj": NUMERICO, "itemId": item, "valorUnitario": "1", "motivo": "a\nb"})
    assert r.status_code == 422  # sem caractere de controle
    for i in range(MAX_PENDENTES):
        _sugerir(bia, itemId=item, valorUnitario=f"{i + 1}.00")
    assert "sugestões pendentes" in _sugerir(bia, 409, itemId=item, valorUnitario="99")["detail"]


def test_arquivar_o_item_fecha_as_sugestoes_pendentes_dele(ana_e_bia) -> None:
    """Sem o item no catálogo, ninguém decidiria: a pendente não fica contando no Painel nem no teto (E1)."""
    ana, bia = ana_e_bia
    item = criar_item(ana)["item"]["id"]
    outro = criar_item(ana, descricao="Outro item", codigoFornecedor="OUTRO")["item"]["id"]
    aceita = _sugerir(bia, itemId=item, valorUnitario="7.70")
    _ok(ana.post(f"/sugestoes/{aceita['id']}/aceitar", json={"cnpj": NUMERICO}))
    pendente = _sugerir(bia, itemId=item, valorUnitario="8.80")
    do_outro = _sugerir(bia, itemId=outro, valorUnitario="9.90")
    _ok(ana.post(f"/catalogo/{item}/arquivar", json={"cnpj": NUMERICO}))
    situacoes = {s["id"]: s for s in _ok(ana.get("/sugestoes", params={"cnpj": NUMERICO}))["sugestoes"]}
    assert situacoes[pendente["id"]]["situacao"] == "recusada" and situacoes[pendente["id"]]["decididaEm"]
    assert situacoes[aceita["id"]]["situacao"] == "aceita"  # a decidida fica como estava
    assert situacoes[do_outro["id"]]["situacao"] == "pendente"  # a do outro item, também
    r = ana.post(f"/sugestoes/{pendente['id']}/aceitar", json={"cnpj": NUMERICO})
    assert r.status_code == 409 and r.json()["detail"] == "Esta sugestão já foi decidida."


def test_o_contador_que_exclui_a_conta_vira_contador_que_saiu(ana_e_bia) -> None:
    ana, bia = ana_e_bia
    item = criar_item(ana)["item"]["id"]
    _sugerir(bia, itemId=item, valorUnitario="8.80")
    _ok(bia.post("/conta/excluir", json={"senha": SENHA}), 204)
    sugestao = _ok(ana.get("/sugestoes", params={"cnpj": NUMERICO}))["sugestoes"][0]
    assert sugestao["autor"] == AUTOR_QUE_SAIU and sugestao["situacao"] == "pendente"
