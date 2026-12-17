// O bloco "Tradicional × híbrido" do Catálogo (UX-P2): os dois regimes lado a lado, nos mesmos itens, com o veredito
// em frase e a premissa de preço da comparação. As somas vêm de contasDoCatalogo.ts.

import { noMeioDaFrase, reais } from '../dados/formatar.ts';
import { NOME_REGIME, type Carrinho, type Catalogo as DadosCatalogo } from '../dados/pedidos.ts';
import { Link } from '../shell/navegacao.tsx';
import {
  comparacaoDoCatalogo,
  fraseDaComparacao,
  PREMISSA_DE_PRECO_DO_CATALOGO,
  type LadoDaComparacao,
} from './contasDoCatalogo.ts';

export function Comparacao({
  catalogo,
  tradicional,
  hibrido,
}: {
  catalogo: DadosCatalogo;
  tradicional: Carrinho;
  hibrido: Carrinho;
}) {
  const c = comparacaoDoCatalogo(catalogo, tradicional, hibrido);
  if (c.itens === 0) {
    return <p className="texto-suave">Nenhum item foi calculado nos dois regimes: não há o que comparar.</p>;
  }
  const linhas: { rotulo: string; sub?: string; valor: (l: LadoDaComparacao) => string }[] = [
    { rotulo: 'Preço ao cliente', valor: (l) => reais(l.precoCliente / 100) },
    {
      rotulo: 'Crédito do cliente empresa',
      sub: 'O CBS e o IBS que ele desconta do que paga',
      valor: (l) => reais(l.creditoCliente / 100),
    },
  ];
  return (
    <>
      <p className="comparacao__frase">{fraseDaComparacao(c, catalogo.loteReferencia)}</p>
      <div className="tabela__moldura">
        <table className="tabela comparacao__tabela">
          <caption className="so-leitor">Simples tradicional e Simples híbrido, nos mesmos itens</caption>
          <thead>
            <tr>
              <th scope="col">
                <span className="so-leitor">Valor</span>
              </th>
              <th scope="col" className="num">
                {NOME_REGIME.simples_tradicional}
              </th>
              <th scope="col" className="num">
                {NOME_REGIME.simples_hibrido}
              </th>
            </tr>
          </thead>
          <tbody>
            {linhas.map((l) => (
              <tr key={l.rotulo}>
                <th scope="row" className="tabela__item">
                  <span className="tabela__nome">{l.rotulo}</span>
                  {l.sub !== undefined && <span className="tabela__sub tabela__sub--texto">{l.sub}</span>}
                </th>
                <td className="num">{l.valor(c.tradicional)}</td>
                <td className="num">{l.valor(c.hibrido)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="texto-suave comparacao__nota">
        No tradicional, o CBS e o IBS estão dentro do preço, pagos no DAS; no híbrido, o preço ao cliente inclui o CBS e
        o IBS destacados na nota.
        {c.fora.length > 0 &&
          ` Fora da comparação, por não ter sido calculado nos dois regimes: ${c.fora
            .map(noMeioDaFrase)
            .join(', ')}.`}{' '}
      </p>
      {/* B2 (teste da demo): as duas telas usam premissas de preço diferentes, e cada uma diz qual. */}
      <p className="comparacao__premissa">
        <strong>Premissa desta comparação:</strong> {PREMISSA_DE_PRECO_DO_CATALOGO} Na tela{' '}
        <Link para="/regime">Regime</Link>, a conta é a outra: o cliente paga o mesmo total, e a CBS e o IBS saem de
        dentro do preço.
      </p>
    </>
  );
}
