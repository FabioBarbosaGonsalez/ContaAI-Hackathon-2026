// @vitest-environment node
// O aviso entre abas (sessao/abas.ts), com o BroadcastChannel do Node (o mesmo da especificação HTML), e as ações
// da SessaoConta que avisam.

/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { criarCliente } from '../api/cliente.ts';
import empresaCadastrada from '../teste/fixtures/empresa-cadastrada.json';
import { VERSAO_TERMOS } from '../telas/legal.ts';
import { CONTA_DE_TESTE } from '../teste/sessaoDeTeste.ts';
import { CANAL_DA_CONTA, SINAL_DA_CONTA, canalDoNavegador, ligarAvisoEntreAbas } from './abas.ts';
import { SessaoConta } from './conta.ts';
import { SessaoModo } from './modo.ts';

const abertos: BroadcastChannel[] = [];

function canal(): BroadcastChannel {
  const novo = new BroadcastChannel(CANAL_DA_CONTA);
  abertos.push(novo);
  return novo;
}

/** O evento de mensagem é entregue numa tarefa à parte: espera até ele chegar (ou não). */
const proximaTarefa = () => new Promise((resolver) => setTimeout(resolver, 20));

afterEach(() => {
  for (const c of abertos.splice(0)) {
    c.close();
  }
});

describe('ligarAvisoEntreAbas', () => {
  it('o aviso de uma aba chega à outra, e não volta para quem mandou', async () => {
    const naPrimeira = vi.fn();
    const naSegunda = vi.fn();
    const avisar = ligarAvisoEntreAbas(canal(), naPrimeira);
    ligarAvisoEntreAbas(canal(), naSegunda);
    avisar();
    await proximaTarefa();
    expect(naSegunda).toHaveBeenCalledTimes(1);
    expect(naPrimeira).not.toHaveBeenCalled();
  });

  it('a mensagem é só o sinal fixo, sem dado da conta', async () => {
    const recebidas: unknown[] = [];
    const ouvinte = canal();
    ouvinte.addEventListener('message', (e: MessageEvent) => recebidas.push(e.data));
    ligarAvisoEntreAbas(canal(), () => undefined)();
    await proximaTarefa();
    expect(recebidas).toEqual([SINAL_DA_CONTA]);
  });

  it('outra mensagem no mesmo canal é ignorada', async () => {
    const aoReceber = vi.fn();
    ligarAvisoEntreAbas(canal(), aoReceber);
    const outro = canal();
    outro.postMessage('outra coisa');
    outro.postMessage({ conta: CONTA_DE_TESTE });
    await proximaTarefa();
    expect(aoReceber).not.toHaveBeenCalled();
  });

  it('sem canal (navegador sem BroadcastChannel), avisar não faz nada', () => {
    expect(() => {
      ligarAvisoEntreAbas(null, () => undefined)();
    }).not.toThrow();
  });

  it('o canal do navegador existe aqui e usa o nome fixo', () => {
    const c = canalDoNavegador() as BroadcastChannel | null;
    expect(c?.name).toBe(CANAL_DA_CONTA);
    c?.close();
  });
});

// ---------------------------------------------------------------------------

function json(corpo: unknown, status = 200): Response {
  const tipo = status >= 400 ? 'application/problem+json' : 'application/json';
  return new Response(JSON.stringify(corpo), { status, headers: { 'Content-Type': tipo } });
}

const CNPJ = empresaCadastrada.empresa.cnpj;

/** Uma sessão conectada, com a API falsa respondendo a cada rota. */
async function conectada(avisar: () => void, rotas: Record<string, () => Response> = {}) {
  const cliente = criarCliente({
    baseUrl: 'http://api.teste',
    fetch: ((pedido: Request) => {
      const url = new URL(pedido.url);
      const rota = `${pedido.method} ${url.pathname}`;
      const especial = rotas[rota];
      if (especial) {
        return Promise.resolve(especial());
      }
      if (rota === 'GET /saude') {
        return Promise.resolve(json({ status: 'ok', modo: 'real', motores: [] }));
      }
      return Promise.resolve(json(CONTA_DE_TESTE));
    }) as typeof globalThis.fetch,
  });
  const modo = new SessaoModo();
  const sessao = new SessaoConta(avisar);
  await modo.carregar(cliente);
  await sessao.carregar(cliente, modo);
  return { cliente, modo, sessao };
}

describe('as ações da SessaoConta avisam as outras abas', () => {
  it('ler a conta (GET /conta) não avisa: quem recebe o aviso só lê, e nada volta em eco', async () => {
    const avisar = vi.fn();
    const { cliente, modo, sessao } = await conectada(avisar);
    await sessao.carregar(cliente, modo);
    expect(sessao.obter().tipo).toBe('conectada');
    expect(avisar).not.toHaveBeenCalled();
  });

  it('aceitar os termos avisa, depois da resposta da API', async () => {
    const avisar = vi.fn();
    const aceita = { ...CONTA_DE_TESTE, termosAtuais: true };
    const { cliente, sessao } = await conectada(avisar, { 'POST /conta/termos': () => json(aceita) });
    await sessao.aceitarTermos(cliente, VERSAO_TERMOS);
    expect(avisar).toHaveBeenCalledTimes(1);
  });

  it('a recusa da API não avisa (nada mudou)', async () => {
    const avisar = vi.fn();
    const recusa = { type: 'about:blank', title: 'Unprocessable Entity', status: 422, detail: 'Versão recusada.' };
    const { cliente, sessao } = await conectada(avisar, { 'POST /conta/termos': () => json(recusa, 422) });
    await expect(sessao.aceitarTermos(cliente, VERSAO_TERMOS)).rejects.toThrow('Versão recusada.');
    expect(avisar).not.toHaveBeenCalled();
  });

  it('cadastrar e excluir a empresa avisam', async () => {
    const avisar = vi.fn();
    const { cliente, sessao } = await conectada(avisar, {
      'POST /empresas': () => json(empresaCadastrada, 201),
      [`POST /empresas/${CNPJ}/excluir`]: () => new Response(null, { status: 204 }),
    });
    await sessao.cadastrarEmpresa(cliente, {
      cnpj: CNPJ,
      razaoSocial: empresaCadastrada.empresa.razaoSocial,
      regimeAtual: 'simples_tradicional',
      uf: empresaCadastrada.empresa.uf,
      municipio: empresaCadastrada.empresa.municipio,
      cAtivSN: empresaCadastrada.atividade.cAtivSN,
    });
    expect(avisar).toHaveBeenCalledTimes(1);
    await sessao.excluirEmpresa(cliente, CNPJ, 'senha-de-teste', CNPJ);
    expect(avisar).toHaveBeenCalledTimes(2);
  });

  it('sair avisa', async () => {
    const avisar = vi.fn();
    const { cliente, sessao } = await conectada(avisar, { 'DELETE /sessoes/atual': () => new Response(null, { status: 204 }) });
    await sessao.sair(cliente);
    expect(sessao.obter().tipo).toBe('anonima');
    expect(avisar).toHaveBeenCalledTimes(1);
  });
});

describe('a ligação na página (instancias.ts)', () => {
  it('quem recebe o aviso só lê a conta de novo, e só no modo real', () => {
    const fonte = readFileSync(join(import.meta.dirname, 'instancias.ts'), 'utf8');
    expect(fonte).toMatch(/ligarAvisoEntreAbas\(canalDoNavegador\(\), \(\) => \{\s+if \(sessaoModo\.espacoDisponivel\(\)\) \{\s+void sessaoConta\.carregar\(api, sessaoModo\);/u);
    expect(fonte).toContain('new SessaoConta(avisarOutrasAbas)');
  });
});
