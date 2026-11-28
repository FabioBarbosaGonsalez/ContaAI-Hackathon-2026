// Rotas que aceitam os headers da sessão, como o contrato declara (docs/contrato/openapi.json).
// O teste rotas.test.ts compara estas listas com o contrato e falha se divergirem.
//
// O cliente só manda cada header às rotas que o declaram:
// - o id do espaço não vai a rotas que não precisam dele;
// - o token não vai a nenhuma rota fora destas;
// - o cookie da sessão da conta só vai às rotas da conta, às da empresa da conta e, na conta, às rotas de dados
//   (ADR 0015, ADR 0016 e ADR 0018), às da organização e às das sugestões (ADR 0019).

/** Chave no formato "MÉTODO /caminho", com o caminho como está no contrato. */
type Metodo = 'GET' | 'POST' | 'PATCH' | 'DELETE';

export type ChaveRota = `${Metodo} /${string}`;

/** Rotas com o header X-ContaAI-Espaco (ADR 0010). */
export const ROTAS_COM_ESPACO: ReadonlySet<ChaveRota> = new Set<ChaveRota>([
  'POST /nfe/importar',
  'GET /alertas',
  'POST /alertas/{alerta_id}/aplicar',
  'POST /catalogo/{item_id}/preco',
  'POST /catalogo/{item_id}/classificacao',
  'POST /catalogo/itens',
  'PATCH /catalogo/{item_id}',
  'POST /catalogo/{item_id}/arquivar',
  'POST /clientes',
  'PATCH /clientes/{cnpj_cliente}',
  'POST /clientes/{cnpj_cliente}/excluir',
  'GET /catalogo',
  'GET /notas',
  'GET /notas/{cnpj_emitente}/{serie}/{numero}',
  'GET /contador/painel',
  'GET /espacos/atual',
  'GET /explicar/{item_id}',
  'POST /chat',
  'POST /demo/restaurar',
]);

/** Rotas com o header X-ContaAI-Token (ADR 0006 e ADR 0008). */
export const ROTAS_COM_TOKEN: ReadonlySet<ChaveRota> = new Set<ChaveRota>([
  'POST /nfe/importar',
  'POST /alertas/{alerta_id}/aplicar',
  'POST /catalogo/{item_id}/preco',
  'POST /catalogo/{item_id}/classificacao',
  'POST /catalogo/itens',
  'PATCH /catalogo/{item_id}',
  'POST /catalogo/{item_id}/arquivar',
  'POST /clientes',
  'PATCH /clientes/{cnpj_cliente}',
  'POST /clientes/{cnpj_cliente}/excluir',
  'POST /chat',
  'POST /demo/restaurar',
]);

/**
 * As rotas da conta (tag `contas` do contrato, ADR 0015). Elas sempre levam o cookie da sessão: é por ele que a
 * API sabe quem entrou. As outras rotas só o levam quando a tela mostra os dados da conta (ADR 0016).
 */
export const ROTAS_DA_CONTA: ReadonlySet<ChaveRota> = new Set<ChaveRota>([
  'POST /contas',
  'POST /contas/ativar',
  'POST /sessoes',
  'POST /sessoes/codigo',
  'GET /conta',
  'DELETE /sessoes/atual',
  'DELETE /sessoes',
  'POST /conta/excluir',
  'POST /conta/dados',
  // 3c-B: os termos novos e o aviso do chat com IA.
  'POST /conta/termos',
  'POST /conta/ia',
  'POST /conta/ia/retirar',
]);

/**
 * As rotas da empresa da conta (`/empresas`, ADR 0017). Elas só existem com a sessão: a API lê a organização no
 * cookie e não aceita o header do espaço. Por isso sempre levam o cookie, também quando a pessoa está vendo a
 * demonstração (sem ele, o cadastro receberia 401 com a sessão aberta, ADR 0018).
 */
export const ROTAS_DA_EMPRESA: ReadonlySet<ChaveRota> = new Set<ChaveRota>([
  'POST /empresas',
  'GET /empresas/{cnpj}',
  'PATCH /empresas/{cnpj}',
  'POST /empresas/{cnpj}/excluir',
]);

/**
 * As rotas da organização (tag `organizacao` do contrato, 3c-B, ADR 0019): o seletor, os convites, os integrantes,
 * a posse e sair. Como as da conta, só existem com a sessão e sempre levam o cookie; nenhuma aceita o espaço.
 */
export const ROTAS_DA_ORGANIZACAO: ReadonlySet<ChaveRota> = new Set<ChaveRota>([
  'POST /conta/organizacao',
  'GET /organizacao/convites',
  'POST /organizacao/convites',
  'POST /organizacao/convites/{convite_id}/cancelar',
  'POST /convites/abrir',
  'POST /convites/aceitar',
  'GET /organizacao/integrantes',
  'POST /organizacao/integrantes/{integrante_id}/remover',
  'POST /organizacao/posse',
  'POST /organizacao/sair',
]);

/**
 * As sugestões do contador (tag `sugestoes`, 3c-B, ADR 0019). A demonstração e os espaços não têm contador: a API lê
 * a organização no cookie, e o header do espaço não vale. Por isso também sempre levam o cookie.
 */
export const ROTAS_DAS_SUGESTOES: ReadonlySet<ChaveRota> = new Set<ChaveRota>([
  'POST /sugestoes',
  'GET /sugestoes',
  'POST /sugestoes/{sugestao_id}/aceitar',
  'POST /sugestoes/{sugestao_id}/recusar',
]);

/** A rota sempre leva o cookie da sessão, também quando a pessoa está vendo a demonstração. */
export function sempreComCookie(chave: ChaveRota): boolean {
  return (
    ROTAS_DA_CONTA.has(chave) ||
    ROTAS_DA_EMPRESA.has(chave) ||
    ROTAS_DA_ORGANIZACAO.has(chave) ||
    ROTAS_DAS_SUGESTOES.has(chave)
  );
}

/**
 * Rotas com o cookie em que o 401 quer dizer "e-mail, senha ou código incorretos", e não "a sessão acabou". Quem
 * chamou mostra a frase da API; a sessão da tela não muda. Excluir a empresa pede a senha de novo (ADR 0017,
 * etapa 7).
 */
export const ROTAS_DE_ENTRADA: ReadonlySet<ChaveRota> = new Set<ChaveRota>([
  'POST /contas/ativar',
  'POST /sessoes',
  'POST /sessoes/codigo',
  'POST /conta/excluir',
  'POST /conta/dados',
  'POST /empresas/{cnpj}/excluir',
]);

export function chaveDaRota(metodo: string, caminho: string): ChaveRota {
  return `${metodo.toUpperCase() as Metodo} ${caminho as `/${string}`}`;
}
