// A cobertura de testes do backend e da tela (issue #78), a partir dos relatórios que os jobs do CI guardam:
//   node scripts/cobertura.mjs comentario <pasta> <commit>   o texto do comentário do PR, na saída padrão
//   node scripts/cobertura.mjs selos <pasta> <destino>       os JSON dos selos do README (formato do shields.io)
// <pasta> tem o coverage.json (coverage.py) e o coverage-summary.json (Vitest). Só usa o Node: o job que comenta não
// instala dependência nenhuma.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const MARCA = '<!-- cobertura-do-ci -->';
const PARTES = [
  {
    nome: 'Backend',
    codigo: 'backend/app',
    selo: ['cobertura-backend.json', 'cobertura do backend'],
    relatorio: 'coverage.json',
    ler: ({ totals }) => ({ cobertas: totals.covered_lines, linhas: totals.num_statements }),
  },
  {
    nome: 'Tela',
    codigo: 'frontend/src',
    selo: ['cobertura-tela.json', 'cobertura da tela'],
    relatorio: 'coverage-summary.json',
    ler: ({ total }) => ({ cobertas: total.lines.covered, linhas: total.lines.total }),
  },
];

/** O relatório vem de um job que roda o código do PR: só passam dois inteiros coerentes. */
function conferida(ler, caminho) {
  let medida;
  try {
    medida = ler(JSON.parse(readFileSync(caminho, 'utf8')));
  } catch (causa) {
    throw new Error(`${caminho}: relatório de cobertura em formato inesperado`, { cause: causa });
  }
  const { cobertas, linhas } = medida;
  const coerente = Number.isInteger(cobertas) && Number.isInteger(linhas) && cobertas >= 0 && linhas > 0;
  if (!coerente || cobertas > linhas) throw new Error(`${caminho}: totais de cobertura incoerentes`);
  return medida;
}

/** As partes com a medida de cada uma; sem o relatório (o job falhou antes de medir), a parte vem sem medida. */
export function lerMedidas(pasta) {
  return PARTES.map((parte) => {
    const caminho = join(pasta, parte.relatorio);
    return { ...parte, medida: existsSync(caminho) ? conferida(parte.ler, caminho) : undefined };
  });
}

/** Décimos de ponto percentual, sempre para baixo: 89,99% não vira 90%. */
function decimos({ cobertas, linhas }) {
  return Math.floor((cobertas * 1000) / linhas);
}

function porcentagem(medida) {
  return `${(decimos(medida) / 10).toFixed(1).replace('.', ',')}%`;
}

function inteiro(valor) {
  return valor.toLocaleString('pt-BR', { useGrouping: 'always' });
}

export function comentario(medidas, commit) {
  return [
    MARCA,
    '### Cobertura de testes',
    '',
    '| Parte | Linhas cobertas | Cobertura |',
    '| --- | ---: | ---: |',
    ...medidas.map(({ nome, codigo, medida }) => {
      const valores = medida
        ? [`${inteiro(medida.cobertas)} de ${inteiro(medida.linhas)}`, porcentagem(medida)]
        : ['não medida', '—'];
      return `| ${nome} (\`${codigo}\`) | ${valores.join(' | ')} |`;
    }),
    '',
    `Medida no commit ${commit.slice(0, 7)}. O mínimo do backend fica em \`backend/pyproject.toml\`; a tela não tem mínimo.`,
    '',
  ].join('\n');
}

export function gravarSelos(medidas, destino) {
  const semMedida = medidas.filter(({ medida }) => !medida).map(({ nome }) => nome);
  if (semMedida.length > 0) throw new Error(`Sem a cobertura de: ${semMedida.join(', ')}`);
  mkdirSync(destino, { recursive: true });
  for (const { selo, medida } of medidas) {
    const [arquivo, label] = selo;
    const color = decimos(medida) >= 900 ? 'brightgreen' : decimos(medida) >= 750 ? 'yellow' : 'red';
    const conteudo = { schemaVersion: 1, label, message: porcentagem(medida), color };
    writeFileSync(join(destino, arquivo), `${JSON.stringify(conteudo)}\n`);
  }
}

if (import.meta.main) {
  const [modo, pasta, alvo] = process.argv.slice(2);
  if (modo === 'comentario' && pasta && alvo) process.stdout.write(comentario(lerMedidas(pasta), alvo));
  else if (modo === 'selos' && pasta && alvo) gravarSelos(lerMedidas(pasta), alvo);
  else {
    console.error('Uso: cobertura.mjs comentario <pasta> <commit> | cobertura.mjs selos <pasta> <destino>');
    process.exitCode = 1;
  }
}
