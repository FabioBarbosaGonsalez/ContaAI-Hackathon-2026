// A entrada pública e o que o proxy garante: o aviso, as versões dos motores, os cabeçalhos e a API em /api.

import { expect, test } from '@playwright/test';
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
