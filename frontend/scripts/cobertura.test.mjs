// @vitest-environment node
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { comentario, gravarSelos, lerMedidas } from './cobertura.mjs';

const COVERAGE_PY = { totals: { covered_lines: 7279, num_statements: 7481, percent_covered: 97.299 } };
const VITEST = { total: { lines: { total: 1000, covered: 899, skipped: 0, pct: 89.9 } } };

let pasta;
beforeEach(() => {
  pasta = mkdtempSync(join(tmpdir(), 'cobertura-'));
});
afterEach(() => {
  rmSync(pasta, { recursive: true });
});

function gravar(arquivo, conteudo) {
  writeFileSync(join(pasta, arquivo), JSON.stringify(conteudo));
}
function gravarAsDuas() {
  gravar('coverage.json', COVERAGE_PY);
  gravar('coverage-summary.json', VITEST);
}

describe('comentario', () => {
  it('mostra as linhas e a porcentagem do backend e da tela, com o commit medido', () => {
    gravarAsDuas();
    const texto = comentario(lerMedidas(pasta), 'abcdef1234567890');
    expect(texto).toContain('| Backend (`backend/app`) | 7.279 de 7.481 | 97,2% |');
    expect(texto).toContain('| Tela (`frontend/src`) | 899 de 1.000 | 89,9% |');
    expect(texto).toContain('abcdef1');
  });

  it('começa com a marca que o CI usa para achar e atualizar o mesmo comentário', () => {
    expect(comentario(lerMedidas(pasta), 'abcdef1')).toMatch(/^<!-- cobertura-do-ci -->\n/);
  });

  it('arredonda para baixo: 89,99% nunca aparece como 90%', () => {
    gravar('coverage-summary.json', { total: { lines: { total: 10000, covered: 8999 } } });
    expect(comentario(lerMedidas(pasta), 'abcdef1')).toContain('| 89,9% |');
  });

  it('diz que não mediu quando o relatório falta', () => {
    gravar('coverage.json', COVERAGE_PY);
    const texto = comentario(lerMedidas(pasta), 'abcdef1');
    expect(texto).toContain('97,2%');
    expect(texto).toContain('| Tela (`frontend/src`) | não medida | — |');
  });
});

describe('lerMedidas', () => {
  it.each([
    ['texto no lugar do número', { total: { lines: { total: '10', covered: '<b>9</b>' } } }],
    ['nenhuma linha medida', { total: { lines: { total: 0, covered: 0 } } }],
    ['mais linhas cobertas do que linhas', { total: { lines: { total: 5, covered: 9 } } }],
    ['outro formato', { outro: 1 }],
  ])('recusa um relatório estragado: %s', (_, relatorio) => {
    gravar('coverage-summary.json', relatorio);
    expect(() => lerMedidas(pasta)).toThrow(/coverage-summary\.json/);
  });
});

describe('gravarSelos', () => {
  it('grava um selo por parte no formato do shields.io', () => {
    gravarAsDuas();
    gravarSelos(lerMedidas(pasta), join(pasta, 'selos'));
    expect(JSON.parse(readFileSync(join(pasta, 'selos', 'cobertura-backend.json'), 'utf8'))).toEqual({
      schemaVersion: 1,
      label: 'cobertura do backend',
      message: '97,2%',
      color: 'brightgreen',
    });
    expect(JSON.parse(readFileSync(join(pasta, 'selos', 'cobertura-tela.json'), 'utf8')).color).toBe('yellow');
  });

  it('falha sem as duas medidas, para não publicar um selo velho ou vazio', () => {
    gravar('coverage.json', COVERAGE_PY);
    expect(() => {
      gravarSelos(lerMedidas(pasta), join(pasta, 'selos'));
    }).toThrow(/Tela/);
  });
});
