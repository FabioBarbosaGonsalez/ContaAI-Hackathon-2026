import { describe, expect, it } from 'vitest';
import contrato from '../../../docs/contrato/openapi.json';
import { CABECALHO_ESPACO } from './cliente.ts';
import {
  ROTAS_COM_ESPACO,
  ROTAS_DA_CONTA,
  ROTAS_DA_EMPRESA,
  ROTAS_DA_ORGANIZACAO,
  ROTAS_DAS_SUGESTOES,
  ROTAS_DE_ENTRADA,
  chaveDaRota,
  sempreComCookie,
} from './rotas.ts';

interface Parametro {
  in: string;
  name: string;
}

interface Operacao {
  parameters?: Parametro[];
  tags?: string[];
  responses?: Record<string, unknown>;
}

function operacoes(): [string, Operacao][] {
  return Object.entries(contrato.paths).flatMap(([caminho, metodos]) =>
    Object.entries(metodos as Record<string, Operacao>).map(([metodo, op]): [string, Operacao] => [
      chaveDaRota(metodo, caminho),
      op,
    ]),
  );
}

/** As rotas do contrato que declaram o header pedido. */
function rotasComHeader(nome: string): string[] {
  const rotas: string[] = [];
  for (const [caminho, metodos] of Object.entries(contrato.paths)) {
    for (const [metodo, operacao] of Object.entries(metodos as Record<string, { parameters?: Parametro[] }>)) {
      if ((operacao.parameters ?? []).some((p) => p.in === 'header' && p.name === nome)) {
        rotas.push(chaveDaRota(metodo, caminho));
      }
    }
  }
  return rotas.sort();
}

/**
 * As rotas que aceitam o token da demonstração, tiradas do contrato (para quem integra a API). Não é mais uma lista
 * da tela: ela não manda o token (#182).
 */
const ROTAS_COM_TOKEN: ReadonlySet<string> = new Set(rotasComHeader('X-ContaAI-Token'));

describe('rotas com headers da sessão', () => {
  it('a lista do espaço é a do contrato', () => {
    expect([...ROTAS_COM_ESPACO].sort()).toEqual(rotasComHeader(CABECALHO_ESPACO));
  });
});

describe('rotas da conta', () => {
  it('são as da tag contas do contrato', () => {
    const doContrato = operacoes()
      .filter(([, op]) => (op.tags ?? []).includes('contas'))
      .map(([chave]) => chave)
      .sort();
    expect([...ROTAS_DA_CONTA].sort()).toEqual(doContrato);
  });

  it('as da empresa da conta são as do caminho /empresas no contrato, e nenhuma aceita o espaço', () => {
    const doContrato = operacoes()
      .map(([chave]) => chave)
      .filter((chave) => /^[A-Z]+ \/empresas(\/|$)/u.test(chave))
      .sort();
    expect([...ROTAS_DA_EMPRESA].sort()).toEqual(doContrato);
    for (const chave of ROTAS_DA_EMPRESA) {
      expect(ROTAS_COM_ESPACO.has(chave)).toBe(false);
      expect(ROTAS_COM_TOKEN.has(chave)).toBe(false);
    }
  });

  it('as de entrada sempre levam o cookie e declaram 401', () => {
    const declaram401 = new Map(operacoes().map(([chave, op]) => [chave, '401' in (op.responses ?? {})]));
    for (const chave of ROTAS_DE_ENTRADA) {
      expect(ROTAS_DA_CONTA.has(chave) || ROTAS_DA_EMPRESA.has(chave)).toBe(true);
      expect(declaram401.get(chave)).toBe(true);
    }
  });
});

describe('rotas da organização e das sugestões (3c-B)', () => {
  const daTag = (tag: string) =>
    operacoes()
      .filter(([, op]) => (op.tags ?? []).includes(tag))
      .map(([chave]) => chave)
      .sort();

  it('as da organização são as da tag organizacao do contrato', () => {
    expect([...ROTAS_DA_ORGANIZACAO].sort()).toEqual(daTag('organizacao'));
  });

  it('as das sugestões são as da tag sugestoes do contrato', () => {
    expect([...ROTAS_DAS_SUGESTOES].sort()).toEqual(daTag('sugestoes'));
  });

  it('nenhuma aceita o espaço nem o token, e todas declaram 401 e sempre levam o cookie', () => {
    const declaram401 = new Map(operacoes().map(([chave, op]) => [chave, '401' in (op.responses ?? {})]));
    for (const chave of [...ROTAS_DA_ORGANIZACAO, ...ROTAS_DAS_SUGESTOES]) {
      expect(ROTAS_COM_ESPACO.has(chave)).toBe(false);
      expect(ROTAS_COM_TOKEN.has(chave)).toBe(false);
      expect(declaram401.get(chave)).toBe(true);
      expect(sempreComCookie(chave)).toBe(true);
      // O 401 delas é a sessão que acabou, nunca "senha errada".
      expect(ROTAS_DE_ENTRADA.has(chave)).toBe(false);
    }
  });

  it('as rotas de dados da demonstração não levam o cookie sozinhas', () => {
    expect(sempreComCookie('GET /catalogo')).toBe(false);
    expect(sempreComCookie('GET /contador/painel')).toBe(false);
  });

  it('o descadastro pelo link do e-mail não pede o cookie nem o espaço (L6)', () => {
    expect(daTag('email')).toEqual(['POST /email/descadastrar']);
    expect(sempreComCookie('POST /email/descadastrar')).toBe(false);
    expect(ROTAS_COM_ESPACO.has('POST /email/descadastrar')).toBe(false);
  });

  it('o código do convite nunca vai no caminho', () => {
    for (const chave of ROTAS_DA_ORGANIZACAO) {
      expect(chave).not.toMatch(/codigo/u);
    }
  });
});
