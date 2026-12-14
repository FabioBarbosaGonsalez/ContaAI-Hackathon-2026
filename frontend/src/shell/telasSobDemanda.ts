// As telas internas carregadas sob demanda (L2, #171): cada uma vira um arquivo .js à parte, baixado na primeira
// vez que a página abre. Ficam no pacote principal o Início, Entrar, Criar conta, Termos e Privacidade (as páginas
// públicas, por onde quem chega entra), o Shell e o chat, que a barra mostra em várias páginas. O Suspense que
// espera o arquivo fica no Shell, dentro da barreira de erro de cada página.
//
// Os caminhos são fixos, um import() por tela: assim o Vite sabe o que separar.

import { lazy, type ComponentType } from 'react';

/** O arquivo de uma tela não chegou (a conexão caiu, ou o site foi atualizado e o arquivo antigo saiu). */
export class FalhaAoCarregarTela extends Error {
  override readonly name = 'FalhaAoCarregarTela';
}

/**
 * Uma tela de exportação nomeada, sob demanda. A falha ao baixar o arquivo vira FalhaAoCarregarTela, para a
 * barreira de erro dizer o que aconteceu (e não que a API respondeu errado). O React guarda a falha: só
 * recarregar a página tenta de novo, e é isso que a barreira oferece.
 */
export function sobDemanda<P extends object>(carregar: () => Promise<ComponentType<P>>) {
  return lazy(async () => {
    try {
      return { default: await carregar() };
    } catch (erro) {
      throw new FalhaAoCarregarTela('O arquivo da tela não carregou', { cause: erro });
    }
  });
}

export const Painel = sobDemanda(async () => (await import('../telas/Painel.tsx')).Painel);
export const Catalogo = sobDemanda(async () => (await import('../telas/Catalogo.tsx')).Catalogo);
export const Regime = sobDemanda(async () => (await import('../telas/Regime.tsx')).Regime);
export const Notas = sobDemanda(async () => (await import('../telas/Notas.tsx')).Notas);
export const Contador = sobDemanda(async () => (await import('../telas/Contador.tsx')).Contador);
export const Conta = sobDemanda(async () => (await import('../telas/Conta.tsx')).Conta);
export const NovosTermos = sobDemanda(async () => (await import('../telas/NovosTermos.tsx')).NovosTermos);
export const Organizacao = sobDemanda(async () => (await import('../telas/Organizacao.tsx')).Organizacao);
export const Convite = sobDemanda(async () => (await import('../telas/Convite.tsx')).Convite);
export const CadastroDaEmpresa = sobDemanda(
  async () => (await import('../telas/CadastroDaEmpresa.tsx')).CadastroDaEmpresa,
);
export const ConfiguracoesDaEmpresa = sobDemanda(
  async () => (await import('../telas/ConfiguracoesDaEmpresa.tsx')).ConfiguracoesDaEmpresa,
);
export const Clientes = sobDemanda(async () => (await import('../telas/Clientes.tsx')).Clientes);
