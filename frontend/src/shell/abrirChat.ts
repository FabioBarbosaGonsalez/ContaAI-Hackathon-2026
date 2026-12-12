// Abrir o chat de dentro de uma página (etapa 8, issue #128): a caixa "Pergunte qualquer coisa sobre seus preços…" do
// Painel. O shell (Shell.tsx) fornece a função só nas páginas com chat; fora delas, o valor é null e a caixa não aparece.
// A pergunta vai para o rascunho do chat, sem ser enviada: a pessoa confere e envia (cada pergunta conta no limite do dia).

import { createContext, useContext } from 'react';

export type AbrirChat = (pergunta?: string) => void;

export const ContextoAbrirChat = createContext<AbrirChat | null>(null);

export function useAbrirChat(): AbrirChat | null {
  return useContext(ContextoAbrirChat);
}
