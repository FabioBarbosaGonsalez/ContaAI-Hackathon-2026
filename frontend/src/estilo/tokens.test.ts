import { describe, expect, it } from 'vitest';
import direcao from '../../../.taste-skill/app/direction.json';
import tokensCss from './tokens.css?raw';

/** Os tokens de um trecho de CSS como mapa nome → valor (o último valor de cada nome vence). */
function lerTokens(css: string): Map<string, string> {
  const tokens = new Map<string, string>();
  for (const [, nome, valor] of css.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/g)) {
    if (nome !== undefined && valor !== undefined) {
      tokens.set(nome, valor.trim());
    }
  }
  return tokens;
}

/** O primeiro :root do arquivo: os tokens que valem sem desfoque. */
const raiz = /:root\s*\{([^}]*)\}/.exec(tokensCss)?.[1] ?? '';
const tokens = lerTokens(raiz);
/** O vidro de verdade, no bloco @supports (backdrop-filter). */
const comDesfoque = lerTokens(/@supports[^{]*\{\s*:root\s*\{([^}]*)\}/.exec(tokensCss)?.[1] ?? '');

/** Um valor em rem convertido para px, na raiz padrão de 16px; os outros valores voltam como estão. */
function emPx(valor: string | undefined): string | undefined {
  const rem = valor === undefined ? null : /^(\d+(?:\.\d+)?)rem$/.exec(valor);
  return rem?.[1] === undefined ? valor : `${String(Number(rem[1]) * 16)}px`;
}

function cor(nome: string): string {
  const valor = tokens.get(nome);
  if (valor === undefined || !/^#[0-9a-f]{6}$/i.test(valor)) {
    throw new Error(`Token ${nome} ausente ou fora do formato #rrggbb: ${String(valor)}`);
  }
  return valor;
}

function canais(hex: string): [number, number, number] {
  return [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
}

function hexDe([r, g, b]: [number, number, number]): string {
  return `#${[r, g, b].map((c) => Math.round(c).toString(16).padStart(2, '0')).join('')}`;
}

/** Um vidro `rgb(R G B / A%)` composto sobre uma cor sólida: a cor que o olho vê sem o desfoque ajudar. */
function vidroSobre(nome: string, fundo: string): string {
  const valor = comDesfoque.get(nome) ?? '';
  const partes = /^rgb\((\d+) (\d+) (\d+) \/ (\d+)%\)$/.exec(valor);
  if (partes === null) {
    throw new Error(`Vidro ${nome} fora do formato rgb(R G B / A%): ${valor}`);
  }
  const [, r, g, b, a] = partes.map(Number) as [number, number, number, number, number];
  const alfa = a / 100;
  const [fr, fg, fb] = canais(fundo);
  return hexDe([r * alfa + fr * (1 - alfa), g * alfa + fg * (1 - alfa), b * alfa + fb * (1 - alfa)]);
}

/** Luminância relativa, como a define a WCAG 2.2 (sRGB, limiar 0,04045). */
function luminancia(hex: string): number {
  const [r, g, b] = canais(hex).map((c) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contraste(a: string, b: string): number {
  const [claro, escuro] = [luminancia(a), luminancia(b)].sort((x, y) => y - x) as [number, number];
  return (claro + 0.05) / (escuro + 0.05);
}

/**
 * Os fundos de verdade de cada texto: as superfícies sólidas, o ponto mais escuro do gradiente pérola e os dois vidros
 * compostos sobre esse ponto (o pior caso: o vidro em cima da parte mais escura do fundo).
 */
const FUNDOS: Record<string, () => string> = {
  '--cartao': () => cor('--cartao'),
  '--superficie': () => cor('--superficie'),
  '--fundo': () => cor('--fundo'),
  '--fundo-escuro': () => cor('--fundo-escuro'),
  '--elevado': () => cor('--elevado'),
  'vidro sobre o fundo escuro': () => vidroSobre('--vidro', cor('--fundo-escuro')),
  'vidro forte sobre o fundo escuro': () => vidroSobre('--vidro-forte', cor('--fundo-escuro')),
  'material de estrutura sobre o fundo escuro': () => vidroSobre('--material-estrutura', cor('--fundo-escuro')),
  'material de interação sobre o fundo escuro': () => vidroSobre('--material-interacao', cor('--fundo-escuro')),
};

function corDoFundo(nome: string): string {
  const fundo = FUNDOS[nome];
  return fundo === undefined ? cor(nome) : fundo();
}

describe('fórmula de contraste', () => {
  it('confere com os extremos e um valor conhecido', () => {
    expect(contraste('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contraste('#ffffff', '#ffffff')).toBeCloseTo(1, 5);
    // #767676 no branco é o cinza clássico de 4,54:1.
    expect(contraste('#767676', '#ffffff')).toBeCloseTo(4.54, 2);
  });

  it('o vidro composto fica entre a cor dele e o fundo', () => {
    const fundo = cor('--fundo-escuro');
    const composto = vidroSobre('--vidro', fundo);
    expect(luminancia(composto)).toBeGreaterThan(luminancia(fundo));
    expect(luminancia(composto)).toBeLessThan(luminancia('#ffffff'));
  });
});

const TODOS_OS_FUNDOS = Object.keys(FUNDOS);

describe('texto: 4,5:1 em todo fundo, até no pior ponto (WCAG 2.2, 1.4.3)', () => {
  const textos = ['--texto', '--texto-suave', '--positivo', '--negativo', '--atencao'];
  const pares: [string, string][] = textos.flatMap((t) => TODOS_OS_FUNDOS.map((f): [string, string] => [t, f]));
  it.each(pares)('%s sobre %s', (frente, fundo) => {
    expect(contraste(cor(frente), corDoFundo(fundo))).toBeGreaterThanOrEqual(4.5);
  });
});

describe('texto de botão e de selo: 4,5:1 (WCAG 2.2, 1.4.3)', () => {
  const pares: [string, string][] = [
    ['--acao-texto', '--acao'],
    ['--acao-texto', '--acao-hover'],
    ['--acao-texto', '--negativo'], // o botão de excluir a conta (conta.css, .botao-perigo)
    ['--acao-texto', '--selo-negativo-tinta'], // o mesmo botão sob o ponteiro
    ['--texto', '--acao-secundaria'],
    ['--texto', '--controle'], // o botão secundário sob o ponteiro
    ['--desligado-texto', '--acao-secundaria'],
    ['--selo-positivo-tinta', '--selo-positivo-fundo'],
    ['--selo-negativo-tinta', '--selo-negativo-fundo'],
    ['--selo-atencao-tinta', '--selo-atencao-fundo'],
    ['--selo-neutro-tinta', '--selo-neutro-fundo'],
  ];
  it.each(pares)('%s sobre %s', (frente, fundo) => {
    expect(contraste(cor(frente), cor(fundo))).toBeGreaterThanOrEqual(4.5);
  });
});

/**
 * UX-P10: o texto secundário e o dos controles desligados, medidos também sobre os fundos coloridos em que aparecem
 * (dentro dos avisos e selos, no trilho do seletor e no botão secundário sob o ponteiro), e o texto desligado sobre
 * todo fundo. A WCAG não exige contraste de controle desligado (1.4.3, "inactive user interface component"), mas a
 * tela o mantém legível.
 */
describe('texto secundário e desligado nos fundos coloridos: 4,5:1 (WCAG 2.2, 1.4.3)', () => {
  const coloridos = [
    '--acao-secundaria',
    '--controle',
    '--selo-positivo-fundo',
    '--selo-negativo-fundo',
    '--selo-atencao-fundo',
    '--selo-neutro-fundo',
  ];
  const pares: [string, string][] = [
    ...coloridos.map((f): [string, string] => ['--texto-suave', f]),
    ...[...coloridos, ...TODOS_OS_FUNDOS].map((f): [string, string] => ['--desligado-texto', f]),
  ];
  it.each(pares)('%s sobre %s', (frente, fundo) => {
    expect(contraste(cor(frente), corDoFundo(fundo))).toBeGreaterThanOrEqual(4.5);
  });
});

describe('gráfico, foco, borda de campo, força da senha e bolinhas de situação: 3:1 (WCAG 2.2, 1.4.11 e 2.4.13)', () => {
  const frentes = [
    '--grafico-destaque',
    '--grafico-tinta',
    '--grafico-comparacao',
    '--negativo',
    '--foco',
    '--borda-campo',
    '--forca-fraca',
    '--forca-media',
    '--forca-forte',
    '--bolinha-ok',
    '--bolinha-alerta',
    '--bolinha-incompleto',
  ];
  const pares: [string, string][] = frentes.flatMap((t) => TODOS_OS_FUNDOS.map((f): [string, string] => [t, f]));
  it.each(pares)('%s sobre %s', (frente, fundo) => {
    expect(contraste(cor(frente), corDoFundo(fundo))).toBeGreaterThanOrEqual(3);
  });
});

// Os componentes sobre os trilhos e as réguas onde eles de fato ficam (#166), fora dos fundos de página acima: a barra
// da força da senha no trilho, as barras dos gráficos no trilho, a borda da opção marcada do segmentado e o anel do
// foco dentro do segmentado. A pílula do botão secundário (--acao-secundaria) fica de fora de propósito: ela tem 1,01
// a 1,22:1 nos fundos, e o que identifica o botão é o texto (WCAG 2.2, 1.4.11, "informação visual necessária").
describe('componentes sobre o trilho em que ficam: 3:1 (WCAG 2.2, 1.4.11)', () => {
  const pares: [string, string][] = [
    ['--forca-fraca', '--controle'],
    ['--forca-media', '--controle'],
    ['--forca-forte', '--controle'],
    ['--grafico-tinta', '--controle'],
    ['--negativo', '--controle'],
    ['--grafico-tinta', '--regua'],
    ['--grafico-destaque', '--regua'],
    ['--grafico-comparacao', '--regua'],
    ['--negativo', '--regua'],
    ['--borda-campo', '--acao-secundaria'],
    ['--foco', '--acao-secundaria'],
    ['--foco', '--controle'],
  ];
  it.each(pares)('%s sobre %s', (frente, fundo) => {
    expect(contraste(cor(frente), cor(fundo))).toBeGreaterThanOrEqual(3);
  });
});

describe('o vidro tem fallback sólido', () => {
  it('sem desfoque, o vidro é a superfície sólida', () => {
    expect(tokens.get('--vidro')).toBe('var(--superficie)');
    expect(tokens.get('--vidro-forte')).toBe('var(--superficie)');
    expect(tokens.get('--vidro-filtro')).toBe('none');
  });

  it('com prefers-reduced-transparency, volta à superfície sólida', () => {
    const reduzido = lerTokens(/prefers-reduced-transparency:\s*reduce\)\s*\{\s*:root\s*\{([^}]*)\}/.exec(tokensCss)?.[1] ?? '');
    expect(reduzido.get('--vidro')).toBe('var(--superficie)');
    expect(reduzido.get('--vidro-filtro')).toBe('none');
  });
});

/** Os tokens de um bloco @media do tokens.css. */
function tokensDaConsulta(consulta: RegExp): Map<string, string> {
  const fonte = consulta.source;
  return lerTokens(new RegExp(`${fonte}\\s*\\{\\s*:root\\s*\\{([^}]*)\\}`).exec(tokensCss)?.[1] ?? '');
}

/**
 * O cabeçalho fica preso no topo, e o conteúdo passa por baixo dele: o pior caso não é o fundo pérola, mas um botão em
 * tinta (--acao) inteiro sob o texto. O material do cabeçalho tem de segurar o texto em 4,5:1 até aí.
 */
describe('o texto do cabeçalho sobre o conteúdo que rola por baixo: 4,5:1 (WCAG 2.2, 1.4.3)', () => {
  it.each(['--texto', '--texto-suave'])('%s sobre o material do cabeçalho em cima da tinta', (frente) => {
    expect(contraste(cor(frente), vidroSobre('--material-cabecalho', cor('--acao')))).toBeGreaterThanOrEqual(4.5);
  });
});

describe('os três modos de acessibilidade ficam no tokens.css (issue #153)', () => {
  it('sem desfoque, os dois materiais são a superfície sólida', () => {
    for (const material of ['--material-estrutura', '--material-interacao']) {
      expect(tokens.get(material)).toBe('var(--superficie)');
      expect(tokens.get(`${material}-filtro`)).toBe('none');
    }
    expect(tokens.get('--material-cabecalho')).toBe('var(--superficie)');
  });

  it.each([
    ['menos transparência', /@media \(prefers-reduced-transparency: reduce\)/],
    ['mais contraste', /@media \(prefers-contrast: more\)/],
  ])('com %s, os dois materiais viram a superfície sólida, sem desfoque', (_, consulta) => {
    const modo = tokensDaConsulta(consulta);
    for (const material of ['--material-estrutura', '--material-interacao']) {
      expect(modo.get(material)).toBe('var(--superficie)');
      expect(modo.get(`${material}-filtro`)).toBe('none');
    }
    expect(modo.get('--material-cabecalho')).toBe('var(--superficie)');
  });

  it('com mais contraste, o contorno vira uma borda de 3:1', () => {
    const modo = tokensDaConsulta(/@media \(prefers-contrast: more\)/);
    expect(modo.get('--vidro-contorno')).toBe('var(--borda-campo)');
    expect(modo.get('--cartao-contorno')).toBe('var(--borda-campo)');
  });

  it('com menos movimento, a escala e o deslizar somem e fica o esmaecer', () => {
    const modo = tokensDaConsulta(/@media \(prefers-reduced-motion: reduce\)/);
    expect(modo.get('--escala-toque')).toBe('1');
    expect(modo.get('--escala-entrada')).toBe('1');
    expect(modo.get('--deslize-lateral')).toBe('0%');
  });
});

describe('a escala de tipo é em rem e aperta o espaço entre as letras conforme cresce (issue #153)', () => {
  const tamanhos = ['--tamanho-saudacao', '--tamanho-titulo', '--tamanho-secao', '--tamanho-corpo', '--tamanho-pequeno'];
  it.each(tamanhos)('%s está em rem', (nome) => {
    expect(tokens.get(nome)).toMatch(/^\d+(\.\d+)?rem$/);
  });

  it('o tracking vai do mais apertado (saudação) ao mais aberto (texto pequeno)', () => {
    const ordem = ['--tracking-saudacao', '--tracking-titulo', '--tracking-secao', '--tracking-corpo', '--tracking-pequeno'];
    const valores = ordem.map((nome) => Number.parseFloat(tokens.get(nome) ?? 'NaN'));
    expect(valores.every(Number.isFinite)).toBe(true);
    expect([...valores].sort((a, b) => a - b)).toEqual(valores);
    expect(valores[1]).toBeCloseTo(-0.02, 3);
    expect(valores[3]).toBe(0);
  });
});

describe('os tokens seguem o registro do estilo (direction.json)', () => {
  const folha = direcao.style.tokens;
  it('o estilo registrado é o vidro perolado (ADR 0021)', () => {
    expect(direcao.style.id).toBe('vidro-perolado');
    expect(direcao.shell.id).toBe('sidebar-blocks');
  });

  it.each([
    ['--fundo', folha.ground],
    ['--fundo-claro', folha.groundLight],
    ['--fundo-perola', folha.groundPearl],
    ['--fundo-escuro', folha.groundDark],
    ['--cartao', folha.card],
    ['--superficie', folha.surface],
    ['--elevado', folha.raised],
    ['--borda', folha.border],
    ['--regua', folha.rule],
    ['--controle', folha.control],
    ['--borda-campo', folha.fieldBorder],
    ['--texto', folha.text],
    ['--texto-suave', folha.muted],
    ['--acao', folha.accent],
    ['--positivo', folha.positive],
    ['--negativo', folha.negative],
    ['--atencao', folha.warning],
    ['--grafico-tinta', folha.chart[0] ?? 'ausente'],
    ['--grafico-comparacao', folha.chart[1] ?? 'ausente'],
    ['--grafico-destaque', folha.chart[2] ?? 'ausente'],
    ['--bolinha-ok', folha.statusDots.ok],
    ['--bolinha-alerta', folha.statusDots.alert],
    ['--bolinha-incompleto', folha.statusDots.incomplete],
    ['--selo-positivo-fundo', folha.pills.positive[0]],
    ['--selo-positivo-tinta', folha.pills.positive[1]],
    ['--selo-negativo-fundo', folha.pills.negative[0]],
    ['--selo-negativo-tinta', folha.pills.negative[1]],
    ['--selo-atencao-fundo', folha.pills.warning[0]],
    ['--selo-atencao-tinta', folha.pills.warning[1]],
    ['--selo-neutro-fundo', folha.pills.neutral[0]],
    ['--selo-neutro-tinta', folha.pills.neutral[1]],
    ['--raio-cartao', `${String(folha.radius.card)}px`],
    ['--raio-controle', `${String(folha.radius.control)}px`],
    ['--tamanho-titulo', `${String(folha.font.sizes.title)}px`],
    ['--tamanho-secao', `${String(folha.font.sizes.section)}px`],
    ['--tamanho-kpi', `${String(folha.font.sizes.kpi)}px`],
    ['--tamanho-corpo', `${String(folha.font.sizes.body)}px`],
    ['--tamanho-pequeno', `${String(folha.font.sizes.small)}px`],
    ['--espaco', `${String(folha.gap)}px`],
    ['--respiro', `${String(folha.pad)}px`],
    ['--altura-controle', `${String(folha.controlHeight)}px`],
    ['--altura-linha', `${String(folha.rowHeight)}px`],
  ])('%s = %s', (nome, esperado) => {
    // String(): um valor ausente na folha vira "undefined" e não casa com nenhum token. Os tamanhos e vãos estão em rem
    // no CSS (L1, issue #153) e em px no registro: a comparação converte com a raiz padrão de 16px.
    expect(emPx(tokens.get(nome))?.toLowerCase()).toBe(String(esperado).toLowerCase());
  });

  it.each([
    ['--vidro', folha.glass],
    ['--vidro-forte', folha.glassStrong],
  ])('com desfoque, %s = %s', (nome, esperado) => {
    expect(comDesfoque.get(nome)).toBe(esperado);
  });

  it('o desfoque do vidro é o do registro', () => {
    expect(comDesfoque.get('--vidro-filtro')).toContain(`blur(${folha.glassBlur})`);
  });
});
