"""Premissas e aviso de simulação montados a partir da requisição (P6, P7, P8).

Toda premissa vem do que o usuário informou ou de uma hipótese do produto, e sai impressa junto
do resultado. Nada aqui vem do cenário de demonstração.
"""

from __future__ import annotations

from collections.abc import Sequence
from decimal import Decimal

from app.contrato import AliquotasNominais, EstadoItem, ItemBase, Operacao, Premissa, PremissasDas, Regime
from app.motores.requisicoes import CST_IS_SEM_INCIDENCIA, IS_REVENDA_PREMISSA

# As frases saem na tela: sem códigos internos (P6, ADR, "motor RR"), C7 de PENDENCIAS.md.
FONTE_USUARIO_ALIQUOTAS = "Informadas pelo usuário. Não são alíquotas oficiais."
FONTE_USUARIO_DAS = "Informadas pelo usuário: saem da apuração do Simples da empresa."


def _com_rotulo(rotulo: str | None, padrao: str) -> str:
    """O rótulo do preset escolhido (campo fonte) vem antes do aviso padrão, que nunca some."""
    return f"{rotulo}. {padrao}" if rotulo else padrao


def br(valor: Decimal) -> str:
    """12.50 → "12,5" (formato da tela; os números do resultado continuam no JSON)."""
    return f"{valor.normalize():f}".replace(".", ",")


# A margem do ContaAI (plano v2.0, seção 11.1: m = (b − c) ÷ (b + T)) só desconta a CBS/IBS e o custo. O restante do
# DAS, que o optante paga nos dois regimes do Simples, fica de fora, e a tela precisa dizer isso onde mostra a margem
# (revisão por funcionalidade, D1). As mesmas palavras da comparação de regimes (app/regime/comparar.py).
RESTANTE_DO_DAS = "o restante do DAS (IRPJ, CSLL, CPP etc.)"
PREMISSA_MARGEM_SEM_DAS = Premissa(
    nome="Margem",
    valor=f"preço ao cliente menos CBS/IBS e custo; {RESTANTE_DO_DAS} fica fora",
    fonte="O ContaAI só calcula a parcela de CBS/IBS; o restante do DAS sai da apuração do Simples "
    "do contribuinte, que o ContaAI não tem. A margem depois de todo o DAS é menor que a mostrada: validar com o "
    "contador.",
)


def _nomes(itens: Sequence[ItemBase]) -> str:
    return ", ".join(i.descricao for i in itens)


def _paga(itens: Sequence[object]) -> str:
    """O verbo concordando com a lista de itens (B9 do teste da demo: "paga(m)" saía na tela)."""
    return "paga" if len(itens) == 1 else "pagam"


def _premissas_das_aliquotas(
    itens: Sequence[ItemBase], usou_rr: bool, ano: int, al: AliquotasNominais | None
) -> list[Premissa]:
    """As alíquotas nominais informadas e, com a calculadora do regime regular, o Imposto Seletivo que ela exige."""
    if al is None:
        if not usou_rr:
            return []
        return [
            Premissa(
                nome=f"Alíquotas de {ano}",
                valor="as de referência da calculadora oficial do regime regular para a data",
                fonte="Antes de 2027 nenhuma alíquota é informada: a calculadora oficial aplica as da base de "
                "dados dela.",
            )
        ]
    lista = [
        Premissa(
            nome=f"Alíquotas nominais de {ano}",
            valor=f"CBS {br(al.cbs)}% · IBS estadual {br(al.ibsEstadual)}% · IBS municipal {br(al.ibsMunicipal)}%",
            fonte=_com_rotulo(al.fonte, FONTE_USUARIO_ALIQUOTAS),
        )
    ]
    sem_incidencia = [i for i in itens if i.impostoSeletivo and i.impostoSeletivo.cst == CST_IS_SEM_INCIDENCIA]
    if usou_rr and al.impostoSeletivoAdValorem is None and sem_incidencia:
        lista.append(
            Premissa(
                nome="Alíquota do Imposto Seletivo na revenda",
                valor=f"{br(IS_REVENDA_PREMISSA)}% enviada à calculadora oficial: {_nomes(sem_incidencia)}",
                fonte="Premissa do produto. A calculadora oficial do regime regular pede uma alíquota do Imposto Seletivo para "
                "produto sujeito a ele, mesmo na revenda, em que não há nova incidência. Conferido na versão "
                "1.7.2 da calculadora: nesse caso o Imposto Seletivo sai zero com qualquer alíquota, e a CBS e o "
                "IBS não mudam.",
            )
        )
    if usou_rr and al.impostoSeletivoAdValorem is not None and any(i.impostoSeletivo for i in itens):
        lista.append(
            Premissa(
                nome="Alíquota do Imposto Seletivo",
                valor=f"{br(al.impostoSeletivoAdValorem)}%",
                fonte="Informada pelo usuário. A calculadora oficial do regime regular pede a alíquota do Imposto Seletivo "
                "enquanto ela não está definida em lei. Sem efeito na revenda, em que não há nova incidência "
                "do imposto.",
            )
        )
    return lista


def _premissas_do_simples(das: PremissasDas, itens: Sequence[ItemBase]) -> list[Premissa]:
    lista = [
        Premissa(
            nome=f"Alíquotas efetivas do Simples (anexo {das.anexo}, atividade {das.cAtivSN})",
            valor=f"CBS {br(das.pCBSSN)}% · IBS {br(das.pIBSSN)}%",
            fonte=_com_rotulo(das.fonte, FONTE_USUARIO_DAS),
        ),
        Premissa(
            nome="Crédito das compras no Simples tradicional",
            valor="não aproveitado: entra no custo",
            fonte="LC 214/2025, art. 47, §9º, I: o optante do Simples não se credita de IBS e CBS.",
        ),
    ]
    com_tratamento = [i for i in itens if i.cst != "000"]
    if com_tratamento:
        lista.append(
            Premissa(
                nome="Redução de alíquota dentro do DAS",
                valor=f"sem redução: {_nomes(com_tratamento)} {_paga(com_tratamento)} as alíquotas efetivas do anexo",
                fonte="Premissa da equipe, ainda não validada. A calculadora oficial do Simples aplica as alíquotas "
                "efetivas informadas, sem a redução que a classificação tributária dá no regime regular. Não "
                "verificamos na lei se a redução vale dentro do DAS: validar com o contador.",
            )
        )
    return lista


def premissas(
    op: Operacao,
    regime: Regime,
    itens: Sequence[ItemBase],
    usou_rr: bool,
    creditos_pelo_motor: Sequence[ItemBase] = (),
    carga_atual_pct: Decimal | None = None,
    com_margem: bool = False,
) -> list[Premissa]:
    lista = _premissas_das_aliquotas(itens, usou_rr, op.data.year, op.aliquotasNominais)
    if regime == Regime.SIMPLES_TRADICIONAL and op.premissasDas is not None:
        lista += _premissas_do_simples(op.premissasDas, itens)
    if creditos_pelo_motor:
        lista.append(
            Premissa(
                nome="Crédito das compras sem valor informado",
                valor=f"calculado sobre o custo, pela calculadora oficial do regime regular: {_nomes(creditos_pelo_motor)}",
                fonte="Supõe um fornecedor no regime regular, na data e com as alíquotas da operação.",
            )
        )
    if carga_atual_pct is not None:
        lista.append(
            Premissa(
                nome="Carga atual informada",
                valor=f"{br(carga_atual_pct)}% do preço",
                fonte="Informada pelo usuário, só para comparação. Não entra em nenhuma conta.",
            )
        )
    if com_margem:
        lista.append(PREMISSA_MARGEM_SEM_DAS)
    lista.append(
        Premissa(
            nome="ICMS",
            valor="fora das contas",
            fonte="Simplificação do produto. Em 2027 o ICMS ainda existe e é deduzido da base do IBS e da CBS "
            "(exemplos da documentação da calculadora oficial do regime regular).",
        )
    )
    return lista


def simulado(op: Operacao, regime: Regime, motor_sinalizou: bool, estados: Sequence[EstadoItem]) -> bool:
    """Há premissa de alíquota (DAS ou nominais) ou o próprio motor marcou o cálculo como simulado."""
    return (
        regime == Regime.SIMPLES_TRADICIONAL
        or op.aliquotasNominais is not None
        or motor_sinalizou
        or EstadoItem.CALCULO_SIMULADO in estados
    )


def aviso_simulacao(op: Operacao, regime: Regime, eh_simulado: bool) -> str | None:
    """Frase de estado para o título da tela (seção 12 do plano)."""
    if not eh_simulado:
        return None
    ano = op.data.year
    if regime == Regime.SIMPLES_TRADICIONAL and op.premissasDas is not None:
        das = op.premissasDas
        return (
            f"Simulação de {ano} com alíquotas efetivas do Simples assumidas "
            f"(CBS {br(das.pCBSSN)}%, IBS {br(das.pIBSSN)}%)"
        )
    if op.aliquotasNominais is not None:
        return f"Simulação de {ano} com CBS {br(op.aliquotasNominais.cbs)}% assumida"
    return f"Simulação de {ano}: a calculadora oficial marcou o cálculo como simulado"
