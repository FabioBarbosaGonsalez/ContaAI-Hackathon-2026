#!/usr/bin/env node
// Checagem de segurança do código e do build da tela (docs/seguranca.md, regras da interface).
// Roda no CI depois do `vite build`: `npm run seguranca`. Sai com código 1 se achar qualquer problema.
//
// O lint (eslint.config.js) já barra esses padrões no código; esta é a segunda barreira, por busca no texto,
// e a única que olha o build publicado (dist/).

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { extname, join, relative, resolve } from 'node:path';
import { loadEnv } from 'vite';
import { politicaDeSeguranca } from '../csp.ts';
import { ENDERECO_PUBLICO } from './endereco-publico.mjs';
import { PAGINAS_COM_HTML_PROPRIO, arquivoDaPagina } from '../paginas.ts';

const RAIZ = resolve(import.meta.dirname, '..');
const SRC = join(RAIZ, 'src');
const DIST = join(RAIZ, 'dist');
const problemas = [];

function arquivos(pasta) {
  return readdirSync(pasta).flatMap((nome) => {
    const caminho = join(pasta, nome);
    return statSync(caminho).isDirectory() ? arquivos(caminho) : [caminho];
  });
}

const rel = (caminho) => relative(RAIZ, caminho).replaceAll('\\', '/');

// 1. Código-fonte (fora dos testes): nenhum caminho de texto para HTML, script ou ambiente.
const PROIBIDOS = [
  [/dangerouslySetInnerHTML/, 'dangerouslySetInnerHTML (item 1)'],
  [/\.(innerHTML|outerHTML)\b/, 'innerHTML/outerHTML (item 1)'],
  [/insertAdjacentHTML/, 'insertAdjacentHTML (item 1)'],
  [/document\.write/, 'document.write (item 1)'],
  [/\beval\s*\(/, 'eval (item 1)'],
  [/new\s+Function\s*\(/, 'new Function (item 1)'],
  [/\bsrcDoc\b/, 'srcDoc (item 1)'],
  [/\bstyle=\{/, 'atributo style (item 2 e CSP)'],
];
const SO_EM_CONFIG = /import\.meta\.env/;

for (const arquivo of arquivos(SRC)) {
  if (!/\.(ts|tsx)$/.test(arquivo) || /\.test\.(ts|tsx)$/.test(arquivo) || arquivo.endsWith('.gen.ts')) {
    continue;
  }
  const linhas = readFileSync(arquivo, 'utf8').split('\n');
  linhas.forEach((linha, i) => {
    const texto = linha.trim();
    if (texto.startsWith('//') || texto.startsWith('*') || texto.startsWith('/*')) {
      return; // comentário
    }
    for (const [padrao, nome] of PROIBIDOS) {
      if (padrao.test(linha)) {
        problemas.push(`${rel(arquivo)}:${String(i + 1)}: ${nome}`);
      }
    }
    if (SO_EM_CONFIG.test(linha) && !arquivo.endsWith(join('src', 'api', 'config.ts'))) {
      problemas.push(`${rel(arquivo)}:${String(i + 1)}: import.meta.env fora de src/api/config.ts (item 4)`);
    }
  });
}

// 2. Build publicado.
let saida;
try {
  saida = arquivos(DIST);
} catch {
  console.error('dist/ não existe: rode `npx vite build` antes.');
  process.exit(1);
}
const api = loadEnv('production', RAIZ, 'VITE_').VITE_CONTAAI_API;

// As licenças das bibliotecas do navegador (vite.config.ts, build.license): sem o arquivo, o build sai sem os
// avisos de copyright que a MIT pede.
try {
  if (!readFileSync(join(DIST, 'licencas.md'), 'utf8').includes('## react ')) {
    problemas.push('dist/licencas.md: não lista as bibliotecas do build');
  }
} catch {
  problemas.push('dist/licencas.md: o build saiu sem as licenças das bibliotecas (vite.config.ts, build.license)');
}

const esperada = politicaDeSeguranca({ api, cabecalho: false }).replaceAll("'", '&#39;');
// O index.html e as páginas públicas que saem do build com o próprio HTML (issue #174, paginas.ts): todos com a CSP.
const PAGINAS_DO_BUILD = ['index.html', ...PAGINAS_COM_HTML_PROPRIO.map((pagina) => arquivoDaPagina(pagina.caminho))];
for (const arquivo of PAGINAS_DO_BUILD) {
  let html;
  try {
    html = readFileSync(join(DIST, arquivo), 'utf8');
  } catch {
    problemas.push(`dist/${arquivo}: a página não saiu no build (vite.config.ts, paginasPublicas)`);
    continue;
  }
  // HTML não diferencia maiúsculas (<SCRIPT> vale como <script>): toda busca de tag e atributo usa a flag i
  // (alerta js/bad-tag-filter do CodeQL).
  const metas = [
    ...html.matchAll(/<meta\s+http-equiv\s*=\s*["']?Content-Security-Policy["']?\s+content\s*=\s*"([^"]*)"/gi),
  ];
  if (metas.length !== 1) {
    problemas.push(`dist/${arquivo}: esperava 1 <meta> de CSP, achou ${String(metas.length)} (item 3)`);
  } else {
    if (metas[0][1] !== esperada) {
      problemas.push(`dist/${arquivo}: a CSP do <meta> difere de csp.ts (item 3)`);
    }
    const posicaoCsp = metas[0].index;
    const primeiroRecurso = html.search(/<script\b|<link\b[^>]*\brel\s*=\s*["']?stylesheet|<style\b/i);
    if (primeiroRecurso !== -1 && primeiroRecurso < posicaoCsp) {
      problemas.push(`dist/${arquivo}: há script ou estilo antes do <meta> da CSP, que só vale depois dele (item 3)`);
    }
  }
}

// A página 404 (#169) não tem a CSP no <meta>: vale a do cabeçalho do proxy (deploy/Caddyfile, cabecalhos.caddy). Por
// isso ela fica sem script nenhum e só referencia o próprio estilo e o ícone (revisão da L2): se um dia for servida
// sem os cabeçalhos, continua sem nada a executar.
try {
  const pagina404 = readFileSync(join(DIST, '404.html'), 'utf8');
  if (/<script\b/i.test(pagina404)) {
    problemas.push('dist/404.html: <script> na página 404, que não tem a CSP no <meta> (item 3)');
  }
  const referencias = [...pagina404.matchAll(/\b(?:href|src)\s*=\s*["']?([^"'\s>]+)/gi)].map((ref) => ref[1]);
  const fora = referencias.filter((ref) => !['/', '/404.css', '/favicon.svg'].includes(ref));
  if (fora.length > 0) {
    problemas.push(`dist/404.html: referência além de /, /404.css e /favicon.svg: ${fora.join(', ')} (item 6)`);
  }
} catch {
  problemas.push('dist/404.html: a página 404 não saiu no build (public/404.html)');
}

for (const arquivo of saida) {
  const nome = rel(arquivo);
  const ext = extname(arquivo);
  if (ext === '.map') {
    problemas.push(`${nome}: mapa de código no build`);
    continue;
  }
  if (!['.html', '.js', '.css'].includes(ext)) {
    continue;
  }
  const texto = readFileSync(arquivo, 'utf8');

  if (ext === '.html') {
    // Os dados estruturados (issue #89) são o único <script> sem src aceito: o tipo application/ld+json é um bloco de
    // dados, que o navegador não executa. O conteúdo precisa ser JSON válido, e nada além do JSON cabe na tag.
    const JSON_LD = /^<script\s+type\s*=\s*["']application\/ld\+json["']\s*>$/i;
    // O fechamento aceita qualquer coisa até o > (</script foo>, com tab ou quebra de linha), como o navegador, que
    // ignora esse resto (alerta js/bad-tag-filter do CodeQL).
    const blocos = [...texto.matchAll(/(<script\b[^>]*>)([\s\S]*?)<\/script\b[^>]*>/gi)];
    if (blocos.length !== [...texto.matchAll(/<script\b/gi)].length) {
      problemas.push(`${nome}: <script> sem </script> (item 3)`);
    }
    for (const bloco of blocos) {
      const [, tag, corpo] = bloco;
      if (JSON_LD.test(tag)) {
        try {
          JSON.parse(corpo);
        } catch {
          problemas.push(`${nome}: o bloco application/ld+json não é JSON válido`);
        }
      } else if (!/\ssrc\s*=\s*["']\/(?!\/)[^"']*["']/i.test(tag)) {
        problemas.push(`${nome}: <script> sem src próprio: ${tag} (item 3)`);
      }
    }
    if (/<style\b/i.test(texto)) problemas.push(`${nome}: <style> embutido (CSP style-src 'self')`);
    if (/\sstyle\s*=/i.test(texto)) problemas.push(`${nome}: atributo style (CSP style-src 'self')`);
    if (/\son[a-z]+\s*=/i.test(texto)) problemas.push(`${nome}: atributo de evento embutido (onclick etc.)`);
    // O único http-equiv aceito é o da CSP (#151): um <meta http-equiv="refresh"> levaria a outro endereço sem src nem
    // href, e a busca de recursos abaixo não o veria.
    for (const meta of texto.matchAll(/<meta\b[^>]*\shttp-equiv\s*=\s*["']?([^"'\s>]*)/gi)) {
      if (meta[1].toLowerCase() !== 'content-security-policy') {
        problemas.push(`${nome}: <meta http-equiv="${meta[1]}"> (só o da CSP é aceito) (item 6)`);
      }
    }
    // O <link rel="canonical"> pede endereço absoluto (issue #85): só ele, e só para o endereço publicado. Ele sai do
    // texto antes da busca de recursos de fora, que continua valendo para todo o resto.
    let semCanonico = texto;
    for (const tag of texto.matchAll(/<link\b[^>]*\brel\s*=\s*["']?canonical["']?[^>]*>/gi)) {
      const href = /\shref\s*=\s*["']([^"']*)["']/i.exec(tag[0]);
      if (href === null || !href[1].startsWith(`${ENDERECO_PUBLICO}/`)) {
        problemas.push(`${nome}: <link rel="canonical"> fora do endereço publicado: ${tag[0]} (item 6)`);
      }
      semCanonico = semCanonico.replace(tag[0], '');
    }
    for (const ref of semCanonico.matchAll(/\s(?:src|href)\s*=\s*["']([^"']*)["']/gi)) {
      if (!ref[1].startsWith('/') || ref[1].startsWith('//')) {
        problemas.push(`${nome}: recurso fora do próprio endereço: ${ref[1]} (item 6)`);
      }
    }
  }

  if (ext === '.css') {
    for (const url of texto.matchAll(/url\(([^)]*)\)/g)) {
      const alvo = url[1].replace(/^["']|["']$/g, '');
      if (!alvo.startsWith('/') || alvo.startsWith('//')) {
        problemas.push(`${nome}: url() fora do próprio endereço: ${alvo} (item 6)`);
      }
    }
  }

  if (ext === '.js') {
    if (/sourceMappingURL/.test(texto)) problemas.push(`${nome}: referência a mapa de código`);
    // Endereços absolutos no código: só os nomes de espaço XML e os links de erro do React, que são texto
    // e não requisição. Qualquer outro é um terceiro em potencial (item 6).
    const PERMITIDOS = /^https?:\/\/(www\.w3\.org\/|react\.dev\/errors\/)/;
    for (const url of texto.matchAll(/https?:\/\/[a-zA-Z0-9.-]+[^\s"'`)]*/g)) {
      if (!PERMITIDOS.test(url[0]) && (api === undefined || !url[0].startsWith(api))) {
        problemas.push(`${nome}: endereço absoluto no código: ${url[0]} (item 6)`);
      }
    }
  }

  // Sem VITE_CONTAAI_API, o build publicado não pode apontar para a máquina de quem desenvolve.
  if (api === undefined && /127\.0\.0\.1|localhost/.test(texto)) {
    problemas.push(`${nome}: endereço local (127.0.0.1/localhost) no build publicado`);
  }
}

if (problemas.length > 0) {
  console.error(`Segurança da tela: ${String(problemas.length)} problema(s)`);
  for (const p of problemas) console.error(`  - ${p}`);
  process.exit(1);
}
console.log(`Segurança da tela: ok (${String(saida.length)} arquivos no dist/, CSP: ${politicaDeSeguranca({ api, cabecalho: false })})`);
