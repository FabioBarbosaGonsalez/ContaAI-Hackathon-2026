"""Travamento da conta por terceiros (#180, ADR 0015): a espera de quem já entrou de uma origem é a do par conta e
origem; de uma origem desconhecida, continua a da conta inteira (a defesa contra força bruta distribuída de antes).

A origem é o IP pela regra de `app.seguranca.origem_da_conexao` (no IPv6, o bloco /64). Nos testes do serviço ela vem pronta.
"""

from __future__ import annotations

import threading
import time
from datetime import datetime, timedelta

import pytest
from fastapi.testclient import TestClient

from app.contas import senha, totp
from app.contas.servico import (
    ESPERA_MAXIMA_S,
    FALHAS_PARA_BLOQUEAR,
    MAX_ORIGENS_POR_CONTA,
    AguardeParaTentar,
    ContaBloqueada,
    Contas,
    EntradaRecusada,
    _OrigensConhecidas,
)
from app.contas.termos import VERSAO_TERMOS
from app.main import app
from tests.test_contas import INICIO, ORIGEM, SENHA, Relogio, codigo, conta_ativa
from tests.test_contas import real as real  # noqa: F401 - fixture reaproveitada
from tests.test_contas import relogio as relogio  # noqa: F401 - fixture reaproveitada

EMAIL = "ana@exemplo.com.br"
CASA = "203.0.113.7"  # onde a Ana costuma entrar
INTRUSO = "198.51.100.9"  # quem sabe o e-mail dela
OUTRA = "192.0.2.44"  # uma rede onde ela nunca entrou
ERRADA = "senha errada demais"


def _conta(tmp_path) -> tuple[Contas, str]:
    servico = Contas(tmp_path / "contas.db")
    feito = servico.cadastrar(EMAIL, SENHA, "Ana", VERSAO_TERMOS, INICIO)
    servico.ativar(feito.passe, codigo(feito.segredo, INICIO), INICIO, origem=CASA)
    return servico, feito.segredo


def _entrar_de_vez(servico: Contas, segredo: str, origem: str | None, quando: datetime) -> None:
    entrada = servico.entrar(EMAIL, SENHA, quando, origem=origem)
    servico.confirmar_codigo(entrada.passe, codigo(segredo, quando, passos=1), None, quando, origem=origem)


def _falhas(servico: Contas, origem: str | None, n: int, quando: datetime, email: str = EMAIL) -> None:
    for _ in range(n):
        with pytest.raises(EntradaRecusada):
            servico.entrar(email, ERRADA, quando, origem=origem)


def test_intruso_nao_faz_a_dona_esperar_na_origem_conhecida(tmp_path) -> None:
    servico, _ = _conta(tmp_path)  # ativou de CASA: a origem fica conhecida
    _falhas(servico, INTRUSO, 5, INICIO)
    with pytest.raises(AguardeParaTentar):
        servico.entrar(EMAIL, SENHA, INICIO, origem=INTRUSO)
    assert servico.entrar(EMAIL, SENHA, INICIO, origem=CASA)


def test_origem_desconhecida_continua_com_a_espera_da_conta(tmp_path) -> None:
    """A força bruta distribuída não ganha nada: de onde a dona nunca entrou, as falhas de todas as origens somam."""
    servico, _ = _conta(tmp_path)
    for ip in ("198.51.100.1", "198.51.100.2", "198.51.100.3", "198.51.100.4", "198.51.100.5"):
        _falhas(servico, ip, 1, INICIO)
    for origem in (OUTRA, None):
        with pytest.raises(AguardeParaTentar):
            servico.entrar(EMAIL, SENHA, INICIO, origem=origem)


def test_so_a_senha_certa_nao_torna_a_origem_conhecida(tmp_path) -> None:
    """Só a entrada completa (senha e código) faz a origem conhecida; a senha certa sozinha, não."""
    servico, _ = _conta(tmp_path)
    servico.entrar(EMAIL, SENHA, INICIO, origem=OUTRA)  # senha certa, sem o código
    _falhas(servico, INTRUSO, 5, INICIO)
    with pytest.raises(AguardeParaTentar):
        servico.entrar(EMAIL, SENHA, INICIO, origem=OUTRA)


def test_entrar_de_vez_torna_a_origem_conhecida(tmp_path) -> None:
    servico, segredo = _conta(tmp_path)
    _entrar_de_vez(servico, segredo, OUTRA, INICIO)
    _falhas(servico, INTRUSO, 5, INICIO)
    assert servico.entrar(EMAIL, SENHA, INICIO, origem=OUTRA)


def test_origem_conhecida_tem_a_propria_espera(tmp_path) -> None:
    """Errar de casa também espera: a mesma curva, contada no par conta e origem."""
    servico, _ = _conta(tmp_path)
    _falhas(servico, CASA, 5, INICIO)
    with pytest.raises(AguardeParaTentar) as espera:
        servico.entrar(EMAIL, SENHA, INICIO, origem=CASA)
    assert espera.value.espera_s == 31
    assert servico.entrar(EMAIL, SENHA, INICIO + timedelta(seconds=31), origem=CASA)


def test_bloqueio_em_cem_vale_tambem_para_a_origem_conhecida(tmp_path) -> None:
    """As 100 falhas (NIST 3.2.2) contam a conta inteira, de qualquer origem."""
    servico, _ = _conta(tmp_path)
    agora = INICIO
    for _ in range(FALHAS_PARA_BLOQUEAR):
        _falhas(servico, INTRUSO, 1, agora)
        agora += timedelta(seconds=ESPERA_MAXIMA_S + 1)
    with pytest.raises(ContaBloqueada):
        servico.entrar(EMAIL, SENHA, agora, origem=CASA)


def test_entrar_de_vez_zera_as_falhas_de_todas_as_origens(tmp_path) -> None:
    servico, segredo = _conta(tmp_path)
    _entrar_de_vez(servico, segredo, OUTRA, INICIO)
    _falhas(servico, CASA, 4, INICIO)
    depois = INICIO + timedelta(seconds=30)
    _entrar_de_vez(servico, segredo, OUTRA, depois)
    _falhas(servico, CASA, 4, depois)  # zerou: quatro de novo não dão espera
    assert servico.entrar(EMAIL, SENHA, depois, origem=CASA)


def test_a_dona_entrar_durante_o_ataque_nao_zera_a_espera_do_intruso(tmp_path) -> None:
    """Antes, durante a espera, nem a dona entrava, e o contador só zerava depois dela. Agora ela entra de casa; se
    isso zerasse a conta, o intruso ganharia 4 tentativas livres a cada entrada dela. A espera da conta que está
    correndo fica; só as origens zeram."""
    servico, segredo = _conta(tmp_path)
    _falhas(servico, INTRUSO, 5, INICIO)
    _entrar_de_vez(servico, segredo, CASA, INICIO)
    with pytest.raises(AguardeParaTentar):
        servico.entrar(EMAIL, ERRADA, INICIO, origem=INTRUSO)
    _falhas(servico, INTRUSO, 1, INICIO + timedelta(seconds=31))  # a 6ª: a espera dobra, não recomeça
    with pytest.raises(AguardeParaTentar) as espera:
        servico.entrar(EMAIL, ERRADA, INICIO + timedelta(seconds=31), origem=INTRUSO)
    assert espera.value.espera_s == 61


def test_senha_certa_de_casa_devolve_a_falha_reservada(tmp_path) -> None:
    """Como na conta (#147): a falha reservada antes do hash volta quando a senha está certa."""
    servico, _ = _conta(tmp_path)
    _falhas(servico, CASA, 4, INICIO)
    assert servico.entrar(EMAIL, SENHA, INICIO, origem=CASA)
    _falhas(servico, CASA, 1, INICIO)  # 5ª falha de casa: a espera começa agora, não antes
    with pytest.raises(AguardeParaTentar):
        servico.entrar(EMAIL, SENHA, INICIO, origem=CASA)


def test_rajada_de_casa_nao_fura_a_espera_do_par(tmp_path, monkeypatch: pytest.MonkeyPatch) -> None:
    servico, _ = _conta(tmp_path)
    _falhas(servico, CASA, 4, INICIO)
    original = senha.confere

    def confere_devagar(guardado: str, tentativa: str) -> bool:
        time.sleep(0.2)
        return original(guardado, tentativa)

    monkeypatch.setattr(senha, "confere", confere_devagar)
    resultados: list[str] = []

    def tentar() -> None:
        try:
            servico.entrar(EMAIL, ERRADA, INICIO, origem=CASA)
        except Exception as e:  # noqa: BLE001 - o teste conta o tipo de cada recusa
            resultados.append(type(e).__name__)

    rajada = [threading.Thread(target=tentar) for _ in range(6)]
    for t in rajada:
        t.start()
    for t in rajada:
        t.join()
    assert sorted(resultados) == ["AguardeParaTentar"] * 5 + ["EntradaRecusada"]


def test_codigo_errado_conta_no_par_e_na_conta(tmp_path) -> None:
    servico, _ = _conta(tmp_path)
    for _ in range(5):
        entrada = servico.entrar(EMAIL, SENHA, INICIO, origem=CASA)
        with pytest.raises(EntradaRecusada):
            servico.confirmar_codigo(entrada.passe, "000000", None, INICIO, origem=CASA)
    for origem in (CASA, OUTRA):
        with pytest.raises(AguardeParaTentar):
            servico.entrar(EMAIL, SENHA, INICIO, origem=origem)


def test_email_sem_conta_responde_igual_a_conta_para_quem_vem_de_fora(tmp_path) -> None:
    """Para o intruso, a conta e o e-mail sem conta seguem a mesma espera: a resposta não diz se a conta existe."""
    servico, _ = _conta(tmp_path)
    for email in (EMAIL, "ninguem@exemplo.com.br"):
        _falhas(servico, INTRUSO, 5, INICIO, email=email)
        with pytest.raises(AguardeParaTentar) as espera:
            servico.entrar(email, SENHA, INICIO, origem=INTRUSO)
        assert espera.value.espera_s == 31


def test_teto_de_origens_por_conta(tmp_path) -> None:
    """Cada conta guarda poucas origens; a usada há mais tempo sai e volta a ser desconhecida."""
    servico, segredo = _conta(tmp_path)
    agora = INICIO
    for i in range(MAX_ORIGENS_POR_CONTA):
        agora += timedelta(seconds=30)
        _entrar_de_vez(servico, segredo, f"10.0.0.{i}", agora)
    _falhas(servico, INTRUSO, 5, agora)
    with pytest.raises(AguardeParaTentar):
        servico.entrar(EMAIL, SENHA, agora, origem=CASA)  # a mais antiga saiu
    assert servico.entrar(EMAIL, SENHA, agora, origem="10.0.0.0")


def test_apagar_a_pessoa_esquece_as_origens(tmp_path) -> None:
    servico, _ = _conta(tmp_path)
    with servico.banco.transacao(escrita=True) as c:
        uid = c.execute("SELECT id FROM usuarios WHERE email = ?", (EMAIL,)).fetchone()["id"]
        assert servico._origens.tem(uid)
        servico._apagar_usuario(c, uid)
    assert not servico._origens.tem(uid)


def test_conferir_senha_conta_no_par_e_devolve_a_reserva(tmp_path) -> None:
    """A senha de novo (excluir, baixar os dados) segue a mesma regra da entrada."""
    servico, _ = _conta(tmp_path)
    with servico.banco.transacao() as c:
        uid = c.execute("SELECT id FROM usuarios WHERE email = ?", (EMAIL,)).fetchone()["id"]
    for _ in range(4):
        with pytest.raises(EntradaRecusada):
            servico.conferir_senha(uid, ERRADA, INICIO, origem=CASA)
    servico.conferir_senha(uid, SENHA, INICIO, origem=CASA)  # certa: devolve a reserva
    with pytest.raises(EntradaRecusada):  # 5ª falha de casa: a espera começa agora, não antes
        servico.conferir_senha(uid, ERRADA, INICIO, origem=CASA)
    for origem in (CASA, OUTRA):
        with pytest.raises(AguardeParaTentar):
            servico.conferir_senha(uid, SENHA, INICIO, origem=origem)


def test_teto_de_contas_tira_a_que_entrou_ha_mais_tempo() -> None:
    origens = _OrigensConhecidas(contas=2)
    for uid in ("u1", "u2", "u3"):
        origens.entrou(uid, CASA, INICIO)
    assert [origens.tem(u) for u in ("u1", "u2", "u3")] == [False, True, True]
    origens.entrou("u2", CASA, INICIO)  # entrar de novo renova a posição
    origens.entrou("u4", CASA, INICIO)
    assert [origens.tem(u) for u in ("u2", "u3", "u4")] == [True, False, True]


def test_entrar_sem_origem_zera_as_origens_e_nao_registra_nada() -> None:
    origens = _OrigensConhecidas()
    origens.entrou("u1", None, INICIO)
    assert not origens.tem("u1")
    origens.entrou("u1", CASA, INICIO)
    propria = origens.de("u1", CASA)
    assert propria is not None
    propria.falhas = 4
    origens.entrou("u1", None, INICIO)
    depois = origens.de("u1", CASA)
    assert depois is not None and depois.falhas == 0
    assert origens.de("u1", None) is None


# -- pela rota: a origem vem do IP da conexão ----------------------------------------------------------------


def _de(ip: str, de: TestClient | None = None) -> TestClient:
    """Um navegador num IP. `de`: copia os cookies (a sessão ou o passe) de outro."""
    c = TestClient(app, base_url="https://testserver", headers=ORIGEM, client=(ip, 50000))
    if de is not None:
        c.cookies = de.cookies
    return c


def _entrar(ip: str, senha_: str) -> int:
    return _de(ip).post("/sessoes", json={"email": EMAIL, "senha": senha_}).status_code


def test_rota_usa_o_ip_da_conexao(real: Relogio) -> None:  # noqa: F811 - fixture
    conta_ativa(_de(CASA), real)  # ativou de casa
    assert [_entrar(INTRUSO, ERRADA) for _ in range(5)] == [401] * 5
    assert _entrar(INTRUSO, SENHA) == 429
    assert _entrar(OUTRA, SENHA) == 429
    assert _entrar(CASA, SENHA) == 200


def test_rota_ipv6_conta_o_bloco_64(real: Relogio) -> None:  # noqa: F811 - fixture
    """O aparelho troca de endereço dentro do /64; a origem continua a mesma."""
    conta_ativa(_de("2001:db8:1:2::10"), real)
    assert [_entrar(INTRUSO, ERRADA) for _ in range(5)] == [401] * 5
    assert _entrar("2001:db8:1:2::beef", SENHA) == 200


def test_rota_do_codigo_usa_o_ip_da_conexao(real: Relogio) -> None:  # noqa: F811 - fixture
    casa = _de(CASA)
    segredo, _ = conta_ativa(casa, real)
    real.andar(seconds=30)
    assert casa.post("/sessoes", json={"email": EMAIL, "senha": SENHA}).status_code == 200
    intruso = _de(INTRUSO, de=casa)  # com o passe da dona
    assert [intruso.post("/sessoes/codigo", json={"codigo": "000000"}).status_code for _ in range(5)] == [401] * 5
    assert intruso.post("/sessoes/codigo", json={"codigo": codigo(segredo, real.agora)}).status_code == 429
    assert casa.post("/sessoes/codigo", json={"codigo": codigo(segredo, real.agora)}).status_code == 200


@pytest.mark.parametrize(("caminho", "certo"), [("/conta/dados", 200), ("/conta/excluir", 204)])
def test_rotas_da_senha_de_novo_usam_o_ip_da_conexao(
    real: Relogio,  # noqa: F811 - fixture
    caminho: str,
    certo: int,
) -> None:
    """Quem pega a sessão aberta e erra a senha de outro lugar não faz a dona esperar em casa."""
    casa = _de(CASA)
    conta_ativa(casa, real)
    intruso = _de(INTRUSO, de=casa)
    assert [intruso.post(caminho, json={"senha": ERRADA}).status_code for _ in range(5)] == [401] * 5
    assert intruso.post(caminho, json={"senha": SENHA}).status_code == 429
    assert casa.post(caminho, json={"senha": SENHA}).status_code == certo


def test_quem_divide_a_rede_nao_ganha_tentativas_quando_a_dona_entra(tmp_path) -> None:
    """Quem está na mesma rede da dona (o mesmo IP atrás de um NAT) divide o par com ela. Se a entrada dela, de outro
    lugar, zerasse o par enquanto a espera dele corre, quem erra dali ganharia 4 tentativas a cada entrada dela."""
    servico, segredo = _conta(tmp_path)
    _entrar_de_vez(servico, segredo, OUTRA, INICIO)
    _falhas(servico, CASA, 5, INICIO + timedelta(seconds=5))  # o vizinho erra de CASA: espera no par até 35 s
    depois = INICIO + timedelta(seconds=30)  # o passo seguinte do TOTP, com a espera do par ainda correndo
    _entrar_de_vez(servico, segredo, OUTRA, depois)
    with pytest.raises(AguardeParaTentar):
        servico.entrar(EMAIL, ERRADA, depois, origem=CASA)


@pytest.mark.parametrize("etapa", ["codigo", "ativacao"])
def test_rajada_de_codigos_nao_fura_a_espera(tmp_path, monkeypatch: pytest.MonkeyPatch, etapa: str) -> None:
    """Como na senha (#147): a checagem da espera e a soma da falha do código ficam na mesma transação."""
    servico = Contas(tmp_path / "contas.db")
    feito = servico.cadastrar(EMAIL, SENHA, "Ana", VERSAO_TERMOS, INICIO)
    passe = feito.passe
    if etapa == "codigo":
        servico.ativar(feito.passe, codigo(feito.segredo, INICIO), INICIO)
        passe = servico.entrar(EMAIL, SENHA, INICIO).passe
    confirmar = servico.ativar if etapa == "ativacao" else lambda p, c, a: servico.confirmar_codigo(p, c, None, a)
    for _ in range(4):
        with pytest.raises(EntradaRecusada):
            confirmar(passe, "000000", INICIO)
    original = totp.conferir

    def conferir_devagar(*args, **kwargs):  # noqa: ANN002, ANN003, ANN202 - repassa tudo
        time.sleep(0.2)
        return original(*args, **kwargs)

    monkeypatch.setattr(totp, "conferir", conferir_devagar)
    resultados: list[str] = []

    def tentar() -> None:
        try:
            confirmar(passe, "000000", INICIO)
        except Exception as e:  # noqa: BLE001 - o teste conta o tipo de cada recusa
            resultados.append(type(e).__name__)

    rajada = [threading.Thread(target=tentar) for _ in range(6)]
    for t in rajada:
        t.start()
    for t in rajada:
        t.join()
    assert sorted(resultados) == ["AguardeParaTentar"] * 5 + ["EntradaRecusada"]
