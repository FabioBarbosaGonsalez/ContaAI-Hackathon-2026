// A tabela do Catálogo: uma linha por item, com a situação, o CBS e o IBS, o preço, a margem e as ações da linha
// (explicar, mudar o preço ou sugerir, corrigir a classificação, editar o cadastro), as sugestões pendentes logo
// abaixo do item e o total no rodapé. As contas vêm de contasDoCatalogo.ts.

import { Fragment, useId } from 'react';
import { inteiro, ncm, porcentagem, reais, reaisPorUnidade, TRACO } from '../dados/formatar.ts';
import {
  abaixoDoAlvo,
  calculado,
  NOME_REGIME,
  precisaCorrigirClassificacao,
  semReducaoNoDas,
  type Carrinho,
  type Catalogo as DadosCatalogo,
  type ItemCalculado,
  type ItemCatalogo,
  type Regime,
} from '../dados/pedidos.ts';
import { pendentesDoItem, type PapelNasSugestoes, type Sugestoes } from '../dados/sugestoes.ts';
import { Dica, DoItem } from './comum.tsx';
import {
  DICAS_DO_CATALOGO,
  fraseDoSeletivo,
  impactoDaLinha,
  itensForaDasContas,
  porUnidade,
  temReducao,
} from './contasDoCatalogo.ts';
import type { PedidoDeCorrecao } from './Dialogos.tsx';
import type { PedidoDeExplicacao } from './Explicacao.tsx';
import { ACAO_EDITAR_CADASTRO, ACAO_EXPLICAR, ACAO_MUDAR_PRECO } from './regrasDoCatalogo.ts';
import { SugestoesDoItem, type PedidoDeSugestao, type TipoDaSugestao } from './Sugestoes.tsx';

interface PropsLinha {
  item: ItemCatalogo;
  linha: ItemCalculado | undefined;
  aoExplicar: () => void;
  aoAlterarPreco: () => void;
  aoAlterar: () => void;
  aoCorrigir: (() => void) | null;
  /** O contador: "Preço" e "Corrigir" viram sugestões (3c-a). */
  aoSugerir: ((tipo: TipoDaSugestao) => void) | null;
  /** Calculado sem a redução da classificação, pela premissa ainda não validada (C8). */
  semReducao: boolean;
  /** O regime da tabela: diz se o preço ao cliente traz o CBS e o IBS destacados (UX-P2). */
  regime: Regime;
  /** O id do cabeçalho da linha: o total leva até ela quando o item ficou fora das contas (UX-P7). */
  idDaLinha: string;
  /** Os valores do lote em destaque, em vez dos por unidade (melhoria 6). */
  porLote: boolean;
}

/**
 * Um valor da linha (melhoria 6 do teste da demo): o preço de venda é por unidade, e "R$ 27,90 por UN" ao lado de
 * "R$ 2.790,00" (o lote de 100) confundia. Por padrão, tudo por unidade, com o lote embaixo; com "A cada 100", o
 * contrário (UX-P7). O valor por unidade é o total do lote dividido pela quantidade, sem refazer tributo.
 */
function ValorDaLinha(props: {
  total: string | null | undefined;
  quantidade: string;
  unidade: string;
  porLote: boolean;
}) {
  const { total, quantidade, unidade, porLote } = props;
  const valor = porUnidade(total, quantidade);
  if (valor === null) {
    return <>{reais(total)}</>;
  }
  if (porLote) {
    return (
      <>
        {reais(total)}
        <span className="tabela__sub num">
          {reaisPorUnidade(valor)} por {unidade}
        </span>
      </>
    );
  }
  return (
    <>
      {reaisPorUnidade(valor)}
      <span className="tabela__sub num">
        {reais(total)} a cada {inteiro(quantidade)}
      </span>
    </>
  );
}

/** CBS + IBS numa coluna só (teste da demo, item 4: a tabela cortava no notebook), com as duas parcelas embaixo. */
function TributosDaLinha(props: {
  cbs: string | null | undefined;
  ibs: string | null | undefined;
  quantidade: string;
  unidade: string;
  porLote: boolean;
}) {
  const { quantidade, unidade, porLote } = props;
  const cbs = props.cbs ?? '0';
  const ibs = props.ibs ?? '0';
  const soma = (Number(cbs) + Number(ibs)).toFixed(2);
  const valor = (total: string) => {
    const unitario = porUnidade(total, quantidade);
    return porLote || unitario === null ? reais(total) : reaisPorUnidade(unitario);
  };
  return (
    <>
      {valor(soma)}
      <span className="tabela__sub num">
        CBS {valor(cbs)} + IBS {valor(ibs)}
      </span>
      <span className="tabela__sub">{porLote ? `a cada ${inteiro(quantidade)}` : `por ${unidade}`}</span>
    </>
  );
}

function Linha(props: PropsLinha & { comReducao: boolean }) {
  const { item, linha, aoExplicar, aoAlterarPreco, aoAlterar, aoCorrigir, aoSugerir, semReducao, regime, idDaLinha } =
    props;
  const { porLote, comReducao } = props;
  const margem = linha?.margemPct ?? null;
  const quebra = abaixoDoAlvo(margem, item.margemAlvoPct);
  const ok = linha !== undefined && calculado(linha);
  const impacto = impactoDaLinha(item, linha);
  // Cada ação da linha diz de qual item é (#183, F-1): com 10 itens, eram 10 "Mudar preço" iguais para quem lista os
  // botões com o leitor de tela (DoItem).
  const doItem = <DoItem nome={item.descricao} />;
  return (
    <tr className={ok ? undefined : 'tabela__linha--pendente'}>
      <th scope="row" className="tabela__item" id={idDaLinha} tabIndex={-1}>
        <span className="tabela__nome">{item.descricao}</span>
        <span className="tabela__sub">
          NCM <span className="num">{ncm(item.ncm)}</span> · classificação <span className="num">{item.cClassTrib}</span>
        </span>
        {item.impostoSeletivo && ok && (
          <span className="tabela__sub tabela__sub--texto">{fraseDoSeletivo(item, linha)}</span>
        )}
      </th>
      <td data-rotulo="Situação" className="tabela__estado">
        <span className={`tabela__impacto${impacto.negativo ? ' negativo' : ''}`}>{impacto.frase}</span>
        {impacto.detalhe !== null && <span className="tabela__sub">{impacto.detalhe}</span>}
        {semReducao && (
          <>
            <span className="selo-premissa">Premissa a validar</span>
            <span className="tabela__sub">
              Contado sem a redução da classificação: confirme com o contador. O porquê está em “{ACAO_EXPLICAR}”.
            </span>
          </>
        )}
      </td>
      <td data-rotulo="CBS + IBS" className="num">
        {ok ? (
          <TributosDaLinha
            cbs={linha.tributos.cbs}
            ibs={linha.tributos.ibs}
            quantidade={linha.quantidade}
            unidade={item.unidade}
            porLote={porLote}
          />
        ) : (
          TRACO
        )}
      </td>
      {comReducao && (
        <td data-rotulo="Redução" className="num">
          {porcentagem(linha?.reducaoPct)}
        </td>
      )}
      <td data-rotulo="Preço de venda" className="num">
        {reais(item.precoVenda)}
        <span className="tabela__sub">por {item.unidade}</span>
      </td>
      <td data-rotulo="Preço ao cliente" className="num dinheiro">
        {ok ? (
          <ValorDaLinha total={linha.precoCliente} quantidade={linha.quantidade} unidade={item.unidade} porLote={porLote} />
        ) : (
          reais(linha?.precoCliente)
        )}
        {ok && (
          <span className="tabela__sub tabela__sub--texto">
            {regime === 'simples_hibrido' ? 'com CBS e IBS da nota' : 'CBS e IBS dentro'}
          </span>
        )}
      </td>
      <td data-rotulo="Margem" className={`num${quebra ? ' negativo' : ''}`}>
        {porcentagem(margem)}
        <span className="tabela__sub num">meta {porcentagem(item.margemAlvoPct)}</span>
      </td>
      {/* UX-P6: na linha com erro, corrigir a classificação é a ação principal da linha: a primeira e a única em
          pílula (a secundária, porque o botão principal é um por tela). Os nomes dizem o que cada ação faz, e elas
          ficam uma embaixo da outra. */}
      <td className="tabela__acoes tabela__acoes--empilhadas">
        {aoCorrigir && (
          <button
            type="button"
            className="botao-secundario"
           
            onClick={
              aoSugerir
                ? () => {
                    aoSugerir('classificacao');
                  }
                : aoCorrigir
            }
          >
            {aoSugerir ? 'Sugerir a correção' : 'Corrigir'}
            {doItem}
          </button>
        )}
        <button type="button" className="botao-texto" onClick={aoExplicar}>
          {ACAO_EXPLICAR}
          {doItem}
        </button>
        {aoSugerir ? (
          <>
            <button
              type="button"
              className="botao-texto"
             
              onClick={() => {
                aoSugerir('preco');
              }}
            >
              Sugerir preço
              {doItem}
            </button>
            {/* Na linha com erro, "Sugerir a correção" já é a sugestão da classificação. */}
            {!aoCorrigir && (
              <button
                type="button"
                className="botao-texto"
               
                onClick={() => {
                  aoSugerir('classificacao');
                }}
              >
                Sugerir classificação
                {doItem}
              </button>
            )}
          </>
        ) : (
          <button type="button" className="botao-texto" onClick={aoAlterarPreco}>
            {ACAO_MUDAR_PRECO}
            {doItem}
          </button>
        )}
        <button type="button" className="botao-texto" onClick={aoAlterar}>
          {ACAO_EDITAR_CADASTRO}
          {doItem}
        </button>
      </td>
    </tr>
  );
}

export function Tabela(props: {
  catalogo: DadosCatalogo;
  calculo: Carrinho;
  aoExplicar: (p: PedidoDeExplicacao) => void;
  aoAlterarPreco: (i: ItemCatalogo) => void;
  aoAlterar: (i: ItemCatalogo) => void;
  aoCorrigir: (p: PedidoDeCorrecao) => void;
  sugestoes: Sugestoes | undefined;
  papel: PapelNasSugestoes;
  aoSugerir: (p: PedidoDeSugestao) => void;
  aoDecidir: (frase: string) => void;
  porLote: boolean;
}) {
  const { catalogo, calculo, papel, porLote } = props;
  const { totais } = calculo;
  const prefixo = useId();
  const idDaLinha = (item: ItemCatalogo) => `${prefixo}-${item.id}`;
  const fora = itensForaDasContas(catalogo, calculo);
  const comReducao = temReducao(calculo);
  const colunas = comReducao ? 8 : 7;
  return (
    <div className="tabela__moldura">
      <table className="tabela tabela--catalogo tabela--linhas">
        <caption className="so-leitor">
          Catálogo no {NOME_REGIME[calculo.regime]},{' '}
          {porLote
            ? `a cada ${inteiro(catalogo.loteReferencia)} unidades`
            : `por unidade, com o total a cada ${inteiro(catalogo.loteReferencia)} unidades embaixo`}
        </caption>
        <thead>
          <tr>
            <th scope="col">Item</th>
            <th scope="col">Situação</th>
            <th scope="col" className="num">
              CBS <Dica termo="CBS">{DICAS_DO_CATALOGO.cbs}</Dica> + IBS <Dica termo="IBS">{DICAS_DO_CATALOGO.ibs}</Dica>
            </th>
            {comReducao && (
              <th scope="col" className="num">
                Redução <Dica termo="a redução">{DICAS_DO_CATALOGO.reducao}</Dica>
              </th>
            )}
            <th scope="col" className="num">
              Preço de venda
            </th>
            <th scope="col" className="num">
              Preço ao cliente <Dica termo="o preço ao cliente">{DICAS_DO_CATALOGO.precoCliente}</Dica>
            </th>
            <th scope="col" className="num">
              Margem <Dica termo="a margem">{DICAS_DO_CATALOGO.margem}</Dica>
            </th>
            <th scope="col">
              <span className="so-leitor">Ações</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {catalogo.itens.map((item) => {
            const linha = calculo.itens.find((c) => c.id === item.id);
            const erro = linha?.erros[0];
            const pendentes = pendentesDoItem(props.sugestoes, item.id);
            return (
              <Fragment key={item.id}>
                <Linha
                  item={item}
                  linha={linha}
                  aoExplicar={() => {
                    props.aoExplicar({ itemId: item.id, descricao: item.descricao, regime: calculo.regime });
                  }}
                  aoAlterarPreco={() => {
                    props.aoAlterarPreco(item);
                  }}
                  aoAlterar={() => {
                    props.aoAlterar(item);
                  }}
                  aoCorrigir={
                    linha && erro && precisaCorrigirClassificacao(linha)
                      ? () => {
                          props.aoCorrigir({ item, erro });
                        }
                      : null
                  }
                  aoSugerir={
                    papel === 'sugere'
                      ? (tipo) => {
                          props.aoSugerir({ item, tipo });
                        }
                      : null
                  }
                  semReducao={semReducaoNoDas(calculo.regime, item, linha)}
                  regime={calculo.regime}
                  idDaLinha={idDaLinha(item)}
                  porLote={porLote}
                  comReducao={comReducao}
                />
                {pendentes.length > 0 && (
                  <tr className="tabela__sugestoes">
                    <td colSpan={colunas}>
                      <SugestoesDoItem
                        sugestoes={pendentes}
                        item={item}
                        cnpj={catalogo.empresa.cnpj}
                        papel={papel}
                        aoDecidir={props.aoDecidir}
                      />
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row" className="tabela__item">
              <span className="tabela__nome">
                Total dos itens calculados, a cada {inteiro(catalogo.loteReferencia)} unidades
              </span>
              <span className="tabela__sub">
                <span className="num">{inteiro(totais.itensCalculados)}</span> de{' '}
                <span className="num">{inteiro(totais.itensCalculados + totais.itensComErro)}</span> itens
              </span>
              {/* UX-P7: o total diz quais itens ficaram fora e leva até a linha de cada um. */}
              {fora.length > 0 && (
                <span className="tabela__sub tabela__fora">
                  Fora das contas:{' '}
                  {fora.map((item, i) => (
                    <Fragment key={item.id}>
                      {i > 0 && ', '}
                      <button
                        type="button"
                        className="botao-texto"
                        onClick={() => {
                          const alvo = document.getElementById(idDaLinha(item));
                          alvo?.focus();
                          // O jsdom dos testes não tem scrollIntoView.
                          if (alvo !== null && 'scrollIntoView' in alvo) {
                            alvo.scrollIntoView({ block: 'center' });
                          }
                        }}
                      >
                        {item.descricao}
                      </button>
                    </Fragment>
                  ))}
                </span>
              )}
            </th>
            <td />
            <td data-rotulo="CBS + IBS" className="num">
              {reais(Number(totais.tributos.cbs) + Number(totais.tributos.ibs))}
              <span className="tabela__sub num">
                CBS {reais(totais.tributos.cbs)} + IBS {reais(totais.tributos.ibs)}
              </span>
            </td>
            {comReducao && <td />}
            <td />
            <td data-rotulo="Preço ao cliente" className="num dinheiro">
              {reais(totais.precoCliente)}
            </td>
            <td />
            <td />
          </tr>
        </tfoot>
      </table>
    </div>
  );
}
