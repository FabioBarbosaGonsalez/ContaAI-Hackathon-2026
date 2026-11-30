// Catálogo e impacto (inventário §2): "quanto de CBS/IBS cada item carrega e quanto sobra?".
//
// A tabela é o catálogo calculado num regime, um lote de referência por item. A troca de regime refaz o
// cálculo nos motores; nenhum número é refeito na tela. As ações de cada linha: explicar, alterar o preço
// e, na linha que precisa, corrigir a classificação. Desde a C3b2: cadastrar o item e, em cada linha, alterar e
// arquivar (CadastroDoItem.tsx).
//
// As sugestões do contador (3c-a, decisão F): o contador sugere o preço ou a classificação na linha do item (no lugar
// de "Preço" e de "Corrigir", que gravariam direto); as pendentes aparecem logo abaixo da linha do item, e o dono e o
// membro aceitam ou recusam ali (Sugestoes.tsx).

import { Fragment, useId, useState } from 'react';
import { catalogoVazio, useCalculo, useCatalogo, useGravacao } from '../dados/empresa.ts';
import { inteiro, ncm, noMeioDaFrase, porcentagem, reais, TRACO } from '../dados/formatar.ts';
import {
  abaixoDoAlvo,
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
import { AvisoDeGravar, Bloco, Carregando, FalhaNoBloco, ListaDePremissas, useBarreiraDeGravar } from './comum.tsx';
import { AlterarItem, CadastrarItem } from './CadastroDoItem.tsx';
import { AlterarPreco, CorrigirClassificacao, type PedidoDeCorrecao } from './Dialogos.tsx';
import { Explicacao, type PedidoDeExplicacao } from './Explicacao.tsx';
import { Sugerir, SugestoesDoItem, type PedidoDeSugestao, type TipoDaSugestao } from './Sugestoes.tsx';
import './telas.css';

const REGIMES: Regime[] = ['simples_tradicional', 'simples_hibrido'];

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
}

function Linha({ item, linha, aoExplicar, aoAlterarPreco, aoAlterar, aoCorrigir, aoSugerir, semReducao }: PropsLinha) {
  const margem = linha?.margemPct ?? null;
  const quebra = abaixoDoAlvo(margem, item.margemAlvoPct);
  const ok = linha !== undefined && calculado(linha);
  const impacto = impactoDaLinha(item, linha);
  return (
    <tr className={ok ? undefined : 'tabela__linha--pendente'}>
      <th scope="row" className="tabela__item">
        <span className="tabela__nome">{item.descricao}</span>
        <span className="tabela__sub">
          NCM <span className="num">{ncm(item.ncm)}</span> · classificação <span className="num">{item.cClassTrib}</span>
        </span>
      </th>
      <td data-rotulo="Situação" className="tabela__estado">
        <span className={`tabela__impacto${impacto.negativo ? ' negativo' : ''}`}>{impacto.frase}</span>
        {impacto.detalhe !== null && <span className="tabela__sub">{impacto.detalhe}</span>}
        {semReducao && (
          <>
            <span className="selo-premissa">Premissa a validar</span>
            <span className="tabela__sub">
              Contado sem a redução da classificação: confirme com o contador. O porquê está em Explicar.
            </span>
          </>
        )}
        {aoCorrigir && (
          <button
            type="button"
            className="botao-secundario tabela__corrigir"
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
      </td>
      <td data-rotulo="CBS" className="num">
        {reais(linha?.tributos.cbs)}
      </td>
      <td data-rotulo="IBS" className="num">
        {reais(linha?.tributos.ibs)}
      </td>
      <td data-rotulo="Redução" className="num">
        {porcentagem(linha?.reducaoPct)}
      </td>
      <td data-rotulo="Preço de venda" className="num">
        {reais(item.precoVenda)}
        <span className="tabela__sub">por {item.unidade}</span>
      </td>
      <td data-rotulo="Preço ao cliente" className="num dinheiro">
        {reais(linha?.precoCliente)}
      </td>
      <td data-rotulo="Margem" className={`num${quebra ? ' negativo' : ''}`}>
        {porcentagem(margem)}
        <span className="tabela__sub num">alvo {porcentagem(item.margemAlvoPct)}</span>
      </td>
      <td className="tabela__acoes">
        <button type="button" className="botao-texto" onClick={aoExplicar}>
          Explicar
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
            </button>
            <button
              type="button"
              className="botao-texto"
              onClick={() => {
                aoSugerir('classificacao');
              }}
            >
              Sugerir classificação
            </button>
          </>
        ) : (
          <button type="button" className="botao-texto" onClick={aoAlterarPreco}>
            Preço
          </button>
        )}
        <button type="button" className="botao-texto" onClick={aoAlterar}>
          Alterar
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
}) {
  const { catalogo, calculo, papel } = props;
  const { totais } = calculo;
  return (
    <div className="tabela__moldura">
      <table className="tabela tabela--catalogo tabela--linhas">
        <caption className="so-leitor">
          Catálogo no {NOME_REGIME[calculo.regime]}, a cada {inteiro(catalogo.loteReferencia)} unidades
        </caption>
        <thead>
          <tr>
            <th scope="col">Item</th>
            <th scope="col">Situação</th>
            <th scope="col" className="num">
              CBS
            </th>
            <th scope="col" className="num">
              IBS
            </th>
            <th scope="col" className="num">
              Redução
            </th>
            <th scope="col" className="num">
              Preço de venda
            </th>
            <th scope="col" className="num">
              Preço ao cliente
            </th>
            <th scope="col" className="num">
              Margem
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
                />
                {pendentes.length > 0 && (
                  <tr className="tabela__sugestoes">
                    <td colSpan={9}>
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
              <span className="tabela__nome">Total dos itens calculados</span>
              <span className="tabela__sub">
                <span className="num">{inteiro(totais.itensCalculados)}</span> de{' '}
                <span className="num">{inteiro(totais.itensCalculados + totais.itensComErro)}</span> itens
              </span>
            </th>
            <td />
            <td data-rotulo="CBS" className="num">
              {reais(totais.tributos.cbs)}
            </td>
            <td data-rotulo="IBS" className="num">
              {reais(totais.tributos.ibs)}
            </td>
            <td />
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
  const calculo = useCalculo(catalogo.dados, regime);
  const gravacao = useGravacao();
  const [explicacao, setExplicacao] = useState<PedidoDeExplicacao | null>(null);
  const [preco, setPreco] = useState<ItemCatalogo | null>(null);
  const [correcao, setCorrecao] = useState<PedidoDeCorrecao | null>(null);
  const [cadastrando, setCadastrando] = useState(false);
  const [alterando, setAlterando] = useState<ItemCatalogo | null>(null);
  const [salvo, setSalvo] = useState<string | null>(null);
  const [sugestao, setSugestao] = useState<PedidoDeSugestao | null>(null);
  const papelNasSugestoes = usePapelNasSugestoes();
  const sugestoes = useSugestoes();
  const idMotivo = useId();

  const barreira = useBarreiraDeGravar(gravacao);
  const abrirCadastro = () => {
    if (barreira.barrar()) {
      return;
    }
    setSalvo(null);
    setCadastrando(true);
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
    corpo = <FalhaNoBloco erro={catalogo.erro} aoTentar={catalogo.recarregar} />;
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
  } else if (calculo.erro !== undefined) {
    corpo = <FalhaNoBloco erro={calculo.erro} aoTentar={calculo.recarregar} />;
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
      {salvo !== null && (
        <p className="conta__salvo catalogo__salvo" role="status">
          {salvo}
        </p>
      )}
      <Bloco
        titulo="CBS e IBS por item"
        extra={
          catalogo.dados &&
          !vazio && (
            <span className="bloco__meta">
              A cada {inteiro(catalogo.dados.loteReferencia)} unidades, ao preço de venda atual
              {calculo.carregando && calculo.dados ? ' · recalculando…' : ''}
            </span>
          )
        }
      >
        {corpo}
        {papelNasSugestoes !== 'nenhum' && sugestoes.erro !== undefined && (
          <p className="gravar__motivo catalogo__motivo" role="alert">
            Não foi possível carregar as sugestões do contador.{' '}
            <button type="button" className="botao-texto" onClick={sugestoes.recarregar}>
              Tentar de novo
            </button>
          </p>
        )}
      </Bloco>
      {!vazio && (
        <Bloco titulo="Premissas do cálculo" className="catalogo__premissas">
          {calculo.dados === undefined ? <Carregando /> : <ListaDePremissas premissas={calculo.dados.premissas} compacta />}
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
