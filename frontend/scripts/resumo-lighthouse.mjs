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

function limite(categoria) {
  const regra = config.ci.assert.assertions[`categories:${categoria}`];
  if (!Array.isArray(regra)) return 'sem limite';
  const [nivel, { minScore }] = regra;
  return `${nivel === 'error' ? 'falha' : 'aviso'} abaixo de ${nota(minScore)}`;
}

const linhas = [
  '## Lighthouse das páginas públicas',
  '',
  `| Página | ${CATEGORIAS.map(([, nome]) => nome).join(' | ')} |`,
  `| --- | ${CATEGORIAS.map(() => '---:').join(' | ')} |`,
  ...manifesto
    .filter((execucao) => execucao.isRepresentativeRun)
    .map((execucao) => {
      const pagina = new URL(execucao.url).pathname;
      return `| \`${pagina}\` | ${CATEGORIAS.map(([chave]) => nota(execucao.summary[chave])).join(' | ')} |`;
    }),
  '',
  `Limites: ${CATEGORIAS.map(([chave, nome]) => `${nome}, ${limite(chave)}`).join('; ')}.`,
  'Os relatórios completos ficam no artefato `lighthouse` do job.',
  '',
];

const texto = linhas.join('\n');
const resumo = process.env.GITHUB_STEP_SUMMARY;
if (resumo) appendFileSync(resumo, texto);
else process.stdout.write(texto);
