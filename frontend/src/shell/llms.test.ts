/// <reference types="node" />
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ROTAS_PUBLICAS } from './rotas.ts';

// O llms.txt (issue #88, formato de https://llmstxt.org) é texto fixo em public/; este teste confere que os links
// apontam para páginas públicas da tela e para arquivos que existem no repositório.
const FRONTEND = join(import.meta.dirname, '..', '..');
const RAIZ = join(FRONTEND, '..');
const texto = readFileSync(join(FRONTEND, 'public', 'llms.txt'), 'utf8');
const links = [...texto.matchAll(/\]\((https:\/\/[^)\s]+)\)/g)].map((achado) => String(achado[1]));
const REPOSITORIO = 'https://github.com/FabioBarbosaGonsalez/ContaAI-Hackathon-2026';

describe('llms.txt', () => {
  it('abre com o nome e o resumo em citação, como pede o formato', () => {
    const linhas = texto.split('\n').filter((linha) => linha.trim() !== '');
    expect(linhas[0]).toBe('# ContaAI');
    expect(linhas[1]?.startsWith('> ')).toBe(true);
  });

  it('traz o aviso de que é estimativa, não parecer fiscal', () => {
    expect(texto).toContain('Não é parecer fiscal e não substitui o contador.');
  });

  it('lista as páginas públicas, e só elas, no endereço publicado do README', () => {
    const readme = readFileSync(join(RAIZ, 'README.md'), 'utf8');
    const publicado = /^\*\*Demonstração pública:\*\* (https:\/\/\S+)$/m.exec(readme)?.[1];
    expect(publicado).toBeDefined();
    const doSite = links.filter((link) => link.startsWith(`${String(publicado)}/`));
    expect(doSite.map((link) => link.slice(String(publicado).length)).sort()).toEqual(
      ROTAS_PUBLICAS.map((rota) => rota.caminho).sort(),
    );
  });

  it('aponta só para arquivos que existem no repositório', () => {
    const arquivos = links
      .filter((link) => link.startsWith(`${REPOSITORIO}/blob/main/`))
      .map((link) => link.slice(`${REPOSITORIO}/blob/main/`.length));
    expect(arquivos.length).toBeGreaterThan(0);
    expect(arquivos.filter((arquivo) => !existsSync(join(RAIZ, arquivo)))).toEqual([]);
  });

  it('não tem link fora do site, do repositório e das calculadoras oficiais da Receita', () => {
    const permitido = /^https:\/\/(contaai-demo\.westus2\.cloudapp\.azure\.com\/|github\.com\/ReceitaFederal\/)/;
    expect(links.filter((link) => !permitido.test(link) && !link.startsWith(REPOSITORIO))).toEqual([]);
  });
});
