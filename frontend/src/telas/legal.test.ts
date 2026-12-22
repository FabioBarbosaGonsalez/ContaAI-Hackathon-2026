/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { TIPO_CONTA_BLOQUEADA } from './formulario.tsx';
import {
  COOKIES,
  REGRAS_DA_CONTA,
  REGRAS_DO_DEPLOY,
  TEXTO_AVISO_IA,
  VERSAO_AVISO_EMAIL,
  VERSAO_AVISO_IA,
  VERSAO_TERMOS,
  dataDaVersao,
} from './legal.ts';

// A fonte das regras citadas nos termos e na privacidade: os arquivos do backend, lidos como texto.
const APP = join(import.meta.dirname, '..', '..', '..', 'backend', 'app');

function constante(arquivo: string, nome: string): string {
  const fonte = readFileSync(join(APP, arquivo), 'utf8');
  const achado = new RegExp(`^${nome} = (.+)$`, 'm').exec(fonte);
  if (achado?.[1] === undefined) {
    throw new Error(`${nome} não encontrado em backend/app/${arquivo}`);
  }
  return achado[1].replace(/\s+#.*$/, '').trim();
}

/**
 * Uma constante de texto entre parênteses, feita só de literais entre aspas duplas (a concatenação implícita do
 * Python). Falha se houver outra coisa entre os parênteses: o teste não adivinha o valor de uma expressão.
 */
function textoEntreParenteses(arquivo: string, nome: string): string {
  const fonte = readFileSync(join(APP, arquivo), 'utf8');
  const bloco = new RegExp(`^${nome} = \\(\\n([\\s\\S]*?)\\n\\)$`, 'm').exec(fonte)?.[1];
  if (bloco === undefined) {
    throw new Error(`${nome} não encontrado em backend/app/${arquivo}`);
  }
  const literais = /"((?:[^"\\\n]|\\.)*)"/gu;
  if (bloco.replace(literais, '').trim() !== '') {
    throw new Error(`${nome} tem algo além de literais em backend/app/${arquivo}`);
  }
  return [...bloco.matchAll(literais)].map((achado) => JSON.parse(`"${achado[1] ?? ''}"`) as string).join('');
}

describe('regras da conta citadas nos termos e na privacidade', () => {
  it('são as do backend', () => {
    expect(Number(constante('contas/senha.py', 'MINIMO'))).toBe(REGRAS_DA_CONTA.senhaMinima);
    expect(Number(constante('contas/senha.py', 'MAXIMO'))).toBe(REGRAS_DA_CONTA.senhaMaxima);
    expect(Number(constante('contas/totp.py', 'DIGITOS'))).toBe(REGRAS_DA_CONTA.digitosDoCodigo);
    expect(Number(constante('contas/comum.py', 'CODIGOS_RECUPERACAO'))).toBe(REGRAS_DA_CONTA.codigosDeRecuperacao);
    expect(Number(constante('contas/comum.py', 'FALHAS_PARA_ESPERAR'))).toBe(REGRAS_DA_CONTA.falhasParaEsperar);
    expect(Number(constante('contas/comum.py', 'ESPERA_INICIAL_S'))).toBe(REGRAS_DA_CONTA.esperaInicialS);
    expect(Number(constante('contas/comum.py', 'ESPERA_MAXIMA_S'))).toBe(REGRAS_DA_CONTA.esperaMaximaS);
    expect(Number(constante('contas/comum.py', 'FALHAS_PARA_BLOQUEAR'))).toBe(REGRAS_DA_CONTA.falhasParaBloquear);
    expect(constante('contas/comum.py', 'SESSAO_OCIOSA')).toBe(`timedelta(minutes=${String(REGRAS_DA_CONTA.sessaoOciosaMin)})`);
    expect(constante('contas/comum.py', 'SESSAO_TOTAL')).toBe(`timedelta(hours=${String(REGRAS_DA_CONTA.sessaoTotalH)})`);
    expect(constante('contas/comum.py', 'PASSE')).toBe(`timedelta(minutes=${String(REGRAS_DA_CONTA.passeMin)})`);
    expect(constante('contas/comum.py', 'PENDENTE')).toBe(`timedelta(minutes=${String(REGRAS_DA_CONTA.pendenteMin)})`);
    expect(constante('contas/comum.py', 'CONVITE')).toBe(`timedelta(days=${String(REGRAS_DA_CONTA.diasDoConvite)})`);
    expect(Number(constante('contas/comum.py', 'MAX_INTEGRANTES'))).toBe(REGRAS_DA_CONTA.maxIntegrantes);
    const config = readFileSync(join(APP, 'config.py'), 'utf8');
    expect(/^\s+cota_chat_por_dia: int = Field\(default=(\d+),/m.exec(config)?.[1]).toBe(String(REGRAS_DA_CONTA.perguntasPorDia));
  });

  it('as cópias de segurança e os logs citados na privacidade são os do deploy (E6)', () => {
    const deploy = join(APP, '..', '..', 'deploy');
    const backup = readFileSync(join(deploy, 'backup.sh'), 'utf8');
    expect(/^MANTER=(\d+)$/m.exec(backup)?.[1]).toBe(String(REGRAS_DO_DEPLOY.copiasDeSeguranca));
    const compose = readFileSync(join(deploy, 'compose.yml'), 'utf8');
    expect(/^\s+max-size: (\d+)m$/m.exec(compose)?.[1]).toBe(String(REGRAS_DO_DEPLOY.mbPorArquivoDeLog));
    expect(/^\s+max-file: "(\d+)"$/m.exec(compose)?.[1]).toBe(String(REGRAS_DO_DEPLOY.arquivosDeLog));
  });

  it('o tipo do 429 da conta bloqueada existe no backend (problemas.py)', () => {
    const fonte = readFileSync(join(APP, 'api', 'problemas.py'), 'utf8');
    expect(TIPO_CONTA_BLOQUEADA.startsWith('/problemas/')).toBe(true);
    expect(fonte).toContain(`type=f"{PREFIXO}${TIPO_CONTA_BLOQUEADA.slice('/problemas/'.length)}"`);
  });

  it('a versão dos termos é a do backend', () => {
    expect(constante('contas/termos.py', 'VERSAO_TERMOS')).toBe(`"${VERSAO_TERMOS}"`);
  });

  it('o aviso do chat com IA é o do backend: a versão e o texto (decisão A da 3c-b)', () => {
    expect(constante('contas/aviso_ia.py', 'VERSAO_AVISO_IA')).toBe(`"${VERSAO_AVISO_IA}"`);
    expect(textoEntreParenteses('contas/aviso_ia.py', 'TEXTO_AVISO_IA')).toBe(TEXTO_AVISO_IA);
  });

  it('a versão do aviso do alerta por e-mail é a do backend, e o intervalo citado na privacidade também (L6)', () => {
    expect(constante('contas/aviso_email.py', 'VERSAO_AVISO_EMAIL')).toBe(`"${VERSAO_AVISO_EMAIL}"`);
    expect(constante('contas/avisos.py', 'INTERVALO')).toBe(`timedelta(hours=${String(REGRAS_DA_CONTA.horasEntreEmails)})`);
  });

  it('os cookies são os da API', () => {
    expect(constante('api/dependencias.py', 'COOKIE_SESSAO')).toBe(`"${COOKIES.sessao}"`);
    expect(constante('api/dependencias.py', 'COOKIE_PASSE')).toBe(`"${COOKIES.passe}"`);
  });

  it('a data da versão sai sem passar por fuso', () => {
    expect(dataDaVersao('2026-11-26')).toBe('26/11/2026');
  });
});
