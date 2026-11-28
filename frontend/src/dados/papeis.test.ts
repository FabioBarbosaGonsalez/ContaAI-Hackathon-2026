// @vitest-environment node
// A lista de quem grava na tela é a do backend (app/api/dependencias.py, PAPEIS_QUE_EDITAM), e a frase para um
// papel fora dela é a mesma da recusa da API (RECUSA_EDICAO). Os arquivos do backend são lidos como texto, como em
// telas/legal.test.ts.

/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MOTIVO_DO_PAPEL, PAPEIS_QUE_EDITAM } from './empresa.ts';

const DEPENDENCIAS = join(import.meta.dirname, '..', '..', '..', 'backend', 'app', 'api', 'dependencias.py');

function constante(nome: string): string {
  const fonte = readFileSync(DEPENDENCIAS, 'utf8');
  const achado = new RegExp(`^${nome} = (.+)$`, 'm').exec(fonte);
  if (achado?.[1] === undefined) {
    throw new Error(`${nome} não encontrado em backend/app/api/dependencias.py`);
  }
  return achado[1].trim();
}

describe('quem grava na tela', () => {
  it('são os papéis que editam no backend', () => {
    const lista = /^frozenset\(\{(.+)\}\)$/u.exec(constante('PAPEIS_QUE_EDITAM'))?.[1] ?? '';
    const doBackend = lista.split(',').map((p) => p.trim().replace(/^"|"$/gu, ''));
    expect([...PAPEIS_QUE_EDITAM].sort()).toEqual(doBackend.sort());
  });

  it('o contador não está na lista', () => {
    expect(PAPEIS_QUE_EDITAM.has('contador')).toBe(false);
  });

  it('a frase de um papel fora da lista é a da recusa da API', () => {
    expect(constante('RECUSA_EDICAO')).toBe(`"${MOTIVO_DO_PAPEL}"`);
  });
});
