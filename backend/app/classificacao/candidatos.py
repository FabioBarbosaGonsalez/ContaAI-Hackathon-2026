"""Candidatos de classificação (NCM + cClassTrib) para o usuário confirmar (P3, E2-02).

Mesmo método do mock da E0 (ADR 0003): as classificações válidas para a NCM, segundo o próprio
motor (ncm-aplicavel), menos as que também valem para uma NCM sem benefício (NCM_NEUTRA), mais a
000001 (tributação integral) quando válida. O que sobra é o que é específico do produto. A escolha
continua do usuário ou do contador.
"""

from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal

from app.classificacao import indice
from app.contrato import BuscaNcmResposta, CandidatoNcm, ClassificacaoCandidata
from app.dinheiro import C2
from app.motores.dados_abertos import NCM_NEUTRA, DadosAbertos

INTEGRAL = "000001"
AVISO_CANDIDATOS = "Candidatos para o usuário confirmar. A classificação fiscal é decisão do usuário ou do contador."
# A recusa de uma classificação fora das candidatas. Não diz "não válida para a NCM": a 200001, por exemplo, o motor
# aceita para qualquer NCM, mas não é candidata, porque vale também para a NCM neutra (ADR 0003, achado 1).
# Para quem lê a tela (#183): sem rota, sem código e sem "motor RR".
_FORA = (
    "Classificação fora das candidatas para a NCM do item. As candidatas são as que a calculadora oficial aceita para "
    "esta NCM e não para qualquer produto, mais a tributação integral."
)
FORA_DAS_CANDIDATAS = f"{_FORA} Use uma das candidatas da NCM do item."
# Na correção de um item já cadastrado, as candidatas vêm da tela de correção ou da ação do chat.
FORA_DAS_CANDIDATAS_NA_CORRECAO = f"{_FORA} Escolha uma das classificações listadas na correção ou na ação do chat."


def fonte_da_classificacao(prefixo: str, escolhida: ClassificacaoCandidata, data_cenario: date, agora: datetime) -> str:
    """De onde veio a classificação gravada: só dados oficiais e datas, nada digitado pelo usuário. `prefixo` diz
    onde a escolha foi feita ("Escolhida no cadastro do item", "Corrigida na tela"). As fontes já gravadas no banco
    ficam com o texto antigo."""
    return (
        f"{prefixo} em {agora.date().isoformat()} (UTC), com a confirmação do usuário: {escolhida.cClassTrib} "
        f"({escolhida.descricao}), válida para a NCM na calculadora oficial em {data_cenario.isoformat()}."
    )


async def classificacoes_da_ncm(da: DadosAbertos, ncm: str, data: date) -> list[ClassificacaoCandidata]:
    validas = await da.validas_para_ncm(ncm, data)
    neutras = await da.validas_para_ncm(NCM_NEUTRA, data)
    # Todas as válidas, sem cortar (cortar seria julgar qual está certa, P3): as específicas do produto
    # primeiro e a tributação integral por último (ADR 0006).
    codigos = sorted(validas - neutras) + sorted({INTEGRAL} & validas)
    catalogo = {c.codigo: c for c in await da.classificacoes(data)}
    fund = {f.codigoClassificacaoTributaria: f for f in await da.fundamentacoes(data)}
    saida = []
    for c in codigos:
        f = fund.get(c)
        if f is None or c not in catalogo:
            continue  # sem CST na fundamentação não há como enviar ao motor; não inventamos
        saida.append(
            ClassificacaoCandidata(
                cClassTrib=c,
                cst=f.codigoSituacaoTributaria,
                descricao=catalogo[c].descricao,
                # Sem modo, de propósito, como comparar._centavos: só a escala, para sair como "60.00".
                reducaoPct=Decimal(str(catalogo[c].percentualReducaoCbs or 0)).quantize(C2),
                especificaDoProduto=c not in neutras,
                fundamentacao=f.textoCurto,
            )
        )
    return saida


async def classificacao_valida(
    da: DadosAbertos, ncm: str, c_class_trib: str, data: date
) -> ClassificacaoCandidata | None:
    """A candidata com este cClassTrib entre as da NCM, ou None se ele está fora delas. Cada chamador recusa com a
    frase e o status do seu caso (FORA_DAS_CANDIDATAS, FORA_DAS_CANDIDATAS_NA_CORRECAO)."""
    validas = await classificacoes_da_ncm(da, ncm, data)
    return next((c for c in validas if c.cClassTrib == c_class_trib), None)


async def candidato(da: DadosAbertos, ncm: str, data: date) -> CandidatoNcm | None:
    """A NCM com a hierarquia oficial do motor na data (None se não estiver vigente) e as classificações."""
    info = await da.ncm(ncm, data)
    if info is None:
        return None
    return CandidatoNcm(
        ncm=ncm,
        descricao=info.hierarquia(),
        tributadoPeloImpostoSeletivo=info.tributadoPeloImpostoSeletivo,
        classificacoes=await classificacoes_da_ncm(da, ncm, data),
    )


async def buscar_candidatos(da: DadosAbertos, texto: str, data: date, limite: int = 3) -> BuscaNcmResposta:
    idx = indice.carregar()
    candidatos = []
    for achada in indice.buscar(texto, limite=limite, indice=idx):
        c = await candidato(da, achada.ncm, data)
        if c is not None:
            candidatos.append(c)
    return BuscaNcmResposta(
        consulta=texto,
        candidatos=candidatos,
        aviso=AVISO_CANDIDATOS,
        fonte=(
            f"Índice local de NCM tirado dos dados abertos da calculadora oficial, versão {idx.versaoApp}; "
            f"classificações conferidas na calculadora oficial em {data.isoformat()}."
        ),
    )
