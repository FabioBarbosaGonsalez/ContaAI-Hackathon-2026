// Destinos da tela.
//
// - Rotas do app (inventário §3: Painel, Catálogo, Regime e Notas, mais Contador na D1). Desde a etapa 8 (issue #127),
//   a barra lateral as mostra em linguagem simples, com ícone, mais a empresa (destinosDaLateral).
// - Rotas públicas (C2, ADR 0016): a página inicial, entrar, criar conta, os termos de uso e a privacidade. Elas
//   não pedem dados da empresa.
// - A página da conta (C2b): fica no app, com a barra, mas fora dos destinos; ela só lê o GET /conta.
// - O cadastro da empresa (C3a, ADR 0018): também no app e fora dos destinos. É para onde a primeira vez leva.
// - As configurações da empresa (C3b, ADR 0018): no app e fora dos destinos, pelo menu da conta e pelo Painel.
// - Os clientes empresa (C3b2, ADR 0018): no app e fora dos destinos, pelo Regime e pelo item que não sai do
//   catálogo. Como as páginas da barra, mostram os dados da empresa da tela (a demonstração ou a conta).
// - As pessoas da organização (3c-a, decisão D): no app e fora dos destinos, pelo menu da conta.
// - O convite (3c-a, decisão A): no app e fora dos destinos. Só se chega a ele pelo link `/convite#código`; o código
//   sai do endereço na hora (sessao/convite.ts).
// - O descadastro dos alertas por e-mail (L6, ADR 0023): no shell público, e fora de ROTAS_PUBLICAS porque não é uma
//   página para buscadores. Só se chega a ele pelo link do e-mail, `/descadastro#código`.
//
// Os links da tela só apontam para estes caminhos fixos: nenhum texto vindo da API vira href
// (docs/seguranca.md, regras da interface, item 2). O tipo Caminho garante isso na compilação.
//
// No mesmo endereço, /catalogo e /contador colidiriam com as rotas da API; por isso, publicada, a API fica
// em /api (ADR 0011, L11).

import type { NomeDoIcone } from './Icones.tsx';

export const ROTAS = [
  { caminho: '/painel', nome: 'Painel' },
  { caminho: '/catalogo', nome: 'Catálogo' },
  { caminho: '/regime', nome: 'Regime' },
  { caminho: '/notas', nome: 'Notas' },
  { caminho: '/contador', nome: 'Contador' },
] as const;

export const ROTAS_PUBLICAS = [
  { caminho: '/', nome: 'Início' },
  { caminho: '/entrar', nome: 'Entrar' },
  { caminho: '/criar-conta', nome: 'Criar conta' },
  { caminho: '/termos', nome: 'Termos de uso' },
  { caminho: '/privacidade', nome: 'Privacidade' },
] as const;

export const ROTA_DA_CONTA = { caminho: '/conta', nome: 'Sua conta' } as const;

export const ROTA_DO_CADASTRO = { caminho: '/empresa/nova', nome: 'Cadastrar a empresa' } as const;

export const ROTA_DA_EMPRESA = { caminho: '/empresa', nome: 'Configurações da empresa' } as const;

export const ROTA_DOS_CLIENTES = { caminho: '/clientes', nome: 'Clientes empresa' } as const;

export const ROTA_DA_ORGANIZACAO = { caminho: '/organizacao', nome: 'Pessoas da organização' } as const;

export const ROTA_DO_CONVITE = { caminho: '/convite', nome: 'Convite' } as const;

export const ROTA_DO_DESCADASTRO = { caminho: '/descadastro', nome: 'Parar os alertas por e-mail' } as const;

export type Rota = (typeof ROTAS)[number];
export type RotaPublica = (typeof ROTAS_PUBLICAS)[number];
export type CaminhoDoApp = Rota['caminho'];
export type CaminhoPublico = RotaPublica['caminho'];
export type CaminhoDaConta =
  | (typeof ROTA_DA_CONTA)['caminho']
  | (typeof ROTA_DO_CADASTRO)['caminho']
  | (typeof ROTA_DA_EMPRESA)['caminho'];
export type Caminho =
  | CaminhoDoApp
  | CaminhoPublico
  | CaminhoDaConta
  | (typeof ROTA_DOS_CLIENTES)['caminho']
  | (typeof ROTA_DA_ORGANIZACAO)['caminho']
  | (typeof ROTA_DO_CONVITE)['caminho']
  | (typeof ROTA_DO_DESCADASTRO)['caminho'];

/** Um destino da barra lateral: um caminho fixo, o nome curto que aparece nela e o ícone (Icones.tsx). */
export interface DestinoDaLateral {
  caminho: Caminho;
  nome: string;
  icone: NomeDoIcone;
}

export interface DestinosDaLateral {
  /** A grade de quatro, com ícone: o dia a dia do dono. */
  principais: readonly DestinoDaLateral[];
  /** A lista abaixo da grade. */
  outros: readonly DestinoDaLateral[];
}

/**
 * Os destinos da barra lateral (etapa 8, issue #127), em linguagem simples, como no desenho de referência: a grade de
 * quatro (Início, Meus produtos, Notas de compra, Vale mudar?) e, abaixo, Minha empresa e Meu contador. O título de
 * cada página continua o de sempre.
 *
 * - Minha empresa só aparece quando a empresa da tela é a da conta: a demonstração não tem as configurações.
 * - Sua conta e Pessoas ficam no menu da conta (MenuDaConta.tsx), no cabeçalho; os clientes empresa, pelo Regime e
 *   pelo item que não sai do catálogo.
 * - O item Ajuda do desenho ficou de fora (decisão do usuário em 2026-12-12): a dúvida vai pelo "Pergunte ao ContaAI".
 */
export function destinosDaLateral({
  empresaDaConta,
  comContador = true,
}: {
  empresaDaConta: boolean;
  /**
   * O contador (melhoria 15 do teste da demo): na conta, só para quem é contador em alguma organização; o dono não
   * precisa dele no menu principal. Na demonstração, continua, para quem avalia ver a carteira de exemplo.
   */
  comContador?: boolean;
}): DestinosDaLateral {
  return {
    principais: [
      { caminho: '/painel', nome: 'Início', icone: 'inicio' },
      { caminho: '/catalogo', nome: 'Meus produtos', icone: 'produtos' },
      { caminho: '/notas', nome: 'Notas de compra', icone: 'notas' },
      { caminho: '/regime', nome: 'Vale mudar?', icone: 'mudar' },
    ],
    outros: [
      ...(empresaDaConta
        ? [{ caminho: ROTA_DA_EMPRESA.caminho, nome: 'Minha empresa', icone: 'empresa' } as const]
        : []),
      ...(comContador ? [{ caminho: '/contador', nome: 'Meu contador', icone: 'contador' } as const] : []),
    ],
  };
}

/** O destino da lateral que corresponde ao endereço atual, para marcá-lo (aria-current), ou null. */
export function destinoAtual(pathname: string): Caminho | null {
  const caminho = normalizar(pathname);
  const fixos: readonly Caminho[] = [
    ...ROTAS.map((rota) => rota.caminho),
    ROTA_DOS_CLIENTES.caminho,
    ROTA_DA_EMPRESA.caminho,
    ROTA_DA_CONTA.caminho,
    ROTA_DA_ORGANIZACAO.caminho,
  ];
  return fixos.find((fixo) => fixo === caminho) ?? null;
}

/** Onde o app começa: o primeiro destino da barra. */
export const INICIO_DO_APP: CaminhoDoApp = '/painel';

/**
 * Para onde a tela vai depois de entrar ou de criar a conta: o convite, quando a pessoa chegou por um link de convite
 * nesta aba (3c-a), ou o Painel.
 */
export function destinoDepoisDeEntrar(convitePendente: boolean): Caminho {
  return convitePendente ? ROTA_DO_CONVITE.caminho : INICIO_DO_APP;
}

/**
 * O caminho como a tela o compara: sem a barra final e em minúsculas (a raiz fica "/"). O canônico usa a mesma
 * regra (canonico.ts), para os dois não divergirem.
 */
export function normalizar(pathname: string): string {
  return pathname.length > 1 ? pathname.replace(/\/+$/, '').toLowerCase() : pathname;
}

/** A rota do app do endereço atual, ou null. Aceita a barra final ("/notas/") e ignora maiúsculas. */
export function rotaDe(pathname: string): Rota | null {
  const caminho = normalizar(pathname);
  return ROTAS.find((rota) => rota.caminho === caminho) ?? null;
}

/** A rota pública do endereço atual, ou null. */
export function rotaPublicaDe(pathname: string): RotaPublica | null {
  const caminho = normalizar(pathname);
  return ROTAS_PUBLICAS.find((rota) => rota.caminho === caminho) ?? null;
}

/** O endereço atual é a página da conta? */
export function ehPaginaDaConta(pathname: string): boolean {
  return normalizar(pathname) === ROTA_DA_CONTA.caminho;
}

/** O endereço atual são as configurações da empresa? */
export function ehPaginaDaEmpresa(pathname: string): boolean {
  return normalizar(pathname) === ROTA_DA_EMPRESA.caminho;
}

/** O endereço atual é o cadastro da empresa? */
export function ehPaginaDoCadastro(pathname: string): boolean {
  return normalizar(pathname) === ROTA_DO_CADASTRO.caminho;
}

/** O endereço atual são os clientes empresa? */
export function ehPaginaDosClientes(pathname: string): boolean {
  return normalizar(pathname) === ROTA_DOS_CLIENTES.caminho;
}

/** O endereço atual são as pessoas da organização? */
export function ehPaginaDaOrganizacao(pathname: string): boolean {
  return normalizar(pathname) === ROTA_DA_ORGANIZACAO.caminho;
}

/**
 * As páginas com o botão do chat (3c-b, decisão B): as que mostram os dados da empresa da tela. O Contador fica de
 * fora (ele lista os clientes, de outras organizações), e as páginas da conta, do cadastro e das configurações também.
 */
const CAMINHOS_COM_CHAT: ReadonlySet<string> = new Set<Caminho>(['/painel', '/catalogo', '/regime', '/notas', ROTA_DOS_CLIENTES.caminho]);

/** O endereço atual mostra o botão do chat? */
export function temChat(pathname: string): boolean {
  return CAMINHOS_COM_CHAT.has(normalizar(pathname));
}

/** O endereço atual é o convite? */
export function ehPaginaDoConvite(pathname: string): boolean {
  return normalizar(pathname) === ROTA_DO_CONVITE.caminho;
}

/** O endereço atual é o descadastro dos alertas por e-mail? */
export function ehPaginaDoDescadastro(pathname: string): boolean {
  return normalizar(pathname) === ROTA_DO_DESCADASTRO.caminho;
}
