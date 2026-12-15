/// <reference types="node" />
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// O security.txt (#181, RFC 9116) é texto fixo em public/.well-known/; este teste confere os campos que a RFC exige,
// que ele aponta para o relato privado e o SECURITY.md deste repositório e que o "Expires" ainda não venceu (um
// security.txt vencido deve ser ignorado por quem o lê, então o teste falha para lembrar de renovar).
const FRONTEND = join(import.meta.dirname, '..', '..');
const RAIZ = join(FRONTEND, '..');
const texto = readFileSync(join(FRONTEND, 'public', '.well-known', 'security.txt'), 'utf8');
const REPOSITORIO = 'https://github.com/FabioBarbosaGonsalez/ContaAI-Hackathon-2026';

function campos(nome: string): string[] {
  return texto
    .split('\n')
    .filter((linha) => linha.startsWith(`${nome}: `))
    .map((linha) => linha.slice(nome.length + 2).trim());
}

describe('security.txt', () => {
  it('tem o contato pelo relato privado do GitHub, como diz o SECURITY.md', () => {
    expect(campos('Contact')).toEqual([`${REPOSITORIO}/security/advisories/new`]);
    expect(readFileSync(join(RAIZ, 'SECURITY.md'), 'utf8')).toContain('Report a vulnerability');
  });

  it('tem um só Expires, no futuro e a menos de um ano e meio', () => {
    const expira = campos('Expires');
    expect(expira).toHaveLength(1);
    const data = Date.parse(String(expira[0]));
    expect(Number.isNaN(data)).toBe(false);
    expect(data).toBeGreaterThan(Date.now());
    expect(data - Date.now()).toBeLessThan(548 * 24 * 60 * 60 * 1000);
  });

  it('aponta a política para o SECURITY.md, que existe, e o canônico para o próprio endereço', () => {
    expect(campos('Policy')).toEqual([`${REPOSITORIO}/blob/main/SECURITY.md`]);
    expect(existsSync(join(RAIZ, 'SECURITY.md'))).toBe(true);
    expect(campos('Canonical')).toEqual(['https://contaai-demo.westus2.cloudapp.azure.com/.well-known/security.txt']);
  });

  it('só usa campos da RFC 9116, todos em https', () => {
    const conhecidos = /^(Acknowledgments|Canonical|Contact|Encryption|Expires|Hiring|Policy|Preferred-Languages|CSAF): /;
    const linhas = texto.split('\n').filter((linha) => linha.trim() !== '' && !linha.startsWith('#'));
    expect(linhas.filter((linha) => !conhecidos.test(linha))).toEqual([]);
    const enderecos = linhas.filter((linha) => !linha.startsWith('Expires') && !linha.startsWith('Preferred-Languages'));
    expect(enderecos.filter((linha) => !linha.includes(': https://'))).toEqual([]);
  });
});
