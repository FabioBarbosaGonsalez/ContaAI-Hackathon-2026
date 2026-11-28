// A conta de ponta a ponta (C1 e C2, ADR 0015 e ADR 0016), atrás do proxy: o cookie da sessão (Secure, SameSite=Strict)
// só anda porque a API está na mesma origem, em /api. No fim, a conta é excluída: o teste não deixa dados na URL
// pública.

import { expect, test } from '@playwright/test';
import { codigoTotp, escutarErros, esperarPassoNovo, pessoaDeTeste } from './apoio.ts';

test('criar a conta com o segundo fator, sair, entrar de novo e excluir a conta', async ({ page, context }) => {
  test.setTimeout(180_000);
  // A entrada recusada no fim (a conta já não existe) responde 401 em /api/sessoes.
  const semErros = escutarErros(page, ['/api/conta', '/api/sessoes']);
  const pessoa = pessoaDeTeste();

  // 1. Seus dados.
  await page.goto('/criar-conta');
  await page.getByLabel('E-mail').fill(pessoa.email);
  await page.getByLabel('Senha', { exact: true }).fill(pessoa.senha);
  await page.getByLabel('Organização').fill(pessoa.organizacao);
  await page.getByRole('checkbox', { name: /Li e aceito os termos de uso/ }).check();
  await page.getByRole('button', { name: 'Continuar' }).click();

  // 2. O aplicativo autenticador: o segredo aparece uma vez, em texto, ao lado do QR code.
  await expect(page.getByRole('heading', { name: 'Ligue o aplicativo autenticador' })).toBeVisible();
  const segredo = (await page.getByText(/^[A-Z2-7]{32}$/).innerText()).trim();
  await page.getByLabel('Código do aplicativo').fill(codigoTotp(segredo));
  await page.getByRole('button', { name: 'Confirmar o código' }).click();

  // 3. Os códigos de recuperação.
  await expect(page.getByRole('heading', { name: 'Guarde os códigos de recuperação' })).toBeVisible();
  await expect(page.getByText(/^[A-Z2-7]{4}-[A-Z2-7]{4}-[A-Z2-7]{5}$/)).toHaveCount(10);
  await page.getByRole('button', { name: 'Guardei os códigos' }).click();

  // A primeira vez: a conta nova ainda não tem empresa.
  await expect(page.getByText('Cadastre a empresa para começar')).toBeVisible();
  const sessao = (await context.cookies()).find((c) => c.httpOnly && c.secure);
  expect(sessao?.sameSite).toBe('Strict');

  // Sair.
  await page.getByRole('banner').getByRole('button', { name: pessoa.email }).click();
  await page.getByRole('button', { name: 'Sair', exact: true }).click();
  await expect(page.getByRole('banner').getByRole('button', { name: pessoa.email })).toBeHidden();

  // Entrar de novo, em duas etapas. O código usado na ativação não vale de novo: espera o passo seguinte.
  await esperarPassoNovo(page);
  await page.goto('/entrar');
  await page.getByLabel('E-mail').fill(pessoa.email);
  await page.getByLabel('Senha', { exact: true }).fill(pessoa.senha);
  await page.getByRole('button', { name: /Continuar|Entrar/ }).last().click();
  await page.getByLabel('Código do aplicativo').fill(codigoTotp(segredo));
  await page.getByRole('button', { name: /Confirmar|Entrar/ }).last().click();
  await expect(page.getByText('Cadastre a empresa para começar')).toBeVisible();

  // Sua conta e a exclusão (pede a senha e a confirmação).
  await page.goto('/conta');
  await expect(page.getByRole('heading', { name: 'Sua conta', level: 1 })).toBeVisible();
  await expect(page.getByText(pessoa.email).first()).toBeVisible();
  await page.getByRole('button', { name: 'Excluir a conta…' }).click();
  const exclusao = page.getByRole('region', { name: 'Excluir a conta' });
  await exclusao.getByLabel('Senha', { exact: true }).fill(pessoa.senha);
  await exclusao.getByRole('checkbox', { name: 'Entendo que a exclusão não pode ser desfeita.' }).check();
  await exclusao.getByRole('button', { name: 'Excluir a conta', exact: true }).click();
  await expect(page.getByRole('banner').getByRole('button', { name: pessoa.email })).toBeHidden({ timeout: 30_000 });

  // A conta não existe mais: a senha certa já não entra.
  await page.goto('/entrar');
  await page.getByLabel('E-mail').fill(pessoa.email);
  await page.getByLabel('Senha', { exact: true }).fill(pessoa.senha);
  await page.getByRole('button', { name: /Continuar|Entrar/ }).last().click();
  await expect(page.getByLabel('Código do aplicativo')).toBeHidden();
  await expect(page.getByRole('alert').first()).toBeVisible();
  semErros();
});
