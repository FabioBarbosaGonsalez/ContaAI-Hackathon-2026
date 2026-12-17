"""Arredondamento de dinheiro: as casas e as funções que o resto do código usa em vez de repetir o quantize."""

from __future__ import annotations

from decimal import ROUND_HALF_UP, Decimal

C2 = Decimal("0.01")
C4 = Decimal("0.0001")
ZERO = Decimal("0.00")  # o início das somas de dinheiro: já com duas casas


def centavos(valor: Decimal) -> Decimal:
    """Duas casas, meio para cima (ROUND_HALF_UP)."""
    return valor.quantize(C2, ROUND_HALF_UP)


def quatro_casas(valor: Decimal) -> Decimal:
    """Quatro casas, meio para cima (ROUND_HALF_UP)."""
    return valor.quantize(C4, ROUND_HALF_UP)
