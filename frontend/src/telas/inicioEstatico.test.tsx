/// <reference types="node" />
import { act, cleanup, render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { App } from '../App.tsx';
import { reiniciarFocoDePagina } from '../shell/Pagina.tsx';
import { SAUDE_MOCK, json, sessaoDeTeste } from '../teste/sessaoDeTeste.ts';

// A página inicial tem duas cópias do texto (issue #172): a tela (Inicio.tsx) e o HTML estático do index.html, que é
// o que lê quem está sem JavaScript (issue #90). Este teste as mantém iguais, seção por seção.
const FRONTEND = join(import.meta.dirname, '..', '..');
const estatico = new DOMParser()
  .parseFromString(readFileSync(join(FRONTEND, 'index.html'), 'utf8'), 'text/html')
  .querySelector('main.pagina-estatica');

const SECOES = ['Como funciona', 'O que a demonstração mostra', 'Por que confiar'] as const;

const limpar = (texto: string | null) => (texto ?? '').replace(/\s+/g, ' ').trim();

function pares(lista: Element | null | undefined): string[][] {
  return [...(lista?.querySelectorAll('dt') ?? [])].map((dt) => [
    limpar(dt.textContent),
    limpar(dt.nextElementSibling?.textContent ?? null),
  ]);
}

function listaDoEstatico(secao: string): Element | null {
  const titulo = [...(estatico?.querySelectorAll('h2') ?? [])].find((h2) => limpar(h2.textContent) === secao);
  return titulo?.nextElementSibling?.tagName === 'DL' ? titulo.nextElementSibling : null;
}

afterEach(cleanup);

describe('página inicial: a tela e o HTML estático', () => {
  it('têm as mesmas seções, com os mesmos itens e textos', async () => {
    reiniciarFocoDePagina();
    history.replaceState(null, '', '/');
    const sessao = sessaoDeTeste(() => json(SAUDE_MOCK));
    render(<App sessao={sessao} />);
    await act(() => sessao.modo.carregar(sessao.api));

    for (const secao of SECOES) {
      const naTela = screen.getByRole('heading', { name: secao, level: 2 }).closest('section')?.querySelector('dl');
      const noEstatico = pares(listaDoEstatico(secao));
      expect(noEstatico.length, `seção "${secao}" no index.html`).toBeGreaterThan(2);
      expect(pares(naTela), `seção "${secao}"`).toEqual(noEstatico);
    }

    // O lide e o apoio do topo, também iguais.
    const paragrafosDoEstatico = [...(estatico?.querySelectorAll(':scope > p:not([class])') ?? [])].map((p) =>
      limpar(p.textContent),
    );
    for (const classe of ['inicio__lide', 'inicio__apoio']) {
      expect(paragrafosDoEstatico).toContain(limpar(document.querySelector(`.${classe}`)?.textContent ?? null));
    }
  });
});
