// As sugestões do contador na tela (3c-a, etapa 9, decisão F; ADR 0019).
//
// - O contador só sugere (decisão 3 do plano): um preço de venda ou uma classificação para um item, com o motivo.
//   Nada muda na empresa até o dono ou um membro aceitar.
// - Só existem na conta: a demonstração e os espaços de avaliação não têm contador (a API lê a organização no cookie).
// - Quem sugere e quem decide são as listas do backend (PAPEIS_QUE_SUGEREM em app/api/rotas/sugestoes.py e
//   PAPEIS_QUE_EDITAM em app/api/dependencias.py), conferidas em papeis.test.ts.

import { chamar } from '../api/cliente.ts';
import type { Papel } from '../sessao/conta.ts';
import { useSessao } from '../sessao/contexto.tsx';
import { PAPEIS_QUE_EDITAM, useEmpresaDaTela, useNasMudancas, useOrigemDosDados } from './empresa.ts';
import type { Esquemas } from './pedidos.ts';
import { useRecurso, type EstadoRecurso } from './recurso.ts';

export type Sugestao = Esquemas['Sugestao'];
export type Sugestoes = Esquemas['SugestoesResposta'];

/** Quem sugere: só o contador (a mesma lista do backend). */
export const PAPEIS_QUE_SUGEREM: ReadonlySet<Papel> = new Set<Papel>(['contador']);

/** O que a pessoa faz com as sugestões da empresa da tela. */
export type PapelNasSugestoes =
  /** Fora da conta (a demonstração, o espaço) ou sem empresa: não há sugestão. */
  | 'nenhum'
  /** O contador: sugere e vê as próprias pendentes. */
  | 'sugere'
  /** O dono e o membro: aceitam ou recusam. */
  | 'decide'
  /** Um papel fora das duas listas: só vê. */
  | 've';

export function usePapelNasSugestoes(): PapelNasSugestoes {
  const empresa = useEmpresaDaTela();
  if (empresa.tipo !== 'conta') {
    return 'nenhum';
  }
  if (PAPEIS_QUE_SUGEREM.has(empresa.papel)) {
    return 'sugere';
  }
  return PAPEIS_QUE_EDITAM.has(empresa.papel) ? 'decide' : 've';
}

/** As sugestões da empresa da conta (GET /sugestoes), as pendentes primeiro. Fora da conta, nenhum pedido sai. */
export function useSugestoes(): EstadoRecurso<Sugestoes> {
  const { api } = useSessao();
  const empresa = useEmpresaDaTela();
  const origem = useOrigemDosDados();
  const cnpj = empresa.tipo === 'conta' ? empresa.cnpj : '';
  const chave = empresa.tipo === 'conta' && origem !== null ? `sugestoes:${cnpj}:${origem}` : null;
  return useNasMudancas(
    useRecurso(chave, (sinal) => chamar(api.GET('/sugestoes', { params: { query: { cnpj } }, signal: sinal }))),
  );
}

/** As pendentes de um item, na ordem da API (a mais nova primeiro). */
export function pendentesDoItem(sugestoes: Sugestoes | undefined, itemId: string): Sugestao[] {
  return (sugestoes?.sugestoes ?? []).filter((s) => s.itemId === itemId && s.situacao === 'pendente');
}

/** Quantas estão pendentes. */
export function quantasPendentes(sugestoes: Sugestoes | undefined): number {
  return (sugestoes?.sugestoes ?? []).filter((s) => s.situacao === 'pendente').length;
}

/** "1 sugestão", "3 sugestões". */
export function sugestoesEmPalavras(quantas: number): string {
  return quantas === 1 ? '1 sugestão' : `${String(quantas)} sugestões`;
}
