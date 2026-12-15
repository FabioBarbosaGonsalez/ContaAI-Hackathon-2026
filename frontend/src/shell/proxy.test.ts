/// <reference types="node" />
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PAGINAS_COM_HTML_PROPRIO, arquivoDaPagina } from '../../paginas.ts';
import * as rotas from './rotas.ts';

// O proxy do deploy (deploy/Caddyfile, issue #169) só devolve o index.html nas rotas da tela, numa lista fixa; o resto
// dá 404. Uma rota nova em rotas.ts que não entre nessa lista abre a tela pelo link, mas dá 404 no refresh. Este teste
// confere que as duas listas são a mesma, com e sem a barra final, como a tela aceita (rotas.ts, normalizar).
const FRONTEND = join(import.meta.dirname, '..', '..');
const caddyfile = readFileSync(join(FRONTEND, '..', 'deploy', 'Caddyfile'), 'utf8');

function caminhosDaTela(): string[] {
  const caminhos = new Set<string>();
  for (const valor of Object.values(rotas)) {
    const itens: unknown[] = Array.isArray(valor) ? valor : [valor];
    for (const item of itens) {
      if (typeof item === 'object' && item !== null && 'caminho' in item && typeof item.caminho === 'string') {
        caminhos.add(item.caminho);
      }
    }
  }
  return [...caminhos];
}

function caminhosDoProxy(): string[] {
  const linha = /^\s*@rotas path (.+)$/m.exec(caddyfile)?.[1];
  expect(linha, 'o Caddyfile não tem a linha "@rotas path ..."').toBeDefined();
  return String(linha).trim().split(/\s+/);
}

describe('rotas da tela no proxy do deploy', () => {
  it('a lista @rotas do Caddyfile é a de rotas.ts, com e sem a barra final', () => {
    const esperado = caminhosDaTela().flatMap((caminho) => (caminho === '/' ? ['/'] : [caminho, `${caminho}/`]));
    expect(esperado.length).toBeGreaterThan(10);
    expect([...caminhosDoProxy()].sort()).toEqual([...esperado].sort());
  });

  it('cada página pública com HTML próprio (paginas.ts, issue #174) tem a sua rota, e o .html leva a ela', () => {
    const redirecionados = /^\s*@html-das-paginas path (.+)$/m.exec(caddyfile)?.[1]?.trim().split(/\s+/);
    expect(redirecionados).toEqual(PAGINAS_COM_HTML_PROPRIO.map((p) => `/${arquivoDaPagina(p.caminho)}`));
    for (const { caminho } of PAGINAS_COM_HTML_PROPRIO) {
      const nome = caminho.slice(1);
      const bloco = new RegExp(
        `@pagina-${nome} path ${caminho} ${caminho}/\\s+handle @pagina-${nome} \\{\\s+` +
          `rewrite \\* /${arquivoDaPagina(caminho).replace('.', '\\.')}\\s+file_server`,
      );
      expect(caddyfile, caminho).toMatch(bloco);
    }
  });

  it('o 404 do proxy aponta para uma página que existe em public/', () => {
    expect(caddyfile).toContain('rewrite * /404.html');
    expect(existsSync(join(FRONTEND, 'public', '404.html'))).toBe(true);
    expect(existsSync(join(FRONTEND, 'public', '404.css'))).toBe(true);
  });
});
