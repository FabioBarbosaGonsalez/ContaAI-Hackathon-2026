// A recorrência num espaço de avaliação (ADR 0010): a nota de compra sobe, a margem da cerveja cai, o alerta sugere
// o preço, e o preço que a pessoa digita (etapa 8, #129) tira o alerta. Os números são os da demonstração (ADR 0008: 24,12% → 11,19%, R$ 3,97).

import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import { escutarErros } from './apoio.ts';

const NOTA_2 = resolve(import.meta.dirname, '../../data/demo/notas/nfe-compra-2.xml');

test('a nota de compra no espaço gera o alerta de margem, e aplicar o preço o resolve', async ({ page }) => {
  const semErros = escutarErros(page);
  await page.goto('/painel');
  await page.getByRole('banner').getByRole('button', { name: 'Criar meu espaço de teste' }).click();
  await expect(page.getByRole('banner').getByText(/Seu espaço · vence em/)).toBeVisible();
  await expect(page.getByText('Nenhum item com a margem abaixo da meta.')).toBeVisible();

  await page.getByRole('navigation').getByRole('link', { name: 'Notas de compra', exact: true }).click();
  await page.locator('input[type=file]').setInputFiles(NOTA_2);
  await page.getByRole('button', { name: 'Importar nota' }).click();
  await expect(page.getByText('Recibo da nota 1002')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(/a margem caiu para 11,19%, abaixo da meta de 15,00%/)).toBeVisible();
  await expect(page.getByText('Nota de teste, sem valor fiscal.')).toBeVisible();

  await page.getByRole('navigation').getByRole('link', { name: 'Início', exact: true }).click();
  await expect(page.getByText('Nenhum item com a margem abaixo da meta.')).toBeHidden();
  // O Painel novo (#130) mostra o preço sugerido numa caixa, com o rótulo sem os dois-pontos.
  await expect(page.getByText('Para voltar à sua meta', { exact: true })).toBeVisible();
  await page.getByLabel('Seu novo preço').fill('3,97');
  await page.getByRole('button', { name: 'Mudar o preço' }).click();
  await expect(page.getByText('Nenhum item com a margem abaixo da meta.')).toBeVisible({ timeout: 30_000 });
  // Melhoria 4: o efeito do preço aplicado, com a margem de agora.
  await expect(page.getByText(/^Preço aplicado:/)).toBeVisible();
  await expect(page.getByText(/margem 11,19% → /)).toBeVisible({ timeout: 30_000 });

  // Sair pede confirmação (B6 do teste da demo).
  await page.getByRole('banner').getByRole('button', { name: 'Sair do espaço' }).click();
  await page.getByRole('banner').getByRole('button', { name: 'Sair mesmo assim' }).click();
  await expect(page.getByRole('banner').getByText(/Seu espaço · vence em/)).toBeHidden();
  semErros();
});

test('"Testar com esta nota" cria o espaço e importa num clique (melhorias 2 e 3)', async ({ page }) => {
  const semErros = escutarErros(page);
  await page.goto('/notas');
  await page.getByRole('button', { name: 'Testar com esta nota' }).first().click();
  await expect(page.getByRole('banner').getByText(/Seu espaço · vence em/)).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('Recibo da nota 1002')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('button', { name: 'Mudar o preço' })).toBeVisible();
  semErros();
});
