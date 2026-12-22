/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ROTAS,
  ROTAS_PUBLICAS,
  ROTA_DA_CONTA,
  ROTA_DA_EMPRESA,
  ROTA_DA_ORGANIZACAO,
  ROTA_DO_CADASTRO,
  ROTA_DO_CONVITE,
  ROTA_DO_DESCADASTRO,
  ROTA_DOS_CLIENTES,
} from './rotas.ts';

// O robots.txt (issue #86) é texto fixo em public/; este teste o mantém em dia com as rotas da tela e com o proxy.
const FRONTEND = join(import.meta.dirname, '..', '..');
const robots = readFileSync(join(FRONTEND, 'public', 'robots.txt'), 'utf8');
const linhas = robots.split('\n').map((linha) => linha.trim());
const bloqueios = linhas.filter((linha) => linha.startsWith('Disallow:')).map((linha) => linha.slice(9).trim());

// O robots.txt bloqueia por prefixo: "Disallow: /empresa" vale também para /empresa/nova.
const bloqueado = (caminho: string) => bloqueios.some((prefixo) => prefixo !== '' && caminho.startsWith(prefixo));

describe('robots.txt', () => {
  it('vale para todos os robôs', () => {
    expect(linhas).toContain('User-agent: *');
  });

  it('bloqueia a API', () => {
    expect(bloqueado('/api/catalogo')).toBe(true);
  });

  // Revisão da L2: as telas do app ficam fora do índice pelo noindex do proxy, que o buscador só vê se puder
  // rastreá-las.
  it('não bloqueia as telas do app, e o proxy as marca com noindex', () => {
    const doApp = [
      ...ROTAS.map((rota) => rota.caminho),
      ROTA_DA_CONTA.caminho,
      ROTA_DO_CADASTRO.caminho,
      ROTA_DA_EMPRESA.caminho,
      ROTA_DOS_CLIENTES.caminho,
      ROTA_DA_ORGANIZACAO.caminho,
      ROTA_DO_CONVITE.caminho,
      ROTA_DO_DESCADASTRO.caminho,
    ];
    expect(doApp.filter((caminho) => bloqueado(caminho))).toEqual([]);
    const caddyfile = readFileSync(join(FRONTEND, '..', 'deploy', 'Caddyfile'), 'utf8');
    expect(caddyfile).toContain('@app-fora-do-indice not path /');
    expect(caddyfile).toContain('header @app-fora-do-indice X-Robots-Tag "noindex"');
  });

  it('libera todas as páginas públicas', () => {
    expect(ROTAS_PUBLICAS.filter((rota) => bloqueado(rota.caminho))).toEqual([]);
  });

  it('aponta o sitemap no endereço publicado do README', () => {
    const readme = readFileSync(join(FRONTEND, '..', 'README.md'), 'utf8');
    const publicado = /^\*\*Demonstração pública:\*\* (https:\/\/\S+)$/m.exec(readme)?.[1];
    expect(publicado).toBeDefined();
    expect(linhas).toContain(`Sitemap: ${String(publicado)}/sitemap.xml`);
  });
});
