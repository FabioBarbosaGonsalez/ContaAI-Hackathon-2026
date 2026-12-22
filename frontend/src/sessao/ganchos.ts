// Ganchos do React para a sessão (useSyncExternalStore: o estado mora fora dos componentes).

import { useSyncExternalStore } from 'react';
import type { EstadoConta } from './conta.ts';
import { useSessao } from './contexto.tsx';
import type { EstadoEspaco } from './espaco.ts';
import type { EstadoModo } from './modo.ts';
import type { EstadoOrientacao } from './orientacao.ts';

export function useEspaco(): EstadoEspaco {
  const { espaco } = useSessao();
  return useSyncExternalStore(espaco.assinar, espaco.obter);
}

export function useModo(): EstadoModo {
  const { modo } = useSessao();
  return useSyncExternalStore(modo.assinar, modo.obter);
}

export function useConta(): EstadoConta {
  const { conta } = useSessao();
  return useSyncExternalStore(conta.assinar, conta.obter);
}

/**
 * As contas existem nesta instalação: a API respondeu ao /saude no modo real. No modo mock, as rotas da conta
 * respondem 501, e a tela não mostra Entrar nem Criar conta.
 */
export function useContasLigadas(): boolean {
  const modo = useModo();
  return modo.tipo === 'pronto' && modo.saude.modo === 'real';
}

/** O código do convite guardado nesta aba (3c-a), ou null. Só a página do convite o usa. */
export function useCodigoDoConvite(): string | null {
  const { convite } = useSessao();
  return useSyncExternalStore(convite.assinar, convite.obter);
}

/** O código do link de descadastro dos e-mails (L6), ou null. Só a página do descadastro o usa. */
export function useCodigoDoDescadastro(): string | null {
  const { descadastro } = useSessao();
  return useSyncExternalStore(descadastro.assinar, descadastro.obter);
}

/** A faixa da demonstração fechada, os primeiros passos dispensados e as páginas vistas nesta aba (UX-P9). */
export function useOrientacao(): EstadoOrientacao {
  const { orientacao } = useSessao();
  return useSyncExternalStore(orientacao.assinar, orientacao.obter);
}
