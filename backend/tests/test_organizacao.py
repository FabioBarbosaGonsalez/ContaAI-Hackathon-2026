"""A organização (3c-B, etapas 2 a 5; ADR 0019): a migração 0003 do contas.db, os convites, o seletor, os
integrantes, a posse e a saída. O contador entra por convite e só sugere (decisão 3)."""

from __future__ import annotations

import shutil
import sqlite3
from datetime import timedelta
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from httpx import Response

from app.api import dependencias
from app.api.rotas import contas as rotas_contas
from app.api.rotas import organizacao as rotas_organizacao
from app.config import configuracao
from app.contas.servico import CONVITE_NAO_ACHADO, MAX_INTEGRANTES, PASTA_MIGRACOES, Contas
from app.main import app
from tests.test_contas import INICIO, SENHA, Relogio, codigo
from tests.test_empresa_propria import ALFANUMERICO, NUMERICO, cadastrar, com_conta, corpo_item

ANA, BIA, CAIO = "ana@exemplo.com.br", "bia@exemplo.com.br", "caio@exemplo.com.br"


@pytest.fixture
def real(motores_falsos, monkeypatch: pytest.MonkeyPatch) -> Relogio:
    r = Relogio()
    for modulo in (rotas_contas, rotas_organizacao, dependencias):
        monkeypatch.setattr(modulo, "agora_utc", r)
    assert TestClient(app).post("/demo/restaurar").status_code == 200
    return r


def _ok(r: Response, status: int = 200) -> dict[str, Any]:
    assert r.status_code == status, r.text
    return dict(r.json()) if r.content else {}


def _sql(comando: str, *valores: object) -> list[sqlite3.Row]:
    with dependencias.contas(configuracao()).banco.transacao(escrita=True) as conexao:
        return list(conexao.execute(comando, valores).fetchall())


def _convidar(dona: TestClient, email: str, papel: str = "contador", status: int = 201) -> dict[str, Any]:
    return _ok(dona.post("/organizacao/convites", json={"email": email, "papel": papel}), status)


def _aceitar(c: TestClient, codigo_: str, status: int = 200) -> dict[str, Any]:
    return _ok(c.post("/convites/aceitar", json={"codigo": codigo_}), status)


def _conta(c: TestClient) -> dict[str, Any]:
    return _ok(c.get("/conta"))


def _cookie(r: Response) -> str:
    return next(h for h in r.headers.get_list("set-cookie") if h.startswith("__Host-contaai_sessao="))


@pytest.fixture
def ana_e_bia(real) -> tuple[TestClient, TestClient]:
    """A Ana com a empresa cadastrada; a Bia com a conta dela, entrando como contadora pela organização da Ana."""
    ana = com_conta(real, ANA)
    cadastrar(ana)
    bia = com_conta(real, BIA)
    real.andar(minutes=1)  # a ordem "a mais antiga primeiro" não depende de empate
    _aceitar(bia, _convidar(ana, BIA)["codigo"])
    return ana, bia


# -- etapa 2: a migração 0003 ------------------------------------------------------------------------------


def test_a_migracao_0003_preserva_os_membros_e_aceita_o_contador(tmp_path: Path) -> None:
    antigas = tmp_path / "migracoes"
    antigas.mkdir()
    for nome in ("0001_contas.sql", "0002_termos.sql"):
        shutil.copy(PASTA_MIGRACOES / nome, antigas / nome)
    caminho = tmp_path / "contas.db"
    from app.persistencia.banco import Banco

    Banco(caminho, antigas).migrar()
    with sqlite3.connect(caminho) as b:
        b.execute("INSERT INTO organizacoes VALUES ('o1', 'Org', '2026-11-01')")
        b.execute(
            "INSERT INTO usuarios (id, email, senha_hash, situacao, criado_em) VALUES ('u1', 'a@b.cd', 'h', 'ativa', 'x')"
        )
        b.execute("INSERT INTO membros VALUES ('o1', 'u1', 'dono', '2026-11-01')")
        b.execute("INSERT INTO sessoes VALUES ('s', 'u1', 'o1', 'x', 'x', 'x')")
        with pytest.raises(sqlite3.IntegrityError):
            b.execute("INSERT INTO membros VALUES ('o1', 'u1', 'contador', 'x')")
    Contas(caminho)  # aplica a 0003
    with sqlite3.connect(caminho) as b:
        assert b.execute("SELECT organizacao_id, usuario_id, papel FROM membros").fetchall() == [("o1", "u1", "dono")]
        assert b.execute("SELECT count(*) FROM sessoes").fetchone() == (1,)  # o DROP não apagou em cascata
        b.execute("UPDATE membros SET papel = 'contador'")
        with pytest.raises(sqlite3.IntegrityError):
            b.execute("UPDATE membros SET papel = 'chefe'")
        indices = {r[0] for r in b.execute("SELECT name FROM sqlite_master WHERE type = 'index'")}
        assert {"membros_usuario", "convites_email"} <= indices
        assert b.execute("PRAGMA foreign_key_check").fetchall() == []


# -- etapa 3: convites -------------------------------------------------------------------------------------


def test_o_convite_vale_uma_vez_e_a_pessoa_entra_como_contadora(real) -> None:
    ana = com_conta(real, ANA)
    cadastrar(ana)
    org_ana = _conta(ana)["organizacao"]["id"]
    feito = _convidar(ana, BIA)
    assert feito["papel"] == "contador" and len(feito["codigo"]) == 43
    assert feito["expiraEm"].startswith((INICIO + timedelta(days=7)).date().isoformat())
    # O banco só tem o hash; a lista não mostra o código.
    assert _sql("SELECT count(*) FROM convites WHERE hash = ?", feito["codigo"])[0][0] == 0
    lista = _ok(ana.get("/organizacao/convites"))["convites"]
    assert [v["email"] for v in lista] == [BIA] and "codigo" not in lista[0]

    bia = com_conta(real, BIA)
    aberto = _ok(bia.post("/convites/abrir", json={"codigo": feito["codigo"]}))
    assert aberto == {"organizacao": "Escritório da Ana", "papel": "contador", "expiraEm": feito["expiraEm"]}
    r = bia.post("/convites/aceitar", json={"codigo": feito["codigo"]})
    conta = _ok(r)
    assert "__Host-contaai_sessao=" in _cookie(r)  # token novo
    assert conta["organizacao"] == {"id": org_ana, "nome": "Escritório da Ana", "papel": "contador"}
    assert conta["empresas"] == [NUMERICO]
    assert sorted((o["papel"], o["empresas"]) for o in conta["organizacoes"]) == [
        ("contador", [NUMERICO]),
        ("dono", []),
    ]
    # O link não vale de novo, e a lista de pendentes fica vazia.
    _ok(bia.post("/convites/abrir", json={"codigo": feito["codigo"]}), 404)
    assert _ok(ana.get("/organizacao/convites"))["convites"] == []


def test_o_link_com_outra_conta_vencido_ou_cancelado_da_o_mesmo_404(real) -> None:
    ana = com_conta(real, ANA)
    caio = com_conta(real, CAIO)
    feito = _convidar(ana, BIA)
    # Outra conta: o mesmo 404 de um código que não existe (o link vazado não revela a organização).
    r = caio.post("/convites/abrir", json={"codigo": feito["codigo"]})
    assert r.status_code == 404 and r.json()["detail"] == CONVITE_NAO_ACHADO
    assert caio.post("/convites/aceitar", json={"codigo": "A" * 43}).json()["detail"] == CONVITE_NAO_ACHADO
    # Sem a conta: 401.
    assert (
        TestClient(app, base_url="https://testserver")
        .post("/convites/abrir", json={"codigo": feito["codigo"]})
        .status_code
        == 401
    )
    # Cancelado.
    ana.post(f"/organizacao/convites/{feito['id']}/cancelar").raise_for_status()
    bia = com_conta(real, BIA)
    _ok(bia.post("/convites/abrir", json={"codigo": feito["codigo"]}), 404)
    _ok(ana.post(f"/organizacao/convites/{feito['id']}/cancelar"), 404)
    # Vencido: 7 dias depois. A sessão da Bia (8 h) já acabou, então ela entra de novo.
    outro = _convidar(ana, BIA)
    real.andar(days=7)
    bia = com_conta_de_novo(real, BIA)
    _ok(bia.post("/convites/abrir", json={"codigo": outro["codigo"]}), 404)
    assert _sql("SELECT count(*) FROM convites")[0][0] == 0  # o vencido sai do banco


def test_convite_novo_para_o_mesmo_email_substitui_o_anterior_e_os_limites(real) -> None:
    ana = com_conta(real, ANA)
    primeiro = _convidar(ana, BIA)
    segundo = _convidar(ana, "BIA@Exemplo.com.br", "membro")  # o mesmo e-mail, normalizado
    assert segundo["email"] == BIA
    assert [v["papel"] for v in _ok(ana.get("/organizacao/convites"))["convites"]] == ["membro"]
    bia = com_conta(real, BIA)
    _ok(bia.post("/convites/abrir", json={"codigo": primeiro["codigo"]}), 404)
    assert _aceitar(bia, segundo["codigo"])["organizacao"]["papel"] == "membro"
    # Quem já faz parte e a própria dona não são convidados.
    assert _convidar(ana, BIA, status=409)["detail"] == "Esta pessoa já faz parte da organização."
    _convidar(ana, ANA, status=409)
    # O teto de pessoas conta os convites pendentes (a Ana e a Bia já são 2).
    for i in range(MAX_INTEGRANTES - 2):
        _convidar(ana, f"pessoa{i}@exemplo.com.br")
    assert "contando os convites pendentes" in _convidar(ana, "mais@exemplo.com.br", status=409)["detail"]


def test_so_a_dona_convida_e_ve_os_integrantes(ana_e_bia) -> None:
    ana, bia = ana_e_bia
    for metodo, url, corpo in (
        ("POST", "/organizacao/convites", {"email": CAIO, "papel": "membro"}),
        ("GET", "/organizacao/convites", None),
        ("GET", "/organizacao/integrantes", None),
        ("POST", "/organizacao/posse", {"integrante": "a" * 32}),
        ("POST", f"/organizacao/integrantes/{'a' * 32}/remover", None),
    ):
        r = bia.request(metodo, url, json=corpo)
        assert r.status_code == 403, (url, r.text)
        assert r.json()["detail"] == rotas_organizacao.RECUSA_ADMINISTRAR
    integrantes = _ok(ana.get("/organizacao/integrantes"))["integrantes"]
    assert [(i["email"], i["papel"], i["voce"]) for i in integrantes] == [(ANA, "dono", True), (BIA, "contador", False)]


def test_a_contadora_le_e_nao_muda_os_dados_da_empresa(ana_e_bia) -> None:
    _, bia = ana_e_bia
    assert bia.get("/catalogo", params={"cnpj": NUMERICO}).status_code == 200
    assert bia.get(f"/empresas/{NUMERICO}").status_code == 200
    r = bia.post("/catalogo/itens", json=corpo_item())
    assert r.status_code == 403 and r.json()["detail"] == dependencias.RECUSA_EDICAO
    assert bia.patch(f"/empresas/{NUMERICO}", json={"razaoSocial": "Outra Ltda"}).status_code == 403


# -- etapa 4: integrantes, posse e saída -------------------------------------------------------------------


def test_tirar_alguem_acaba_com_a_sessao_dele_na_hora(ana_e_bia) -> None:
    ana, bia = ana_e_bia
    id_bia = _sql("SELECT id FROM usuarios WHERE email = ?", BIA)[0][0]
    _ok(ana.post(f"/organizacao/integrantes/{id_bia}/remover"), 204)
    assert bia.get("/conta").status_code == 401  # a sessão dela na organização da Ana saiu do banco
    assert _sql("SELECT count(*) FROM membros WHERE usuario_id = ?", id_bia)[0][0] == 1  # a dela continua
    id_ana = _sql("SELECT id FROM usuarios WHERE email = ?", ANA)[0][0]
    assert ana.post(f"/organizacao/integrantes/{id_ana}/remover").status_code == 409
    assert ana.post(f"/organizacao/integrantes/{id_bia}/remover").status_code == 404


def test_a_posse_so_vai_para_um_membro(real) -> None:
    ana = com_conta(real, ANA)
    bia, caio = com_conta(real, BIA), com_conta(real, CAIO)
    _aceitar(bia, _convidar(ana, BIA, "contador")["codigo"])
    _aceitar(caio, _convidar(ana, CAIO, "membro")["codigo"])
    ids = {i["email"]: i["id"] for i in _ok(ana.get("/organizacao/integrantes"))["integrantes"]}
    r = ana.post("/organizacao/posse", json={"integrante": ids[BIA]})
    assert r.status_code == 422 and "contador só sugere" in r.json()["detail"]
    _ok(ana.post("/organizacao/posse", json={"integrante": ids[CAIO]}), 204)
    assert _conta(ana)["organizacao"]["papel"] == "membro"  # a sessão lê o papel novo
    assert _conta(caio)["organizacao"]["papel"] == "dono"
    assert ana.get("/organizacao/integrantes").status_code == 403


def test_sair_da_organizacao_e_as_regras_da_saida(ana_e_bia, real) -> None:
    ana, bia = ana_e_bia
    # A Ana é a única que segura a organização (a Bia é contadora): não sai, e a única dela também não.
    assert ana.post("/organizacao/sair").status_code == 409
    # A Bia sai: a sessão passa para a organização dela, com token novo.
    r = bia.post("/organizacao/sair")
    conta = _ok(r)
    assert conta["organizacao"]["papel"] == "dono" and len(conta["organizacoes"]) == 1
    assert "__Host-contaai_sessao=" in _cookie(r)
    r = bia.post("/organizacao/sair")
    assert r.status_code == 409 and "única organização" in r.json()["detail"]
    # A dona única com um membro precisa passar a posse antes.
    caio = com_conta(real, CAIO)
    _aceitar(caio, _convidar(ana, CAIO, "membro")["codigo"])
    org_caio = next(o["id"] for o in _conta(caio)["organizacoes"] if o["papel"] == "dono")
    _ok(ana.post("/organizacao/sair"), 409)
    assert _conta(caio)["organizacao"]["id"] != org_caio  # o Caio está na da Ana


# -- etapa 5: o seletor ------------------------------------------------------------------------------------


def test_o_seletor_troca_a_organizacao_com_token_novo_e_o_mesmo_limite(ana_e_bia, real) -> None:
    _, bia = ana_e_bia
    conta = _conta(bia)
    propria = next(o for o in conta["organizacoes"] if o["papel"] == "dono")
    antigo = bia.cookies.get("__Host-contaai_sessao")
    real.andar(minutes=10)
    r = bia.post("/conta/organizacao", json={"organizacao": propria["id"]})
    nova = _ok(r)
    assert nova["organizacao"]["id"] == propria["id"] and nova["empresas"] == []
    assert nova["sessaoExpiraEm"] == conta["sessaoExpiraEm"]  # a troca não estica as 8 h
    velho = TestClient(app, base_url="https://testserver", headers={"Origin": "http://localhost:3000"})
    velho.cookies.set("__Host-contaai_sessao", antigo or "")
    assert velho.get("/conta").status_code == 401  # o token antigo morreu
    # Organização de que a Bia não faz parte: o 404 de uma que não existe.
    r = bia.post("/conta/organizacao", json={"organizacao": "f" * 32})
    assert r.status_code == 404 and r.json()["detail"] == "Organização não encontrada."


# -- a exclusão com o contador ---------------------------------------------------------------------------


def test_a_dona_que_so_tem_contador_exclui_a_conta_e_a_organizacao_sai(ana_e_bia) -> None:
    ana, bia = ana_e_bia
    org_ana = _conta(ana)["organizacao"]["id"]
    _ok(ana.post("/conta/excluir", json={"senha": SENHA}), 204)  # a contadora não prende a organização
    assert _sql("SELECT count(*) FROM organizacoes WHERE id = ?", org_ana)[0][0] == 0
    assert bia.get("/conta").status_code == 401  # a sessão dela lá saiu em cascata
    assert not (configuracao().pasta_organizacoes / f"{org_ana}.db").exists()


def test_excluir_a_empresa_tira_o_contador(ana_e_bia) -> None:
    ana, bia = ana_e_bia
    corpo = {"senha": SENHA, "cnpjConfirmacao": NUMERICO}
    _ok(ana.post(f"/empresas/{NUMERICO}/excluir", json=corpo), 204)
    assert bia.get("/conta").status_code == 401
    assert _sql("SELECT count(*) FROM membros WHERE papel = 'contador'")[0][0] == 0


def test_o_arquivo_dos_dados_da_contadora_nao_leva_as_empresas_do_cliente(ana_e_bia) -> None:
    _, bia = ana_e_bia
    arquivo = _ok(bia.post("/conta/dados", json={"senha": SENHA}))
    papeis = {o["papel"]: o["empresas"] for o in arquivo["organizacoes"]}
    assert papeis == {"dono": [], "contador": []}


# -- etapa 6: o painel do contador ------------------------------------------------------------------------


def test_o_painel_da_contadora_junta_as_empresas_dos_clientes(ana_e_bia, real) -> None:
    ana, bia = ana_e_bia
    caio = com_conta(real, CAIO)
    cadastrar(caio, ALFANUMERICO, razaoSocial="Armazém do Caio Ltda")
    real.andar(minutes=1)
    _aceitar(bia, _convidar(caio, BIA)["codigo"])
    painel = _ok(bia.get("/contador/painel"))
    linhas = {e["empresa"]["cnpj"]: (e["organizacao"], e["papel"]) for e in painel["empresas"]}
    org_ana, org_caio = _conta(ana)["organizacao"]["id"], _conta(caio)["organizacao"]["id"]
    assert linhas == {NUMERICO: (org_ana, "contador"), ALFANUMERICO: (org_caio, "contador")}
    # A Ana vê só a dela, com o papel de dona; quem sai da carteira some do painel da contadora.
    assert [(e["empresa"]["cnpj"], e["papel"]) for e in _ok(ana.get("/contador/painel"))["empresas"]] == [
        (NUMERICO, "dono")
    ]
    id_bia = _sql("SELECT id FROM usuarios WHERE email = ?", BIA)[0][0]
    _ok(caio.post(f"/organizacao/integrantes/{id_bia}/remover"), 204)
    bia = com_conta_de_novo(real, BIA)
    assert [e["empresa"]["cnpj"] for e in _ok(bia.get("/contador/painel"))["empresas"]] == [NUMERICO]


def com_conta_de_novo(relogio: Relogio, email: str) -> TestClient:
    """Entra de novo numa conta que já existe (a sessão anterior pode ter saído do banco)."""
    c = TestClient(app, base_url="https://testserver", headers={"Origin": "http://localhost:3000"})
    segredo = _sql("SELECT segredo FROM segundo_fator f JOIN usuarios u ON u.id = f.usuario_id WHERE email = ?", email)
    c.post("/sessoes", json={"email": email, "senha": SENHA}).raise_for_status()
    relogio.andar(seconds=30)  # o código do passo anterior já foi usado
    c.post("/sessoes/codigo", json={"codigo": codigo(segredo[0][0], relogio.agora)}).raise_for_status()
    return c


# -- os termos novos (3c-B, etapa 9) ----------------------------------------------------------------------


def test_quem_aceitou_a_versao_antiga_aceita_a_nova(real) -> None:
    from app.contas.termos import MENSAGEM_VERSAO_ANTIGA, VERSAO_TERMOS

    ana = com_conta(real, ANA)
    assert _conta(ana)["termosAtuais"] is True
    _sql("UPDATE usuarios SET termos_versao = '2026-11-26'")  # quem se cadastrou antes da versão nova
    assert _conta(ana)["termosAtuais"] is False
    r = ana.post("/conta/termos", json={"termosAceitos": "2026-11-26"})
    assert r.status_code == 422 and MENSAGEM_VERSAO_ANTIGA in r.text
    real.andar(minutes=1)
    conta = _ok(ana.post("/conta/termos", json={"termosAceitos": VERSAO_TERMOS}))
    assert conta["termosAtuais"] is True and conta["termos"]["versao"] == VERSAO_TERMOS
    assert conta["termos"]["aceitosEm"].startswith(real.agora.date().isoformat())
