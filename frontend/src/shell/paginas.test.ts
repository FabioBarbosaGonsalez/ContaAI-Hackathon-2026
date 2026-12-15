/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  PAGINAS_COM_HTML_PROPRIO,
  SUFIXO_DO_TITULO,
  arquivoDaPagina,
  comFontesPrecarregadas,
  htmlDaPagina,
} from '../../paginas.ts';
import { tituloDoDocumento } from './Pagina.tsx';
import { ROTAS_PUBLICAS } from './rotas.ts';

// As páginas públicas com o próprio HTML no build (issue #174, paginas.ts e vite.config.ts).
const FRONTEND = join(import.meta.dirname, '..', '..');
const INDICE = readFileSync(join(FRONTEND, 'index.html'), 'utf8');
const SITEMAP = readFileSync(join(FRONTEND, 'public', 'sitemap.xml'), 'utf8');
const TELAS: Record<string, string> = {
  '/entrar': 'Entrar.tsx',
  '/criar-conta': 'CriarConta.tsx',
  '/termos': 'Termos.tsx',
  '/privacidade': 'Privacidade.tsx',
};

const ler = (html: string) => new DOMParser().parseFromString(html, 'text/html');
const atributo = (doc: Document, seletor: string, nome: string) => doc.querySelector(seletor)?.getAttribute(nome);

describe('páginas públicas com HTML próprio', () => {
  it('são as rotas públicas, menos a inicial, com o nome da rota como título', () => {
    expect(PAGINAS_COM_HTML_PROPRIO.map((p) => [p.caminho, p.titulo])).toEqual(
      ROTAS_PUBLICAS.filter((rota) => rota.caminho !== '/').map((rota) => [rota.caminho, rota.nome]),
    );
  });

  it('o título é o mesmo que a tela põe na aba (Pagina.tsx: titulo · ContaAI)', () => {
    for (const { caminho, titulo } of PAGINAS_COM_HTML_PROPRIO) {
      expect(tituloDoDocumento(titulo), caminho).toBe(`${titulo}${SUFIXO_DO_TITULO}`);
      // A tela passa o mesmo título à Pagina, direto ou pelo TextoLegal (que o repassa): um <Pagina ... titulo="...">,
      // e não um texto solto num comentário.
      const arquivo = TELAS[caminho];
      expect(arquivo, caminho).toBeDefined();
      const tela = readFileSync(join(FRONTEND, 'src', 'telas', String(arquivo)), 'utf8');
      expect(tela, caminho).toMatch(new RegExp(`<(?:Pagina|TextoLegal)\\b[^>]*\\btitulo="${titulo}"`));
    }
  });

  it.each(PAGINAS_COM_HTML_PROPRIO)('$caminho: título, descrição, canônico e prévia próprios', (pagina) => {
    const doc = ler(htmlDaPagina(INDICE, pagina));
    const titulo = `${pagina.titulo} · ContaAI`;
    const endereco = `https://contaai-demo.westus2.cloudapp.azure.com${pagina.caminho}`;

    expect(doc.title).toBe(titulo);
    expect(atributo(doc, 'meta[name="description"]', 'content')).toBe(pagina.descricao);
    expect(atributo(doc, 'link[rel="canonical"]', 'href')).toBe(endereco);
    expect(SITEMAP).toContain(`<loc>${endereco}</loc>`);
    expect(atributo(doc, 'meta[property="og:url"]', 'content')).toBe(endereco);
    expect(atributo(doc, 'meta[property="og:title"]', 'content')).toBe(titulo);
    expect(atributo(doc, 'meta[property="og:description"]', 'content')).toBe(pagina.descricao);
    expect(atributo(doc, 'meta[name="twitter:title"]', 'content')).toBe(titulo);
    expect(atributo(doc, 'meta[name="twitter:description"]', 'content')).toBe(pagina.descricao);
    // A prévia usa a mesma imagem da inicial.
    expect(atributo(doc, 'meta[property="og:image"]', 'content')).toBe(
      atributo(ler(INDICE), 'meta[property="og:image"]', 'content'),
    );
    // Os dados estruturados descrevem o aplicativo (a inicial) e saem das outras páginas.
    expect(doc.querySelector('script[type="application/ld+json"]')).toBeNull();
    // O corpo estático é o da página, e não o da inicial; o script da tela continua lá.
    const corpo = doc.querySelector('#raiz > main.pagina-estatica');
    expect(corpo?.querySelector('h1')?.textContent).toBe(pagina.titulo);
    expect(corpo?.textContent).toContain(pagina.descricao);
    expect(corpo?.querySelector('a[href="/"]')).not.toBeNull();
    expect(doc.querySelectorAll('script[type="module"][src]')).toHaveLength(1);
    // A descrição cabe no resultado de busca.
    expect(pagina.descricao.length).toBeLessThanOrEqual(155);
  });

  it('cada página sai num arquivo com o nome da rota', () => {
    expect(PAGINAS_COM_HTML_PROPRIO.map((p) => arquivoDaPagina(p.caminho))).toEqual([
      'entrar.html',
      'criar-conta.html',
      'termos.html',
      'privacidade.html',
    ]);
  });

  it('escapa o texto da tabela no HTML', () => {
    const doc = ler(htmlDaPagina(INDICE, { caminho: '/x', titulo: 'A & "B" <c>', descricao: 'D <script>' }));
    expect(doc.title).toBe('A & "B" <c> · ContaAI');
    expect(atributo(doc, 'meta[name="description"]', 'content')).toBe('D <script>');
    expect(doc.querySelectorAll('script')).toHaveLength(1);
  });

  it('falha, em vez de sair com o cabeçalho da inicial, se o index.html não tiver uma tag esperada', () => {
    const pagina = { caminho: '/x', titulo: 'X', descricao: 'Y' };
    expect(() => htmlDaPagina(INDICE.replace(/<meta\s+property="og:title"[^>]*>/, ''), pagina)).toThrow(/og:title/);
    expect(() => htmlDaPagina(INDICE.replace('<title>', '<title>x</title><title>'), pagina)).toThrow(/<title>/);
    expect(() => htmlDaPagina(INDICE.replace('class="pagina-estatica"', ''), pagina)).toThrow(/corpo estático/);
  });
});

describe('o preload das fontes da primeira tela (revisão da L2)', () => {
  const CSP = '<meta http-equiv="Content-Security-Policy" content="default-src &#39;none&#39;" />';
  const HTML = [
    '<head>',
    '    <meta charset="UTF-8" />',
    `    ${CSP}`,
    '    <link rel="stylesheet" href="/assets/a.css">',
    '</head>',
  ].join('\n');
  const FONTES = ['assets/geist-latin-wght-normal-Ab1_2.woff2', 'assets/newsreader-latin-opsz-normal-s-iz.woff2'];

  it('põe um preload por fonte logo depois da CSP, antes do CSS', () => {
    const html = comFontesPrecarregadas(HTML, ['assets/index-x.js', ...FONTES, 'assets/geist-latin-ext-wght.woff2']);
    const doc = ler(html);
    const preloads = [...doc.querySelectorAll('link[rel="preload"]')];
    expect(preloads.map((link) => link.getAttribute('href'))).toEqual(FONTES.map((fonte) => `/${fonte}`));
    for (const link of preloads) {
      expect(link.getAttribute('as')).toBe('font');
      expect(link.getAttribute('type')).toBe('font/woff2');
      expect(link.hasAttribute('crossorigin')).toBe(true);
    }
    expect(html.indexOf(CSP)).toBeLessThan(html.indexOf('rel="preload"'));
    expect(html.indexOf('rel="preload"')).toBeLessThan(html.indexOf('rel="stylesheet"'));
  });

  it('falha se a fonte não saiu no build, ou saiu duas vezes', () => {
    expect(() => comFontesPrecarregadas(HTML, [FONTES[0] ?? ''])).toThrow(/newsreader/);
    const duas = [...FONTES, 'assets/geist-latin-wght-normal-Zz.woff2'];
    expect(() => comFontesPrecarregadas(HTML, duas)).toThrow(/achou 2/);
    expect(() => comFontesPrecarregadas('<head></head>', FONTES)).toThrow(/CSP/);
  });
});
