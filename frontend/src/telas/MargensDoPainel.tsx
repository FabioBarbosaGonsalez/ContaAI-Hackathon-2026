// A margem de cada item contra a meta, no Painel, e o cadastro fiscal a corrigir: os dois blocos levam ao mesmo
// "Corrigir" da classificação do item.

import { porcentagem } from '../dados/formatar.ts';
import {
  abaixoDoAlvo,
  estadoEmPalavras,
  NOME_REGIME,
  precisaCorrigirClassificacao,
  type Carrinho,
  type Catalogo,
} from '../dados/pedidos.ts';
import { Bloco, Carregando, DoItem, escalaDeMargens, MargemContraAlvo, SemCalculo } from './comum.tsx';
import type { PedidoDeCorrecao } from './Dialogos.tsx';

export function BlocoPendencias({
  catalogo,
  calculo,
  semCalculo,
  aoCorrigir,
}: {
  catalogo: Catalogo | undefined;
  calculo: Carrinho | undefined;
  semCalculo: boolean;
  aoCorrigir: (p: PedidoDeCorrecao) => void;
}) {
  const pendentes = calculo?.itens.filter(precisaCorrigirClassificacao) ?? [];
  return (
    <Bloco titulo="Cadastro a corrigir" className="painel__lado">
      {semCalculo ? (
        <SemCalculo onde={TITULO_MARGENS} />
      ) : catalogo === undefined || calculo === undefined ? (
        <Carregando linhas={2} />
      ) : pendentes.length === 0 ? (
        <p className="texto-suave">Nenhum item com o cadastro fiscal a corrigir.</p>
      ) : (
        <ul className="lista">
          {pendentes.map((p) => {
            const item = catalogo.itens.find((i) => i.id === p.id);
            const erro = p.erros[0];
            return (
              <li key={p.id} className="pendencia">
                <span className="pendencia__texto">
                  <span>{p.descricao}</span>
                  <span className="pendencia__motivo">{estadoEmPalavras(p)}</span>
                </span>
                {item && erro && (
                  <button
                    type="button"
                    className="botao-secundario"
                    onClick={() => {
                      aoCorrigir({ item, erro });
                    }}
                  >
                    Corrigir
                    <DoItem nome={p.descricao} />
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Bloco>
  );
}

interface PropsMargens {
  catalogo: Catalogo | undefined;
  calculo: Carrinho | undefined;
  aoCorrigir: (p: PedidoDeCorrecao) => void;
}

export const TITULO_MARGENS = 'Margem de cada item contra a meta';

/** A legenda do gráfico das margens (melhoria 5 do teste da demo): o que é a barra, o traço e a cor. */
function LegendaDasMargens() {
  return (
    <p className="margens__legenda" aria-hidden="true">
      <span className="margens__chave">
        <span className="margens__amostra margens__amostra--barra" /> margem atual
      </span>
      <span className="margens__chave">
        <span className="margens__amostra margens__amostra--quebra" /> abaixo da meta
      </span>
      <span className="margens__chave">
        <span className="margens__amostra margens__amostra--alvo" /> meta do item
      </span>
    </p>
  );
}

export function BlocoMargens({ catalogo, calculo, aoCorrigir }: PropsMargens) {
  const classe = 'painel__margens';
  if (catalogo === undefined || calculo === undefined) {
    return (
      <Bloco titulo={TITULO_MARGENS} className={classe}>
        <Carregando linhas={5} />
      </Bloco>
    );
  }
  const escala = escalaDeMargens(calculo.itens.flatMap((i) => [i.margemPct ?? null]).concat(catalogo.itens.map((i) => i.margemAlvoPct)));
  return (
    <Bloco titulo={TITULO_MARGENS} className={classe} extra={<span className="bloco__meta">No {NOME_REGIME[calculo.regime]}</span>}>
      <LegendaDasMargens />
      <table className="tabela tabela--margens">
        <thead>
          <tr>
            <th scope="col">Item</th>
            <th scope="col" className="tabela__grafico">
              <span className="so-leitor">Margem contra a meta</span>
            </th>
            <th scope="col" className="num">
              Margem e meta
            </th>
          </tr>
        </thead>
        <tbody>
          {catalogo.itens.map((item) => {
            const linha = calculo.itens.find((c) => c.id === item.id);
            const margem = linha?.margemPct ?? null;
            const quebra = abaixoDoAlvo(margem, item.margemAlvoPct);
            const erro = linha?.erros[0];
            // Melhoria 14: o item fora das contas não ganha o traço solto no gráfico; o "Corrigir" fica na própria linha.
            const corrigivel = linha !== undefined && erro !== undefined && precisaCorrigirClassificacao(linha);
            return (
              <tr key={item.id}>
                <th scope="row" className="tabela__item">
                  <span className="tabela__nome">{item.descricao}</span>
                  {linha && margem === null && <span className="tabela__sub">{estadoEmPalavras(linha)}</span>}
                </th>
                <td className="tabela__grafico">
                  {margem === null ? (
                    corrigivel && (
                      <button
                        type="button"
                        className="botao-secundario"
                        onClick={() => {
                          aoCorrigir({ item, erro });
                        }}
                      >
                        Corrigir
                        <DoItem nome={item.descricao} />
                      </button>
                    )
                  ) : (
                    <MargemContraAlvo margemPct={margem} alvoPct={item.margemAlvoPct} escalaPct={escala} />
                  )}
                </td>
                <td className="num">
                  <span className={quebra ? 'negativo' : undefined}>{porcentagem(margem)}</span>
                  <span className="tabela__sub">meta {porcentagem(item.margemAlvoPct)}</span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </Bloco>
  );
}
