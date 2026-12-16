// Catálogo e impacto (inventário §2): "quanto de CBS/IBS cada item carrega e quanto sobra?".
//
// A tabela é o catálogo calculado num regime, um lote de referência por item. Os dois regimes são calculados nos
// motores, e o bloco "Tradicional × híbrido" (UX-P2) os põe lado a lado, com somas dos valores que a tabela mostra;
// nenhuma alíquota é refeita na tela. A troca de regime só escolhe a tabela. As ações de cada linha: explicar
// ("Por que esse valor?"), mudar o preço e, na linha que precisa, corrigir a classificação, que ali é a ação
// principal (UX-P6). Desde a C3b2: cadastrar o item e, em cada linha, editar o cadastro e arquivar
// (CadastroDoItem.tsx).
//
// As sugestões do contador (3c-a, decisão F): o contador sugere o preço ou a classificação na linha do item (no lugar
// de "Mudar preço" e de "Corrigir", que gravariam direto); as pendentes aparecem logo abaixo da linha do item, e o
// dono e o membro aceitam ou recusam ali (Sugestoes.tsx).

import { Fragment, useId, useState } from 'react';
import { catalogoVazio, useCalculo, useCatalogo, useGravacao } from '../dados/empresa.ts';
import { inteiro, ncm, noMeioDaFrase, porcentagem, reais, reaisPorUnidade, TRACO } from '../dados/formatar.ts';
import {
  abaixoDoAlvo,
  antesDaComparacao,
  calculado,
  estadoEmPalavras,
  NOME_REGIME,
  precisaCorrigirClassificacao,
  semReducaoNoDas,
  type Carrinho,
  type Catalogo as DadosCatalogo,
  type ItemCalculado,
  type ItemCatalogo,
  type Regime,
} from '../dados/pedidos.ts';
import {
  pendentesDoItem,
  usePapelNasSugestoes,
  useSugestoes,
  type PapelNasSugestoes,
  type Sugestoes,
} from '../dados/sugestoes.ts';
import { Link } from '../shell/navegacao.tsx';
import { Pagina } from '../shell/Pagina.tsx';
import {
  AvisoDeGravar,
  Bloco,
  Carregando,
  ComoCalculamos,
  Dica,
  FalhaDaRecarga,
  FalhaDasSugestoes,
  FalhaNoBloco,
  SemCalculo,
  useBarreiraDeGravar,
} from './comum.tsx';
import { AlterarItem, CadastrarItem } from './CadastroDoItem.tsx';
import { AlterarPreco, CorrigirClassificacao, type PedidoDeCorrecao } from './Dialogos.tsx';
import { Explicacao, type PedidoDeExplicacao } from './Explicacao.tsx';
import { ACAO_EDITAR_CADASTRO, ACAO_EXPLICAR, ACAO_MUDAR_PRECO } from './regrasDoCatalogo.ts';
import { Sugerir, SugestoesDoItem, type PedidoDeSugestao, type TipoDaSugestao } from './Sugestoes.tsx';
import './telas.css';

const REGIMES: Regime[] = ['simples_tradicional', 'simples_hibrido'];
/** O bloco da tabela, onde fica a falha do cálculo; as premissas apontam para ele quando o cálculo falha. */
const TITULO_DA_TABELA = 'CBS e IBS por item';

/** Soma em centavos dos valores como a tela os mostra (app-screens §2.1: totais das partes exibidas). */
function centavos(valor: string | null | undefined): number {
  return valor ? Math.round(Number(valor) * 100) : 0;
}

/** A carga de CBS e IBS de uma linha, somada dos dois valores exibidos. */
export function cargaDaLinha(linha: Pick<ItemCalculado, 'tributos'>): number | null {
  const { cbs, ibs } = linha.tributos;
  return cbs === null && ibs === null ? null : centavos(cbs) + centavos(ibs);
}

/**
 * O valor de uma linha por unidade (UX-P7): o total do lote dividido pela quantidade do lote, sem arredondar de novo
 * (com o lote de 100 e o total em centavos, cabe nas 4 casas de `reaisPorUnidade`). É só a conta da tela para ler o
 * mesmo valor por unidade, como o preço de venda; nenhum tributo é refeito.
 */
export function porUnidade(total: string | null | undefined, quantidade: string): number | null {
  const q = Number(quantidade);
  if (total === null || total === undefined || total === '' || !Number.isFinite(q) || q <= 0) {
    return null;
  }
  const t = Number(total);
  return Number.isFinite(t) ? t / q : null;
}

/** Os itens do catálogo que ficaram fora do total (UX-P7): sem linha no cálculo, ou com a linha não calculada. */
export function itensForaDasContas(catalogo: DadosCatalogo, calculo: Carrinho): ItemCatalogo[] {
  return catalogo.itens.filter((item) => {
    const linha = calculo.itens.find((c) => c.id === item.id);
    return linha === undefined || !calculado(linha);
  });
}

/**
 * As dicas dos cabeçalhos (UX-P7). As frases seguem a conta do backend (app/precificacao/carrinho.py): o preço ao
 * cliente é o preço de venda no tradicional e o preço mais a CBS e o IBS no híbrido; a margem é o que sobra do preço de
 * venda depois do custo (e, no tradicional, da CBS e do IBS), sobre o preço ao cliente.
 */
export const DICAS_DO_CATALOGO = {
  cbs:
    'A CBS é o tributo federal da reforma tributária. No Simples tradicional, ela fica dentro do DAS; no híbrido, vem ' +
    'destacada na nota. O valor é o da calculadora oficial.',
  ibs:
    'O IBS é o tributo dos estados e municípios na reforma tributária. Como a CBS, fica dentro do DAS no Simples ' +
    'tradicional e vem destacado na nota no híbrido.',
  reducao:
    'Quanto a classificação do item reduz a alíquota cheia da CBS e do IBS. 100% quer dizer alíquota zero.',
  precoCliente:
    'O que o cliente paga. No Simples tradicional, é o preço de venda, com a CBS e o IBS dentro. No híbrido, é o ' +
    'preço de venda mais a CBS e o IBS da nota.',
  margem:
    'O que sobra do preço de venda depois do custo e, no tradicional, da CBS e do IBS, em porcentagem do preço ao ' +
    'cliente. O restante do DAS (IRPJ, CSLL, CPP etc.) não entra: depois dele, a margem é menor. Embaixo, o alvo ' +
    'do item.',
} as const;

/**
 * O achado da tela: o item que mais carrega CBS e IBS, e os itens com redução aplicada. Se o que mais carrega foi
 * contado sem a redução da classificação (`semReducao`, C8), a frase diz que isso é premissa a validar.
 */
export function achadoDoCatalogo(
  calculo: Carrinho,
  lote: number,
  semReducao: ReadonlySet<string> = new Set(),
): string | null {
  const comCarga = calculo.itens
    .filter(calculado)
    .map((linha) => ({ linha, carga: cargaDaLinha(linha) }))
    .filter((x): x is { linha: ItemCalculado; carga: number } => x.carga !== null);
  if (comCarga.length === 0) {
    return null;
  }
  const maior = comCarga.reduce((a, b) => (b.carga > a.carga ? b : a));
  const frases = [
    `No ${NOME_REGIME[calculo.regime]}, ${noMeioDaFrase(maior.linha.descricao)} é o que mais carrega: ${reais(
      maior.carga / 100,
    )} de CBS e IBS a cada ${inteiro(lote)} unidades${
      semReducao.has(maior.linha.id) ? ', contado sem a redução da classificação (premissa a validar)' : ''
    }.`,
  ];
  const reduzidos = calculo.itens.filter((i) => i.reducaoPct !== null && i.reducaoPct !== undefined && Number(i.reducaoPct) > 0);
  if (reduzidos.length > 0) {
    frases.push(
      `Com redução de alíquota: ${reduzidos.map((i) => `${noMeioDaFrase(i.descricao)} (${porcentagem(i.reducaoPct)})`).join(', ')}.`,
    );
  }
  return frases.join(' ');
}

/** Os itens do catálogo calculados sem a redução da classificação (C8). */
export function itensSemReducao(catalogo: Pick<DadosCatalogo, 'itens'>, calculo: Carrinho): Set<string> {
  return new Set(
    catalogo.itens
      .filter((item) => semReducaoNoDas(calculo.regime, item, calculo.itens.find((c) => c.id === item.id)))
      .map((item) => item.id),
  );
}

/**
 * Os dois regimes lado a lado (UX-P2), só com os itens calculados nos dois: somar um item que só um dos regimes
 * calculou compararia catálogos diferentes. Os valores são somas, em centavos, dos que a tabela mostra; o crédito
 * do cliente empresa é o CBS e IBS da linha, a mesma regra do contrato da tela Regime (LC 214/2025, art. 47, §9º, II,
 * no tradicional; o destacado na nota, no híbrido).
 */
export interface LadoDaComparacao {
  precoCliente: number;
  creditoCliente: number;
  abaixoDoAlvo: number;
}

export interface ComparacaoDoCatalogo {
  itens: number;
  /** Os itens que um dos regimes não calculou, fora das somas. */
  fora: string[];
  tradicional: LadoDaComparacao;
  hibrido: LadoDaComparacao;
}

export function comparacaoDoCatalogo(
  catalogo: Pick<DadosCatalogo, 'itens'>,
  tradicional: Carrinho,
  hibrido: Carrinho,
): ComparacaoDoCatalogo {
  const lado = (): LadoDaComparacao => ({ precoCliente: 0, creditoCliente: 0, abaixoDoAlvo: 0 });
  const resultado: ComparacaoDoCatalogo = { itens: 0, fora: [], tradicional: lado(), hibrido: lado() };
  for (const item of catalogo.itens) {
    const t = tradicional.itens.find((l) => l.id === item.id);
    const h = hibrido.itens.find((l) => l.id === item.id);
    if (t === undefined || h === undefined || !calculado(t) || !calculado(h)) {
      resultado.fora.push(item.descricao);
      continue;
    }
    resultado.itens += 1;
    for (const [soma, linha] of [
      [resultado.tradicional, t],
      [resultado.hibrido, h],
    ] as const) {
      soma.precoCliente += centavos(linha.precoCliente);
      soma.creditoCliente += cargaDaLinha(linha) ?? 0;
      soma.abaixoDoAlvo += abaixoDoAlvo(linha.margemPct ?? null, item.margemAlvoPct) ? 1 : 0;
    }
  }
  return resultado;
}

/**
 * A premissa de preço do Catálogo (B2 do teste da demo): o preço de venda fica o mesmo nos dois regimes, e no híbrido
 * a CBS e o IBS vão por fora (app/precificacao/carrinho.py). A tela Regime usa a outra (o mesmo total ao cliente).
 */
export const PREMISSA_DE_PRECO_DO_CATALOGO =
  'o preço de venda fica o mesmo, e no híbrido a CBS e o IBS vão por fora, somados ao preço. O cliente paga mais, e ' +
  'a margem do híbrido supõe que ele aceite pagar.';

/** O veredito em frase: quanto o cliente paga a mais no híbrido e quanto de crédito leva, se for empresa. */
export function fraseDaComparacao(c: ComparacaoDoCatalogo, lote: number): string {
  const diferenca = c.hibrido.precoCliente - c.tradicional.precoCliente;
  const quantos = c.itens === 1 ? 'pelo item' : `pelos ${inteiro(c.itens)} itens`;
  const itens = `${quantos} (${inteiro(lote)} unidades de cada)`;
  const preco =
    diferenca > 0
      ? `No híbrido, o cliente paga ${reais(diferenca / 100)} a mais ${itens}, ` +
        'porque o CBS e o IBS vão destacados na nota.'
      : `O cliente paga o mesmo nos dois regimes ${itens}.`;
  const creditoHibrido = reais(c.hibrido.creditoCliente / 100);
  const creditoTradicional = reais(c.tradicional.creditoCliente / 100);
  return (
    `${preco} Se o cliente for empresa, ele usa ${creditoHibrido} de crédito no híbrido, ` +
    `contra ${creditoTradicional} no tradicional; o consumidor final não usa crédito.`
  );
}

function Comparacao({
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

/** O impacto do item em palavras, antes dos números (ADR 0021, etapa 4): a margem contra o alvo e a redução. */
export interface Impacto {
  frase: string;
  negativo: boolean;
  detalhe: string | null;
}

export function impactoDaLinha(
  item: Pick<ItemCatalogo, 'margemAlvoPct'>,
  linha: Pick<ItemCalculado, 'estado' | 'erros' | 'motivoEstado' | 'margemPct' | 'reducaoPct'> | undefined,
): Impacto {
  if (linha === undefined) {
    return { frase: TRACO, negativo: false, detalhe: null };
  }
  if (!calculado(linha)) {
    return { frase: estadoEmPalavras(linha), negativo: true, detalhe: null };
  }
  const reducao = linha.reducaoPct === null || linha.reducaoPct === undefined ? 0 : Number(linha.reducaoPct);
  const detalhe =
    reducao >= 100
      ? 'Alíquota zerada (redução de 100%)'
      : reducao > 0
        ? `Alíquota reduzida em ${porcentagem(reducao)}`
        : null;
  if (linha.margemPct === null || linha.margemPct === undefined) {
    return { frase: 'Margem não calculada', negativo: false, detalhe };
  }
  if (abaixoDoAlvo(linha.margemPct, item.margemAlvoPct)) {
    return { frase: 'Margem abaixo do alvo', negativo: true, detalhe };
  }
  const acima = Number(linha.margemPct) > Number(item.margemAlvoPct);
  return { frase: acima ? 'Margem acima do alvo' : 'Margem no alvo', negativo: false, detalhe };
}

function Seletor({ regime, aoTrocar }: { regime: Regime; aoTrocar: (r: Regime) => void }) {
  return (
    <div className="segmentado" role="group" aria-label="Regime do cálculo">
      {REGIMES.map((r) => (
        <button
          key={r}
          type="button"
          className="segmentado__opcao"
          aria-pressed={r === regime}
          onClick={() => {
            aoTrocar(r);
          }}
        >
          {NOME_REGIME[r]}
        </button>
      ))}
    </div>
  );
}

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

/** CST do Imposto Seletivo sem nova incidência (a revenda; backend, CST_IS_SEM_INCIDENCIA). */
const CST_IS_SEM_INCIDENCIA = '200';

/**
 * O Imposto Seletivo do item sujeito a ele (B4 do teste da demo): a página inicial promete o IS de cada item, e as
 * premissas citam a alíquota. O valor é o da calculadora oficial; na revenda (CST 200), ele sai zero.
 */
export function fraseDoSeletivo(
  item: Pick<ItemCatalogo, 'impostoSeletivo'>,
  linha: Pick<ItemCalculado, 'tributos'>,
): string {
  const valor = reais(linha.tributos.impostoSeletivo ?? '0');
  return item.impostoSeletivo?.cst === CST_IS_SEM_INCIDENCIA
    ? `Imposto Seletivo: ${valor}. Na revenda não há nova incidência do imposto.`
    : `Imposto Seletivo: ${valor}.`;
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

/** A coluna "Redução" só aparece quando algum item tem redução; sem nenhuma, era uma coluna inteira de "—". */
export function temReducao(calculo: Carrinho): boolean {
  return calculo.itens.some((l) => Number(l.reducaoPct ?? 0) > 0);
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
  // botões com o leitor de tela. O nome continua o texto visível; o item vai na descrição.
  const idDoNome = `${idDaLinha}-nome`;
  return (
    <tr className={ok ? undefined : 'tabela__linha--pendente'}>
      <th scope="row" className="tabela__item" id={idDaLinha} tabIndex={-1}>
        <span className="tabela__nome" id={idDoNome}>
          {item.descricao}
        </span>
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
        <span className="tabela__sub num">alvo {porcentagem(item.margemAlvoPct)}</span>
      </td>
      {/* UX-P6: na linha com erro, corrigir a classificação é a ação principal da linha: a primeira e a única em
          pílula (a secundária, porque o botão principal é um por tela). Os nomes dizem o que cada ação faz, e elas
          ficam uma embaixo da outra. */}
      <td className="tabela__acoes tabela__acoes--empilhadas">
        {aoCorrigir && (
          <button
            type="button"
            className="botao-secundario"
            aria-describedby={idDoNome}
            onClick={
              aoSugerir
                ? () => {
                    aoSugerir('classificacao');
                  }
                : aoCorrigir
            }
          >
            {aoSugerir ? 'Sugerir a correção' : 'Corrigir'}
          </button>
        )}
        <button type="button" className="botao-texto" aria-describedby={idDoNome} onClick={aoExplicar}>
          {ACAO_EXPLICAR}
        </button>
        {aoSugerir ? (
          <>
            <button
              type="button"
              className="botao-texto"
              aria-describedby={idDoNome}
              onClick={() => {
                aoSugerir('preco');
              }}
            >
              Sugerir preço
            </button>
            {/* Na linha com erro, "Sugerir a correção" já é a sugestão da classificação. */}
            {!aoCorrigir && (
              <button
                type="button"
                className="botao-texto"
                aria-describedby={idDoNome}
                onClick={() => {
                  aoSugerir('classificacao');
                }}
              >
                Sugerir classificação
              </button>
            )}
          </>
        ) : (
          <button type="button" className="botao-texto" aria-describedby={idDoNome} onClick={aoAlterarPreco}>
            {ACAO_MUDAR_PRECO}
          </button>
        )}
        <button type="button" className="botao-texto" aria-describedby={idDoNome} onClick={aoAlterar}>
          {ACAO_EDITAR_CADASTRO}
        </button>
      </td>
    </tr>
  );
}

function Tabela(props: {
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

export function Catalogo() {
  const catalogo = useCatalogo();
  const [escolhido, setEscolhido] = useState<Regime | null>(null);
  const regime = escolhido ?? catalogo.dados?.empresa.regimeAtual ?? null;
  // Os dois regimes são calculados juntos para a comparação (UX-P2); a tabela mostra o escolhido. Antes de 2027 não há
  // lado tradicional para comparar, e só o regime escolhido é calculado.
  const comparavel = catalogo.dados !== undefined && !antesDaComparacao(catalogo.dados);
  const calculoTradicional = useCalculo(
    catalogo.dados,
    comparavel || regime === 'simples_tradicional' ? 'simples_tradicional' : null,
  );
  const calculoHibrido = useCalculo(
    catalogo.dados,
    comparavel || regime === 'simples_hibrido' ? 'simples_hibrido' : null,
  );
  const calculo = regime === 'simples_hibrido' ? calculoHibrido : calculoTradicional;
  const outroCalculo = regime === 'simples_hibrido' ? calculoTradicional : calculoHibrido;
  const gravacao = useGravacao();
  const [explicacao, setExplicacao] = useState<PedidoDeExplicacao | null>(null);
  const [preco, setPreco] = useState<ItemCatalogo | null>(null);
  const [correcao, setCorrecao] = useState<PedidoDeCorrecao | null>(null);
  const [cadastrando, setCadastrando] = useState(false);
  const [alterando, setAlterando] = useState<ItemCatalogo | null>(null);
  const [salvo, setSalvo] = useState<string | null>(null);
  const [sugestao, setSugestao] = useState<PedidoDeSugestao | null>(null);
  const [porLote, setPorLote] = useState(false);
  const papelNasSugestoes = usePapelNasSugestoes();
  const sugestoes = useSugestoes();
  const idMotivo = useId();

  const barreira = useBarreiraDeGravar(gravacao);
  const abrirCadastro = () => {
    const abrir = () => {
      setSalvo(null);
      setCadastrando(true);
    };
    if (!barreira.barrar(undefined, abrir)) {
      abrir();
    }
  };

  const depoisDeGravar = (frase: string) => {
    setSalvo(frase);
    catalogo.recarregar();
  };

  const achado =
    calculo.dados && catalogo.dados
      ? achadoDoCatalogo(calculo.dados, catalogo.dados.loteReferencia, itensSemReducao(catalogo.dados, calculo.dados))
      : null;
  // A empresa nova, sem itens (C3a): não há cálculo, e a frase de simulação é a descrição do cenário.
  const vazio = catalogoVazio(catalogo.dados);
  const subtitulo = calculo.dados?.avisoSimulacao ?? (vazio ? catalogo.dados?.cenario.descricao : undefined);

  let corpo;
  if (catalogo.erro !== undefined && catalogo.dados === undefined) {
    corpo = <FalhaNoBloco erro={catalogo.erro} aoTentar={catalogo.recarregar} tentando={catalogo.carregando} />;
  } else if (vazio && catalogo.dados) {
    corpo = (
      <div className="vazio">
        <p className="vazio__titulo">Nenhum item no catálogo ainda.</p>
        <p className="texto-suave">
          Com os itens cadastrados, esta tabela mostra quanto de CBS e IBS cada um carrega, a cada{' '}
          {inteiro(catalogo.dados.loteReferencia)} unidades, e quanto sobra de margem. Para começar, cadastre o primeiro
          item aqui ou importe uma nota de compra: os itens dela viram cadastro com o custo da nota.
        </p>
        <p className="vazio__acoes">
          <button
            type="button"
            className="botao-principal"
            aria-describedby={gravacao.pode ? undefined : idMotivo}
            onClick={abrirCadastro}
          >
            Cadastrar o primeiro item
          </button>
          <Link para="/notas" className="botao-secundario">
            Importar uma nota
          </Link>
        </p>
      </div>
    );
  } else if (calculo.erro !== undefined && calculo.dados === undefined) {
    corpo = <FalhaNoBloco erro={calculo.erro} aoTentar={calculo.recarregar} tentando={calculo.carregando} />;
  } else if (catalogo.dados === undefined || calculo.dados === undefined) {
    corpo = <Carregando linhas={6} />;
  } else {
    corpo = (
      <Tabela
        catalogo={catalogo.dados}
        calculo={calculo.dados}
        aoExplicar={setExplicacao}
        aoAlterarPreco={setPreco}
        aoAlterar={setAlterando}
        aoCorrigir={setCorrecao}
        sugestoes={sugestoes.dados}
        papel={papelNasSugestoes}
        aoSugerir={(p) => {
          setSalvo(null);
          setSugestao(p);
        }}
        aoDecidir={(frase) => {
          depoisDeGravar(frase);
          sugestoes.recarregar();
        }}
        porLote={porLote}
      />
    );
  }

  return (
    <Pagina titulo="Catálogo" {...(subtitulo ? { subtitulo } : {})}>
      <div className="catalogo__topo">
        {achado !== null ? <p className="achado achado--linha">{achado}</p> : <span />}
        <div className="catalogo__comandos">
          {regime && !vazio && <Seletor regime={regime} aoTrocar={setEscolhido} />}
          {catalogo.dados && !vazio && (
            <button
              type="button"
              className="botao-principal"
              aria-describedby={gravacao.pode ? undefined : idMotivo}
              onClick={abrirCadastro}
            >
              Cadastrar item
            </button>
          )}
        </div>
      </div>
      {catalogo.dados && (
        <AvisoDeGravar gravacao={gravacao} tentou={barreira.tentou} id={idMotivo} className="catalogo__motivo" />
      )}
      {/* Já na tela antes da frase: uma região viva que nasce com o texto nem sempre é lida (#183). */}
      <p className={salvo === null ? 'so-leitor catalogo__salvo' : 'conta__salvo catalogo__salvo'} role="status">
        {salvo}
      </p>
      {/* A falha do regime da tabela já aparece na tabela: a comparação some, para a falha não ser dita duas vezes. */}
      {catalogo.dados && comparavel && !vazio && calculo.erro === undefined && (
        <Bloco titulo="Tradicional × híbrido" className="catalogo__comparacao">
          {outroCalculo.erro !== undefined ? (
            <FalhaNoBloco
              erro={outroCalculo.erro}
              aoTentar={outroCalculo.recarregar}
              tentando={outroCalculo.carregando}
            />
          ) : calculoTradicional.dados === undefined || calculoHibrido.dados === undefined ? (
            <Carregando linhas={3} />
          ) : (
            <Comparacao
              catalogo={catalogo.dados}
              tradicional={calculoTradicional.dados}
              hibrido={calculoHibrido.dados}
            />
          )}
        </Bloco>
      )}
      <Bloco
        titulo={TITULO_DA_TABELA}
        extra={
          catalogo.dados &&
          !vazio && (
            <span className="bloco__meta catalogo__medida">
              <span className="segmentado segmentado--pequeno" role="group" aria-label="Valores da tabela">
                <button
                  type="button"
                  className="segmentado__opcao"
                  aria-pressed={!porLote}
                  onClick={() => {
                    setPorLote(false);
                  }}
                >
                  Por unidade
                </button>
                <button
                  type="button"
                  className="segmentado__opcao"
                  aria-pressed={porLote}
                  onClick={() => {
                    setPorLote(true);
                  }}
                >
                  A cada {inteiro(catalogo.dados.loteReferencia)}
                </button>
              </span>
              ao preço de venda atual
              {calculo.carregando && calculo.dados ? ' · recalculando…' : ''}
            </span>
          )
        }
      >
        <FalhaDaRecarga recurso={catalogo} polida />
        <FalhaDaRecarga recurso={calculo} />
        {corpo}
        {papelNasSugestoes !== 'nenhum' && sugestoes.erro !== undefined && (
          <FalhaDasSugestoes sugestoes={sugestoes} className="gravar__motivo catalogo__motivo" />
        )}
      </Bloco>
      {!vazio && (
        <Bloco titulo="Premissas do cálculo" className="catalogo__premissas">
          {calculo.dados !== undefined ? (
            <ComoCalculamos premissas={calculo.dados.premissas} />
          ) : calculo.erro !== undefined || (catalogo.erro !== undefined && catalogo.dados === undefined) ? (
            // A falha (do cálculo, ou do catálogo de que ele depende) está na tabela: as premissas apontam para lá.
            <SemCalculo onde={TITULO_DA_TABELA} />
          ) : (
            <Carregando />
          )}
        </Bloco>
      )}
      <CadastrarItem
        aberto={cadastrando}
        catalogo={catalogo.dados}
        origem={null}
        aoFechar={() => {
          setCadastrando(false);
        }}
        aoCadastrado={(item) => {
          setCadastrando(false);
          depoisDeGravar(`Item cadastrado: ${item.descricao}.`);
        }}
      />
      {catalogo.dados && (
        <AlterarItem
          item={alterando}
          cnpj={catalogo.dados.empresa.cnpj}
          aoFechar={() => {
            setAlterando(null);
          }}
          aoAlterado={(item) => {
            setAlterando(null);
            depoisDeGravar(`Item salvo: ${item.descricao}.`);
          }}
          aoArquivado={(item) => {
            setAlterando(null);
            depoisDeGravar(`Item arquivado: ${item.descricao}. O histórico dele continua guardado.`);
          }}
        />
      )}
      <Explicacao
        pedido={explicacao}
        aoFechar={() => {
          setExplicacao(null);
        }}
      />
      <AlterarPreco
        item={preco}
        aoFechar={() => {
          setPreco(null);
        }}
        aoGravar={catalogo.recarregar}
      />
      {catalogo.dados && papelNasSugestoes === 'sugere' && (
        <Sugerir
          pedido={sugestao}
          catalogo={catalogo.dados}
          aoFechar={() => {
            setSugestao(null);
          }}
          aoSugerido={(frase) => {
            setSalvo(frase);
            sugestoes.recarregar();
          }}
        />
      )}
      {catalogo.dados && (
        <CorrigirClassificacao
          pedido={correcao}
          catalogo={catalogo.dados}
          aoFechar={() => {
            setCorrecao(null);
          }}
          aoGravar={catalogo.recarregar}
        />
      )}
    </Pagina>
  );
}
