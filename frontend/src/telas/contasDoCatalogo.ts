// As contas do Catálogo, sem tela: a carga de CBS e IBS de cada linha, o valor por unidade, o achado, a comparação
// entre os regimes, o impacto do item em palavras e as dicas dos cabeçalhos. Nenhuma alíquota é refeita aqui: são
// somas e frases dos valores que o cálculo devolve (usadas em Catalogo.tsx,
// TabelaDoCatalogo.tsx e ComparacaoDeRegimes.tsx).

import { inteiro, noMeioDaFrase, porcentagem, reais, TRACO } from '../dados/formatar.ts';
import {
  abaixoDoAlvo,
  calculado,
  estadoEmPalavras,
  NOME_REGIME,
  semReducaoNoDas,
  type Carrinho,
  type Catalogo as DadosCatalogo,
  type ItemCalculado,
  type ItemCatalogo,
} from '../dados/pedidos.ts';

/** Soma em centavos dos valores como a tela os mostra (app-screens §2.1: totais das partes exibidas). */
function centavos(valor: string | null | undefined): number {
  return valor ? Math.round(Number(valor) * 100) : 0;
}

/** A carga de CBS e IBS de uma linha, somada dos dois valores exibidos. */
function cargaDaLinha(linha: Pick<ItemCalculado, 'tributos'>): number | null {
  const { cbs, ibs } = linha.tributos;
  return cbs === null && ibs === null ? null : centavos(cbs) + centavos(ibs);
}

/**
 * O valor de uma linha por unidade (UX-P7): o total do lote dividido pela quantidade do lote, sem arredondar de novo
 * (com o lote de 100 e o total em centavos, cabe nas 4 casas de `reaisPorUnidade`). É só a conta da tela para ler o
 * mesmo valor por unidade, como o preço de venda; nenhum tributo é refeito.
 */
export function porUnidade(total: string | null | undefined, quantidade: string): number | null {
  const q = Number(quantidade);
  if (total === null || total === undefined || total === '' || !Number.isFinite(q) || q <= 0) {
    return null;
  }
  const t = Number(total);
  return Number.isFinite(t) ? t / q : null;
}

/** Os itens do catálogo que ficaram fora do total (UX-P7): sem linha no cálculo, ou com a linha não calculada. */
export function itensForaDasContas(catalogo: DadosCatalogo, calculo: Carrinho): ItemCatalogo[] {
  return catalogo.itens.filter((item) => {
    const linha = calculo.itens.find((c) => c.id === item.id);
    return linha === undefined || !calculado(linha);
  });
}

/**
 * As dicas dos cabeçalhos (UX-P7). As frases seguem a conta do backend (app/precificacao/carrinho.py): o preço ao
 * cliente é o preço de venda no tradicional e o preço mais a CBS e o IBS no híbrido; a margem é o que sobra do preço de
 * venda depois do custo (e, no tradicional, da CBS e do IBS), sobre o preço ao cliente.
 */
export const DICAS_DO_CATALOGO = {
  cbs:
    'A CBS é o tributo federal da reforma tributária. No Simples tradicional, ela fica dentro do DAS; no híbrido, vem ' +
    'destacada na nota. O valor é o da calculadora oficial.',
  ibs:
    'O IBS é o tributo dos estados e municípios na reforma tributária. Como a CBS, fica dentro do DAS no Simples ' +
    'tradicional e vem destacado na nota no híbrido.',
  reducao:
    'Quanto a classificação do item reduz a alíquota cheia da CBS e do IBS. 100% quer dizer alíquota zero.',
  precoCliente:
    'O que o cliente paga. No Simples tradicional, é o preço de venda, com a CBS e o IBS dentro. No híbrido, é o ' +
    'preço de venda mais a CBS e o IBS da nota.',
  margem:
    'O que sobra do preço de venda depois do custo e, no tradicional, da CBS e do IBS, em porcentagem do preço ao ' +
    'cliente. O restante do DAS (IRPJ, CSLL, CPP etc.) não entra: depois dele, a margem é menor. Embaixo, a meta ' +
    'do item.',
} as const;

/**
 * O achado da tela: o item que mais carrega CBS e IBS, e os itens com redução aplicada. Se o que mais carrega foi
 * contado sem a redução da classificação (`semReducao`, C8), a frase diz que isso é premissa a validar.
 */
export function achadoDoCatalogo(
  calculo: Carrinho,
  lote: number,
  semReducao: ReadonlySet<string> = new Set(),
): string | null {
  const comCarga = calculo.itens
    .filter(calculado)
    .map((linha) => ({ linha, carga: cargaDaLinha(linha) }))
    .filter((x): x is { linha: ItemCalculado; carga: number } => x.carga !== null);
  if (comCarga.length === 0) {
    return null;
  }
  const maior = comCarga.reduce((a, b) => (b.carga > a.carga ? b : a));
  const frases = [
    `No ${NOME_REGIME[calculo.regime]}, ${noMeioDaFrase(maior.linha.descricao)} é o que mais carrega: ${reais(
      maior.carga / 100,
    )} de CBS e IBS a cada ${inteiro(lote)} unidades${
      semReducao.has(maior.linha.id) ? ', contado sem a redução da classificação (premissa a validar)' : ''
    }.`,
  ];
  const reduzidos = calculo.itens.filter((i) => i.reducaoPct !== null && i.reducaoPct !== undefined && Number(i.reducaoPct) > 0);
  if (reduzidos.length > 0) {
    frases.push(
      `Com redução de alíquota: ${reduzidos.map((i) => `${noMeioDaFrase(i.descricao)} (${porcentagem(i.reducaoPct)})`).join(', ')}.`,
    );
  }
  return frases.join(' ');
}

/** Os itens do catálogo calculados sem a redução da classificação (C8). */
export function itensSemReducao(catalogo: Pick<DadosCatalogo, 'itens'>, calculo: Carrinho): Set<string> {
  return new Set(
    catalogo.itens
      .filter((item) => semReducaoNoDas(calculo.regime, item, calculo.itens.find((c) => c.id === item.id)))
      .map((item) => item.id),
  );
}

/**
 * Os dois regimes lado a lado (UX-P2), só com os itens calculados nos dois: somar um item que só um dos regimes
 * calculou compararia catálogos diferentes. Os valores são somas, em centavos, dos que a tabela mostra; o crédito
 * do cliente empresa é o CBS e IBS da linha, a mesma regra do contrato da tela Regime (LC 214/2025, art. 47, §9º, II,
 * no tradicional; o destacado na nota, no híbrido).
 */
export interface LadoDaComparacao {
  precoCliente: number;
  creditoCliente: number;
  abaixoDoAlvo: number;
}

interface ComparacaoDoCatalogo {
  itens: number;
  /** Os itens que um dos regimes não calculou, fora das somas. */
  fora: string[];
  tradicional: LadoDaComparacao;
  hibrido: LadoDaComparacao;
}

export function comparacaoDoCatalogo(
  catalogo: Pick<DadosCatalogo, 'itens'>,
  tradicional: Carrinho,
  hibrido: Carrinho,
): ComparacaoDoCatalogo {
  const lado = (): LadoDaComparacao => ({ precoCliente: 0, creditoCliente: 0, abaixoDoAlvo: 0 });
  const resultado: ComparacaoDoCatalogo = { itens: 0, fora: [], tradicional: lado(), hibrido: lado() };
  for (const item of catalogo.itens) {
    const t = tradicional.itens.find((l) => l.id === item.id);
    const h = hibrido.itens.find((l) => l.id === item.id);
    if (t === undefined || h === undefined || !calculado(t) || !calculado(h)) {
      resultado.fora.push(item.descricao);
      continue;
    }
    resultado.itens += 1;
    for (const [soma, linha] of [
      [resultado.tradicional, t],
      [resultado.hibrido, h],
    ] as const) {
      soma.precoCliente += centavos(linha.precoCliente);
      soma.creditoCliente += cargaDaLinha(linha) ?? 0;
      soma.abaixoDoAlvo += abaixoDoAlvo(linha.margemPct ?? null, item.margemAlvoPct) ? 1 : 0;
    }
  }
  return resultado;
}

/**
 * A premissa de preço do Catálogo (B2 do teste da demo): o preço de venda fica o mesmo nos dois regimes, e no híbrido
 * a CBS e o IBS vão por fora (app/precificacao/carrinho.py). A tela Regime usa a outra (o mesmo total ao cliente).
 */
export const PREMISSA_DE_PRECO_DO_CATALOGO =
  'o preço de venda fica o mesmo, e no híbrido a CBS e o IBS vão por fora, somados ao preço. O cliente paga mais, e ' +
  'a margem do híbrido supõe que ele aceite pagar.';

/** O veredito em frase: quanto o cliente paga a mais no híbrido e quanto de crédito leva, se for empresa. */
export function fraseDaComparacao(c: ComparacaoDoCatalogo, lote: number): string {
  const diferenca = c.hibrido.precoCliente - c.tradicional.precoCliente;
  const quantos = c.itens === 1 ? 'pelo item' : `pelos ${inteiro(c.itens)} itens`;
  const itens = `${quantos} (${inteiro(lote)} unidades de cada)`;
  const preco =
    diferenca > 0
      ? `No híbrido, o cliente paga ${reais(diferenca / 100)} a mais ${itens}, ` +
        'porque o CBS e o IBS vão destacados na nota.'
      : `O cliente paga o mesmo nos dois regimes ${itens}.`;
  const creditoHibrido = reais(c.hibrido.creditoCliente / 100);
  const creditoTradicional = reais(c.tradicional.creditoCliente / 100);
  return (
    `${preco} Se o cliente for empresa, ele usa ${creditoHibrido} de crédito no híbrido, ` +
    `contra ${creditoTradicional} no tradicional; o consumidor final não usa crédito.`
  );
}

/** O impacto do item em palavras, antes dos números (ADR 0021, etapa 4): a margem contra o alvo e a redução. */
interface Impacto {
  frase: string;
  negativo: boolean;
  detalhe: string | null;
}

export function impactoDaLinha(
  item: Pick<ItemCatalogo, 'margemAlvoPct'>,
  linha: Pick<ItemCalculado, 'estado' | 'erros' | 'motivoEstado' | 'margemPct' | 'reducaoPct'> | undefined,
): Impacto {
  if (linha === undefined) {
    return { frase: TRACO, negativo: false, detalhe: null };
  }
  if (!calculado(linha)) {
    return { frase: estadoEmPalavras(linha), negativo: true, detalhe: null };
  }
  const reducao = linha.reducaoPct === null || linha.reducaoPct === undefined ? 0 : Number(linha.reducaoPct);
  const detalhe =
    reducao >= 100
      ? 'Alíquota zerada (redução de 100%)'
      : reducao > 0
        ? `Alíquota reduzida em ${porcentagem(reducao)}`
        : null;
  if (linha.margemPct === null || linha.margemPct === undefined) {
    return { frase: 'Margem não calculada', negativo: false, detalhe };
  }
  if (abaixoDoAlvo(linha.margemPct, item.margemAlvoPct)) {
    return { frase: 'Margem abaixo da meta', negativo: true, detalhe };
  }
  const acima = Number(linha.margemPct) > Number(item.margemAlvoPct);
  return { frase: acima ? 'Margem acima da meta' : 'Margem na meta', negativo: false, detalhe };
}

/** CST do Imposto Seletivo sem nova incidência (a revenda; backend, CST_IS_SEM_INCIDENCIA). */
const CST_IS_SEM_INCIDENCIA = '200';

/**
 * O Imposto Seletivo do item sujeito a ele (B4 do teste da demo): a página inicial promete o IS de cada item, e as
 * premissas citam a alíquota. O valor é o da calculadora oficial; na revenda (CST 200), ele sai zero.
 */
export function fraseDoSeletivo(
  item: Pick<ItemCatalogo, 'impostoSeletivo'>,
  linha: Pick<ItemCalculado, 'tributos'>,
): string {
  const valor = reais(linha.tributos.impostoSeletivo ?? '0');
  return item.impostoSeletivo?.cst === CST_IS_SEM_INCIDENCIA
    ? `Imposto Seletivo: ${valor}. Na revenda não há nova incidência do imposto.`
    : `Imposto Seletivo: ${valor}.`;
}

/** A coluna "Redução" só aparece quando algum item tem redução; sem nenhuma, era uma coluna inteira de "—". */
export function temReducao(calculo: Carrinho): boolean {
  return calculo.itens.some((l) => Number(l.reducaoPct ?? 0) > 0);
}
