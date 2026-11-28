/// <reference types="node" />
// O contexto do chat e a conversa da empresa da tela (3c-b, etapa 3).

import { act, renderHook, waitFor } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { ProvedorSessao } from '../sessao/contexto.tsx';
import type { Conta } from '../sessao/conta.ts';
import type { ChatResposta } from '../sessao/conversa.ts';
import catalogoJson from '../teste/fixtures/catalogo.json';
import contaDonaJson from '../teste/fixtures/c3a-conta-dona.json';
import { SAUDE_REAL, json, sessaoDeTeste } from '../teste/sessaoDeTeste.ts';
import { MAX_ITENS_DO_CONTEXTO, contextoDoCatalogo, useChaveDaConversa, useConversa } from './chat.ts';
import { pedidoDoCatalogo, type Catalogo } from './pedidos.ts';

const catalogo = catalogoJson as unknown as Catalogo;
const contaDona = contaDonaJson as unknown as Conta;
const OUTRA_ORGANIZACAO = 'f'.repeat(32);
const contaNaOutra: Conta = {
  ...contaDona,
  organizacao: { ...contaDona.organizacao, id: OUTRA_ORGANIZACAO, nome: 'Outra organização' },
};

const CONTRATO = JSON.parse(
  readFileSync(join(import.meta.dirname, '..', '..', '..', 'docs', 'contrato', 'openapi.json'), 'utf8'),
) as { components: { schemas: Record<string, { properties: Record<string, { maxItems?: number }> }> } };

function resposta(texto: string): ChatResposta {
  return {
    resposta: texto,
    acoesPropostas: [],
    ferramentasChamadas: [],
    provedor: 'roteiro',
    verificacao: 'aprovada',
    simulado: false,
    avisoSimulacao: null,
    premissas: [],
    aviso: 'Aviso legal de teste.',
    avisoIa: null,
    perguntasRestantes: null,
  };
}

describe('o contexto do chat', () => {
  it('é o pedido do cálculo no regime atual, mais o CNPJ, só com os campos do ContextoChat', () => {
    const contexto = contextoDoCatalogo(catalogo, '36817420000113');
    const calculo = pedidoDoCatalogo(catalogo, catalogo.empresa.regimeAtual);
    expect(contexto).toEqual({ ...calculo, cnpj: '36817420000113' });
    const permitidos = Object.keys(CONTRATO.components.schemas.ContextoChat?.properties ?? {});
    expect(permitidos.length).toBeGreaterThan(0);
    for (const campo of Object.keys(contexto ?? {})) {
      expect(permitidos).toContain(campo);
    }
    expect(contexto?.regime).toBe('simples_tradicional');
    expect(contexto?.itens).toHaveLength(catalogo.itens.length);
  });

  it('não cabe acima do teto de itens do contrato', () => {
    expect(CONTRATO.components.schemas.ContextoChat?.properties.itens?.maxItems).toBe(MAX_ITENS_DO_CONTEXTO);
    const [item] = catalogo.itens;
    if (item === undefined) {
      throw new Error('a fixture do catálogo não tem item');
    }
    const cheio = { ...catalogo, itens: Array.from({ length: MAX_ITENS_DO_CONTEXTO }, (_, i) => ({ ...item, id: `i${String(i)}` })) };
    expect(contextoDoCatalogo(cheio, '36817420000113')?.itens).toHaveLength(MAX_ITENS_DO_CONTEXTO);
    expect(contextoDoCatalogo({ ...cheio, itens: [...cheio.itens, item] }, '36817420000113')).toBeNull();
  });

  it('sem alíquotas nem premissas no cenário, não manda os campos', () => {
    const operacao = { ...catalogo.cenario.operacao };
    delete operacao.aliquotasNominais;
    delete operacao.premissasDas;
    const contexto = contextoDoCatalogo({ ...catalogo, cenario: { ...catalogo.cenario, operacao } }, '36817420000113');
    expect(contexto).not.toHaveProperty('aliquotasNominais');
    expect(contexto).not.toHaveProperty('premissasDas');
  });
});

/** A sessão no modo real, com a dona conectada; o seletor responde com a conta na outra organização. */
async function montar() {
  const sessao = sessaoDeTeste((pedido) => {
    const rota = `${pedido.method} ${new URL(pedido.url).pathname}`;
    if (rota === 'GET /saude') {
      return json(SAUDE_REAL);
    }
    if (rota === 'GET /conta') {
      return json(contaDona);
    }
    if (rota === 'POST /conta/organizacao') {
      return json(contaNaOutra);
    }
    if (rota === 'DELETE /sessoes/atual') {
      return new Response(null, { status: 204 });
    }
    if (rota === 'POST /chat') {
      return json(resposta('ok'));
    }
    return json({ type: 'about:blank', title: 'Não esperado', status: 500 }, 500);
  });
  await sessao.modo.carregar(sessao.api);
  await sessao.conta.carregar(sessao.api, sessao.modo);
  const wrapper = ({ children }: { children: ReactNode }) => <ProvedorSessao sessao={sessao}>{children}</ProvedorSessao>;
  const gancho = renderHook(() => ({ conversa: useConversa(), chave: useChaveDaConversa() }), { wrapper });
  return { sessao, gancho };
}

async function perguntar(sessao: Awaited<ReturnType<typeof montar>>['sessao'], chave: string | null) {
  if (chave === null) {
    throw new Error('sem chave');
  }
  await act(async () => {
    await sessao.conversa.perguntar(sessao.api, { chave, texto: 'Oi', contexto: null, aceiteIa: null });
  });
}

describe('a conversa da empresa da tela', () => {
  it('a chave é a origem da conta e o CNPJ da empresa', async () => {
    const { gancho } = await montar();
    expect(gancho.result.current.chave).toBe(`conta:${contaDona.organizacao.id}:${contaDona.empresas[0] ?? ''}`);
  });

  it('trocar de organização no seletor apaga a conversa', async () => {
    const { sessao, gancho } = await montar();
    await perguntar(sessao, gancho.result.current.chave);
    expect(gancho.result.current.conversa.entradas).toHaveLength(2);
    await act(async () => {
      await sessao.conta.trocarOrganizacao(sessao.api, OUTRA_ORGANIZACAO);
    });
    expect(gancho.result.current.chave).toBe(`conta:${OUTRA_ORGANIZACAO}:${contaDona.empresas[0] ?? ''}`);
    expect(gancho.result.current.conversa.entradas).toHaveLength(0);
    await waitFor(() => {
      expect(sessao.conversa.obter().chave).toBe(gancho.result.current.chave);
    });
    expect(sessao.conversa.obter().entradas).toHaveLength(0);
  });

  it('ver a demonstração, sair da conta e a sessão vencida apagam a conversa', async () => {
    for (const mudar of ['demo', 'sair', 'encerrada'] as const) {
      const { sessao, gancho } = await montar();
      await perguntar(sessao, gancho.result.current.chave);
      expect(sessao.conversa.obter().entradas).toHaveLength(2);
      await act(async () => {
        if (mudar === 'demo') {
          sessao.conta.verDemonstracao();
        } else if (mudar === 'sair') {
          await sessao.conta.sair(sessao.api);
        } else {
          sessao.conta.marcarEncerrada();
        }
      });
      expect(gancho.result.current.conversa.entradas).toHaveLength(0);
      await waitFor(() => {
        expect(sessao.conversa.obter().entradas).toHaveLength(0);
      });
      expect(gancho.result.current.chave).not.toContain(contaDona.organizacao.id);
    }
  });

  it('o mesmo GET /conta de novo (o aviso de outra aba sem mudança) mantém a conversa', async () => {
    const { sessao, gancho } = await montar();
    await perguntar(sessao, gancho.result.current.chave);
    await act(async () => {
      await sessao.conta.carregar(sessao.api, sessao.modo);
    });
    expect(gancho.result.current.conversa.entradas).toHaveLength(2);
  });
});
