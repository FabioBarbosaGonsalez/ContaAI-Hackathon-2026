// As notas do Lighthouse CI (issue #79) numa tabela em Markdown: no CI, vão para o resumo do job, que aparece na aba
// Checks do PR; à mão, saem no terminal. Lê o manifest.json que o lhci grava em lighthouse/relatorios (o upload
// "filesystem" de lighthouse/lighthouserc.json). Os limites que deixam o check vermelho ficam no lighthouserc.json.
import { appendFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const LIGHTHOUSE = join(import.meta.dirname, '..', 'lighthouse');
const manifesto = JSON.parse(readFileSync(join(LIGHTHOUSE, 'relatorios', 'manifest.json'), 'utf8'));
const config = JSON.parse(readFileSync(join(LIGHTHOUSE, 'lighthouserc.json'), 'utf8'));

const CATEGORIAS = [
  ['seo', 'SEO'],
  ['accessibility', 'Acessibilidade'],
  ['best-practices', 'Boas práticas'],
  ['performance', 'Desempenho'],
];

function nota(valor) {
  return typeof valor === 'number' ? String(Math.round(valor * 100)) : '—';
}

// As métricas com orçamento de aviso (revisão da L2), lidas do relatório de cada página.
const METRICAS = [
  ['largest-contentful-paint', 'LCP', (valor) => `${(valor / 1000).toFixed(1).replace('.', ',')} s`],
  ['total-blocking-time', 'TBT', (valor) => `${String(Math.round(valor))} ms`],
];

function metrica(execucao, chave, formatar) {
  const valor = JSON.parse(readFileSync(execucao.jsonPath, 'utf8')).audits[chave]?.numericValue;
  return typeof valor === 'number' ? formatar(valor) : '—';
}

/** Um número com a vírgula decimal, como no resto da página. */
function decimal(valor) {
  return String(valor).replace('.', ',');
}

function orcamento(chave) {
  const regra = config.ci.assert.assertions[chave];
  return Array.isArray(regra) ? regra[1].maxNumericValue : undefined;
}

function limite(categoria) {
  const regra = config.ci.assert.assertions[`categories:${categoria}`];
  if (!Array.isArray(regra)) return 'sem limite';
  const [nivel, { minScore }] = regra;
  return `${nivel === 'error' ? 'falha' : 'aviso'} abaixo de ${nota(minScore)}`;
}

const linhas = [
  '## Lighthouse das páginas públicas',
  '',
  `| Página | ${[...CATEGORIAS, ...METRICAS].map(([, nome]) => nome).join(' | ')} |`,
  `| --- | ${[...CATEGORIAS, ...METRICAS].map(() => '---:').join(' | ')} |`,
  ...manifesto
    .filter((execucao) => execucao.isRepresentativeRun)
    .map((execucao) => {
      const pagina = new URL(execucao.url).pathname;
      const notas = CATEGORIAS.map(([chave]) => nota(execucao.summary[chave]));
      const valores = METRICAS.map(([chave, , formatar]) => metrica(execucao, chave, formatar));
      return `| \`${pagina}\` | ${[...notas, ...valores].join(' | ')} |`;
    }),
  '',
  `Limites: ${CATEGORIAS.map(([chave, nome]) => `${nome}, ${limite(chave)}`).join('; ')}.`,
  [
    'Orçamentos (só aviso):',
    `LCP até ${decimal(orcamento('largest-contentful-paint') / 1000)} s,`,
    `CLS até ${decimal(orcamento('cumulative-layout-shift'))},`,
    `TBT até ${String(orcamento('total-blocking-time'))} ms`,
    `e ${String(Math.round(orcamento('total-byte-weight') / 1000))} KB por página.`,
  ].join(' '),
  'Os relatórios completos ficam no artefato `lighthouse` do job.',
  '',
];

const texto = linhas.join('\n');
const resumo = process.env.GITHUB_STEP_SUMMARY;
if (resumo) appendFileSync(resumo, texto);
else process.stdout.write(texto);
