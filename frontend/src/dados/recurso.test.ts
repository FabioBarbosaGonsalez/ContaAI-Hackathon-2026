import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { Resposta } from '../api/cliente.ts';
import { useRecurso } from './recurso.ts';

/** Um pedido que só termina quando o teste manda. */
function pedidoEmEspera() {
  let terminar: (dados: string) => void = () => undefined;
  const promessa = new Promise<Resposta<string>>((resolver) => {
    terminar = (dados) => {
      resolver({ dados, mock: false });
    };
  });
  return { promessa, terminar };
}

describe('useRecurso', () => {
  it('a chave que volta de null está carregando de novo, e não pronta com o resultado antigo (#183)', async () => {
    const pedidos: ReturnType<typeof pedidoEmEspera>[] = [];
    const inicio: { chave: string | null } = { chave: 'a' };
    const { result, rerender } = renderHook(
      ({ chave }: { chave: string | null }) =>
        useRecurso(chave, () => {
          const pedido = pedidoEmEspera();
          pedidos.push(pedido);
          return pedido.promessa;
        }),
      { initialProps: inicio },
    );
    act(() => {
      pedidos[0]?.terminar('primeiro');
    });
    await waitFor(() => {
      expect(result.current.carregando).toBe(false);
    });

    rerender({ chave: null });
    expect(result.current.carregando).toBe(false);

    rerender({ chave: 'a' });
    expect(pedidos).toHaveLength(2);
    expect(result.current.carregando).toBe(true);
    expect(result.current.dados).toBe('primeiro'); // o dado antigo fica na tela até o novo chegar

    act(() => {
      pedidos[1]?.terminar('segundo');
    });
    await waitFor(() => {
      expect(result.current.dados).toBe('segundo');
    });
    expect(result.current.carregando).toBe(false);
  });
});
