// A demonstração compartilhada (só leitura), na ordem do roteiro da demo (plano v2.0, seção 19): o Painel, o Catálogo
// com a explicação, a decisão de regime, as notas, o painel do contador e o chat.

import { expect, test, type Page } from '@playwright/test';
import { escutarErros } from './apoio.ts';

// O nome na lateral (etapa 8, #127) e o título da página, que continua o de sempre.
const NA_LATERAL = {
  Catálogo: 'Meus produtos',
  Regime: 'Vale mudar?',
  Notas: 'Notas de compra',
  Contador: 'Meu contador',
} as const;

async function abrir(page: Page, destino: keyof typeof NA_LATERAL): Promise<void> {
  await page.getByRole('navigation').getByRole('link', { name: NA_LATERAL[destino], exact: true }).click();
  await expect(page.getByRole('heading', { name: destino, level: 1 })).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'Explorar a demonstração' }).first().click();
  // O título do Painel é a saudação pela hora (etapa 8, #128).
  await expect(page.getByRole('heading', { name: /^(Bom dia|Boa tarde|Boa noite)$/, level: 1 })).toBeVisible();
});

test('o Painel mostra a margem de cada item e o cadastro a corrigir', async ({ page }) => {
  const semErros = escutarErros(page);
  await expect(page.getByText('Distribuidora Serra Azul EPP (fictícia)').first()).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Margem de cada item contra o alvo' })).toBeVisible();
  await expect(page.getByText('Cerveja de malte, lata 350 ml').first()).toBeVisible();
  await expect(page.getByText('A NCM não combina com a classificação tributária').first()).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Premissas da simulação' })).toBeVisible();
  semErros();
});

test('o Catálogo calcula pelos motores e explica um item', async ({ page }) => {
  const semErros = escutarErros(page);
  await abrir(page, 'Catálogo');
  await expect(page.getByRole('heading', { name: 'CBS e IBS por item' })).toBeVisible();
  await page.getByRole('button', { name: 'Por que esse valor?' }).first().click();
  const explicacao = page.getByRole('dialog');
  await expect(explicacao).toBeVisible();
  // Todo número tem a memória de cálculo do motor e a lei a um clique (plano v2.0, definição de pronto).
  await expect(explicacao.getByText('Memória de cálculo oficial')).toBeVisible();
  await expect(explicacao.getByText('Por que paga isso')).toBeVisible();
  await expect(explicacao).toContainText('Não é parecer fiscal');
  semErros();
});

test('o Regime compara o tradicional e o híbrido para o cliente empresa', async ({ page }) => {
  const semErros = escutarErros(page);
  await abrir(page, 'Regime');
  await expect(page.getByRole('heading', { name: 'A venda a Mercado Bom Preço Ltda (fictício)' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'O caixa da empresa' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Preço de empate no tradicional' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Premissas da comparação' })).toBeVisible();
  semErros();
});

test('as Notas listam as notas importadas e as de exemplo para baixar', async ({ page }) => {
  const semErros = escutarErros(page);
  await abrir(page, 'Notas');
  await expect(page.getByRole('heading', { name: 'Notas importadas' })).toBeVisible();
  for (const nota of ['nfe-compra-1.xml', 'nfe-compra-2.xml', 'nfe-item-sem-par.xml']) {
    await expect(page.locator(`a[download="${nota}"]`)).toBeVisible();
  }
  await expect(page.getByRole('button', { name: 'Testar com esta nota' })).toHaveCount(3);
  semErros();
});

test('o painel do contador mostra a carteira', async ({ page }) => {
  const semErros = escutarErros(page);
  await abrir(page, 'Contador');
  await expect(page.getByRole('heading', { name: 'Carteira', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Abrir o Painel' }).first()).toBeVisible();
  semErros();
});

test('o chat responde com os números dos motores, sem pedir o token', async ({ page }) => {
  // O chat não pede o token da demonstração (2026-11-30), nem com ele no deploy (S1): só as rotas que mudam a
  // demonstração compartilhada o pedem, e a tela grava pelo espaço.
  const semErros = escutarErros(page, ['/api/conta']);
  await page.getByRole('button', { name: 'Chat', exact: true }).click();
  await page.getByRole('button', { name: 'Por que a cerveja paga mais?' }).click();
  await page.getByRole('button', { name: 'Perguntar' }).click();
  const conversa = page.getByRole('dialog');
  await expect(conversa).toContainText('Cerveja de malte, lata 350 ml', { timeout: 60_000 });
  await expect(conversa).toContainText('Simples Nacional');
  await expect(conversa.getByLabel('Token de acesso')).toHaveCount(0);
  semErros();
});
