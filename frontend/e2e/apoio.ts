// Apoio dos testes de ponta a ponta: o código do TOTP (RFC 6238), a pessoa de teste e a escuta dos erros da página.

import { createHmac } from 'node:crypto';
import { expect, type Page } from '@playwright/test';

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function deBase32(texto: string): Buffer {
  let bits = '';
  for (const letra of texto) {
    const valor = BASE32.indexOf(letra);
    if (valor < 0) {
      throw new Error('Segredo fora do Base32.');
    }
    bits += valor.toString(2).padStart(5, '0');
  }
  const bytes: number[] = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) {
    bytes.push(Number.parseInt(bits.slice(i, i + 8), 2));
  }
  return Buffer.from(bytes);
}

/** O código de 6 dígitos do aplicativo autenticador (HMAC-SHA1, passo de 30 s), como backend/app/contas/totp.py. */
export function codigoTotp(segredo: string, instanteMs: number = Date.now()): string {
  const contador = Buffer.alloc(8);
  contador.writeBigUInt64BE(BigInt(Math.floor(instanteMs / 30_000)));
  const resumo = createHmac('sha1', deBase32(segredo)).update(contador).digest();
  const deslocamento = resumo.readUInt8(19) & 0x0f;
  return String((resumo.readUInt32BE(deslocamento) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

/** Espera o começo de um passo novo do TOTP quando faltam poucos segundos: o código usado uma vez não vale de novo. */
export async function esperarPassoNovo(page: Page): Promise<void> {
  const resto = 30_000 - (Date.now() % 30_000);
  await page.waitForTimeout(resto + 1_000);
}

/** Uma pessoa fictícia por execução (o domínio exemplo.com.br é reservado para exemplos). */
export function pessoaDeTeste(): { email: string; senha: string; organizacao: string } {
  return {
    email: `e2e-${String(Date.now())}@exemplo.com.br`,
    senha: 'cavalo bateria grampo azul',
    organizacao: 'Escritório de teste E2E',
  };
}

/**
 * Junta os erros da página (exceções e erros no console). O navegador registra no console cada resposta 4xx; só os
 * 401 dos caminhos em `esperados` passam (por padrão, o GET /api/conta sem sessão, que a tela faz para saber se há
 * conta). Os outros erros fazem o teste falhar.
 */
export function escutarErros(page: Page, esperados: readonly string[] = ['/api/conta']): () => void {
  const erros: string[] = [];
  page.on('pageerror', (erro) => erros.push(`exceção: ${erro.message}`));
  page.on('console', (mensagem) => {
    if (mensagem.type() !== 'error') {
      return;
    }
    const origem = mensagem.location().url;
    const caminho = origem ? new URL(origem).pathname : '';
    if (mensagem.text().includes('status of 401') && esperados.includes(caminho)) {
      return;
    }
    erros.push(`console: ${mensagem.text()} (${caminho || 'sem endereço'})`);
  });
  return () => {
    expect(erros, erros.join('\n')).toEqual([]);
  };
}
