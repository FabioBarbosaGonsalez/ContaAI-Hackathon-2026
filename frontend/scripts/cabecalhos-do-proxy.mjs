#!/usr/bin/env node
// Os cabeçalhos da tela para o proxy do deploy (E6a): o Caddy repete os mesmos que o `vite preview` manda
// (cabecalhosDeSeguranca em ../csp.ts), com a CSP e o frame-ancestors. Uma fonte só: o Caddyfile importa o arquivo
// que este roteiro escreve, e a CSP do proxy nunca fica diferente da que os testes conferem.
//
// Uso (no build da imagem do proxy, deploy/web.Dockerfile): node scripts/cabecalhos-do-proxy.mjs > cabecalhos.caddy
// A API fica em /api, na mesma origem (VITE_CONTAAI_API vazio): a CSP sai com connect-src 'self'.

import { cabecalhosDeSeguranca } from '../csp.ts';

const api = process.env.VITE_CONTAAI_API || undefined;
const linhas = Object.entries(cabecalhosDeSeguranca(api)).map(([nome, valor]) => {
  if (/["\\\r\n]/.test(valor)) {
    throw new Error(`O valor do cabeçalho ${nome} tem um caractere que o Caddyfile não aceita entre aspas.`);
  }
  return `\t${nome} "${valor}"`;
});

const aviso = '# Gerado por frontend/scripts/cabecalhos-do-proxy.mjs a partir de frontend/csp.ts. Não editar.';
process.stdout.write(`${aviso}\nheader {\n${linhas.join('\n')}\n}\n`);
