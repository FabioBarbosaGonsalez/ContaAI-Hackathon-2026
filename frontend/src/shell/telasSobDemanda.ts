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

/**
 * O arquivo de cada tela pelo caminho dela: o mesmo import() serve ao lazy (abaixo) e ao pré-carregamento
 * (precarregarTela). Os caminhos são fixos e os imports literais, para o Vite separar cada um.
 */
const ARQUIVO_DA_TELA = {
  '/painel': () => import('../telas/Painel.tsx'),
  '/catalogo': () => import('../telas/Catalogo.tsx'),
  '/regime': () => import('../telas/Regime.tsx'),
  '/notas': () => import('../telas/Notas.tsx'),
  '/contador': () => import('../telas/Contador.tsx'),
  '/conta': () => import('../telas/Conta.tsx'),
  '/organizacao': () => import('../telas/Organizacao.tsx'),
  '/convite': () => import('../telas/Convite.tsx'),
  '/descadastro': () => import('../telas/Descadastro.tsx'),
  '/empresa/nova': () => import('../telas/CadastroDaEmpresa.tsx'),
  '/empresa': () => import('../telas/ConfiguracoesDaEmpresa.tsx'),
  '/clientes': () => import('../telas/Clientes.tsx'),
} as const;

export const Painel = sobDemanda(async () => (await ARQUIVO_DA_TELA['/painel']()).Painel);
export const Catalogo = sobDemanda(async () => (await ARQUIVO_DA_TELA['/catalogo']()).Catalogo);
export const Regime = sobDemanda(async () => (await ARQUIVO_DA_TELA['/regime']()).Regime);
export const Notas = sobDemanda(async () => (await ARQUIVO_DA_TELA['/notas']()).Notas);
export const Contador = sobDemanda(async () => (await ARQUIVO_DA_TELA['/contador']()).Contador);
export const Conta = sobDemanda(async () => (await ARQUIVO_DA_TELA['/conta']()).Conta);
// Os novos termos não têm rota: aparecem no lugar da página quando a conta aceitou uma versão antiga.
export const NovosTermos = sobDemanda(async () => (await import('../telas/NovosTermos.tsx')).NovosTermos);
export const Organizacao = sobDemanda(async () => (await ARQUIVO_DA_TELA['/organizacao']()).Organizacao);
export const Convite = sobDemanda(async () => (await ARQUIVO_DA_TELA['/convite']()).Convite);
export const Descadastro = sobDemanda(async () => (await ARQUIVO_DA_TELA['/descadastro']()).Descadastro);
export const CadastroDaEmpresa = sobDemanda(async () => (await ARQUIVO_DA_TELA['/empresa/nova']()).CadastroDaEmpresa);
export const ConfiguracoesDaEmpresa = sobDemanda(
  async () => (await ARQUIVO_DA_TELA['/empresa']()).ConfiguracoesDaEmpresa,
);
export const Clientes = sobDemanda(async () => (await ARQUIVO_DA_TELA['/clientes']()).Clientes);

const jaPedidas = new Set<string>();

/**
 * Baixa o arquivo da tela de um link quando a pessoa mostra que vai abri-lo: o ponteiro sobre o link, o foco do
 * teclado ou o toque (revisão da L2; o Link chama). Sem isso, o arquivo só é pedido no clique, e a pessoa vê o
 * Carregando enquanto ele chega. O import() é o mesmo do lazy, e o navegador guarda o módulo: a tela aberta depois
 * não baixa de novo.
 *
 * Não baixa nada antes da intenção: baixar as telas com o navegador ocioso, logo depois de a página abrir, foi medido
 * no Lighthouse (celular simulado) e travava a página por 0,5 a 1,9 s (TBT), porque o import() também executa o
 * módulo. Com a economia de dados ligada, também não baixa. Uma falha aqui não aparece: ao abrir a tela, o lazy tenta
 * de novo, e a barreira de erro avisa.
 */
export function precarregarTela(caminho: string): void {
  if (!(caminho in ARQUIVO_DA_TELA) || jaPedidas.has(caminho)) {
    return;
  }
  const conexao = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
  if (conexao?.saveData === true) {
    return;
  }
  jaPedidas.add(caminho);
  ARQUIVO_DA_TELA[caminho as keyof typeof ARQUIVO_DA_TELA]().catch(() => {
    jaPedidas.delete(caminho);
  });
}
