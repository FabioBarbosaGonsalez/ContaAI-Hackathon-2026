// O chat na tela (3c-b): o contexto da empresa e a conversa da empresa da tela.
//
// O contexto é o que a tela já sabe (ContextoChat, P3): a operação do cenário, o regime atual e os itens do catálogo,
// os mesmos do cálculo (pedidoDoCatalogo), e o CNPJ, para os alertas do chat serem os da empresa (E4). Nada é escrito
// na tela (P6): tudo vem do GET /catalogo.

import { useEffect, useSyncExternalStore } from 'react';
import type { ContextoChat, EstadoConversa } from '../sessao/conversa.ts';
import { useSessao } from '../sessao/contexto.tsx';
import { useCnpjDaTela, useOrigemDosDados } from './empresa.ts';
import { pedidoDoCatalogo, type Catalogo } from './pedidos.ts';

/**
 * ContextoChat.itens, maxItems. O catálogo tem o mesmo teto desde a 3c-b (ITENS_POR_EMPRESA, decisão G): o null de
 * contextoDoCatalogo só vale para um catálogo gravado antes, com mais de 200 itens.
 */
export const MAX_ITENS_DO_CONTEXTO = 200;

/**
 * O contexto do chat a partir do catálogo, ou null quando ele não cabe no contrato (mais de 200 itens): o chat então
 * só busca classificações e explica erros, como sem contexto (ContextoChat, descrição do contrato).
 */
export function contextoDoCatalogo(catalogo: Catalogo, cnpj: string): ContextoChat | null {
  if (catalogo.itens.length > MAX_ITENS_DO_CONTEXTO) {
    return null;
  }
  const { data, uf, municipio, aliquotasNominais, premissasDas, regime, itens } = pedidoDoCatalogo(
    catalogo,
    catalogo.empresa.regimeAtual,
  );
  const contexto: ContextoChat = { data, uf, municipio, regime, itens, cnpj };
  if (aliquotasNominais) {
    contexto.aliquotasNominais = aliquotasNominais;
  }
  if (premissasDas) {
    contexto.premissasDas = premissasDas;
  }
  return contexto;
}

/** De quem é a conversa: a origem dos dados e o CNPJ (os mesmos da chave de todo dado da empresa), ou null. */
export function useChaveDaConversa(): string | null {
  const origem = useOrigemDosDados();
  const cnpj = useCnpjDaTela();
  return origem !== null && cnpj !== null ? `${origem}:${cnpj}` : null;
}

/**
 * A conversa da empresa da tela. Quando a chave muda, a conversa de antes é apagada (e a pergunta em andamento,
 * cancelada); até o efeito rodar, a tela já recebe uma conversa vazia, nunca a de outra empresa.
 */
export function useConversa(): EstadoConversa {
  const { conversa } = useSessao();
  const chave = useChaveDaConversa();
  useEffect(() => {
    conversa.acompanhar(chave);
  }, [conversa, chave]);
  const estado = useSyncExternalStore(conversa.assinar, conversa.obter);
  return estado.chave === chave ? estado : conversa.daChave(chave);
}
