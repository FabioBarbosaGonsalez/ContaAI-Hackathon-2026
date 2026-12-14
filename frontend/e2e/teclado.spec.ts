/// <reference lib="dom" />
// O teclado nos fluxos principais (issue #166, ADR 0022): só Tab, Enter, Espaço e Esc depois de chegar à demonstração.
// Cada teste cobre um fluxo: pular para o conteúdo, a lateral, o diálogo modal, a dica "?", o chat, o menu do celular,
// o segmentado do Catálogo e o anel de foco.

import { expect, test, type Locator, type Page } from '@playwright/test';
import { escutarErros } from './apoio.ts';

const TITULO_DO_PAINEL = /^(Bom dia|Boa tarde|Boa noite)$/;

/** Entra na demonstração pela página inicial, com o teclado (o foco vai ao link e o Enter o abre). */
async function entrarNaDemonstracao(page: Page): Promise<void> {
  await page.goto('/');
  await page.getByRole('link', { name: 'Explorar a demonstração' }).first().focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: TITULO_DO_PAINEL, level: 1 })).toBeVisible();
}

/** Aperta Tab (ou Shift+Tab) até o foco chegar ao elemento; falha se passar de `limite` paradas. */
async function tabAte(page: Page, alvo: Locator, limite = 60, tecla = 'Tab'): Promise<void> {
  for (let i = 0; i < limite; i += 1) {
    await page.keyboard.press(tecla);
    if (await alvo.evaluate((el) => el === document.activeElement)) {
      return;
    }
  }
  throw new Error(`O foco não chegou ao elemento em ${String(limite)} paradas de ${tecla}.`);
}

/** O foco está dentro do elemento (ou nele)? */
function focoDentroDe(alvo: Locator): Promise<boolean> {
  return alvo.evaluate((el) => el.contains(document.activeElement));
}

/**
 * O foco nunca está numa parte da página atrás do diálogo modal: dentro dele, ou no corpo (num <dialog> modal o
 * navegador deixa o Tab sair para a barra dele e volta, e o activeElement fica no body).
 */
function focoPresoEm(alvo: Locator): Promise<boolean> {
  return alvo.evaluate((el) => document.activeElement === document.body || el.contains(document.activeElement));
}

async function irAoCatalogo(page: Page): Promise<void> {
  const link = page.getByRole('navigation', { name: 'Principal', exact: true }).getByRole('link', {
    name: 'Meus produtos',
    exact: true,
  });
  await tabAte(page, link);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Catálogo', level: 1 })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'CBS e IBS por item' })).toBeVisible();
}

test.describe('computador', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('Pular para o conteúdo: o primeiro Tab foca o link e o Enter leva o foco ao conteúdo', async ({ page }) => {
    // Vale no build (a pilha do deploy, onde estes testes rodam). No servidor de desenvolvimento (npx vite), o
    // StrictMode do React roda o efeito de Pagina.tsx duas vezes, a guarda da primeira página só segura a primeira, e o
    // foco vai ao <h1>: lá o primeiro Tab pula este link (conferido em 2026-12-14; no build, o teste passa).
    const semErros = escutarErros(page);
    await entrarNaDemonstracao(page);
    await page.goto('/catalogo');
    await expect(page.getByRole('heading', { name: 'Catálogo', level: 1 })).toBeVisible();
    await page.keyboard.press('Tab');
    const pular = page.getByRole('link', { name: 'Pular para o conteúdo' });
    await expect(pular).toBeFocused();
    await expect(pular).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(page.locator('#conteudo')).toBeFocused();
    semErros();
  });

  test('o link "Pular para o conteúdo" aparece com o foco e o Enter leva o foco ao conteúdo', async ({ page }) => {
    const semErros = escutarErros(page);
    await entrarNaDemonstracao(page);
    await page.goto('/catalogo');
    await expect(page.getByRole('heading', { name: 'Catálogo', level: 1 })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'CBS e IBS por item' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Por que esse valor?' }).first()).toBeVisible();
    const pular = page.getByRole('link', { name: 'Pular para o conteúdo' });
    // Do título, Shift+Tab percorre a lateral e o cabeçalho até o link, o primeiro da página. O foco vai ao título
    // aqui, e não no carregamento: no build a página nasce sem foco (o teste anterior), e no `npx vite` o StrictMode
    // já o põe no título.
    await page.getByRole('heading', { name: 'Catálogo', level: 1 }).focus();
    await tabAte(page, pular, 40, 'Shift+Tab');
    await expect(pular).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(page.locator('#conteudo')).toBeFocused();
    // O próximo Tab segue do conteúdo (já carregado), e não do começo da página.
    await page.keyboard.press('Tab');
    expect(await focoDentroDe(page.locator('#conteudo'))).toBe(true);
    semErros();
  });

  test('a lateral abre "Meus produtos" com Enter e o foco vai ao título', async ({ page }) => {
    const semErros = escutarErros(page);
    await entrarNaDemonstracao(page);
    await irAoCatalogo(page);
    // Pagina.tsx leva o foco ao h1 a cada página nova.
    await expect(page.getByRole('heading', { name: 'Catálogo', level: 1 })).toBeFocused();
    semErros();
  });

  test('o diálogo "Por que esse valor?" prende o foco, fecha com Esc e devolve o foco ao botão', async ({ page }) => {
    const semErros = escutarErros(page);
    await entrarNaDemonstracao(page);
    await irAoCatalogo(page);
    const botao = page.getByRole('button', { name: 'Por que esse valor?' }).first();
    await tabAte(page, botao, 120);
    await page.keyboard.press('Enter');
    const dialogo = page.getByRole('dialog');
    await expect(dialogo).toBeVisible();
    await expect(dialogo.getByText('Memória de cálculo oficial')).toBeVisible();
    expect(await focoDentroDe(dialogo)).toBe(true);
    for (let i = 0; i < 25; i += 1) {
      await page.keyboard.press('Tab');
      expect(await focoPresoEm(dialogo), `Tab ${String(i + 1)} saiu do diálogo`).toBe(true);
    }
    for (let i = 0; i < 5; i += 1) {
      await page.keyboard.press('Shift+Tab');
      expect(await focoPresoEm(dialogo), `Shift+Tab ${String(i + 1)} saiu do diálogo`).toBe(true);
    }
    await page.keyboard.press('Escape');
    await expect(dialogo).toBeHidden();
    await expect(botao).toBeFocused();
    semErros();
  });

  test('a dica "?" abre com Enter e com Espaço e fecha com Esc, com o foco no "?"', async ({ page }) => {
    const semErros = escutarErros(page);
    await entrarNaDemonstracao(page);
    await irAoCatalogo(page);
    const dica = page.getByRole('button', { name: /^O que é .+\?$/ }).first();
    await tabAte(page, dica, 120);
    for (const tecla of ['Enter', 'Space']) {
      await page.keyboard.press(tecla);
      await expect(dica).toHaveAttribute('aria-expanded', 'true');
      const texto = page.locator(`#${(await dica.getAttribute('aria-controls')) ?? ''}`);
      await expect(texto).toBeVisible();
      await expect(texto).not.toBeEmpty();
      await page.keyboard.press('Escape');
      await expect(dica).toHaveAttribute('aria-expanded', 'false');
      await expect(texto).toBeHidden();
      await expect(dica).toBeFocused();
    }
    semErros();
  });

  test('o chat abaixo de 1900 px é modal: prende o foco, fecha com Esc e devolve o foco', async ({ page }) => {
    const semErros = escutarErros(page);
    await entrarNaDemonstracao(page);
    const botao = page.getByRole('banner').getByRole('button', { name: 'Chat', exact: true });
    await tabAte(page, botao);
    await page.keyboard.press('Enter');
    const chat = page.getByRole('dialog', { name: 'Chat' });
    await expect(chat).toBeVisible();
    // Modal (P14): a página atrás fica bloqueada, e nenhum foco cai nela escondido pelo chat (WCAG 2.2, 2.4.11).
    expect(await chat.evaluate((el) => el.matches(':modal'))).toBe(true);
    await expect.poll(() => focoDentroDe(chat)).toBe(true);
    for (let i = 0; i < 25; i += 1) {
      await page.keyboard.press('Tab');
      expect(await focoPresoEm(chat)).toBe(true);
    }
    await page.keyboard.press('Escape');
    await expect(chat).toBeHidden();
    await expect(botao).toBeFocused();
    semErros();
  });

  test('o segmentado do Catálogo troca o regime com Enter e com Espaço', async ({ page }) => {
    const semErros = escutarErros(page);
    await entrarNaDemonstracao(page);
    await irAoCatalogo(page);
    const grupo = page.getByRole('group', { name: 'Regime do cálculo' });
    const tradicional = grupo.getByRole('button', { name: 'Simples tradicional' });
    const hibrido = grupo.getByRole('button', { name: 'Simples híbrido' });
    await tabAte(page, tradicional, 120);
    const inicial = (await tradicional.getAttribute('aria-pressed')) === 'true';
    expect(await hibrido.getAttribute('aria-pressed')).toBe(inicial ? 'false' : 'true');
    // Tab até a outra opção e Enter; depois volta com Shift+Tab e Espaço.
    await page.keyboard.press(inicial ? 'Tab' : 'Shift+Tab');
    const outra = inicial ? hibrido : tradicional;
    await expect(outra).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(outra).toHaveAttribute('aria-pressed', 'true');
    await expect(inicial ? tradicional : hibrido).toHaveAttribute('aria-pressed', 'false');
    await page.keyboard.press(inicial ? 'Shift+Tab' : 'Tab');
    await page.keyboard.press('Space');
    await expect(inicial ? tradicional : hibrido).toHaveAttribute('aria-pressed', 'true');
    await expect(outra).toHaveAttribute('aria-pressed', 'false');
    semErros();
  });

  for (const tela of ['Painel', 'Catálogo'] as const) {
    test(`todo foco no ${tela} mostra um anel visível`, async ({ page }) => {
      const semErros = escutarErros(page);
      await entrarNaDemonstracao(page);
      if (tela === 'Catálogo') {
        await irAoCatalogo(page);
      }
      const semAnel: string[] = [];
      for (let i = 0; i < 40; i += 1) {
        await page.keyboard.press('Tab');
        const anel = await page.evaluate(() => {
          const el = document.activeElement;
          if (el === null || el === document.body) {
            return null;
          }
          // O anel é o outline do :focus-visible (base.css). A sombra não conta: campos e botões já têm sombra em
          // repouso. A exceção é o campo da caixa de pergunta, cujo anel é a sombra da pílula inteira (:focus-within,
          // shell.css): ali o teste só confere que a pílula está com o foco dentro.
          const estilo = getComputedStyle(el);
          const contorno = estilo.outlineStyle !== 'none' && Number.parseFloat(estilo.outlineWidth) > 0;
          const pilula = el.closest('.pergunta-rapida');
          const naPilula = pilula?.matches(':focus-within') ?? false;
          const texto = (el.getAttribute('aria-label') ?? el.textContent).trim().slice(0, 40);
          return { nome: `${el.tagName.toLowerCase()} "${texto}"`, visivel: contorno || naPilula };
        });
        if (anel !== null && !anel.visivel) {
          semAnel.push(`parada ${String(i + 1)}: ${anel.nome}`);
        }
      }
      expect(semAnel, semAnel.join('\n')).toEqual([]);
      semErros();
    });
  }
});

test.describe('tela larga', () => {
  test.use({ viewport: { width: 1920, height: 1000 } });

  test('o chat a partir de 1900 px fica ao lado, e a página abre espaço: nada dela fica atrás dele', async ({ page }) => {
    const semErros = escutarErros(page);
    await entrarNaDemonstracao(page);
    const botao = page.getByRole('banner').getByRole('button', { name: 'Chat', exact: true });
    await tabAte(page, botao);
    await page.keyboard.press('Enter');
    const chat = page.getByRole('dialog', { name: 'Chat' });
    await expect(chat).toBeVisible();
    // Não modal: a página continua acessível ao teclado e ao leitor, e encolhe para o lado do chat (P14).
    expect(await chat.evaluate((el) => el.matches(':modal'))).toBe(false);
    await expect.poll(() => focoDentroDe(chat)).toBe(true);
    const atras = await chat.evaluate((el) => {
      const borda = el.getBoundingClientRect().left;
      const alvos = Array.from(
        document.querySelectorAll<HTMLElement>('.app__corpo a[href], .app__corpo button, .app__corpo input'),
      );
      return alvos
        .filter((a) => !el.contains(a) && a.getBoundingClientRect().width > 0 && a.getBoundingClientRect().right > borda)
        .map((a) => (a.getAttribute('aria-label') ?? a.textContent).trim().slice(0, 40));
    });
    expect(atras, atras.join('\n')).toEqual([]);
    await page.keyboard.press('Escape');
    await expect(chat).toBeHidden();
    await expect(botao).toBeFocused();
    semErros();
  });
});

test.describe('celular', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('o botão Menu abre a folha com Enter, prende o foco e fecha com Esc devolvendo o foco', async ({ page }) => {
    const semErros = escutarErros(page);
    await entrarNaDemonstracao(page);
    const botao = page.getByRole('banner').getByRole('button', { name: 'Menu', exact: true });
    await tabAte(page, botao);
    await page.keyboard.press('Enter');
    const folha = page.getByRole('dialog', { name: 'Menu' });
    await expect(folha).toBeVisible();
    expect(await focoDentroDe(folha)).toBe(true);
    for (let i = 0; i < 25; i += 1) {
      await page.keyboard.press('Tab');
      expect(await focoPresoEm(folha), `Tab ${String(i + 1)} saiu da folha`).toBe(true);
    }
    await page.keyboard.press('Escape');
    await expect(folha).toBeHidden();
    await expect(botao).toBeFocused();
    semErros();
  });
});
