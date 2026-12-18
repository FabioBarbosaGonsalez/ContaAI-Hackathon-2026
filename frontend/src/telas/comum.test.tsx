// As peças comuns de falha (checagem 4 da revisão por funcionalidade, #183): a nova tentativa dá sinal, e a falha de
// uma recarga com os dados antigos na tela não fica escondida.

import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { ErroApi } from '../api/problema.ts';
import { Bloco, DentroDeRegiaoViva, FalhaDaRecarga, FalhaNoBloco } from './comum.tsx';
import { Molde } from './Dialogos.tsx';

afterEach(cleanup);

beforeAll(() => {
  // O jsdom não implementa showModal do <dialog> (o mesmo de telas.test.tsx).
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
});

const erroDaApi = () =>
  new ErroApi({
    tipo: 'resposta',
    problema: {
      type: '/problemas/motor-indisponivel',
      title: 'Motor oficial indisponível',
      status: 503,
      detail: 'O motor demorou.',
    },
  });

describe('FalhaNoBloco', () => {
  it('mostra a frase do erro e tenta de novo', () => {
    const aoTentar = vi.fn();
    render(<FalhaNoBloco erro={erroDaApi()} aoTentar={aoTentar} />);
    expect(screen.getByRole('alert').textContent).toContain('O motor demorou.');
    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    expect(aoTentar).toHaveBeenCalledTimes(1);
  });

  it('enquanto tenta, o botão diz "Tentando…", fica indisponível e não pede de novo', () => {
    const aoTentar = vi.fn();
    render(<FalhaNoBloco erro={erroDaApi()} aoTentar={aoTentar} tentando />);
    const botao = screen.getByRole('button', { name: 'Tentando…' });
    // aria-disabled, e não disabled: o botão continua com o foco de quem clicou.
    expect(botao.getAttribute('aria-disabled')).toBe('true');
    expect(botao.hasAttribute('disabled')).toBe(false);
    fireEvent.click(botao);
    expect(aoTentar).not.toHaveBeenCalled();
  });

  it('no 429, "Tentar de novo" espera o Retry-After, sem recomeçar ao montar de novo (revisão da L4, R3-8)', () => {
    vi.useFakeTimers();
    try {
      const aoTentar = vi.fn();
      const erro = new ErroApi({
        tipo: 'resposta',
        problema: { type: 'about:blank', title: 'x', status: 429, detail: 'Muitos pedidos.' },
        retryAfterS: 30,
      });
      const { unmount } = render(<FalhaNoBloco erro={erro} aoTentar={aoTentar} />);
      const botao = screen.getByRole('button', { name: 'Aguarde 30 s' });
      expect(botao.getAttribute('aria-disabled')).toBe('true');
      fireEvent.click(botao);
      expect(aoTentar).not.toHaveBeenCalled();
      act(() => {
        vi.advanceTimersByTime(10_000);
      });
      unmount();
      render(<FalhaNoBloco erro={erro} aoTentar={aoTentar} />);
      expect(screen.getByRole('button', { name: 'Aguarde 20 s' })).toBeDefined();
      act(() => {
        vi.advanceTimersByTime(20_000);
      });
      fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));
      expect(aoTentar).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('o "Tentando de novo…" entra numa região de status que já estava na tela, vazia (#183)', () => {
    const { rerender } = render(<FalhaNoBloco erro={erroDaApi()} aoTentar={vi.fn()} />);
    const status = screen.getByRole('status');
    expect(status.textContent).toBe('');
    rerender(<FalhaNoBloco erro={erroDaApi()} aoTentar={vi.fn()} tentando />);
    expect(screen.getByRole('status')).toBe(status);
    expect(status.textContent).toBe('Tentando de novo…');
  });

  it('a tentativa que falha de novo traz um alerta novo, para a falha ser lida outra vez (#183)', () => {
    const { rerender } = render(<FalhaNoBloco erro={erroDaApi()} aoTentar={vi.fn()} />);
    const primeiro = screen.getByRole('alert');
    rerender(<FalhaNoBloco erro={erroDaApi()} aoTentar={vi.fn()} tentando />);
    expect(screen.getByRole('alert')).toBe(primeiro); // enquanto tenta, o alerta não se repete
    rerender(<FalhaNoBloco erro={erroDaApi()} aoTentar={vi.fn()} />);
    const segundo = screen.getByRole('alert');
    expect(segundo).not.toBe(primeiro);
    expect(segundo.textContent).toContain('O motor demorou.');
  });

  it('se a nova tentativa dá certo e a falha some com o foco nela, o foco vai ao título do bloco (#183)', async () => {
    const Tela = ({ falhou }: { falhou: boolean }) => (
      <Bloco titulo="Margens">{falhou ? <FalhaNoBloco erro={erroDaApi()} aoTentar={vi.fn()} /> : <p>Pronto</p>}</Bloco>
    );
    const { rerender } = render(<Tela falhou />);
    screen.getByRole('button', { name: 'Tentar de novo' }).focus();
    rerender(<Tela falhou={false} />);
    const titulo = screen.getByRole('heading', { name: 'Margens' });
    await waitFor(() => {
      expect(document.activeElement).toBe(titulo);
    });
  });

  it('fora de uma seção, o foco vai ao título da página (#202, C21-9)', async () => {
    const Tela = ({ falhou }: { falhou: boolean }) => (
      <main>
        <h1 tabIndex={-1}>Notas</h1>
        <div>{falhou ? <FalhaNoBloco erro={erroDaApi()} aoTentar={vi.fn()} /> : <p>Pronto</p>}</div>
      </main>
    );
    const { rerender } = render(<Tela falhou />);
    screen.getByRole('button', { name: 'Tentar de novo' }).focus();
    rerender(<Tela falhou={false} />);
    await waitFor(() => {
      expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Notas' }));
    });
  });

  it('a falha que some sem o foco dentro não mexe no foco', async () => {
    const Tela = ({ falhou }: { falhou: boolean }) => (
      <>
        <input aria-label="Outro campo" />
        <Bloco titulo="Margens">{falhou ? <FalhaNoBloco erro={erroDaApi()} aoTentar={vi.fn()} /> : null}</Bloco>
      </>
    );
    const { rerender } = render(<Tela falhou />);
    const campo = screen.getByRole('textbox', { name: 'Outro campo' });
    campo.focus();
    rerender(<Tela falhou={false} />);
    await new Promise((r) => setTimeout(r, 0));
    expect(document.activeElement).toBe(campo);
  });

  it('dentro de uma região que já anuncia (o log do chat), a falha não abre outra região viva (#183)', () => {
    render(
      <ol role="log">
        <DentroDeRegiaoViva>
          <li>
            <FalhaNoBloco erro={erroDaApi()} aoTentar={vi.fn()} />
          </li>
        </DentroDeRegiaoViva>
      </ol>,
    );
    expect(screen.getByText('O motor demorou.')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('um diálogo aberto de dentro do log volta a ter as regiões vivas dele (#183)', () => {
    render(
      <ol role="log">
        <DentroDeRegiaoViva>
          <li>
            <Molde aberto titulo="Sugerir preço" aoFechar={vi.fn()}>
              <FalhaNoBloco erro={erroDaApi()} aoTentar={vi.fn()} />
            </Molde>
          </li>
        </DentroDeRegiaoViva>
      </ol>,
    );
    expect(screen.getByRole('alert').textContent).toBe('O motor demorou.');
  });
});

describe('FalhaDaRecarga', () => {
  const recurso = (mudar: Partial<{ dados: unknown; erro: unknown; carregando: boolean }>) => ({
    dados: { itens: [] },
    erro: erroDaApi(),
    carregando: false,
    recarregar: vi.fn(),
    ...mudar,
  });

  it('com dados antigos e erro, avisa que a tela mostra os dados de antes e tenta de novo', () => {
    const r = recurso({});
    render(<FalhaDaRecarga recurso={r} />);
    const alerta = screen.getByRole('alert');
    expect(alerta.textContent).toContain('Não foi possível atualizar.');
    expect(alerta.textContent).toContain('O motor demorou.');
    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    expect(r.recarregar).toHaveBeenCalledTimes(1);
  });

  it('sem erro, ou sem dados (a tela mostra a falha inteira), não aparece', () => {
    const { rerender } = render(<FalhaDaRecarga recurso={recurso({ erro: undefined })} />);
    expect(screen.queryByRole('alert')).toBeNull();
    rerender(<FalhaDaRecarga recurso={recurso({ dados: undefined })} />);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('polida, é lida na fila: a frase entra numa região de status que nasceu vazia (#183 e #202, C21-5)', async () => {
    render(<FalhaDaRecarga recurso={recurso({})} polida />);
    expect(screen.queryByRole('alert')).toBeNull();
    const regioes = screen.getAllByRole('status');
    expect(regioes.map((r) => r.textContent)).toEqual(['', '']);
    // A frase já está à vista, uma vez só, e fora do que o leitor de tela lê.
    expect(screen.getByText(/^Não foi possível atualizar\./u).getAttribute('aria-hidden')).toBe('true');
    await waitFor(() => {
      expect(regioes[0]?.textContent).toMatch(/^Não foi possível atualizar\./u);
    });
    expect(screen.getAllByText(/^Não foi possível atualizar\./u)).toEqual([regioes[0]]);
  });

  it('enquanto tenta, o botão diz "Tentando…"', () => {
    render(<FalhaDaRecarga recurso={recurso({ carregando: true })} />);
    expect(screen.getByRole('button', { name: 'Tentando…' }).getAttribute('aria-disabled')).toBe('true');
  });
});
