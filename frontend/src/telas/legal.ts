// A versão dos termos de uso e a data da política de privacidade (C2, T8; ADR 0015, revisão do B0).
//
// A versão dos termos é a data em que o texto de src/telas/Termos.tsx passou a valer. A fonte é
// backend/app/contas/termos.py: o contrato a declara como o único valor de `termosAceitos`, e o tipo gerado
// (esquema.gen.ts) só compila com ela. Mudar o texto dos termos pede uma versão nova, aqui e no backend, no
// mesmo PR.

import type { components } from '../api/esquema.gen.ts';

export type VersaoTermos = components['schemas']['CadastroRequisicao']['termosAceitos'];

export const VERSAO_TERMOS: VersaoTermos = '2026-11-28';

/** A data da última mudança no texto de src/telas/Privacidade.tsx. */
export const ATUALIZACAO_PRIVACIDADE = '2026-12-22';

/** "2026-11-26" → "26/11/2026", sem passar por Date (sem fuso). */
export function dataDaVersao(iso: string): string {
  const [ano, mes, dia] = iso.split('-');
  return `${dia ?? ''}/${mes ?? ''}/${ano ?? ''}`;
}

export const AVISO_RASCUNHO =
  'Rascunho sem revisão jurídica. Este texto precisa ser revisado por um profissional do direito antes da publicação do ContaAI.';

/**
 * As regras da conta que os termos e a privacidade citam. A fonte é o backend (C1, ADR 0015); o teste legal.test.ts
 * lê os arquivos de backend/app/contas e falha se um valor daqui divergir de lá.
 */
export const REGRAS_DA_CONTA = {
  /** senha.py, MINIMO */
  senhaMinima: 8,
  /** senha.py, MAXIMO */
  senhaMaxima: 128,
  /** totp.py, DIGITOS */
  digitosDoCodigo: 6,
  /** contas/comum.py, CODIGOS_RECUPERACAO */
  codigosDeRecuperacao: 10,
  /** contas/comum.py, FALHAS_PARA_ESPERAR */
  falhasParaEsperar: 5,
  /** contas/comum.py, ESPERA_INICIAL_S */
  esperaInicialS: 30,
  /** contas/comum.py, ESPERA_MAXIMA_S */
  esperaMaximaS: 3600,
  /** contas/comum.py, FALHAS_PARA_BLOQUEAR */
  falhasParaBloquear: 100,
  /** contas/comum.py, SESSAO_OCIOSA (minutos) */
  sessaoOciosaMin: 30,
  /** contas/comum.py, SESSAO_TOTAL (horas) */
  sessaoTotalH: 8,
  /** contas/comum.py, PASSE (minutos) */
  passeMin: 5,
  /** contas/comum.py, PENDENTE (minutos) */
  pendenteMin: 30,
  /** contas/comum.py, CONVITE (dias; 3c-B) */
  diasDoConvite: 7,
  /** contas/comum.py, MAX_INTEGRANTES (3c-B) */
  maxIntegrantes: 20,
  /** config.py, cota_chat_por_dia (3c-B, decisão D6) */
  perguntasPorDia: 10,
  /** contas/avisos.py, INTERVALO (horas; L6) */
  horasEntreEmails: 1,
} as const;

/** O que o servidor publicado faz com as cópias e os logs (E6, ADR 0020), conferido com deploy/ em legal.test.ts. */
export const REGRAS_DO_DEPLOY = {
  /** deploy/backup.sh, MANTER: as cópias mais recentes que ficam (uma por dia, pelo crontab do deploy/LEIA-ME.md) */
  copiasDeSeguranca: 7,
  /** deploy/compose.yml, logging.options.max-file */
  arquivosDeLog: 3,
  /** deploy/compose.yml, logging.options.max-size (MB) */
  mbPorArquivoDeLog: 10,
} as const;

export type VersaoAvisoIa = components['schemas']['AceitarIaRequisicao']['aceiteIa'];

/**
 * A versão do aviso do chat com IA (3c-B, decisão 1; ADR 0019). A fonte é backend/app/contas/aviso_ia.py: o contrato
 * a declara como o único valor de `aceiteIa`, e o tipo gerado só compila com ela.
 */
export const VERSAO_AVISO_IA: VersaoAvisoIa = '2026-11-28';

/**
 * O texto do aviso do chat com IA, mostrado ao lado da caixa (LGPD, art. 33, VIII). É uma cópia de TEXTO_AVISO_IA
 * (backend/app/contas/aviso_ia.py), conferida em legal.test.ts: a demonstração não tem o GET /conta, que também o traz
 * (decisão A da 3c-b). Mudar o texto pede uma versão nova, aqui e no backend, no mesmo PR.
 */
export const TEXTO_AVISO_IA =
  'Para responder com a IA, o ContaAI envia a sua pergunta e os dados da empresa que o chat consulta (itens, custos, ' +
  'preços, margens e alertas) à Anthropic, nos Estados Unidos. É uma transferência internacional de dados. A ' +
  'Anthropic não usa esses dados para treinar modelos sem permissão. Sem este aceite, o chat responde pelo roteiro ' +
  'do ContaAI, sem IA, e nada sai do ContaAI. Você pode retirar o aceite quando quiser, em Sua conta.';

/**
 * A versão do aviso do alerta de margem por e-mail (L6, ADR 0023). A fonte é backend/app/contas/aviso_email.py. O texto
 * não tem cópia aqui: só quem tem conta o vê, e ele vem no GET /conta.
 */
export const VERSAO_AVISO_EMAIL: components['schemas']['AceitarAlertaPorEmailRequisicao']['aceite'] = '2026-12-22';

/** Os cookies da API (backend/app/api/dependencias.py, COOKIE_SESSAO e COOKIE_PASSE; conferido em legal.test.ts). */
export const COOKIES = { sessao: '__Host-contaai_sessao', passe: '__Host-contaai_passe' } as const;
