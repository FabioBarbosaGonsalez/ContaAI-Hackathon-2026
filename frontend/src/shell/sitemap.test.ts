/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ROTAS_PUBLICAS } from './rotas.ts';

// O sitemap.xml (issue #87) é texto fixo em public/; este teste o mantém em dia com as páginas públicas da tela.
const FRONTEND = join(import.meta.dirname, '..', '..');
const texto = readFileSync(join(FRONTEND, 'public', 'sitemap.xml'), 'utf8');
const documento = new DOMParser().parseFromString(texto, 'application/xml');
const enderecos = [...documento.getElementsByTagName('loc')].map((loc) => loc.textContent.trim());

describe('sitemap.xml', () => {
  it('é XML válido no formato do sitemaps.org', () => {
    expect(documento.getElementsByTagName('parsererror')).toHaveLength(0);
    expect(documento.documentElement.localName).toBe('urlset');
    expect(documento.documentElement.namespaceURI).toBe('http://www.sitemaps.org/schemas/sitemap/0.9');
  });

  it('lista as páginas públicas, e só elas, no endereço publicado do README', () => {
    const readme = readFileSync(join(FRONTEND, '..', 'README.md'), 'utf8');
    const publicado = /^\*\*Demonstração pública:\*\* (https:\/\/\S+)$/m.exec(readme)?.[1];
    expect(publicado).toBeDefined();
    expect(enderecos).toEqual(ROTAS_PUBLICAS.map((rota) => `${String(publicado)}${rota.caminho}`));
  });
});
