// As páginas públicas que saem do build com o próprio HTML (issue #174).
//
// O index.html serve todas as rotas da tela, e o <head> e o corpo estático dele são os da página inicial. Com
// JavaScript, a tela troca o título e o canônico ao abrir a página (src/shell/Pagina.tsx); sem JavaScript (um buscador
// que não roda o código, a prévia de um link no WhatsApp), /termos diria que é a inicial. Por isso o build
// (vite.config.ts) gera um HTML por página pública, cópia do index.html final (com a CSP) em que mudam:
// - o título, a descrição, o canônico e as tags Open Graph e do Twitter da página (a imagem da prévia é a mesma);
// - o corpo estático (.pagina-estatica, base.css): o nome da página, a descrição e os links, sem repetir o texto dos
//   termos ou da privacidade, que fica só na tela;
// - os dados estruturados saem: eles descrevem o aplicativo, cujo endereço é a inicial.
// O proxy (deploy/Caddyfile) serve cada arquivo na sua rota.
//
// A lista segue ROTAS_PUBLICAS (src/shell/rotas.ts), menos a inicial, que é o próprio index.html; o título é o nome
// da rota, o mesmo que a tela põe na aba. O teste src/shell/paginas.test.ts confere.

export interface PaginaComHtmlProprio {
  caminho: string;
  titulo: string;
  descricao: string;
}

export const PAGINAS_COM_HTML_PROPRIO: readonly PaginaComHtmlProprio[] = [
  {
    caminho: '/entrar',
    titulo: 'Entrar',
    descricao:
      'Entre no ContaAI com e-mail e senha e confirme com o código do aplicativo autenticador. Sem o aplicativo, use um código de recuperação.',
  },
  {
    caminho: '/criar-conta',
    titulo: 'Criar conta',
    descricao:
      'Crie sua conta no ContaAI: e-mail, senha e organização, mais um aplicativo autenticador no celular e os códigos de recuperação.',
  },
  {
    caminho: '/termos',
    titulo: 'Termos de uso',
    descricao:
      'Termos de uso do ContaAI: a demonstração, as regras da conta com segundo fator, os papéis na organização, o chat com IA e o que não é permitido.',
  },
  {
    caminho: '/privacidade',
    titulo: 'Privacidade',
    descricao:
      'Privacidade no ContaAI: o que fica guardado, os dois cookies, com quem os dados são compartilhados, por quanto tempo e os seus direitos.',
  },
];

/**
 * As fontes da primeira tela de toda página (revisão da L2): a Geist do texto e a Newsreader dos títulos (h1 e h2,
 * base.css), só no alfabeto latino, que é o que o português usa. Sem o preload, o navegador só as descobre depois de
 * baixar e ler o CSS. O nome do arquivo leva o hash do build, por isso o preload sai do próprio build.
 */
export const FONTES_DA_PRIMEIRA_TELA: readonly RegExp[] = [
  /^assets\/geist-latin-wght-normal-[\w-]+\.woff2$/,
  /^assets\/newsreader-latin-opsz-normal-[\w-]+\.woff2$/,
];

/**
 * O HTML com o preload das fontes logo depois do <meta> da CSP (que precisa vir antes de qualquer recurso). Cada fonte
 * de FONTES_DA_PRIMEIRA_TELA precisa estar entre os arquivos do build, uma vez só; senão, o build falha, em vez de
 * sair sem o preload. O crossorigin é obrigatório no preload de fonte, mesmo do próprio endereço.
 */
export function comFontesPrecarregadas(html: string, arquivosDoBuild: readonly string[]): string {
  const links = FONTES_DA_PRIMEIRA_TELA.map((padrao) => {
    const achados = arquivosDoBuild.filter((arquivo) => padrao.test(arquivo));
    const [arquivo] = achados;
    if (achados.length !== 1) {
      throw new Error(`o build precisa ter exatamente uma fonte ${String(padrao)} (achou ${String(achados.length)})`);
    }
    return `    <link rel="preload" href="/${arquivo}" as="font" type="font/woff2" crossorigin />`;
  });
  return trocarUmaVez(
    html,
    /<meta http-equiv="Content-Security-Policy"[^>]*>/,
    (a) => `${a[0]}\n${links.join('\n')}`,
    '<meta> da CSP',
  );
}

/** O nome do produto depois do título da página, como na aba (src/shell/Pagina.tsx). */
export const SUFIXO_DO_TITULO = ' · ContaAI';

/** O arquivo do build de cada página: /termos sai como termos.html. */
export function arquivoDaPagina(caminho: string): string {
  return `${caminho.slice(1)}.html`;
}

function escapar(texto: string): string {
  return texto.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

/** Troca o trecho que casa com o padrão, que precisa aparecer uma vez só; senão, o build falha. */
function trocarUmaVez(html: string, padrao: RegExp, novo: (achado: RegExpExecArray) => string, nome: string): string {
  const achados = [...html.matchAll(new RegExp(padrao.source, `${padrao.flags.replace('g', '')}g`))];
  const achado = achados.at(0);
  if (achado === undefined || achados.length !== 1) {
    throw new Error(`index.html precisa ter exatamente um ${nome} (achou ${String(achados.length)})`);
  }
  return html.slice(0, achado.index) + novo(achado) + html.slice(achado.index + achado[0].length);
}

/** Troca o valor de um atributo numa tag do <head>: o content de <meta name="description">, por exemplo. */
function trocarAtributo(html: string, tag: 'meta' | 'link', chave: string, alvo: string, valor: string): string {
  const padrao = new RegExp(`(<${tag}\\s+${chave}\\s+${alvo}=")[^"]*(")`);
  return trocarUmaVez(html, padrao, (a) => `${a[1]}${escapar(valor)}${a[2]}`, `<${tag} ${chave}>`);
}

function corpoDaPagina(pagina: PaginaComHtmlProprio): string {
  // Os links numa lista dentro de um nav (revisão da L2), como no index.html; o ponto entre eles é desenho do CSS
  // (base.css, .pagina-estatica__links), e não texto que o leitor de tela lê.
  const links = [{ caminho: '/', titulo: 'Início' }, ...PAGINAS_COM_HTML_PROPRIO]
    .filter((outra) => outra.caminho !== pagina.caminho)
    .map((outra) => `            <li><a href="${outra.caminho}">${escapar(outra.titulo)}</a></li>`);
  return [
    '<main class="pagina-estatica">',
    '        <p class="pagina-estatica__marca">ContaAI</p>',
    `        <h1>${escapar(pagina.titulo)}</h1>`,
    `        <p>${escapar(pagina.descricao)}</p>`,
    '        <p class="pagina-estatica__aviso">Esta página roda no navegador e precisa de JavaScript ligado.</p>',
    '        <nav class="pagina-estatica__links" aria-label="Páginas do ContaAI">',
    '          <ul>',
    ...links,
    '          </ul>',
    '        </nav>',
    '      </main>',
  ].join('\n');
}

/**
 * O HTML de uma página pública a partir do index.html do build. A origem do canônico vem do próprio index.html (o
 * endereço publicado, scripts/endereco-publico.mjs), como em src/shell/canonico.ts.
 */
export function htmlDaPagina(html: string, pagina: PaginaComHtmlProprio): string {
  const canonico = /<link\s+rel="canonical"\s+href="([^"]*)"/.exec(html)?.[1];
  if (canonico === undefined) {
    throw new Error('index.html precisa ter um <link rel="canonical">');
  }
  const endereco = `${new URL(canonico).origin}${pagina.caminho}`;
  const titulo = `${pagina.titulo}${SUFIXO_DO_TITULO}`;

  let saida = trocarUmaVez(html, /<title>[^<]*<\/title>/, () => `<title>${escapar(titulo)}</title>`, '<title>');
  saida = trocarAtributo(saida, 'meta', 'name="description"', 'content', pagina.descricao);
  saida = trocarAtributo(saida, 'link', 'rel="canonical"', 'href', endereco);
  saida = trocarAtributo(saida, 'meta', 'property="og:url"', 'content', endereco);
  saida = trocarAtributo(saida, 'meta', 'property="og:title"', 'content', titulo);
  saida = trocarAtributo(saida, 'meta', 'property="og:description"', 'content', pagina.descricao);
  saida = trocarAtributo(saida, 'meta', 'name="twitter:title"', 'content', titulo);
  saida = trocarAtributo(saida, 'meta', 'name="twitter:description"', 'content', pagina.descricao);
  // Os dados estruturados, com o comentário que os explica.
  saida = trocarUmaVez(
    saida,
    /\s*<!-- Dados estruturados[\s\S]*?-->\s*<script type="application\/ld\+json">[\s\S]*?<\/script>/,
    () => '',
    'bloco de dados estruturados',
  );
  // O corpo estático, com o comentário que explica o da inicial.
  saida = trocarUmaVez(
    saida,
    /<!-- A página inicial em HTML[\s\S]*?-->\s*<div id="raiz">\s*<main class="pagina-estatica">[\s\S]*?<\/main>/,
    () => `<div id="raiz">\n      ${corpoDaPagina(pagina)}`,
    'corpo estático (<main class="pagina-estatica">)',
  );
  return saida;
}
