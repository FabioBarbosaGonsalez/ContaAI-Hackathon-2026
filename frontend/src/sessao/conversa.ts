// A conversa do chat (3c-b, etapa 3; ADR 0019).
//
// - O backend não guarda a conversa: a cada pergunta, a tela manda as mensagens de antes (ADR 0006). Elas ficam só na
//   memória desta aba: nada vai ao localStorage, ao sessionStorage, a cookie ou ao endereço. Recarregar a página a
//   apaga.
// - A conversa é de uma empresa vista de uma origem (a conta numa organização, o espaço ou a demonstração
//   compartilhada; `useOrigemDosDados`). Trocou a chave (o seletor, entrar, sair, a sessão que venceu, o aviso de outra
//   aba que mudou a conta, criar ou perder o espaço), a conversa de antes é apagada, a pergunta em andamento é
//   cancelada, e a resposta dela, se chegar, é descartada: a empresa nova nunca vê a conversa da anterior.
// - Sem conta, a caixa do aviso do chat com IA vale só nesta conversa (`aceiteIa` do pedido, LGPD art. 33, VIII):
//   trocar de chave ou começar outra conversa a desmarca. Com a conta, vale o aceite gravado (POST /conta/ia).
// - A lista segue o contrato (ChatRequisicao): até 50 mensagens de até 4.000 caracteres, a última do usuário. A
//   pergunta só entra na lista com a resposta: se o pedido falha, ela volta a quem chamou (para o campo), e a lista
//   continua alternando pergunta e resposta.

import { chamar, type ClienteApi } from '../api/cliente.ts';
import type { components } from '../api/esquema.gen.ts';
import { ErroApi } from '../api/problema.ts';

export type ChatResposta = components['schemas']['ChatResposta'];
export type ContextoChat = components['schemas']['ContextoChat'];
type MensagemChat = components['schemas']['MensagemChat'];
type VersaoAvisoIa = components['schemas']['AceitarIaRequisicao']['aceiteIa'];

/** ChatRequisicao.mensagens, maxItems. */
export const MAX_MENSAGENS = 50;
/** MensagemChat.texto, maxLength (em caracteres, como o Python conta: por ponto de código). */
export const MAX_CARACTERES = 4000;

export type EntradaDaConversa =
  | { papel: 'usuario'; texto: string }
  | { papel: 'assistente'; texto: string; resposta: ChatResposta };

export interface EstadoConversa {
  /** De quem é a conversa (origem e CNPJ), ou null antes de saber. */
  chave: string | null;
  entradas: readonly EntradaDaConversa[];
  /** A pergunta enviada que espera a resposta. */
  pendente: string | null;
  /** Sem conta: a caixa do aviso do chat com IA marcada nesta conversa. */
  aceiteIa: VersaoAvisoIa | null;
}

export type ResultadoDaPergunta =
  | { tipo: 'respondida'; resposta: ChatResposta }
  /** A conversa mudou de chave, outra pergunta está em andamento ou o texto não cabe: nada saiu. */
  | { tipo: 'recusada'; motivo: 'chave' | 'ocupada' | 'vazia' | 'longa' }
  /** O pedido saiu e falhou; `pergunta` volta ao campo. */
  | { tipo: 'falhou'; erro: ErroApi; pergunta: string }
  /** A chave mudou enquanto a pergunta esperava: a resposta foi descartada. */
  | { tipo: 'descartada' };

export interface Pergunta {
  chave: string;
  texto: string;
  contexto: ContextoChat | null;
  /** O aceite a mandar no pedido: o desta conversa, sem conta; null com a conta (vale o gravado). */
  aceiteIa: VersaoAvisoIa | null;
}

/** O tamanho de um texto como o backend o conta (len() do Python: pontos de código, não unidades UTF-16). */
export function caracteres(texto: string): number {
  return Array.from(texto).length;
}

/** Corta no limite do contrato sem partir um caractere (um emoji vale um, como no Python). */
function cortar(texto: string): string {
  return caracteres(texto) <= MAX_CARACTERES ? texto : Array.from(texto).slice(0, MAX_CARACTERES).join('');
}

/**
 * As mensagens do pedido: as entradas de antes e a pergunta nova, as últimas 50, começando por uma do usuário.
 * A resposta do assistente pode passar de 4.000 caracteres (o teto da IA é em tokens): no pedido, ela vai cortada.
 */
export function mensagensDoPedido(entradas: readonly EntradaDaConversa[], pergunta: string): MensagemChat[] {
  const todas: MensagemChat[] = [
    ...entradas.map((e) => ({ papel: e.papel, texto: cortar(e.texto) })),
    { papel: 'usuario', texto: pergunta },
  ];
  const janela = todas.slice(-MAX_MENSAGENS);
  while (janela[0]?.papel === 'assistente') {
    janela.shift();
  }
  return janela;
}

const VAZIA: EstadoConversa = { chave: null, entradas: [], pendente: null, aceiteIa: null };

type Ouvinte = () => void;

export class SessaoConversa {
  private estado: EstadoConversa = VAZIA;
  private readonly ouvintes = new Set<Ouvinte>();
  private controle: AbortController | null = null;

  readonly assinar = (ouvinte: Ouvinte): (() => void) => {
    this.ouvintes.add(ouvinte);
    return () => this.ouvintes.delete(ouvinte);
  };

  readonly obter = (): EstadoConversa => this.estado;

  /** A conversa desta chave, ou uma vazia se a guardada é de outra (a tela nunca mostra a de outra empresa). */
  daChave(chave: string | null): EstadoConversa {
    return this.estado.chave === chave ? this.estado : { ...VAZIA, chave };
  }

  /** A tela está nesta chave: se a conversa guardada é de outra, ela é apagada. */
  acompanhar(chave: string | null): void {
    if (this.estado.chave !== chave) {
      this.zerar(chave);
    }
  }

  /** Começa outra conversa na mesma chave (o botão "Nova conversa"). */
  esquecer(): void {
    this.zerar(this.estado.chave);
  }

  /** Sem conta: marca ou desmarca a caixa do aviso nesta conversa. */
  marcarAceite(chave: string, aceite: VersaoAvisoIa | null): void {
    if (this.estado.chave === chave) {
      this.mudar({ ...this.estado, aceiteIa: aceite });
    }
  }

  async perguntar(api: ClienteApi, pergunta: Pergunta): Promise<ResultadoDaPergunta> {
    const texto = pergunta.texto.trim();
    if (this.estado.chave !== pergunta.chave) {
      return { tipo: 'recusada', motivo: 'chave' };
    }
    if (this.estado.pendente !== null) {
      return { tipo: 'recusada', motivo: 'ocupada' };
    }
    if (texto === '') {
      return { tipo: 'recusada', motivo: 'vazia' };
    }
    if (caracteres(texto) > MAX_CARACTERES) {
      return { tipo: 'recusada', motivo: 'longa' };
    }
    const anteriores = this.estado.entradas;
    const controle = new AbortController();
    this.controle = controle;
    this.mudar({ ...this.estado, pendente: texto });
    const corpo: components['schemas']['ChatRequisicao'] = { mensagens: mensagensDoPedido(anteriores, texto) };
    if (pergunta.contexto !== null) {
      corpo.contexto = pergunta.contexto;
    }
    if (pergunta.aceiteIa !== null) {
      corpo.aceiteIa = pergunta.aceiteIa;
    }
    try {
      const { dados } = await chamar(api.POST('/chat', { body: corpo, signal: controle.signal }));
      if (controle.signal.aborted || this.estado.chave !== pergunta.chave) {
        return { tipo: 'descartada' };
      }
      this.controle = null;
      this.mudar({
        ...this.estado,
        pendente: null,
        entradas: [
          ...this.estado.entradas,
          { papel: 'usuario', texto },
          { papel: 'assistente', texto: dados.resposta, resposta: dados },
        ],
      });
      return { tipo: 'respondida', resposta: dados };
    } catch (erro) {
      if (controle.signal.aborted || this.estado.chave !== pergunta.chave) {
        return { tipo: 'descartada' };
      }
      this.controle = null;
      this.mudar({ ...this.estado, pendente: null });
      const erroApi = erro instanceof ErroApi ? erro : new ErroApi({ tipo: 'rede', causa: erro });
      return { tipo: 'falhou', erro: erroApi, pergunta: texto };
    }
  }

  private zerar(chave: string | null): void {
    this.controle?.abort();
    this.controle = null;
    this.mudar({ ...VAZIA, chave });
  }

  private mudar(novo: EstadoConversa): void {
    this.estado = novo;
    for (const ouvinte of this.ouvintes) {
      ouvinte();
    }
  }
}
