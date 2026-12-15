// As peças comuns de falha (checagem 4 da revisão por funcionalidade, #183): a nova tentativa dá sinal, e a falha de
// uma recarga com os dados antigos na tela não fica escondida.

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ErroApi } from '../api/problema.ts';
import { FalhaDaRecarga, FalhaNoBloco } from './comum.tsx';

afterEach(cleanup);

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

  it('enquanto tenta, o botão diz "Tentando…"', () => {
    render(<FalhaDaRecarga recurso={recurso({ carregando: true })} />);
    expect(screen.getByRole('button', { name: 'Tentando…' }).getAttribute('aria-disabled')).toBe('true');
  });
});
