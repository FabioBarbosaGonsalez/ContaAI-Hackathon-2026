// O que mudou com o teste da demonstração de 2026-11-30 (B2 a B9 e as melhorias 1 a 15): as funções puras das telas.
// O comportamento nas telas está nos testes de cada uma (telas.test.tsx, telas3b.test.tsx e App.test.tsx).

import { describe, expect, it } from 'vitest';
import { commitDoBuild } from '../api/config.ts';
import { gruposDaLateral } from '../shell/rotas.ts';
import { fraseDoSeletivo, PREMISSA_DE_PRECO_DO_CATALOGO } from './Catalogo.tsx';
import { EXEMPLOS_DA_CONTA, EXEMPLOS_DA_DEMONSTRACAO, exemplosDaPagina } from './Chat.tsx';
import { fraseDoExemplo } from './Contador.tsx';
import { fraseDoEfeito } from './precoAplicado.tsx';
import { PREMISSA_DE_PRECO_DO_REGIME } from './Regime.tsx';

describe('B2: cada tela diz a premissa de preço que usa', () => {
  it('o Catálogo mantém o preço e soma o imposto do híbrido; o Regime mantém o total ao cliente', () => {
    expect(PREMISSA_DE_PRECO_DO_CATALOGO).toContain('o preço de venda fica o mesmo');
    expect(PREMISSA_DE_PRECO_DO_CATALOGO).toContain('vão por fora');
    expect(PREMISSA_DE_PRECO_DO_REGIME).toContain('o cliente paga o mesmo total');
    expect(PREMISSA_DE_PRECO_DO_REGIME).toContain('No Catálogo a conta é outra');
  });
});

describe('B4: o Imposto Seletivo do item sujeito a ele', () => {
  it('na revenda (CST 200), o valor da calculadora e o porquê do zero', () => {
    const item = { impostoSeletivo: { cst: '200', cClassTrib: '200007', litrosPorUnidade: '0.35' } };
    expect(fraseDoSeletivo(item, { tributos: { cbs: '4.40', ibs: '0.05', impostoSeletivo: '0.00' } })).toBe(
      'Imposto Seletivo: R$ 0,00. Na revenda não há nova incidência do imposto.',
    );
  });

  it('fora da revenda, só o valor', () => {
    const item = { impostoSeletivo: { cst: '000', cClassTrib: '000001', litrosPorUnidade: '0.35' } };
    expect(fraseDoSeletivo(item, { tributos: { cbs: '4.40', ibs: '0.05', impostoSeletivo: '12.34' } })).toBe(
      'Imposto Seletivo: R$ 12,34.',
    );
  });
});

describe('melhoria 4: o efeito do preço aplicado', () => {
  it('a margem de antes, a de agora e a situação contra o alvo', () => {
    expect(fraseDoEfeito('Cerveja de malte, lata 350 ml', '11.19', '15.16', '15')).toEqual({
      frase: 'Cerveja de malte, lata 350 ml: margem 11,19% → 15,16%, acima do alvo de 15,00%.',
      abaixo: false,
    });
    expect(fraseDoEfeito('Cerveja', '11.19', '15', '15').frase).toContain('no alvo de 15,00%');
    expect(fraseDoEfeito('Cerveja', '11.19', '12', '15')).toEqual({
      frase: 'Cerveja: margem 11,19% → 12,00%, ainda abaixo do alvo de 15,00%.',
      abaixo: true,
    });
  });
});

describe('melhoria 7: a empresa de exemplo do Contador diz o que teria', () => {
  it('com alertas, o que o contador veria; sem, que está em dia', () => {
    expect(fraseDoExemplo({ alertasAbertos: 2 })).toContain('veria os 2 alertas no Painel dela');
    expect(fraseDoExemplo({ alertasAbertos: 1 })).toContain('veria o alerta no Painel dela');
    expect(fraseDoExemplo({ alertasAbertos: 0 })).toContain('veria o Painel dela, em dia');
  });
});

describe('melhoria 12: os exemplos do chat pela página', () => {
  it('em Notas, "O que mudou este mês?" primeiro; no Catálogo, os de sempre; na conta, os da conta', () => {
    expect(exemplosDaPagina('/notas', false)[0]).toBe('O que mudou este mês?');
    expect(exemplosDaPagina('/regime/', false)[0]).toBe('Vale ir para o híbrido para vender ao Bom Preço?');
    expect(exemplosDaPagina('/catalogo', false)).toEqual(EXEMPLOS_DA_DEMONSTRACAO);
    expect(exemplosDaPagina('/clientes', false)).toEqual(EXEMPLOS_DA_DEMONSTRACAO);
    expect(exemplosDaPagina('/notas', true)).toEqual(EXEMPLOS_DA_CONTA);
  });
});

describe('melhoria 15: o Contador no menu', () => {
  const titulos = (comContador: boolean) =>
    gruposDaLateral({ empresaDaConta: true, conectada: true, comContador }).map((g) => g.titulo);

  it('aparece para quem é contador (e na demonstração) e some para o dono', () => {
    expect(titulos(true)).toContain('Para o contador');
    expect(titulos(false)).not.toContain('Para o contador');
    expect(gruposDaLateral({ empresaDaConta: false, conectada: false }).map((g) => g.titulo)).toContain(
      'Para o contador',
    );
  });
});

describe('seção 0: o commit do build no rodapé', () => {
  it('só um hash de git passa, cortado em 7', () => {
    expect(commitDoBuild('e815f58')).toBe('e815f58');
    expect(commitDoBuild('e815f58a1b2c3d4e5f60718293a4b5c6d7e8f901')).toBe('e815f58');
    expect(commitDoBuild('')).toBeNull();
    expect(commitDoBuild(undefined)).toBeNull();
    expect(commitDoBuild('<script>')).toBeNull();
  });
});
