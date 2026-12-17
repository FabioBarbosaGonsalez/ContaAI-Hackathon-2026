// Os primeiros passos de quem chega à demonstração, no Painel (UX-P9): a lista das páginas a abrir e o bloco que conta
// quantas já foram abertas.

import { inteiro } from '../dados/formatar.ts';
import { useSessao } from '../sessao/contexto.tsx';
import { useOrientacao } from '../sessao/ganchos.ts';
import { Link } from '../shell/navegacao.tsx';
import type { Caminho } from '../shell/rotas.ts';
import { Bloco } from './comum.tsx';

/**
 * Os primeiros passos de quem chega à demonstração (UX-P9). Cada passo é uma página do app; ela conta como feita
 * quando foi aberta nesta aba (sessao/orientacao.ts). O Painel não entra, porque já está aberto.
 */
export const PRIMEIROS_PASSOS = [
  {
    caminho: '/catalogo',
    titulo: 'Veja quanto de CBS e IBS cada item carrega',
    detalhe: 'No Catálogo, “Por que esse valor?” mostra a lei e a conta da calculadora oficial.',
  },
  {
    caminho: '/regime',
    titulo: 'Compare o Simples tradicional e o híbrido',
    detalhe: 'No Regime, quanto o cliente paga e o crédito que ele leva em cada um.',
  },
  {
    caminho: '/notas',
    titulo: 'Importe uma nota de compra de exemplo',
    detalhe: 'Em Notas, “Testar com esta nota” importa um exemplo num clique: a margem que cai vira alerta aqui.',
  },
] as const satisfies readonly { caminho: Caminho; titulo: string; detalhe: string }[];

export function PrimeirosPassos() {
  const sessao = useSessao();
  const { passosDispensados, vistos } = useOrientacao();
  if (passosDispensados) {
    return null;
  }
  const feitos = PRIMEIROS_PASSOS.filter((p) => vistos.has(p.caminho)).length;
  return (
    <Bloco
      titulo="Primeiros passos"
      className="painel__passos"
      extra={
        <span className="bloco__meta">
          {inteiro(feitos)} de {inteiro(PRIMEIROS_PASSOS.length)} feitos ·{' '}
          <button
            type="button"
            className="botao-texto"
            onClick={() => {
              sessao.orientacao.dispensarPassos();
            }}
          >
            Dispensar
          </button>
        </span>
      }
    >
      <ol className="passos">
        {PRIMEIROS_PASSOS.map((p) => {
          const feito = vistos.has(p.caminho);
          return (
            <li key={p.caminho} className={feito ? 'passos__item passos__item--feito' : 'passos__item'}>
              <span className="passos__marca" aria-hidden="true">
                {feito ? '✓' : ''}
              </span>
              <span className="passos__texto">
                <Link para={p.caminho}>{p.titulo}</Link>
                <span className="so-leitor">{feito ? ' (feito)' : ''}</span>
                <span className="passos__detalhe">{p.detalhe}</span>
              </span>
            </li>
          );
        })}
      </ol>
    </Bloco>
  );
}
