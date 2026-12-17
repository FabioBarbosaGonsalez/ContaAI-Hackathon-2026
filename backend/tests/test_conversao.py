"""Leitura das respostas dos motores e montagem das requisições, contra as respostas oficiais gravadas."""

from __future__ import annotations

import json
from dataclasses import dataclass
from datetime import date
from decimal import Decimal
from pathlib import Path
from typing import NotRequired, get_origin, get_type_hints

import pytest

from app.contrato import EstadoItem, Motor
from app.dados_demo import carregar_distribuidora
from app.motores.conversao import ler_resposta, versoes
from app.motores.requisicoes import (
    AdValoremRR,
    AliquotasNominaisRR,
    AliquotasPremissa,
    AnexoSN,
    DasPremissa,
    ImpostoSeletivoRR,
    ItemRR,
    ItemSN,
    Linha,
    OperacaoRR,
    OperacaoSN,
    operacao_rr,
    operacao_sn,
)

GOLDEN = Path(__file__).resolve().parent / "golden"


def gravado(nome: str) -> dict:
    return json.loads((GOLDEN / f"{nome}.resposta.json").read_text(encoding="utf-8"))


def test_le_o_exemplo_oficial_do_regime_regular() -> None:
    itens = ler_resposta(gravado("rr-exemplo-oficial")["corpo"], Motor.REGIME_REGULAR)
    arroz, cerveja, educacao, com_erro = itens

    assert arroz.reducaoPct == Decimal("100.00") and arroz.tributos.cbs == Decimal("0.00")
    assert cerveja.tributos.impostoSeletivo == Decimal("15.00") and "impostoSeletivo" in cerveja.memoria

    assert educacao.estado == EstadoItem.CALCULO_SIMULADO and educacao.calculado
    assert (educacao.tributos.cbs, educacao.tributos.ibs) == (Decimal("42.24"), Decimal("0.48"))
    assert educacao.reducaoPct == Decimal("60.00")
    assert (educacao.aliquotaEfetiva.cbs, educacao.aliquotaEfetiva.ibsUF) == (Decimal("3.52"), Decimal("0.02"))
    assert set(educacao.memoria) == {"cbs", "ibsUF", "ibsMun"}
    assert educacao.tributo_cbs_ibs() == Decimal("42.72")

    assert com_erro.estado == EstadoItem.INCONSISTENCIA_ENTRADA and not com_erro.calculado
    assert [(e.codigo, e.campo) for e in com_erro.erros] == [("REG-011", "#/itens/3/ncm")]
    assert com_erro.tributos.cbs is None and com_erro.aliquotaEfetiva is None


def test_le_o_simples_nao_assistido() -> None:
    itens = ler_resposta(gravado("sn-nao-assistido-anexo-i")["corpo"], Motor.SIMPLES_NACIONAL)
    primeiro, _, com_erro = itens
    assert primeiro.estado == EstadoItem.CALCULADO and primeiro.motor == Motor.SIMPLES_NACIONAL
    assert (primeiro.tributos.cbs, primeiro.tributos.ibs) == (Decimal("1.16"), Decimal("0.01"))
    assert (primeiro.aliquotaEfetiva.cbs, primeiro.aliquotaEfetiva.ibs) == (Decimal("1.1612"), Decimal("0.0129"))
    assert primeiro.reducaoPct is None and set(primeiro.memoria) == {"cbs", "ibs"}
    assert [e.codigo for e in com_erro.erros] == ["VSN-047"]


def test_versoes_saem_dos_headers_dos_motores() -> None:
    v = versoes(gravado("rr-exemplo-oficial")["headers"], gravado("sn-nao-assistido-anexo-i")["headers"])
    assert (v.motorRegimeRegular, v.motorSimplesNacional, v.banco) == ("1.7.2", "1.0.2", "V0073")


def test_operacao_rr_da_cerveja_leva_o_is_da_revenda() -> None:
    cerveja = carregar_distribuidora().item("cerveja-lata")
    aliquotas = AliquotasPremissa(Decimal("8.8"), Decimal("0.05"), Decimal("0.05"), Decimal("10.0"))
    op = operacao_rr([Linha(cerveja, Decimal(100), Decimal("379.00"))], date(2027, 3, 16), "RS", 4314902, aliquotas)
    item = op["itens"][0]
    assert op["dhFatoGerador"] == "2027-03-16T10:00:00-03:00"
    assert item["impostoSeletivo"] == {
        "cst": "200",
        "cClassTrib": "200007",
        "baseCalculo": 379.0,
        "quantidade": 35.0,
        "unidade": "LT",
    }
    assert item["aliquotasNominais"]["impostoSeletivo"] == {"adValorem": 10.0}


@dataclass
class _IS:
    cst: str
    cClassTrib: str
    litrosPorUnidade: Decimal | None = None


@dataclass
class _Item:
    ncm: str
    cst: str
    cClassTrib: str
    unidade: str
    impostoSeletivo: _IS | None


def test_operacao_sn_exige_o_vis_quando_o_is_incide() -> None:
    das = DasPremissa(anexo="I", cAtivSN="01", pCBSSN=Decimal("1.1612"), pIBSSN=Decimal("0.0129"))
    tributado = _Item("22030000", "000", "000001", "UN", _IS("000", "000001"))
    with pytest.raises(ValueError, match="vIS"):
        operacao_sn([Linha(tributado, Decimal(1), Decimal("10.00"))], date(2027, 3, 16), das)
    op = operacao_sn([Linha(tributado, Decimal(1), Decimal("10.00"), Decimal("1.00"))], date(2027, 3, 16), das)
    assert op["itens"][0]["valorImpostoSeletivo"] == "1.00"
    revenda = _Item("22030000", "000", "000001", "UN", _IS("200", "200007"))
    op = operacao_sn([Linha(revenda, Decimal(1), Decimal("10.00"))], date(2027, 3, 16), das)
    assert op["itens"][0]["valorImpostoSeletivo"] == "0.00"
    assert op["aliquotasEfetivas"] == {"anexoI": {"pCBSSN": "1.1612", "pIBSSN": "0.0129"}}


def _campos(tipo: type) -> set[str]:
    """Todos os campos do TypedDict, obrigatórios e opcionais (sem `type: ignore`: get_type_hints lê as anotações)."""
    return set(get_type_hints(tipo))


def _obrigatorios(tipo: type) -> set[str]:
    """Os campos sem NotRequired. Pelas anotações, e não por __required_keys__: com `from __future__ import
    annotations` em requisicoes.py, o TypedDict não enxerga o NotRequired e dá todos os campos como obrigatórios."""
    dicas = get_type_hints(tipo, include_extras=True)
    return {nome for nome, dica in dicas.items() if get_origin(dica) is not NotRequired}


# Campos dos exemplos oficiais que o ContaAI não manda, de propósito: o imposto informado é para quem já tem o IS
# calculado; o ContaAI pede o cálculo ao motor.
NAO_MANDADOS: dict[str, set[str]] = {"ImpostoSeletivoRR": {"impostoInformado"}}


def test_os_tipos_da_operacao_so_declaram_campos_dos_exemplos_oficiais() -> None:
    """Os TypedDict de requisicoes não inventam campo: cada um aparece no exemplo oficial gravado do motor."""
    rr = json.loads((GOLDEN / "rr-operacao-exemplo-oficial.json").read_text(encoding="utf-8"))
    sn = json.loads((GOLDEN / "sn-operacao-nao-assistido-anexo-i.json").read_text(encoding="utf-8"))
    nominais = [i["aliquotasNominais"] for i in rr["itens"] if "aliquotasNominais" in i]
    exemplos: list[tuple[type, list[dict]]] = [
        (OperacaoRR, [rr]),
        (ItemRR, rr["itens"]),
        (ImpostoSeletivoRR, [i["impostoSeletivo"] for i in rr["itens"] if "impostoSeletivo" in i]),
        (AliquotasNominaisRR, nominais),
        (AdValoremRR, [n["impostoSeletivo"] for n in nominais if "impostoSeletivo" in n]),
        (OperacaoSN, [sn]),
        (ItemSN, sn["itens"]),
        (AnexoSN, list(sn["aliquotasEfetivas"].values())),
    ]
    for tipo, dicionarios in exemplos:
        assert dicionarios, tipo.__name__
        oficiais = set().union(*dicionarios)
        assert _campos(tipo) <= oficiais, tipo.__name__
        # O outro sentido (revisão da L4, R4-5): todo campo do exemplo oficial está no tipo, salvo os listados.
        assert oficiais - _campos(tipo) == NAO_MANDADOS.get(tipo.__name__, set()), tipo.__name__


def test_a_operacao_montada_nao_sai_dos_tipos() -> None:
    cerveja = carregar_distribuidora().item("cerveja-lata")  # IS de revenda: leva a premissa de adValorem
    aliquotas = AliquotasPremissa(Decimal("8.8"), Decimal("0.05"), Decimal("0.05"))
    rr = operacao_rr([Linha(cerveja, Decimal(1), Decimal("3.79"))], date(2027, 3, 16), "RS", 4314902, aliquotas)
    item = rr["itens"][0]
    assert set(rr) == _campos(OperacaoRR)
    # Mercadoria com IS e alíquotas: todos os campos do item, menos o nbs, que é de serviço (revisão da L4, R4-5).
    assert set(item) == _campos(ItemRR) - {"nbs"}
    assert _obrigatorios(ItemRR) <= set(item)
    assert set(item["impostoSeletivo"]) == _campos(ImpostoSeletivoRR)
    assert set(item["aliquotasNominais"]) == _campos(AliquotasNominaisRR)
    assert set(item["aliquotasNominais"]["impostoSeletivo"]) == _campos(AdValoremRR)

    das = DasPremissa(anexo="I", cAtivSN="01", pCBSSN=Decimal("1.1612"), pIBSSN=Decimal("0.0129"))
    sn = operacao_sn([Linha(cerveja, Decimal(1), Decimal("3.79"))], date(2027, 3, 16), das)
    assert set(sn) == _campos(OperacaoSN)
    assert set(sn["itens"][0]) == _campos(ItemSN)
    assert set(sn["aliquotasEfetivas"]["anexoI"]) == _campos(AnexoSN)


@dataclass
class _Servico:
    ncm: str | None
    nbs: str
    cst: str
    cClassTrib: str
    unidade: str
    impostoSeletivo: None = None


def test_servico_vai_com_nbs_e_sem_ncm() -> None:
    """O ramo do nbs (serviço), que o catálogo de demonstração não exercita (revisão da L4, R1-7)."""
    servico = _Servico(ncm=None, nbs="1.0101.00.00", cst="000", cClassTrib="000001", unidade="UN")
    rr = operacao_rr([Linha(servico, Decimal(1), Decimal("100.00"))], date(2027, 3, 16), "RS", 4314902, None)
    item = rr["itens"][0]
    assert item["nbs"] == "1.0101.00.00" and "ncm" not in item
    assert set(item) == _obrigatorios(ItemRR) | {"nbs"}
