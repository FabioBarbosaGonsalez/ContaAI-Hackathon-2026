// A sessão chega aos componentes por contexto: o main.tsx passa as instâncias da página, e os testes
// passam instâncias próprias, com um fetch falso.

import { createContext, useContext, type ReactNode } from 'react';
import type { ClienteApi } from '../api/cliente.ts';
import type { SessaoConta } from './conta.ts';
import type { SessaoConversa } from './conversa.ts';
import type { GuardaDoConvite } from './convite.ts';
import type { SessaoEspaco } from './espaco.ts';
import type { AvisoDeMudanca } from './mudancas.ts';
import type { SessaoModo } from './modo.ts';
import type { SessaoOrientacao } from './orientacao.ts';

export interface Sessao {
  api: ClienteApi;
  espaco: SessaoEspaco;
  modo: SessaoModo;
  conta: SessaoConta;
  /** O código do convite aberto nesta aba (3c-a), só na memória. */
  convite: GuardaDoConvite;
  /** O código do link de descadastro dos e-mails (L6), só na memória. */
  descadastro: GuardaDoConvite;
  /** A conversa do chat (3c-b), só na memória desta aba. */
  conversa: SessaoConversa;
  /** Os dados da empresa mudaram fora da página (o chat gravou): a página pede de novo (3c-b). */
  mudancas: AvisoDeMudanca;
  /** A faixa da demonstração fechada e os primeiros passos do Painel (UX-P9), só na memória desta aba. */
  orientacao: SessaoOrientacao;
}

const ContextoSessao = createContext<Sessao | null>(null);

export function ProvedorSessao({ sessao, children }: { sessao: Sessao; children: ReactNode }) {
  return <ContextoSessao value={sessao}>{children}</ContextoSessao>;
}

export function useSessao(): Sessao {
  const sessao = useContext(ContextoSessao);
  if (sessao === null) {
    throw new Error('useSessao fora do ProvedorSessao');
  }
  return sessao;
}
