// As telas internas sob demanda (#171): o foco depois de navegar e o aviso quando o arquivo da tela não chega.

import { act, cleanup, render, screen } from '@testing-library/react';
import { Suspense } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BarreiraDeErro } from './BarreiraDeErro.tsx';
import { navegar } from './navegacao.tsx';
import { Pagina, reiniciarFocoDePagina } from './Pagina.tsx';
import { sobDemanda } from './telasSobDemanda.ts';

beforeEach(() => {
  reiniciarFocoDePagina();
  vi.spyOn(globalThis, 'scrollTo').mockImplementation(() => undefined);
  history.replaceState(null, '', '/');
});
afterEach(cleanup);

describe('o foco na primeira página', () => {
  it('sem navegação, a primeira página não move o foco', () => {
    render(<Pagina titulo="Notas" />);
    expect(document.activeElement).toBe(document.body);
  });

  it('um clique antes de a primeira tela chegar já é uma navegação: o foco vai ao título', () => {
    act(() => {
      navegar('/notas');
    });
    render(<Pagina titulo="Notas" />);
    expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1, name: 'Notas' }));
  });

  it('a troca que só corrige o endereço (substituir) não conta', () => {
    act(() => {
      navegar('/painel', { substituir: true });
    });
    render(<Pagina titulo="Início" />);
    expect(document.activeElement).toBe(document.body);
  });
});

describe('a tela que não carrega', () => {
  it('vira FalhaAoCarregarTela, e a barreira diz isso e oferece recarregar', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const falha = new TypeError('Failed to fetch dynamically imported module');
    const Tela = sobDemanda<object>(() => Promise.reject(falha));
    render(
      <BarreiraDeErro>
        <Suspense fallback={<p>esperando</p>}>
          <Tela />
        </Suspense>
      </BarreiraDeErro>,
    );
    const titulo = 'Não foi possível carregar esta tela';
    expect(await screen.findByRole('heading', { level: 1, name: titulo })).toBeDefined();
    expect(screen.getByRole('button', { name: 'Recarregar a página' })).toBeDefined();
    expect(screen.queryByText(/A API respondeu/u)).toBeNull();
    expect(screen.queryByText(/Failed to fetch/u)).toBeNull();
  });

  it('o erro de desenho diz algo neutro, sem jargão, e oferece recarregar a página (#183, K-3)', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const Quebra = sobDemanda<object>(() =>
      Promise.resolve(() => {
        throw new Error('formato inesperado');
      }),
    );
    render(
      <BarreiraDeErro>
        <Suspense fallback={<p>esperando</p>}>
          <Quebra />
        </Suspense>
      </BarreiraDeErro>,
    );
    const titulo = 'Não foi possível mostrar esta tela';
    expect(await screen.findByRole('heading', { level: 1, name: titulo })).toBeDefined();
    expect(screen.getByText(/Algo deu errado ao mostrar esta tela\./u)).toBeDefined();
    expect(screen.queryByText(/API/u)).toBeNull();
    expect(screen.getByRole('button', { name: 'Recarregar a página' })).toBeDefined();
  });

  // Revisão da L2: a aba diz o que aconteceu, e quem chegou navegando recebe o foco no título do aviso.
  it('o aviso troca o título da aba e, depois de navegar, recebe o foco', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    act(() => {
      navegar('/catalogo');
    });
    const Tela = sobDemanda<object>(() => Promise.reject(new TypeError('Failed to fetch dynamically imported module')));
    render(
      <BarreiraDeErro>
        <Suspense fallback={<p>esperando</p>}>
          <Tela />
        </Suspense>
      </BarreiraDeErro>,
    );
    const titulo = await screen.findByRole('heading', { level: 1, name: 'Não foi possível carregar esta tela' });
    expect(document.title).toBe('Não foi possível carregar esta tela · ContaAI');
    expect(document.activeElement).toBe(titulo);
  });

  it('sem navegação, o aviso não move o foco', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const Tela = sobDemanda<object>(() => Promise.reject(new TypeError('Failed to fetch dynamically imported module')));
    render(
      <BarreiraDeErro>
        <Suspense fallback={<p>esperando</p>}>
          <Tela />
        </Suspense>
      </BarreiraDeErro>,
    );
    await screen.findByRole('heading', { level: 1, name: 'Não foi possível carregar esta tela' });
    expect(document.activeElement).toBe(document.body);
  });
});
