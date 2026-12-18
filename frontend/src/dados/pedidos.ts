// Os pedidos de cálculo montados só com o que o GET /catalogo devolveu (ADR 0011).
//
// Nenhuma alíquota, data ou premissa fica escrita na tela (P6): tudo vem de `cenario.operacao`. O lote de
// cada linha é `loteReferencia`, o mesmo da explicação e do preço para a meta. A conta é a do teste do backend
// test_tela.py::entrada, que confere a margem refeita pela tela contra a do alerta.

import type { components } from '../api/esquema.gen.ts';

export type Esquemas = components['schemas'];
export type Catalogo = Esquemas['CatalogoResposta'];
export type ItemCatalogo = Esquemas['ItemCatalogoEstado'];
export type Carrinho = Esquemas['CarrinhoResposta'];
export type ItemCalculado = Esquemas['ItemCalculado'];
export type Regime = Esquemas['Regime'];
export type Alerta = Esquemas['Alerta'];
export type ErroMotor = Esquemas['ErroMotor'];
export type Premissa = Esquemas['Premissa'];
export type Explicacao = Esquemas['ExplicarResposta'];
export type Candidata = Esquemas['ClassificacaoCandidata'];
export type ReciboNota = Esquemas['NfeImportarResposta'];
export type Notas = Esquemas['NotasResposta'];
export type NotaImportada = Esquemas['NotaImportada'];
export type ClienteB2B = Esquemas['ClienteB2BEstado'];
export type PedidoDeRegime = Esquemas['RegimeCompararRequisicao'];
export type Comparacao = Esquemas['RegimeCompararResposta'];
export type ReciboDaNota = Esquemas['ReciboDaNotaResposta'];
export type LinhaSemPar = Esquemas['ItemNotaSemPar'];

type ItemCarrinho = Esquemas['CarrinhoRequisicao']['itens'][number];

/** Tira os campos vazios: a API recusa `null` onde o campo é opcional só por omissão. */
function semVazios<T extends object>(objeto: T): T {
  return Object.fromEntries(Object.entries(objeto).filter(([, v]) => v !== null && v !== undefined)) as T;
}

/**
 * O item do catálogo como linha do carrinho, na quantidade pedida, ao preço de venda atual e com o custo da última
 * nota.
 *
 * O crédito por unidade só vai quando veio do grupo IBSCBS da nota (`fonteCredito: 'nfe'`), que é o que o contrato
 * define para `creditoCompraUnitario`. O crédito que o motor calculou numa nota sem o grupo fica de fora: o backend o
 * refaz sobre o custo e põe o item na premissa da hipótese. Mandar esse crédito faria o cálculo dizer que ele foi lido
 * da nota (ADR 0014; revisão por funcionalidade, E2).
 */
export function linhaDoItem(item: ItemCatalogo, quantidade: string | number): ItemCarrinho {
  const linha: ItemCarrinho = {
    id: item.id,
    descricao: item.descricao,
    cst: item.cst,
    cClassTrib: item.cClassTrib,
    unidade: item.unidade,
    quantidade: String(quantidade),
    valorUnitario: item.precoVenda,
  };
  // Os opcionais só vão quando têm valor (o contrato não aceita `undefined`).
  if (item.ncm) {
    linha.ncm = item.ncm;
  }
  if (item.nbs) {
    linha.nbs = item.nbs;
  }
  if (item.impostoSeletivo) {
    linha.impostoSeletivo = item.impostoSeletivo;
  }
  const custo = item.custoAtual;
  if (custo) {
    linha.custoUnitario = custo.custoUnitario;
    if (custo.fonteCredito === 'nfe' && custo.creditoCompraUnitario !== null) {
      linha.creditoCompraUnitario = custo.creditoCompraUnitario;
    }
  }
  return linha;
}

/** O carrinho do catálogo inteiro, um lote de referência por item, no regime pedido. */
export function pedidoDoCatalogo(catalogo: Catalogo, regime: Regime): Esquemas['CarrinhoRequisicao'] {
  return {
    ...semVazios(catalogo.cenario.operacao),
    regime,
    itens: catalogo.itens.map((item) => linhaDoItem(item, catalogo.loteReferencia)),
  };
}

/** A data do cenário é anterior a 2027: não há lado tradicional para comparar (VSN-015, ADR 0007). */
export function antesDaComparacao(catalogo: Catalogo): boolean {
  return Number(catalogo.cenario.operacao.data.slice(0, 4)) < 2027;
}

/**
 * A venda mensal ao cliente empresa, como o catálogo a descreve (`compraMensal`), ao preço de venda atual
 * e com o custo da última nota de cada item (teste do backend test_tela.py::entrada). O crédito segue a regra de
 * `linhaDoItem`: o do motor fica de fora, e o backend responde `fonteCredito: 'motor'`, com a hipótese impressa.
 *
 * Devolve null se algum item da venda não estiver no catálogo. O backend não deixa isso acontecer: confere as
 * sementes, só aceita cliente com itens do catálogo e não arquiva o item da compra de um cliente (409,
 * ADR 0017). Mesmo assim, a tela não inventa um item.
 */
export function pedidoDeRegime(catalogo: Catalogo, cliente: ClienteB2B): PedidoDeRegime | null {
  const itens: ItemCarrinho[] = [];
  for (const compra of cliente.compraMensal) {
    const item = catalogo.itens.find((i) => i.id === compra.itemId);
    if (!item) {
      return null;
    }
    itens.push(linhaDoItem(item, compra.quantidade));
  }
  return {
    ...semVazios(catalogo.cenario.operacao),
    cliente: { nome: cliente.nome, regime: cliente.regime },
    itens,
  };
}

/** A nota mais recente que mexeu no custo dos itens, e quantos itens ela atualizou. */
export function ultimaNota(catalogo: Catalogo): { numero: string | null; data: string; itens: number } | null {
  const custos = catalogo.itens.flatMap((i) => (i.custoAtual ? [i.custoAtual] : []));
  if (custos.length === 0) {
    return null;
  }
  // As datas vêm com fuso; a ordem é a do instante (ADR 0003).
  const maisRecente = custos.reduce((a, b) => (Date.parse(b.data) > Date.parse(a.data) ? b : a));
  const itens = custos.filter((c) => c.notaNumero === maisRecente.notaNumero && c.data === maisRecente.data);
  return { numero: maisRecente.notaNumero ?? null, data: maisRecente.data, itens: itens.length };
}

export const NOME_REGIME: Record<Regime, string> = {
  simples_tradicional: 'Simples tradicional',
  simples_hibrido: 'Simples híbrido',
};

/**
 * O estado do item em palavras do ofício (plano, seção 12), nunca um selo genérico.
 * Os erros de classificação dos dois motores (REG-011 e VSN-047) dizem a mesma coisa para quem vende.
 */
export function estadoEmPalavras(item: Pick<ItemCalculado, 'estado' | 'erros' | 'motivoEstado'>): string {
  const codigos = item.erros.map((e) => e.codigo);
  if (codigos.includes('REG-011') || codigos.includes('VSN-047')) {
    return 'A NCM não combina com a classificação tributária';
  }
  switch (item.estado) {
    case 'CALCULADO':
      return 'Calculado';
    case 'CALCULO_SIMULADO':
      return 'Calculado com as premissas';
    case 'NAO_CALCULADO':
      return item.motivoEstado ?? 'A calculadora oficial não calculou este item';
    case 'NAO_IMPLEMENTADO':
      return 'A calculadora oficial ainda não calcula este caso';
    case 'FALHA_TECNICA':
      return 'A calculadora oficial falhou neste item';
    case 'INCONSISTENCIA_ENTRADA':
      return item.erros[0]?.titulo ?? 'Dados do item não conferem';
  }
}

/** O item volta com erro de classificação, que a tela corrige com as candidatas oficiais. */
export function precisaCorrigirClassificacao(item: Pick<ItemCalculado, 'erros'>): boolean {
  return item.erros.some((e) => e.codigo === 'REG-011' || e.codigo === 'VSN-047');
}

/**
 * A recusa da classificação em palavras de quem vende (C7). O código e o título do erro da calculadora (REG-011,
 * VSN-047) ficam em "Detalhes técnicos": os dois dizem que a classificação não vale para a NCM do item.
 */
export function recusaEmPalavras(cClassTrib: string): string {
  return `A calculadora oficial não aceita a classificação ${cClassTrib} para este produto: ela não vale para a NCM dele.`;
}

/**
 * O alcance de uma classificação candidata (C7), no lugar de "específica deste produto". `especificaDoProduto`: vale
 * para esta NCM e não para uma NCM sem benefício (contrato, método do ADR 0003).
 */
export function alcanceDaClassificacao(especificaDoProduto: boolean): string {
  return especificaDoProduto ? 'própria para este tipo de produto' : 'vale para qualquer produto';
}

export function calculado(item: Pick<ItemCalculado, 'estado'>): boolean {
  return item.estado === 'CALCULADO' || item.estado === 'CALCULO_SIMULADO';
}

/** O nome da premissa que o backend imprime quando um item com tratamento é calculado no Simples tradicional. */
export const PREMISSA_REDUCAO_NO_DAS = 'Redução de alíquota dentro do DAS';

/**
 * O item calculado no Simples tradicional sem a redução que a classificação dá no regime regular (C8): a premissa
 * rotulada do ADR 0003, ainda não validada (o D4, que só a resposta dos contadores resolve). A regra é a mesma que o
 * backend usa para imprimir a premissa (`backend/app/cenarios/premissas.py`): regime tradicional e CST que não é 000.
 */
export function semReducaoNoDas(
  regime: Regime,
  item: Pick<ItemCatalogo, 'cst'>,
  linha: Pick<ItemCalculado, 'estado'> | undefined,
): boolean {
  return regime === 'simples_tradicional' && item.cst !== '000' && linha !== undefined && calculado(linha);
}

/** Margem abaixo da meta: o único dado que leva a cor negativa na tela. */
export function abaixoDoAlvo(margemPct: string | null | undefined, alvoPct: string): boolean {
  return margemPct !== null && margemPct !== undefined && Number(margemPct) < Number(alvoPct);
}

/**
 * A situação do produto (etapa 8, #131 e #132), a mesma da bolinha (`.situacao--*`, tokens `--bolinha-*`): `ok` dá o
 * lucro da meta, `alerta` precisa de preço novo (margem abaixo da meta), `incompleto` ficou sem margem (o item fora
 * das contas, com o cadastro a completar). A margem é a do cálculo do backend, a mesma do Catálogo.
 */
export type SituacaoDoItem = 'ok' | 'alerta' | 'incompleto';

export function situacaoDoItem(margemPct: string | null | undefined, alvoPct: string): SituacaoDoItem {
  if (margemPct === null || margemPct === undefined) {
    return 'incompleto';
  }
  return abaixoDoAlvo(margemPct, alvoPct) ? 'alerta' : 'ok';
}
