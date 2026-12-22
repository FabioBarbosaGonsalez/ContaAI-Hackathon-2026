"""O descadastro do alerta por e-mail pelo link (L6, #116; ADR 0023), sem entrar na conta."""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, HTTPException, Query

from app.api import respostas
from app.api.dependencias import Cfg, contas, so_no_modo_real

rotas = APIRouter(tags=["email"])

CODIGO_NAO_ACHADO = "Este link não vale mais. Se a conta foi excluída, ela não recebe mais avisos."


@rotas.post(
    "/email/descadastrar",
    status_code=204,
    responses={
        **respostas.SO_MODO_REAL,
        **respostas.LIMITE,
        404: {"description": "O código não existe, ou a conta dele foi excluída."},
    },
)
def descadastrar(
    cfg: Cfg,
    codigo: Annotated[str, Query(pattern=r"^[A-Za-z0-9_-]{43}$", description="O código do link do e-mail.")],
) -> None:
    """Retira o aceite do alerta de margem por e-mail (LGPD, art. 8º, § 5º). Serve à página /descadastro e ao
    descadastro com um clique do programa de e-mail (RFC 8058), que manda um POST a este endereço sem cookie: por isso
    o código vai na consulta. O log da API não a grava, e o do proxy tira o pedido (deploy/Caddyfile). Só o POST descadastra: abrir o link (GET), como fazem os
    antivírus de e-mail, não muda nada. Pode ser repetido."""
    so_no_modo_real(cfg)
    if not contas(cfg).descadastrar_pelo_codigo(codigo):
        raise HTTPException(status_code=404, detail=CODIGO_NAO_ACHADO)
