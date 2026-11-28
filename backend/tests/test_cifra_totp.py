"""O segredo do segundo fator cifrado no contas.db (E6b, app/contas/cifra.py e revisão do ADR 0020)."""

from __future__ import annotations

import sqlite3
from datetime import timedelta

import pytest
from pydantic import SecretStr

from app.config import Configuracao
from app.contas.cifra import (
    PREFIXO,
    ChaveDoSegundoFatorAusente,
    ChaveDoSegundoFatorErrada,
    Cifra,
)
from app.contas.servico import Contas
from app.contas.termos import VERSAO_TERMOS
from tests.test_contas import INICIO, SENHA, codigo

CHAVE = SecretStr("chave-de-teste-com-mais-de-32-caracteres-ok")
OUTRA = SecretStr("outra-chave-de-teste-com-mais-de-32-caracteres")


def _segredos(caminho) -> list[tuple[str, str]]:
    with sqlite3.connect(caminho) as b:
        return list(b.execute("SELECT usuario_id, segredo FROM segundo_fator"))


def _conta_ativa(servico: Contas, email: str = "ana@exemplo.com.br") -> str:
    feito = servico.cadastrar(email, SENHA, "Ana", VERSAO_TERMOS, INICIO)
    servico.ativar(feito.passe, codigo(feito.segredo, INICIO), INICIO)
    return feito.segredo


def _entra(servico: Contas, segredo: str, email: str = "ana@exemplo.com.br", passos: int = 2) -> None:
    quando = INICIO + timedelta(seconds=30 * passos)
    entrada = servico.entrar(email, SENHA, quando)
    sessao, _ = servico.confirmar_codigo(entrada.passe, codigo(segredo, quando), None, quando)
    assert sessao.token


def test_com_a_chave_o_segredo_fica_cifrado_e_a_entrada_funciona(tmp_path) -> None:
    caminho = tmp_path / "contas.db"
    servico = Contas(caminho, CHAVE)
    segredo = _conta_ativa(servico)
    [(_, gravado)] = _segredos(caminho)
    assert gravado.startswith(PREFIXO) and segredo not in gravado
    _entra(servico, segredo)


def test_sem_a_chave_o_segredo_fica_em_texto(tmp_path) -> None:
    caminho = tmp_path / "contas.db"
    segredo = _conta_ativa(Contas(caminho))
    [(_, gravado)] = _segredos(caminho)
    assert gravado == segredo


def test_a_chave_nova_cifra_os_segredos_antigos_na_subida(tmp_path) -> None:
    caminho = tmp_path / "contas.db"
    segredo = _conta_ativa(Contas(caminho))
    servico = Contas(caminho, CHAVE)
    [(_, gravado)] = _segredos(caminho)
    assert gravado.startswith(PREFIXO)
    _entra(servico, segredo)


def test_sem_a_chave_com_segredo_cifrado_a_api_nao_sobe(tmp_path) -> None:
    caminho = tmp_path / "contas.db"
    _conta_ativa(Contas(caminho, CHAVE))
    with pytest.raises(ChaveDoSegundoFatorAusente, match="CONTAAI_CHAVE_TOTP"):
        Contas(caminho)


def test_a_chave_errada_nao_sobe_e_nao_diz_a_chave(tmp_path) -> None:
    caminho = tmp_path / "contas.db"
    _conta_ativa(Contas(caminho, CHAVE))
    with pytest.raises(ChaveDoSegundoFatorErrada) as erro:
        Contas(caminho, OUTRA)
    assert OUTRA.get_secret_value() not in str(erro.value) and CHAVE.get_secret_value() not in str(erro.value)


def test_o_segredo_copiado_para_outra_pessoa_nao_decifra(tmp_path) -> None:
    caminho = tmp_path / "contas.db"
    servico = Contas(caminho, CHAVE)
    _conta_ativa(servico)
    _conta_ativa(servico, "bia@exemplo.com.br")
    with sqlite3.connect(caminho) as b:
        ana, bia = [r[0] for r in b.execute("SELECT id FROM usuarios ORDER BY email")]
        do_ana = b.execute("SELECT segredo FROM segundo_fator WHERE usuario_id = ?", (ana,)).fetchone()[0]
        b.execute("UPDATE segundo_fator SET segredo = ? WHERE usuario_id = ?", (do_ana, bia))
    with pytest.raises(ChaveDoSegundoFatorErrada):
        Contas(caminho, CHAVE)


def test_cada_cifra_tem_nonce_proprio() -> None:
    cifra = Cifra(CHAVE)
    a, b = cifra.cifrar("JBSWY3DPEHPK3PXP", "u1"), cifra.cifrar("JBSWY3DPEHPK3PXP", "u1")
    assert a != b and cifra.decifrar(a, "u1") == cifra.decifrar(b, "u1") == "JBSWY3DPEHPK3PXP"


def test_chave_curta_e_recusada() -> None:
    with pytest.raises(ValueError, match="32 caracteres"):
        Cifra(SecretStr("curta"))


def test_a_configuracao_le_a_chave_e_trata_vazio_como_ausente(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("CONTAAI_CHAVE_TOTP", "")
    assert Configuracao(_env_file=None).chave_totp is None  # type: ignore[call-arg]
    monkeypatch.setenv("CONTAAI_CHAVE_TOTP", CHAVE.get_secret_value())
    cfg = Configuracao(_env_file=None)  # type: ignore[call-arg]
    assert cfg.chave_totp == CHAVE and CHAVE.get_secret_value() not in repr(cfg)
