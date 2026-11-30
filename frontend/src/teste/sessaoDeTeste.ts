// Uma sessão completa para testes de componente, com respostas da API escolhidas pelo teste.

import { criarCliente } from '../api/cliente.ts';
import { SessaoConta, type Conta } from '../sessao/conta.ts';
import { SessaoConversa } from '../sessao/conversa.ts';
import { GuardaDoConvite } from '../sessao/convite.ts';
import type { Sessao } from '../sessao/contexto.tsx';
import { SessaoEspaco } from '../sessao/espaco.ts';
import { middlewareDaSessao } from '../sessao/middleware.ts';
import { AvisoDeMudanca } from '../sessao/mudancas.ts';
import { SessaoModo } from '../sessao/modo.ts';
import { SessaoOrientacao } from '../sessao/orientacao.ts';
import { SessaoToken } from '../sessao/token.ts';
import { VERSAO_TERMOS } from '../telas/legal.ts';

export type Responder = (pedido: Request) => Response | Promise<Response>;

export function json(corpo: unknown, status = 200, headers: Record<string, string> = {}): Response {
  const tipo = status >= 400 ? 'application/problem+json' : 'application/json';
  return new Response(JSON.stringify(corpo), { status, headers: { 'Content-Type': tipo, ...headers } });
}

export const SAUDE_MOCK = {
  status: 'ok',
  modo: 'mock',
  chatComIa: false,
  motores: [
    { motor: 'regime_regular', ok: true, versaoFixada: '1.7.2', versaoEmExecucao: '1.7.2', banco: 'V0073', coerente: true, detalhe: null },
    { motor: 'simples_nacional', ok: true, versaoFixada: '1.0.2', versaoEmExecucao: '1.0.2', banco: 'V0073', coerente: true, detalhe: null },
  ],
};

/** O modo real com o roteiro no chat (o padrão do backend, `llm_provedor`): nada sai do ContaAI. */
export const SAUDE_REAL = { ...SAUDE_MOCK, modo: 'real' };

/** O modo real com a IA no chat: a tela pede o aceite do aviso (3c-b, decisão F). */
export const SAUDE_REAL_COM_IA = { ...SAUDE_REAL, chatComIa: true };

/** Uma conta fictícia, como o GET /conta a devolve (o domínio .test é reservado e não existe, RFC 2606). */
export const CONTA_DE_TESTE: Conta = {
  email: 'pessoa@exemplo.test',
  criadaEm: '2026-11-26T12:00:00Z',
  organizacao: { id: 'b'.repeat(32), nome: 'Organização de teste', papel: 'dono' },
  termos: { versao: VERSAO_TERMOS, aceitosEm: '2026-11-26T12:00:00Z' },
  termosAtuais: true,
  aceiteIa: null,
  avisoIa: 'Aviso do chat com IA (texto de teste).',
  empresas: [],
  organizacoes: [{ id: 'b'.repeat(32), nome: 'Organização de teste', papel: 'dono', empresas: [] }],
  codigosRecuperacaoRestantes: 10,
  eventos: [],
  sessaoExpiraEm: '2026-11-26T20:00:00Z',
};

export function sessaoDeTeste(responder: Responder): Sessao & { pedidos: Request[] } {
  const pedidos: Request[] = [];
  const espaco = new SessaoEspaco({ armazenamento: null });
  const token = new SessaoToken();
  const conta = new SessaoConta();
  const api = criarCliente({
    baseUrl: 'http://api.teste',
    fetch: ((pedido: Request) => {
      pedidos.push(pedido);
      return Promise.resolve(responder(pedido));
    }) as typeof globalThis.fetch,
  });
  api.use(middlewareDaSessao(espaco, token, conta));
  return {
    api,
    espaco,
    token,
    modo: new SessaoModo(),
    conta,
    convite: new GuardaDoConvite(),
    conversa: new SessaoConversa(),
    mudancas: new AvisoDeMudanca(),
    orientacao: new SessaoOrientacao(),
    pedidos,
  };
}

/**
 * Acha o nome do item na célula da linha do Catálogo. O nome também aparece no total, em "Fora das contas" (UX-P7),
 * quando o item não foi calculado: sem o seletor, a busca pelo texto acha dois.
 */
export const NO_CATALOGO = { selector: '.tabela__nome' } as const;
