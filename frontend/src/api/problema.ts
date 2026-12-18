// Erros da API no formato da RFC 9457 (ADR 0009).
//
// Todo erro do cliente vira um ErroApi. O corpo da resposta de erro só é aproveitado se tiver o formato de
// um problema. Um corpo fora do formato (texto, HTML de um proxy, JSON qualquer) nunca é repassado à tela.
// Em seu lugar entra uma mensagem fixa. Mesmo o `detail` válido é texto de terceiro: a tela o exibe como
// texto, nunca como HTML (docs/seguranca.md, regras da interface, item 1).

import type { components } from './esquema.gen.ts';

export type Problema = components['schemas']['Problema'];

/**
 * - `resposta`: a API respondeu com erro (4xx ou 5xx);
 * - `rede`: a requisição não chegou (API fora do ar, CORS, redirecionamento recusado);
 * - `tempo`: passou do tempo limite;
 * - `cancelado`: quem chamou cancelou;
 * - `entrada`: o cliente recusou a requisição antes de enviar;
 * - `formato`: a API respondeu 2xx com um corpo que não é JSON.
 */
export type TipoErroApi = 'resposta' | 'rede' | 'tempo' | 'cancelado' | 'entrada' | 'formato';

const FRASE_4XX = 'O ContaAI não aceitou o pedido. Confira os dados e tente de novo.';

/**
 * Frases em português para quando o problema não traz `detail` (o `title` de about:blank vem em inglês). São lidas
 * por quem vende, não por quem programa: sem "API", "requisição" ou "corpo", e dizem o que fazer (#183, K-4 e T-1).
 */
const FRASES: Readonly<Record<number, string>> = {
  400: FRASE_4XX,
  // Desde o #182 a tela não tem token: o 401 é a sessão da conta que falta ou venceu (#183, C20).
  401: 'Entre com a sua conta para continuar.',
  403: 'Esta ação não é permitida.',
  404: 'Não encontramos o que você pediu. Pode ter sido apagado.',
  409: 'Esta ação não combina com o que está gravado agora. Recarregue a página e tente de novo.',
  411: 'O envio chegou incompleto. Tente de novo.',
  413: 'O conteúdo enviado é grande demais.',
  // Só a importação de nota responde 415 (backend/app/api/rotas/notas.py).
  415: 'Envie um arquivo .xml.',
  422: 'Algum dado não foi aceito. Confira os campos e tente de novo.',
  429: 'Muitos pedidos seguidos. Espere um pouco e tente de novo.',
  // O 501 só sai no modo mock (a demonstração só para leitura).
  501: 'Esta função não está disponível nesta demonstração.',
  // Todo 502 da API traz `detail` (a falha da calculadora oficial): sem ele, quem respondeu foi o proxy, com a API
  // fora do ar.
  502: 'O ContaAI está fora do ar no momento. Tente de novo em instantes.',
  503: 'O ContaAI está indisponível no momento. Tente de novo em instantes.',
};

const FRASE_5XX = 'O ContaAI teve um problema. Tente de novo em instantes.';

const MENSAGENS: Readonly<Record<Exclude<TipoErroApi, 'resposta'>, string>> = {
  rede: 'Sem conexão com o ContaAI. Confira a sua internet e tente de novo.',
  tempo: 'O ContaAI demorou demais para responder. Tente de novo em instantes.',
  cancelado: 'O pedido foi cancelado.',
  entrada: 'Não foi possível enviar o pedido. Confira os dados e tente de novo.',
  formato: 'O ContaAI respondeu de forma inesperada. Tente de novo em instantes.',
};

function fraseDoStatus(status: number): string {
  return FRASES[status] ?? (status >= 500 ? FRASE_5XX : FRASE_4XX);
}

function ehObjeto(valor: unknown): valor is Record<string, unknown> {
  return typeof valor === 'object' && valor !== null && !Array.isArray(valor);
}

/**
 * Lê o corpo de um erro como problema da RFC 9457. Se o corpo não tiver o formato, devolve um problema
 * montado só com o status HTTP. O `status` do resultado é sempre o da resposta, e não o do corpo.
 */
export function lerProblema(corpo: unknown, status: number): Problema {
  if (
    ehObjeto(corpo) &&
    typeof corpo.title === 'string' &&
    typeof corpo.status === 'number' &&
    (corpo.type === undefined || typeof corpo.type === 'string') &&
    (corpo.detail === undefined || corpo.detail === null || typeof corpo.detail === 'string')
  ) {
    return {
      type: corpo.type ?? 'about:blank',
      title: corpo.title,
      status,
      // Um detail vazio vira null, para a tela usar a frase do status.
      detail: typeof corpo.detail === 'string' && corpo.detail.trim() !== '' ? corpo.detail : null,
    };
  }
  return { type: 'about:blank', title: fraseDoStatus(status), status, detail: null };
}

/** Tempo máximo aceito do Retry-After (o backend usa até alguns minutos). */
const ESPERA_MAXIMA_S = 3600;

/** IMF-fixdate (RFC 9110, seção 5.6.7), o formato de data que o HTTP manda gerar. */
const DATA_HTTP = /^(Mon|Tue|Wed|Thu|Fri|Sat|Sun), \d{2} (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{4} \d{2}:\d{2}:\d{2} GMT$/;

/**
 * Lê o header Retry-After em segundos (RFC 9110, seção 10.2.3): um número de segundos ou uma data HTTP.
 * Devolve null se o header faltar ou for inválido, e limita o valor a uma hora.
 */
export function lerRetryAfter(valor: string | null, agora: number = Date.now()): number | null {
  if (valor === null) {
    return null;
  }
  const texto = valor.trim();
  let segundos: number;
  if (/^\d+$/.test(texto)) {
    segundos = Number(texto);
  } else {
    // Só a data no formato IMF-fixdate (ex.: "Wed, 25 Nov 2026 12:00:00 GMT"). O Date.parse sozinho aceita
    // textos como "-5" ou "1.5" como datas.
    if (!DATA_HTTP.test(texto)) {
      return null;
    }
    const quando = Date.parse(texto);
    if (Number.isNaN(quando)) {
      return null;
    }
    segundos = Math.ceil((quando - agora) / 1000);
  }
  return Math.min(Math.max(segundos, 0), ESPERA_MAXIMA_S);
}

/** A mensagem para a pessoa: o `detail` do problema, a frase do status ou a frase fixa do tipo. */
function mensagemDoErro(tipo: TipoErroApi, problema: Problema | undefined): string {
  if (tipo !== 'resposta') {
    return MENSAGENS[tipo];
  }
  if (problema === undefined) {
    return MENSAGENS.formato;
  }
  return problema.detail ?? fraseDoStatus(problema.status);
}

interface DadosErroApi {
  tipo: TipoErroApi;
  problema?: Problema;
  corpo?: unknown;
  retryAfterS?: number | null;
  causa?: unknown;
}

export class ErroApi extends Error {
  readonly tipo: TipoErroApi;
  /** Só em `resposta`: o problema já conferido. */
  readonly problema: Problema | null;
  /**
   * Só em `resposta`: o corpo JSON inteiro, para a tela ler campos extras de um tipo de problema (como
   * `campos` e `erros`) com a própria checagem. Nunca é exibido como HTML.
   */
  readonly corpo: unknown;
  /** Segundos do Retry-After (429 e 503), se vieram. */
  readonly retryAfterS: number | null;
  /** Quando o erro chegou (ms desde 1970): o Retry-After conta daqui. */
  readonly recebidoEm: number = Date.now();

  constructor({ tipo, problema, corpo, retryAfterS, causa }: DadosErroApi) {
    super(mensagemDoErro(tipo, problema), { cause: causa });
    this.name = 'ErroApi';
    this.tipo = tipo;
    this.problema = problema ?? null;
    this.corpo = corpo;
    this.retryAfterS = retryAfterS ?? null;
  }

  /** Código HTTP, se a API chegou a responder. */
  get status(): number | null {
    return this.problema?.status ?? null;
  }
}

/**
 * A frase de um erro para a tela: a da API (o `detail`, ou a frase fixa do status) quando o erro veio dela, ou a
 * `padrao` de quem chama (#183, D-3). A espera do Retry-After fica com quem mostra o erro: o formulário a conta no
 * botão (falhaDe, useEspera), a barra a escreve na frase (StatusSessao).
 */
export function fraseDoErro(erro: unknown, padrao: string): string {
  return erro instanceof ErroApi ? erro.message : padrao;
}

const RECARREGUE_E_CONFIRA = 'recarregue a página e confira antes de repetir.';

/** O pedido saiu, e a resposta não chegou (ou chegou ilegível): não dá para saber se a API gravou. */
const GRAVACAO_INCERTA: Readonly<Partial<Record<TipoErroApi, string>>> = {
  rede: 'Sem conexão com o ContaAI.',
  tempo: 'O ContaAI demorou demais para responder.',
  formato: 'O ContaAI respondeu de forma inesperada.',
};

/**
 * Como `fraseDoErro`, para os pedidos que gravam: sem a resposta, "tente de novo" levaria a gravar duas vezes
 * (#202). Quem só lê, calcula ou entra na conta continua com `fraseDoErro`. `comoConferir` é
 * para a tela que não pode mandar recarregar (no chat, a conversa se perderia).
 */
export function fraseDaGravacao(erro: unknown, padrao: string, comoConferir = RECARREGUE_E_CONFIRA): string {
  const incerta = erro instanceof ErroApi ? GRAVACAO_INCERTA[erro.tipo] : undefined;
  return incerta === undefined
    ? fraseDoErro(erro, padrao)
    : `${incerta} O pedido pode já ter sido concluído: ${comoConferir}`;
}
