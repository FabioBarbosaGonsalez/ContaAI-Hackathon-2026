"""Testes diretos de peças que antes só eram cobertas pelas rotas (revisão da L4, R4-4): o arredondamento de dinheiro,
os preâmbulos das rotas que mudam o estado, apagar os arquivos de um banco e a classificação válida para a NCM."""

from __future__ import annotations

import asyncio
from datetime import UTC, date, datetime
from decimal import Decimal
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import pytest
from fastapi import HTTPException
from pydantic import SecretStr

from app.api import dependencias
from app.api.dependencias import (
    FRASE_SEM_SESSAO,
    RECUSA_DA_DEMONSTRACAO,
    RECUSA_EDICAO,
    Estado,
    abrir_estado_para_ler,
    abrir_estado_para_mudar,
    exigir_sessao,
    recusar_sem_sessao,
)
from app.classificacao.candidatos import INTEGRAL, NCM_NEUTRA, classificacao_valida
from app.config import Configuracao
from app.contas.servico import SessaoAtiva
from app.dinheiro import ZERO, centavos, quatro_casas
from app.nfe.consultas import NaoEncontrado
from app.persistencia.banco import apagar_arquivos

# -- dinheiro ---------------------------------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("valor", "esperado"),
    [
        ("1.005", "1.01"),  # empate: meio para cima
        ("1.015", "1.02"),  # empate: meio para cima também quando o dígito anterior é ímpar (não é o do banqueiro)
        ("1.0049", "1.00"),
        ("-1.005", "-1.01"),  # negativo: o meio se afasta do zero
        ("0", "0.00"),
    ],
)
def test_centavos(valor: str, esperado: str) -> None:
    assert str(centavos(Decimal(valor))) == esperado


def test_negativo_que_arredonda_a_zero_sai_com_sinal() -> None:
    """Comportamento de hoje, registrado (o Decimal guarda o sinal do zero): igual a zero na conta, mas o texto é
    "-0.00". Fica anotado no PENDENCIAS.md para decidir se a API normaliza."""
    assert centavos(Decimal("-0.001")) == 0 and str(centavos(Decimal("-0.001"))) == "-0.00"


@pytest.mark.parametrize(
    ("valor", "esperado"),
    [("0.00005", "0.0001"), ("0.00015", "0.0002"), ("-0.00005", "-0.0001"), ("0", "0.0000"), ("1.16125", "1.1613")],
)
def test_quatro_casas(valor: str, esperado: str) -> None:
    assert quatro_casas(Decimal(valor)) == Decimal(esperado)
    assert quatro_casas(Decimal(valor)).as_tuple().exponent == -4


def test_zero_ja_tem_duas_casas() -> None:
    assert str(ZERO) == "0.00" and str(sum([Decimal("1.5")], ZERO)) == "1.50"


# -- sessão e preâmbulos ------------------------------------------------------------------------------------------

AGORA = datetime(2027, 3, 16, 12, tzinfo=UTC)
CNPJ = "11222333000181"


def _sessao(papel: str = "dono") -> SessaoAtiva:
    return SessaoAtiva("u" * 32, "o" * 32, "pessoa@exemplo.com.br", papel, AGORA)


def test_exigir_sessao() -> None:
    sessao = _sessao()
    assert exigir_sessao(sessao) is sessao
    with pytest.raises(HTTPException) as recusa:
        exigir_sessao(None)
    assert (recusa.value.status_code, recusa.value.detail) == (401, FRASE_SEM_SESSAO)
    with pytest.raises(HTTPException) as recusa:
        recusar_sem_sessao()
    assert recusa.value.status_code == 401


def _estado(**kw: Any) -> Estado:
    return Estado(repositorio=SimpleNamespace(), cnpjs=frozenset({CNPJ}), **kw)  # type: ignore[arg-type]


@pytest.fixture
def abre(monkeypatch: pytest.MonkeyPatch) -> dict[str, Estado]:
    """abrir_estado devolve o estado posto aqui, sem banco: o teste é da ordem das checagens."""
    atual: dict[str, Estado] = {}
    monkeypatch.setattr(dependencias, "abrir_estado", lambda cfg, espaco, sessao: atual["estado"])
    return atual


def test_mudar_na_demonstracao_pede_o_token_antes_da_empresa(abre: dict[str, Estado]) -> None:
    abre["estado"] = _estado()
    cfg = Configuracao(modo="real", token_demo=SecretStr("certo"))
    with pytest.raises(HTTPException) as recusa:
        abrir_estado_para_mudar(cfg, "errado", None, None, "99999999000191")  # empresa fora: o 401 vem antes
    assert (recusa.value.status_code, recusa.value.detail) == (401, RECUSA_DA_DEMONSTRACAO)
    assert abrir_estado_para_mudar(cfg, "certo", None, None, CNPJ) is abre["estado"]


def test_mudar_na_organizacao_confere_o_papel_e_depois_a_empresa(abre: dict[str, Estado]) -> None:
    cfg = Configuracao(modo="real")
    abre["estado"] = _estado(sessao=_sessao("contador"))
    with pytest.raises(HTTPException) as recusa:
        abrir_estado_para_mudar(cfg, None, None, "cookie", "99999999000191")
    assert (recusa.value.status_code, recusa.value.detail) == (403, RECUSA_EDICAO)
    abre["estado"] = _estado(sessao=_sessao("membro"))
    with pytest.raises(NaoEncontrado):
        abrir_estado_para_mudar(cfg, None, None, "cookie", "99999999000191")
    assert abrir_estado_para_mudar(cfg, None, None, "cookie", CNPJ) is abre["estado"]


def test_ler_confere_so_a_empresa(abre: dict[str, Estado]) -> None:
    cfg = Configuracao(modo="real", token_demo=SecretStr("certo"))
    abre["estado"] = _estado()
    assert abrir_estado_para_ler(cfg, espaco_id=None, token_sessao=None) is abre["estado"]  # sem token: ler não pede
    assert abrir_estado_para_ler(cfg, espaco_id=None, token_sessao=None, cnpj=CNPJ) is abre["estado"]
    with pytest.raises(NaoEncontrado):
        abrir_estado_para_ler(cfg, espaco_id=None, token_sessao=None, cnpj="99999999000191")


# -- arquivos do banco --------------------------------------------------------------------------------------------


def test_apagar_arquivos_leva_o_banco_e_os_do_wal(tmp_path: Path) -> None:
    base = tmp_path / "b.db"
    for nome in ("b.db", "b.db-wal", "b.db-shm", "outro.db"):
        (tmp_path / nome).write_bytes(b"x")
    assert apagar_arquivos(base) == []
    assert sorted(p.name for p in tmp_path.iterdir()) == ["outro.db"]
    assert apagar_arquivos(base) == []  # nada a apagar não é erro


def test_apagar_arquivos_devolve_o_preso_com_o_erro(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    base = tmp_path / "b.db"
    base.write_bytes(b"x")
    (tmp_path / "b.db-wal").write_bytes(b"x")
    unlink = Path.unlink

    def unlink_preso(self: Path, missing_ok: bool = False) -> None:
        if self.name == "b.db":
            raise PermissionError("arquivo em uso")
        unlink(self, missing_ok=missing_ok)

    monkeypatch.setattr(Path, "unlink", unlink_preso)
    presos = apagar_arquivos(base)
    assert [(p.name, type(e)) for p, e in presos] == [("b.db", PermissionError)]
    assert not (tmp_path / "b.db-wal").exists()  # o preso não para os outros


# -- classificação válida -----------------------------------------------------------------------------------------


class _DadosAbertos:
    """Só o que classificacoes_da_ncm lê: as válidas por NCM, o catálogo e as fundamentações."""

    def __init__(self, validas: dict[str, set[str]]) -> None:
        self.validas = validas

    async def validas_para_ncm(self, ncm: str, data: date) -> set[str]:
        return self.validas.get(ncm, set())

    async def classificacoes(self, data: date) -> list[SimpleNamespace]:
        return [
            SimpleNamespace(codigo=c, descricao=f"classificação {c}", percentualReducaoCbs=r)
            for c, r in (("200035", 60), (INTEGRAL, None), ("410999", None))
        ]

    async def fundamentacoes(self, data: date) -> list[SimpleNamespace]:
        return [
            SimpleNamespace(codigoClassificacaoTributaria=c, codigoSituacaoTributaria=cst, textoCurto="texto")
            for c, cst in (("200035", "200"), (INTEGRAL, "000"), ("410999", "410"))
        ]


def test_classificacao_valida_so_entre_as_candidatas_da_ncm() -> None:
    da = _DadosAbertos({"02013000": {"200035", INTEGRAL, "410999"}, NCM_NEUTRA: {INTEGRAL, "410999"}})
    data = date(2027, 3, 16)

    def valida(codigo: str) -> Any:
        return asyncio.run(classificacao_valida(da, "02013000", codigo, data))  # type: ignore[arg-type]

    especifica = valida("200035")
    assert especifica is not None and (especifica.cst, especifica.especificaDoProduto) == ("200", True)
    assert str(especifica.reducaoPct) == "60.00"
    integral = valida(INTEGRAL)
    assert integral is not None and not integral.especificaDoProduto
    assert valida("410999") is None  # vale para qualquer NCM: não é candidata (método do ADR 0003)
    assert valida("123456") is None
