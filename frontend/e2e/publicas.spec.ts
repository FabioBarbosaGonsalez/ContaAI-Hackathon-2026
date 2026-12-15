// A entrada pública e o que o proxy garante: o aviso, as versões dos motores, os cabeçalhos e a API em /api.

import { expect, test } from '@playwright/test';
import { PAGINAS_COM_HTML_PROPRIO, arquivoDaPagina } from '../paginas.ts';
import { escutarErros } from './apoio.ts';

const AVISO = 'Estimativa baseada nas calculadoras oficiais. Não é parecer fiscal e não substitui o contador.';

test('a página inicial leva à demonstração sem cadastro, com o aviso e as versões dos motores', async ({ page }) => {
  const semErros = escutarErros(page);
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Preço e margem na reforma tributária');
  await page.getByRole('link', { name: 'Explorar a demonstração' }).first().click();
  await expect(page).toHaveURL(/\/painel$/);
  await expect(page.getByRole('heading', { name: /^(Bom dia|Boa tarde|Boa noite)$/, level: 1 })).toBeVisible();
  const rodape = page.locator('footer');
  await expect(rodape).toContainText(AVISO);
  await expect(rodape).toContainText('Regime regular 1.7.2');
  await expect(rodape).toContainText('Simples Nacional 1.0.2');
  await expect(rodape).not.toContainText('fora do ar');
  semErros();
});

test('as rotas da tela abrem direto pelo endereço (o proxy devolve o index.html)', async ({ page }) => {
  for (const [caminho, titulo] of [
    ['/catalogo', 'Catálogo'],
    ['/regime', 'Regime'],
    ['/notas', 'Notas'],
    ['/contador', 'Contador'],
    ['/termos', 'Termos de uso'],
    ['/privacidade', 'Privacidade'],
  ] as const) {
    await page.goto(caminho);
    await expect(page.getByRole('heading', { name: titulo, level: 1 })).toBeVisible();
  }
});

test('cada página pública chega com o próprio título e canônico, sem JavaScript (issue #174)', async ({ request }) => {
  for (const { caminho, titulo } of PAGINAS_COM_HTML_PROPRIO) {
    // A barra final leva ao endereço sem ela (revisão da L2).
    const comBarra = await request.get(`${caminho}/`, { maxRedirects: 0 });
    expect(comBarra.status(), `${caminho}/`).toBe(301);
    expect(new URL(comBarra.headers()['location'] ?? '', 'https://x').pathname).toBe(caminho);
    for (const endereco of [caminho, caminho.toUpperCase()]) {
      const resposta = await request.get(endereco);
      expect(resposta.status(), endereco).toBe(200);
      const html = await resposta.text();
      expect(html, endereco).toContain(`<title>${titulo} · ContaAI</title>`);
      expect(html, endereco).toMatch(new RegExp(`<link rel="canonical" href="https://[^"]+${caminho}" />`));
    }
    // O arquivo pelo nome leva à rota: a mesma página não tem dois endereços.
    const arquivo = await request.get(`/${arquivoDaPagina(caminho)}`, { maxRedirects: 0 });
    expect(arquivo.status()).toBe(301);
    expect(new URL(arquivo.headers()['location'] ?? '', 'https://x').pathname).toBe(caminho);
  }
  const indice = await request.get('/index.html', { maxRedirects: 0 });
  expect(indice.status()).toBe(301);
  // As telas do app continuam com o index.html, fora do índice dos buscadores (revisão da L2); a inicial e as páginas
  // públicas, não.
  const painel = await request.get('/painel');
  expect(await painel.text()).toContain('<title>Preço e margem na reforma tributária · ContaAI</title>');
  expect(painel.headers()['x-robots-tag']).toBe('noindex');
  expect((await request.get('/PAINEL')).headers()['x-robots-tag']).toBe('noindex');
  for (const publica of ['/', ...PAGINAS_COM_HTML_PROPRIO.map((pagina) => pagina.caminho)]) {
    expect((await request.get(publica)).headers()['x-robots-tag'], publica).toBeUndefined();
  }
  // O 404.html pedido pelo nome é o 404 de verdade, e não uma página 200 que diz "não encontrada".
  expect((await request.get('/404.html')).status()).toBe(404);
  // A barra final não vira redirecionamento aberto: com \ codificado, o Location seria "/\outro.site", que o navegador
  // abre como //outro.site (revisão da L2). Fora do formato das rotas da tela, dá 404.
  const desvio = await request.get('/%5Coutro.exemplo/', { maxRedirects: 0 });
  expect(desvio.status()).toBe(404);
  expect(desvio.headers()['location']).toBeUndefined();
});

test('a tela sai com a CSP, o HSTS e os cabeçalhos de segurança', async ({ request }) => {
  const resposta = await request.get('/painel');
  expect(resposta.status()).toBe(200);
  const cabecalhos = resposta.headers();
  expect(cabecalhos['content-security-policy']).toContain("default-src 'none'");
  expect(cabecalhos['content-security-policy']).toContain("frame-ancestors 'none'");
  expect(cabecalhos['content-security-policy']).toContain("trusted-types 'none'");
  expect(cabecalhos['strict-transport-security']).toBe('max-age=31536000');
  expect(cabecalhos['x-frame-options']).toBe('DENY');
  expect(cabecalhos['x-content-type-options']).toBe('nosniff');
  expect(cabecalhos['referrer-policy']).toBe('no-referrer');
  expect(cabecalhos['server']).toBeUndefined();
});

test('o security.txt fica no ar e nenhum arquivo do repositório escapa pelo proxy (#181)', async ({ request }) => {
  const securityTxt = await request.get('/.well-known/security.txt');
  expect(securityTxt.status()).toBe(200);
  expect(securityTxt.headers()['content-type']).toBe('text/plain; charset=utf-8');
  expect(await securityTxt.text()).toMatch(/^Contact: https:\/\/github\.com\/.+\/security\/advisories\/new$/m);
  // A varredura de perímetro de 2026-12-15 (docs/seguranca.md): o que um git-dumper ou quem caça segredos pede.
  for (const caminho of ['/.git/HEAD', '/.git/config', '/.env', '/deploy/.env', '/deploy/compose.yml', '/package.json']) {
    expect((await request.get(caminho, { maxRedirects: 0 })).status(), caminho).toBe(404);
  }
});

test('a API fica em /api, com os dois motores no ar e sem a documentação pública', async ({ request }) => {
  const saude = await request.get('/api/saude');
  expect(saude.status()).toBe(200);
  const corpo = (await saude.json()) as { modo: string; motores: { motor: string; ok: boolean; coerente: boolean }[] };
  expect(corpo.modo).toBe('real');
  expect(corpo.motores.map((m) => [m.motor, m.ok, m.coerente])).toEqual([
    ['regime_regular', true, true],
    ['simples_nacional', true, true],
  ]);
  expect((await request.get('/api/docs')).status()).toBe(404);
  expect((await request.get('/api/openapi.json')).status()).toBe(404);
});
