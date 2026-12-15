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
const estaticoDoc = new DOMParser().parseFromString(readFileSync(join(FRONTEND, 'index.html'), 'utf8'), 'text/html');
const estatico = estaticoDoc.querySelector('main.pagina-estatica');

const SECOES = ['Como funciona', 'O que a demonstração mostra', 'Por que confiar'] as const;

const limpar = (texto: string | null) => (texto ?? '').replace(/\s+/g, ' ').trim();

// Cada item é um li com o nome num h3 e o texto num p (revisão da L2).
function pares(lista: Element | null | undefined): string[][] {
  return [...(lista?.querySelectorAll(':scope > li') ?? [])].map((li) => [
    limpar(li.querySelector('h3')?.textContent ?? null),
    limpar(li.querySelector('p')?.textContent ?? null),
  ]);
}

function listaDoEstatico(secao: string): Element | null {
  const titulo = [...(estatico?.querySelectorAll('h2') ?? [])].find((h2) => limpar(h2.textContent) === secao);
  const lista = titulo?.nextElementSibling;
  return lista?.tagName === 'OL' || lista?.tagName === 'UL' ? lista : null;
}

// Os passos de "Como funciona" têm ordem: lista numerada nas duas cópias; as outras seções, lista simples.
const TIPO_DA_LISTA: Record<(typeof SECOES)[number], string> = {
  'Como funciona': 'OL',
  'O que a demonstração mostra': 'UL',
  'Por que confiar': 'UL',
};

afterEach(cleanup);

describe('página inicial: a tela e o HTML estático', () => {
  it('têm as mesmas seções, com os mesmos itens e textos', async () => {
    reiniciarFocoDePagina();
    history.replaceState(null, '', '/');
    const sessao = sessaoDeTeste(() => json(SAUDE_MOCK));
    render(<App sessao={sessao} />);
    await act(() => sessao.modo.carregar(sessao.api));

    for (const secao of SECOES) {
      const naTela = screen.getByRole('heading', { name: secao, level: 2 }).closest('section')?.querySelector('ol, ul');
      const listaEstatica = listaDoEstatico(secao);
      const noEstatico = pares(listaEstatica);
      expect(noEstatico.length, `seção "${secao}" no index.html`).toBeGreaterThan(2);
      expect(pares(naTela), `seção "${secao}"`).toEqual(noEstatico);
      expect(naTela?.tagName, `lista da seção "${secao}" na tela`).toBe(TIPO_DA_LISTA[secao]);
      expect(listaEstatica?.tagName, `lista da seção "${secao}" no index.html`).toBe(TIPO_DA_LISTA[secao]);
    }

    // Um título só para a inicial (revisão da L2): o que a tela põe na aba é o <title> do index.html, que o buscador lê
    // sem JavaScript, como nas outras páginas públicas (titulo · ContaAI).
    expect(document.title).toBe(limpar(estaticoDoc.querySelector('title')?.textContent ?? null));

    // O lide e o apoio do topo, também iguais.
    const paragrafosDoEstatico = [...(estatico?.querySelectorAll(':scope > p:not([class])') ?? [])].map((p) =>
      limpar(p.textContent),
    );
    for (const classe of ['inicio__lide', 'inicio__apoio']) {
      expect(paragrafosDoEstatico).toContain(limpar(document.querySelector(`.${classe}`)?.textContent ?? null));
    }
  });
});
