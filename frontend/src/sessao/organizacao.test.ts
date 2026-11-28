// @vitest-environment node
// As ações da organização na sessão (3c-a, ADR 0019): trocar de organização (o seletor), aceitar o convite, sair e
// passar a posse. As respostas são as gravadas da API real (src/teste/fixtures/c3a-*).

import { describe, expect, it, vi } from 'vitest';
import { criarCliente } from '../api/cliente.ts';
import { ErroApi } from '../api/problema.ts';
import contaContadora from '../teste/fixtures/c3a-conta-contadora.json';
import contaContadoraAntes from '../teste/fixtures/c3a-conta-contadora-antes.json';
import contaContadoraPropria from '../teste/fixtures/c3a-conta-contadora-propria.json';
import erroConvite404 from '../teste/fixtures/c3a-erro-convite-404.json';
import erroSair409 from '../teste/fixtures/c3a-erro-sair-409.json';
import { SessaoConta, type Conta } from './conta.ts';
import { SessaoEspaco } from './espaco.ts';
import { middlewareDaSessao } from './middleware.ts';
import { SessaoModo } from './modo.ts';
import { SessaoToken } from './token.ts';

const CODIGO = 'C0nv1te-de-teste_' + 'a'.repeat(26);

function json(corpo: unknown, status = 200): Response {
  const tipo = status >= 400 ? 'application/problem+json' : 'application/json';
  return new Response(JSON.stringify(corpo), { status, headers: { 'Content-Type': tipo } });
}

interface Pedido {
  rota: string;
  corpo: unknown;
  credenciais: RequestCredentials;
  url: string;
}

type Responder = (rota: string) => Response;

/** A sessão conectada com `conta`, o cliente com o middleware da tela e o aviso entre abas espionado. */
async function conectada(conta: Conta, responder: Responder) {
  const pedidos: Pedido[] = [];
  const avisar = vi.fn();
  const sessao = new SessaoConta(avisar);
  const cliente = criarCliente({
    baseUrl: 'http://api.teste',
    fetch: (async (pedido: Request) => {
      const texto = pedido.method === 'GET' ? '' : await pedido.clone().text();
      const rota = `${pedido.method} ${new URL(pedido.url).pathname}`;
      pedidos.push({
        rota,
        corpo: texto === '' ? null : (JSON.parse(texto) as unknown),
        credenciais: pedido.credentials,
        url: pedido.url,
      });
      if (rota === 'GET /saude') {
        return json({ status: 'ok', modo: 'real', motores: [] });
      }
      if (rota === 'GET /conta') {
        return json(conta);
      }
      return responder(rota);
    }) as typeof globalThis.fetch,
  });
  cliente.use(middlewareDaSessao(new SessaoEspaco({ armazenamento: null }), new SessaoToken(), sessao));
  const modo = new SessaoModo();
  await modo.carregar(cliente);
  await sessao.carregar(cliente, modo);
  avisar.mockClear();
  pedidos.length = 0;
  return { sessao, cliente, pedidos, avisar };
}

function contaDe(estado: ReturnType<SessaoConta['obter']>): Conta {
  if (estado.tipo !== 'conectada') {
    throw new Error(`esperava a conta conectada, veio ${estado.tipo}`);
  }
  return estado.conta;
}

describe('trocar de organização (o seletor)', () => {
  it('pede POST /conta/organizacao com o id, mostra a conta da resposta e avisa as outras abas', async () => {
    const { sessao, cliente, pedidos, avisar } = await conectada(contaContadora as Conta, () =>
      json(contaContadoraPropria),
    );
    const destino = contaContadoraPropria.organizacao.id;
    await sessao.trocarOrganizacao(cliente, destino);
    expect(pedidos).toEqual([
      expect.objectContaining({ rota: 'POST /conta/organizacao', corpo: { organizacao: destino } }),
    ]);
    expect(contaDe(sessao.obter()).organizacao).toEqual(contaContadoraPropria.organizacao);
    expect(avisar).toHaveBeenCalledTimes(1);
  });

  it('sempre leva o cookie, também com a pessoa vendo a demonstração', async () => {
    const { sessao, cliente, pedidos } = await conectada(contaContadora as Conta, () => json(contaContadoraPropria));
    sessao.verDemonstracao();
    await sessao.trocarOrganizacao(cliente, contaContadoraPropria.organizacao.id);
    expect(pedidos[0]?.credenciais).not.toBe('omit');
    // A resposta é a conta na organização nova: a tela volta aos dados dela.
    expect(sessao.naConta()).toBe(true);
  });

  it('404 (a pessoa já não faz parte): a conta é lida de novo, e o erro sobe', async () => {
    const { sessao, cliente, pedidos, avisar } = await conectada(contaContadora as Conta, () =>
      json({ type: 'about:blank', title: 'Not Found', status: 404, detail: 'Organização de que a pessoa não faz parte.' }, 404),
    );
    await expect(sessao.trocarOrganizacao(cliente, 'f'.repeat(32))).rejects.toBeInstanceOf(ErroApi);
    expect(pedidos.map((p) => p.rota)).toEqual(['POST /conta/organizacao', 'GET /conta']);
    expect(sessao.obter().tipo).toBe('conectada');
    expect(avisar).not.toHaveBeenCalled();
  });

  it('401 (a sessão acabou): o middleware encerra a sessão da tela', async () => {
    const { sessao, cliente } = await conectada(contaContadora as Conta, () =>
      json({ type: 'about:blank', title: 'Unauthorized', status: 401, detail: 'Entre com a sua conta.' }, 401),
    );
    await expect(sessao.trocarOrganizacao(cliente, contaContadoraPropria.organizacao.id)).rejects.toBeInstanceOf(ErroApi);
    expect(sessao.obter().tipo).toBe('encerrada');
  });
});

describe('aceitar o convite', () => {
  it('o código vai no corpo, nunca no endereço; a conta passa à organização do convite', async () => {
    const { sessao, cliente, pedidos, avisar } = await conectada(contaContadoraAntes as Conta, () =>
      json(contaContadora),
    );
    const conta = await sessao.aceitarConvite(cliente, CODIGO);
    expect(pedidos).toHaveLength(1);
    expect(pedidos[0]?.rota).toBe('POST /convites/aceitar');
    expect(pedidos[0]?.corpo).toEqual({ codigo: CODIGO });
    expect(pedidos[0]?.url).not.toContain(CODIGO);
    expect(conta.organizacao.papel).toBe('contador');
    expect(contaDe(sessao.obter()).organizacao.nome).toBe('Mercearia Exemplo');
    expect(avisar).toHaveBeenCalledTimes(1);
  });

  it('404: a frase da API sobe, e a conta não muda', async () => {
    const { sessao, cliente, avisar } = await conectada(contaContadoraAntes as Conta, () => json(erroConvite404, 404));
    const erro = await sessao.aceitarConvite(cliente, CODIGO).catch((e: unknown) => e);
    expect(erro).toBeInstanceOf(ErroApi);
    expect((erro as ErroApi).message).toBe(erroConvite404.detail);
    expect(contaDe(sessao.obter()).organizacao.papel).toBe('dono');
    expect(avisar).not.toHaveBeenCalled();
  });
});

describe('sair da organização', () => {
  it('a sessão passa à organização da resposta', async () => {
    const { sessao, cliente, pedidos, avisar } = await conectada(contaContadora as Conta, () =>
      json(contaContadoraPropria),
    );
    await sessao.sairDaOrganizacao(cliente);
    expect(pedidos.map((p) => p.rota)).toEqual(['POST /organizacao/sair']);
    expect(contaDe(sessao.obter()).organizacao.id).toBe(contaContadoraPropria.organizacao.id);
    expect(avisar).toHaveBeenCalledTimes(1);
  });

  it('409 (a única organização): a frase da API sobe, e nada muda', async () => {
    const { sessao, cliente, avisar } = await conectada(contaContadoraAntes as Conta, () => json(erroSair409, 409));
    await expect(sessao.sairDaOrganizacao(cliente)).rejects.toThrow(erroSair409.detail);
    expect(sessao.obter().tipo).toBe('conectada');
    expect(avisar).not.toHaveBeenCalled();
  });
});

describe('passar a posse', () => {
  it('204: a conta é lida de novo (o papel muda) e as outras abas são avisadas', async () => {
    const { sessao, cliente, pedidos, avisar } = await conectada(contaContadoraAntes as Conta, () => new Response(null, { status: 204 }));
    await sessao.transferirPosse(cliente, 'e'.repeat(32));
    expect(pedidos.map((p) => p.rota)).toEqual(['POST /organizacao/posse', 'GET /conta']);
    expect(pedidos[0]?.corpo).toEqual({ integrante: 'e'.repeat(32) });
    expect(avisar).toHaveBeenCalledTimes(1);
  });
});
