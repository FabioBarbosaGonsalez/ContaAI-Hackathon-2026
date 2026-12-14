// A imagem 3D do produto (#133): do Microsoft Fluent Emoji 3D (MIT), baixada uma vez por
// scripts/baixar-imagens-dos-produtos.py e servida pelo próprio site em /produtos/ (a CSP continua img-src 'self').
// O script escreve também src/telas/produtos.css, com uma classe por imagem; esta tabela só escolhe o nome.
//
// A escolha é determinística e só usa o que o catálogo já tem:
// 1. a NCM: o prefixo mais longo da tabela que casa com ela (posição de 4 dígitos, subposição de 6, às vezes 5).
//    Só entram prefixos em que todo produto ali cabe na imagem; uma posição mista (1905, pães e biscoitos) entra
//    pelas subposições;
// 2. sem NCM que case, as palavras da descrição, na ordem em que aparecem: "Biscoito de chocolate" é biscoito.
//    Uma expressão de duas palavras ("batata frita") conta na posição em que começa; palavras no plural simples
//    também casam;
// 3. sem nada que case, nenhuma imagem: nunca a de outro produto. A geração por IA dos tipos que faltam é a #208,
//    bloqueada.

/** NCM (só dígitos, prefixo) → arquivo em public/produtos/, sem a extensão. */
export const IMAGEM_POR_NCM: Readonly<Record<string, string>> = {
  // Capítulo 2: carnes.
  '0201': 'carne', // bovina, fresca ou resfriada
  '0202': 'carne', // bovina, congelada
  '0203': 'carne', // suína
  '0204': 'carne', // ovina e caprina
  '0207': 'frango', // aves
  '021012': 'bacon', // barrigas (toucinho entremeado) salgadas ou defumadas
  // Capítulo 3: peixes e camarões.
  '0302': 'peixe',
  '0303': 'peixe',
  '0304': 'peixe', // filés
  '030616': 'camarao',
  '030617': 'camarao',
  '030635': 'camarao',
  '030636': 'camarao',
  // Capítulo 4: leite e derivados, ovos, mel.
  '0401': 'leite',
  '0402': 'leite', // em pó, condensado
  '0405': 'manteiga',
  '0406': 'queijo',
  '0407': 'ovo',
  '0409': 'mel',
  // Capítulo 6: plantas e flores.
  '0602': 'planta',
  '0603': 'flores',
  // Capítulo 7: hortaliças.
  '0701': 'batata',
  '0702': 'tomate',
  '070310': 'cebola',
  '070320': 'alho',
  '0705': 'alface',
  '070610': 'cenoura',
  '0707': 'pepino',
  '070810': 'ervilha',
  '070930': 'berinjela',
  '07095': 'cogumelo',
  '070960': 'pimentao',
  '07133': 'feijao',
  '071420': 'batata-doce',
  // Capítulo 8: frutas e castanhas.
  '08011': 'coco',
  '08012': 'castanha', // castanha-do-pará
  '08013': 'castanha', // de caju
  '0803': 'banana',
  '080430': 'abacaxi',
  '080440': 'abacate',
  '080450': 'manga',
  '080510': 'laranja',
  '08052': 'laranja', // tangerinas
  '080550': 'limao',
  '0806': 'uva',
  '080711': 'melancia',
  '080719': 'melao',
  '080810': 'maca',
  '080830': 'pera',
  '08092': 'cereja',
  '08093': 'pessego',
  '081010': 'morango',
  '081040': 'mirtilo',
  '081050': 'kiwi',
  // Capítulo 9: café, chá, mate, gengibre.
  '0901': 'cafe',
  '0902': 'cha',
  '0903': 'mate',
  '09101': 'gengibre',
  // Capítulo 10: cereais.
  '1005': 'milho',
  '1006': 'arroz',
  // Capítulos 12 e 15.
  '1202': 'amendoim',
  '1509': 'azeitona', // azeite de oliva
  // Capítulo 17: balas e confeitos sem cacau.
  '1704': 'bala',
  // Capítulo 18: chocolate em barra (180631 recheado, 180632 não recheado). O cacau em pó e as bebidas ficam de fora.
  '18063': 'chocolate',
  // Capítulo 19: massas, biscoitos, torradas.
  '1902': 'macarrao',
  '190531': 'biscoito', // bolachas e biscoitos adicionados de edulcorante
  '190532': 'biscoito', // waffles e wafers
  '190540': 'pao', // torradas e pão torrado
  // Capítulos 20 e 21.
  '200410': 'batata-frita', // batatas preparadas, congeladas
  '2009': 'suco',
  '21011': 'cafe', // café solúvel e extratos
  '2105': 'sorvete',
  // Capítulo 22: bebidas. A água (2201) fica sem imagem: nenhuma do conjunto é uma garrafa de água.
  '220210': 'refrigerante',
  '2203': 'cerveja',
  '2204': 'vinho',
  '220410': 'espumante',
  '2208': 'destilado',
  // Capítulos 24, 25, 30, 33, 34.
  '2402': 'cigarro',
  '2501': 'sal',
  '3004': 'remedio',
  '300510': 'curativo',
  '330410': 'batom',
  '330430': 'esmalte',
  '3305': 'frasco', // xampus e produtos para o cabelo
  '340111': 'sabonete',
  '3406': 'vela',
  // Capítulos 48, 82, 85, 96.
  '481810': 'papel-higienico',
  '8212': 'lamina',
  '8506': 'pilha',
  '8539': 'lampada',
  '960310': 'vassoura',
  '960321': 'escova-de-dentes',
};

/** Expressões de mais de uma palavra, sem acento e em minúsculas. */
const IMAGEM_POR_EXPRESSAO: readonly (readonly [expressao: string, arquivo: string])[] = [
  ['batata frita', 'batata-frita'],
  ['batata doce', 'batata-doce'],
  ['maca verde', 'maca-verde'],
  ['papel higienico', 'papel-higienico'],
  ['escova de dente', 'escova-de-dentes'],
  ['escova dental', 'escova-de-dentes'],
  ['pao frances', 'pao-baguete'],
  ['carne com osso', 'carne-com-osso'],
  ['agua de coco', 'coco'],
  ['erva mate', 'mate'],
];

/** Palavra (sem acento, minúsculas, no singular) → arquivo. */
const IMAGEM_POR_PALAVRA: Readonly<Record<string, string>> = {
  abacate: 'abacate',
  abacaxi: 'abacaxi',
  alface: 'alface',
  alho: 'alho',
  amendoim: 'amendoim',
  arroz: 'arroz',
  azeite: 'azeitona',
  azeitona: 'azeitona',
  bacon: 'bacon',
  baguete: 'pao-baguete',
  bala: 'bala',
  banana: 'banana',
  batata: 'batata',
  batom: 'batom',
  berinjela: 'berinjela',
  biscoito: 'biscoito',
  bolacha: 'biscoito',
  bolo: 'bolo',
  brocolis: 'brocolis',
  cafe: 'cafe',
  camarao: 'camarao',
  carne: 'carne',
  castanha: 'castanha',
  cebola: 'cebola',
  cenoura: 'cenoura',
  cereja: 'cereja',
  cerveja: 'cerveja',
  cha: 'cha',
  chocolate: 'chocolate',
  cigarro: 'cigarro',
  coco: 'coco',
  cogumelo: 'cogumelo',
  coquetel: 'coquetel',
  croissant: 'croissant',
  cupcake: 'cupcake',
  curativo: 'curativo',
  donut: 'rosquinha',
  ervilha: 'ervilha',
  esmalte: 'esmalte',
  espaguete: 'macarrao',
  espumante: 'espumante',
  esponja: 'esponja',
  feijao: 'feijao',
  flor: 'flores',
  frango: 'frango',
  gelo: 'gelo',
  gengibre: 'gengibre',
  hamburguer: 'hamburguer',
  kiwi: 'kiwi',
  lamina: 'lamina',
  lampada: 'lampada',
  laranja: 'laranja',
  leite: 'leite',
  limao: 'limao',
  maca: 'maca',
  macarrao: 'macarrao',
  manga: 'manga',
  manteiga: 'manteiga',
  mel: 'mel',
  melancia: 'melancia',
  melao: 'melao',
  milho: 'milho',
  mirtilo: 'mirtilo',
  morango: 'morango',
  ovo: 'ovo',
  panqueca: 'panqueca',
  pao: 'pao',
  pepino: 'pepino',
  pera: 'pera',
  peixe: 'peixe',
  pessego: 'pessego',
  picole: 'sorvete',
  pilha: 'pilha',
  pimenta: 'pimenta',
  pimentao: 'pimentao',
  pipoca: 'pipoca',
  pirulito: 'pirulito',
  pizza: 'pizza',
  pretzel: 'pretzel',
  pudim: 'pudim',
  queijo: 'queijo',
  refrigerante: 'refrigerante',
  remedio: 'remedio',
  rosquinha: 'rosquinha',
  sabonete: 'sabonete',
  sal: 'sal',
  salada: 'salada',
  sanduiche: 'sanduiche',
  shampoo: 'frasco',
  sorvete: 'sorvete',
  suco: 'suco',
  tangerina: 'laranja',
  tomate: 'tomate',
  torta: 'torta',
  uva: 'uva',
  vassoura: 'vassoura',
  vela: 'vela',
  vinho: 'vinho',
  waffle: 'waffle',
  xampu: 'frasco',
};

/** Todos os arquivos que a tabela usa; o teste confere que cada um existe em public/produtos/. */
export function arquivosDaTabela(): string[] {
  const todos = [
    ...Object.values(IMAGEM_POR_NCM),
    ...IMAGEM_POR_EXPRESSAO.map(([, arquivo]) => arquivo),
    ...Object.values(IMAGEM_POR_PALAVRA),
  ];
  return [...new Set(todos)].sort();
}

function pelaNcm(ncm: string | null | undefined): string | null {
  const digitos = (ncm ?? '').replace(/\D/g, '');
  for (let tamanho = Math.min(digitos.length, 8); tamanho >= 4; tamanho--) {
    const arquivo = IMAGEM_POR_NCM[digitos.slice(0, tamanho)];
    if (arquivo !== undefined) return arquivo;
  }
  return null;
}

/** A palavra e o singular do plural simples: "ovos" → "ovo", "limoes" → "limao", "paes" → "pao". */
function formas(palavra: string): string[] {
  const todas = [palavra];
  if (palavra.endsWith('oes') || palavra.endsWith('aes')) todas.push(`${palavra.slice(0, -3)}ao`);
  if (palavra.endsWith('es')) todas.push(palavra.slice(0, -2));
  if (palavra.endsWith('s')) todas.push(palavra.slice(0, -1));
  return todas;
}

function pelaDescricao(descricao: string): string | null {
  const palavras = descricao
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  for (let i = 0; i < palavras.length; i++) {
    const daqui = ` ${palavras.slice(i).join(' ')} `;
    const expressao = IMAGEM_POR_EXPRESSAO.find(([e]) => daqui.startsWith(` ${e} `));
    if (expressao !== undefined) return expressao[1];
    for (const forma of formas(palavras[i] ?? '')) {
      const arquivo = IMAGEM_POR_PALAVRA[forma];
      if (arquivo !== undefined) return arquivo;
    }
  }
  return null;
}

/**
 * O nome da imagem do produto (o arquivo em public/produtos/, sem a extensão; a classe .produto-foto--nome), ou null
 * quando nada casa. Primeiro a NCM, depois a descrição.
 */
export function imagemDoProduto(produto: { ncm?: string | null | undefined; descricao: string }): string | null {
  return pelaNcm(produto.ncm) ?? pelaDescricao(produto.descricao);
}
