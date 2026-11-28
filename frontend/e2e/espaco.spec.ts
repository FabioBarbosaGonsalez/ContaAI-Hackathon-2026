// A recorrência num espaço de avaliação (ADR 0010): a nota de compra sobe, a margem da cerveja cai, o alerta sugere
// o preço, e aplicar o preço tira o alerta. Os números são os da demonstração (ADR 0008: 24,12% → 11,19%, R$ 3,97).

import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import { escutarErros } from './apoio.ts';

const NOTA_2 = resolve(import.meta.dirname, '../../data/demo/notas/nfe-compra-2.xml');

test('a nota de compra no espaço gera o alerta de margem, e aplicar o preço o resolve', async ({ page }) => {
  const semErros = escutarErros(page);
  await page.goto('/painel');
  await page.getByRole('button', { name: 'Criar meu espaço' }).click();
  await expect(page.getByRole('banner').getByText(/Seu espaço · vence em/)).toBeVisible();
  await expect(page.getByText('Nenhum item com a margem abaixo do alvo.')).toBeVisible();

  await page.getByRole('navigation').getByRole('link', { name: 'Notas', exact: true }).click();
  await page.locator('input[type=file]').setInputFiles(NOTA_2);
  await page.getByRole('button', { name: 'Importar nota' }).click();
  await expect(page.getByText('Recibo da nota 1002')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(/a margem caiu para 11,19%, abaixo do alvo de 15,00%/)).toBeVisible();
  await expect(page.getByText('Nota de homologação, sem valor fiscal.')).toBeVisible();

  await page.getByRole('navigation').getByRole('link', { name: 'Painel', exact: true }).click();
  await expect(page.getByText('Nenhum item com a margem abaixo do alvo.')).toBeHidden();
  const aplicar = page.getByRole('button', { name: 'Aplicar R$ 3,97' });
  await expect(aplicar).toBeVisible();
  await aplicar.click();
  await expect(page.getByText('Nenhum item com a margem abaixo do alvo.')).toBeVisible({ timeout: 30_000 });

  await page.getByRole('banner').getByRole('button', { name: 'Sair do espaço' }).click();
  await expect(page.getByRole('banner').getByText(/Seu espaço · vence em/)).toBeHidden();
  semErros();
});
