// Destinos da tela.
//
// - Rotas do app (inventário §3: Painel, Catálogo, Regime e Notas, mais Contador na D1). Desde o redesenho (ADR 0021,
//   etapa 2), a barra lateral mostra também os clientes, a empresa e a conta, em blocos (gruposDaLateral).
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
//
// Os links da tela só apontam para estes caminhos fixos: nenhum texto vindo da API vira href
// (docs/seguranca.md, regras da interface, item 2). O tipo Caminho garante isso na compilação.
//
// No mesmo endereço, /catalogo e /contador colidiriam com as rotas da API; por isso, publicada, a API fica
// em /api (ADR 0011, L11).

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
  | (typeof ROTA_DO_CONVITE)['caminho'];

/** Um destino da barra lateral: um caminho fixo e o nome curto que aparece nela. */
export interface DestinoDaLateral {
  caminho: Caminho;
  nome: string;
}

export interface GrupoDaLateral {
  titulo: string;
  destinos: readonly DestinoDaLateral[];
}

/**
 * Os blocos da barra lateral (ADR 0021, etapa 2): todos os destinos do dono ficam à vista, e o Contador e a conta,
 * à parte. As Configurações da empresa só aparecem quando a empresa da tela é a da conta (a demonstração não as tem),
 * e o bloco da conta, só com alguém conectado. Os nomes são curtos; o título de cada página continua o de sempre.
 */
export function gruposDaLateral({
  empresaDaConta,
  conectada,
  comContador = true,
}: {
  empresaDaConta: boolean;
  conectada: boolean;
  /**
   * O bloco do contador (melhoria 15 do teste da demo): na conta, só para quem é contador em alguma organização; o dono
   * não precisa dele no menu principal. Na demonstração, continua, para quem avalia ver a carteira de exemplo.
   */
  comContador?: boolean;
}): GrupoDaLateral[] {
  const grupos: GrupoDaLateral[] = [
    { titulo: 'Seu negócio', destinos: ROTAS.filter((rota) => rota.caminho !== '/contador') },
    {
      titulo: 'Cadastros',
      destinos: [
        { caminho: ROTA_DOS_CLIENTES.caminho, nome: 'Clientes' },
        ...(empresaDaConta ? [{ caminho: ROTA_DA_EMPRESA.caminho, nome: 'Empresa' }] : []),
      ],
    },
  ];
  if (comContador) {
    grupos.push({ titulo: 'Para o contador', destinos: ROTAS.filter((rota) => rota.caminho === '/contador') });
  }
  if (conectada) {
    grupos.push({
      titulo: 'Conta',
      destinos: [
        { caminho: ROTA_DA_CONTA.caminho, nome: ROTA_DA_CONTA.nome },
        { caminho: ROTA_DA_ORGANIZACAO.caminho, nome: 'Pessoas' },
      ],
    });
  }
  return grupos;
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

function normalizar(pathname: string): string {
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
