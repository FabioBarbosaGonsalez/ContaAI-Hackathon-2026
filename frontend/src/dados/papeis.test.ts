// @vitest-environment node
// A lista de quem grava na tela é a do backend (app/api/dependencias.py, PAPEIS_QUE_EDITAM), e a frase para um
// papel fora dela é a mesma da recusa da API (RECUSA_EDICAO). Os arquivos do backend são lidos como texto, como em
// telas/legal.test.ts.

/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MOTIVO_DO_PAPEL, PAPEIS_QUE_ADMINISTRAM, PAPEIS_QUE_EDITAM } from './empresa.ts';
import { PAPEIS_QUE_SUGEREM } from './sugestoes.ts';

const API = join(import.meta.dirname, '..', '..', '..', 'backend', 'app', 'api');
const DEPENDENCIAS = join(API, 'dependencias.py');
const SUGESTOES = join(API, 'rotas', 'sugestoes.py');

function constante(nome: string, arquivo = DEPENDENCIAS): string {
  const fonte = readFileSync(arquivo, 'utf8');
  const achado = new RegExp(`^${nome} = (.+)$`, 'm').exec(fonte);
  if (achado?.[1] === undefined) {
    throw new Error(`${nome} não encontrado em ${arquivo}`);
  }
  return achado[1].trim();
}

/** Os papéis de um `frozenset({"dono", "membro"})` do backend, em ordem. */
function papeis(nome: string, arquivo = DEPENDENCIAS): string[] {
  const lista = /^frozenset\(\{(.+)\}\)$/u.exec(constante(nome, arquivo))?.[1] ?? '';
  return lista
    .split(',')
    .map((p) => p.trim().replace(/^"|"$/gu, ''))
    .sort();
}

describe('quem grava na tela', () => {
  it('são os papéis que editam no backend', () => {
    expect([...PAPEIS_QUE_EDITAM].sort()).toEqual(papeis('PAPEIS_QUE_EDITAM'));
  });

  it('quem administra a organização são os papéis que administram no backend (3c-a)', () => {
    expect([...PAPEIS_QUE_ADMINISTRAM].sort()).toEqual(papeis('PAPEIS_QUE_ADMINISTRAM'));
    expect(PAPEIS_QUE_ADMINISTRAM.has('contador')).toBe(false);
  });

  it('quem sugere são os papéis que sugerem no backend, e ninguém sugere e edita ao mesmo tempo (3c-a)', () => {
    expect([...PAPEIS_QUE_SUGEREM].sort()).toEqual(papeis('PAPEIS_QUE_SUGEREM', SUGESTOES));
    for (const papel of PAPEIS_QUE_SUGEREM) {
      expect(PAPEIS_QUE_EDITAM.has(papel)).toBe(false);
    }
  });

  it('o contador não está na lista', () => {
    expect(PAPEIS_QUE_EDITAM.has('contador')).toBe(false);
  });

  it('a frase de um papel fora da lista é a da recusa da API', () => {
    expect(constante('RECUSA_EDICAO')).toBe(`"${MOTIVO_DO_PAPEL}"`);
  });
});
