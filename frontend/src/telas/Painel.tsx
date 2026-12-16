// Painel do negócio (inventário §2): "qual item está perdendo margem e o que eu faço?".
//
// Na ordem do redesenho (ADR 0021, etapa 3), para o dono que abre o app e quer saber o que mudou e o que fazer:
// 1. a faixa de situação no topo (etapa 8, #131): quantos produtos dão o lucro da meta, quantos precisam de preço novo e
//    quantos têm o cadastro incompleto. Só contagens que a API já entrega (o catálogo e o cálculo); nenhuma série no
//    tempo, porque a API não tem histórico;
// 2. "O que fazer agora" (#130): a frase simples, a barra do lucro contra a meta, o preço de hoje ao lado do preço da
//    meta e o campo do novo preço, que a pessoa digita (#129). Sem alerta aberto, o bloco diz isso e o caminho para
//    importar a próxima nota;
// 3. ao lado, "Meus produtos" (#132), a última nota de compra e o cadastro a corrigir (a carne com a NCM que não
//    combina);
// 4. a margem de cada item contra o alvo, e as premissas da simulação.
//
// A empresa nova, sem itens (C3a, ADR 0018): não há margem nem cálculo (o carrinho pede pelo menos um item). O Painel
// diz isso no lugar das margens e mostra a empresa cadastrada e a última nota.
//
// As sugestões do contador (3c-a, decisão F): na conta, quantas estão pendentes, com o caminho ao Catálogo, onde o dono e
// o membro aceitam ou recusam na linha do item. O contador vê quantas das dele esperam.
//
// Um fato, uma variável: a margem do alerta e a da linha do item saem do mesmo cálculo do backend
// (test_tela.py::test_a_tela_refaz_a_margem_do_alerta_so_com_o_catalogo).

import { useId, useState } from 'react';
import { chamar } from '../api/cliente.ts';
import { ErroApi } from '../api/problema.ts';
import {
  catalogoVazio,
  useAlertasAbertos,
  useCalculo,
  useCatalogo,
  useEmpresaDaTela,
  useNotas,
} from '../dados/empresa.ts';
import {
  cnpj,
  dataDoDocumento,
  diaPorExtenso,
  inteiro,
  noMeioDaFrase,
  porcentagem,
  reais,
  saudacao,
} from '../dados/formatar.ts';
import {
  abaixoDoAlvo,
  estadoEmPalavras,
  NOME_REGIME,
  precisaCorrigirClassificacao,
  situacaoDoItem,
  ultimaNota,
  type Alerta,
  type SituacaoDoItem,
  type Carrinho,
  type Catalogo,
} from '../dados/pedidos.ts';
import { quantasPendentes, sugestoesEmPalavras, usePapelNasSugestoes, useSugestoes } from '../dados/sugestoes.ts';
import { useSessao } from '../sessao/contexto.tsx';
import { useOrientacao } from '../sessao/ganchos.ts';
import { useAbrirChat } from '../shell/abrirChat.ts';
import { Icone } from '../shell/Icones.tsx';
import { Link } from '../shell/navegacao.tsx';
import { Pagina } from '../shell/Pagina.tsx';
import { ROTA_DA_EMPRESA, type Caminho } from '../shell/rotas.ts';
import {
  Bloco,
  Carregando,
  ComoCalculamos,
  escalaDeMargens,
  FalhaDaRecarga,
  FalhaDasSugestoes,
  FalhaNoBloco,
  MargemContraAlvo,
  SemCalculo,
} from './comum.tsx';
import { CorrigirClassificacao, type PedidoDeCorrecao } from './Dialogos.tsx';
import { BotaoDesfazer, EfeitoDoPreco, NovoPreco } from './precoAplicado.tsx';
import { Explicacao, type PedidoDeExplicacao } from './Explicacao.tsx';
import './empresa.css';
import './telas.css';

/**
 * A frase simples do alerta (etapa 8, #130), montada só com os números do alerta: o que aconteceu com o custo e o que
 * isso fez com o lucro. "O custo de cerveja de malte, lata 350 ml subiu de R$ 2,60 para R$ 3,05. Seu lucro caiu de
 * 24,12% para 11,19%."
 */
export function frasePrincipal(a: Alerta): string {
  const custoAntes = Number(a.custoAnterior);
  const custoAgora = Number(a.custoNovo);
  const verbo = custoAgora > custoAntes ? 'subiu' : custoAgora < custoAntes ? 'caiu' : 'ficou';
  const custo =
    verbo === 'ficou'
      ? `O custo de ${noMeioDaFrase(a.descricaoItem)} ficou em ${reais(a.custoNovo)}.`
      : `O custo de ${noMeioDaFrase(a.descricaoItem)} ${verbo} de ${reais(a.custoAnterior)} para ${reais(a.custoNovo)}.`;
  const lucroAntes = Number(a.margemAntesPct);
  const lucroAgora = Number(a.margemDepoisPct);
  const lucro =
    lucroAgora === lucroAntes
      ? `Seu lucro ficou em ${porcentagem(a.margemDepoisPct)}.`
      : `Seu lucro ${lucroAgora < lucroAntes ? 'caiu' : 'subiu'} de ${porcentagem(a.margemAntesPct)} para ${porcentagem(
          a.margemDepoisPct,
        )}.`;
  return `${custo} ${lucro}`;
}

/**
 * A imagem do produto (etapa 8). As fotos dos itens (#133) ainda não existem: por enquanto, o mesmo ícone neutro para
 * todos, nunca a foto de outro produto. Decorativa: o nome do item está ao lado.
 */
export function ImagemDoProduto({ pequena = false }: { pequena?: boolean }) {
  return (
    <span className={pequena ? 'produto-imagem produto-imagem--pequena' : 'produto-imagem'} aria-hidden="true">
      <Icone nome="produtos" />
    </span>
  );
}

/**
 * O lucro contra a meta, numa barra (etapa 8, #130): a barra é o lucro de hoje, o traço é a meta. A escala vai do zero
 * ao maior valor entre o lucro de antes, o de hoje e a meta. SVG com atributos, sem `style` (CSP).
 */
function BarraDaMeta({ alerta }: { alerta: Alerta }) {
  const agora = Number(alerta.margemDepoisPct);
  const meta = Number(alerta.margemAlvoPct);
  const escala = escalaDeMargens([alerta.margemAntesPct, alerta.margemDepoisPct, alerta.margemAlvoPct]);
  const x = (pct: number) => Math.max(0, Math.min(100, (pct / escala) * 100));
  const abaixo = agora < meta;
  return (
    <div className="barra-meta">
      <svg
        className="barra-meta__grafico"
        viewBox="0 0 100 12"
        preserveAspectRatio="none"
        width="100%"
        height="12"
        role="img"
        aria-label={`Lucro de ${porcentagem(alerta.margemDepoisPct)} contra a meta de ${porcentagem(alerta.margemAlvoPct)}`}
      >
        <rect x="0" y="2" width="100" height="8" rx="4" className="barra-meta__trilho" />
        <rect
          x="0"
          y="2"
          width={x(agora)}
          height="8"
          rx="4"
          className={abaixo ? 'barra-meta__lucro barra-meta__lucro--abaixo' : 'barra-meta__lucro'}
        />
        <rect x={x(meta) - 0.4} y="0" width="0.8" height="12" className="barra-meta__alvo" />
      </svg>
      <p className="barra-meta__legenda" aria-hidden="true">
        <span>
          Lucro hoje <strong className={`num${abaixo ? ' negativo' : ''}`}>{porcentagem(alerta.margemDepoisPct)}</strong>
        </span>
        <span>
          Sua meta <strong className="num">{porcentagem(alerta.margemAlvoPct)}</strong>
        </span>
      </p>
    </div>
  );
}

/** O preço que o "Aplicar" do Painel acabou de lançar (melhoria 4): o efeito na margem e o "Desfazer". */
interface Aplicado {
  alerta: Alerta;
  anterior: string;
  novo: string;
  desfeito: boolean;
}

interface PropsAlerta {
  alerta: Alerta;
  outros: Alerta[];
  aoAplicado: (aplicado: Aplicado) => void;
  aoExplicar: (pedido: PedidoDeExplicacao) => void;
}

function AlertaPrincipal({ alerta, outros, aoAplicado, aoExplicar }: PropsAlerta) {
  const { api } = useSessao();
  const [falha, setFalha] = useState<string | null>(null);

  // O preço que a pessoa digitou (etapa 8, #129): o alerta fica resolvido com ele, e não com o sugerido.
  const aplicar = async (valor: string) => {
    setFalha(null);
    try {
      const { dados } = await chamar(
        api.POST('/alertas/{alerta_id}/aplicar', {
          params: { path: { alerta_id: alerta.id } },
          body: { valorUnitario: valor },
        }),
      );
      aoAplicado({ alerta, anterior: dados.precoAnterior, novo: dados.precoNovo, desfeito: false });
    } catch (erro) {
      setFalha(erro instanceof ErroApi ? erro.message : 'Não foi possível mudar o preço.');
    }
  };

  return (
    <>
      <div className="agora__produto">
        <ImagemDoProduto />
        <div className="agora__texto">
          <h3 className="agora__nome">{alerta.descricaoItem}</h3>
          <p className="achado">{frasePrincipal(alerta)}</p>
        </div>
      </div>
      <BarraDaMeta alerta={alerta} />
      <dl className="faixa agora__precos">
        <div className="faixa__celula">
          <dt>Hoje você vende por</dt>
          <dd className="num dinheiro faixa__valor">{reais(alerta.precoAtual)}</dd>
        </div>
        <div className="faixa__celula">
          <dt>Para voltar à sua meta</dt>
          <dd className="num dinheiro faixa__lider">{reais(alerta.precoSugerido)}</dd>
        </div>
      </dl>
      {alerta.precoSugerido === null ? (
        <p>{alerta.motivoSemPreco ?? 'Não há preço que alcance a sua meta.'}</p>
      ) : (
        <div className="agora__acoes">
          <NovoPreco sugerido={alerta.precoSugerido} principal semMeta aoGravar={aplicar} />
          <button
            type="button"
            className="botao-texto"
            onClick={() => {
              aoExplicar({ itemId: alerta.itemId, descricao: alerta.descricaoItem, regime: alerta.regime });
            }}
          >
            Por que esse preço?
          </button>
        </div>
      )}
      {falha !== null && (
        <p className="dialogo__falha" role="alert">
          {falha}
        </p>
      )}
      <p className="texto-suave origem">
        Nota {alerta.origem.numero} de {alerta.origem.emitente}, emitida em{' '}
        {dataDoDocumento(alerta.origem.dataEmissao)}. O lucro é o do {NOME_REGIME[alerta.regime]}, com o preço de hoje.
      </p>
      {outros.length > 0 && (
        <div className="outros">
          <h3>Outros alertas abertos</h3>
          <ul className="lista">
            {outros.slice(0, 4).map((a) => (
              <li key={a.id} className="lista__linha">
                <span>{a.descricaoItem}</span>
                <span className="num negativo">{porcentagem(a.margemDepoisPct)}</span>
                <span className="num dinheiro">{reais(a.precoSugerido)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}

/**
 * Depois de "Aplicar" (melhoria 4 do teste da demo): o preço lançado, a margem de antes e a de agora contra o alvo,
 * e "Desfazer", que lança de novo o preço anterior (o alerta continua fechado: a API não reabre alerta).
 */
function PrecoAplicado({
  aplicado,
  catalogo,
  aoMudar,
}: {
  aplicado: Aplicado;
  catalogo: Catalogo | undefined;
  aoMudar: (aplicado: Aplicado) => void;
}) {
  const { api } = useSessao();
  const [desfazendo, setDesfazendo] = useState(false);
  const [falha, setFalha] = useState<string | null>(null);
  const { alerta } = aplicado;
  const desfazer = async () => {
    if (catalogo === undefined) {
      return;
    }
    setDesfazendo(true);
    setFalha(null);
    try {
      await chamar(
        api.POST('/catalogo/{item_id}/preco', {
          params: { path: { item_id: alerta.itemId } },
          body: { cnpj: catalogo.empresa.cnpj, valorUnitario: aplicado.anterior },
        }),
      );
      aoMudar({ ...aplicado, desfeito: true });
    } catch (erro) {
      setFalha(erro instanceof ErroApi ? erro.message : 'Não foi possível desfazer.');
    } finally {
      setDesfazendo(false);
    }
  };
  return (
    <div className="painel__aplicado" role="status" tabIndex={-1}>
      {aplicado.desfeito ? (
        <p>
          Preço de {noMeioDaFrase(alerta.descricaoItem)} de volta a <span className="num">{reais(aplicado.anterior)}</span>.
        </p>
      ) : (
        <>
          <p>
            Preço aplicado: {noMeioDaFrase(alerta.descricaoItem)} a{' '}
            <span className="num dinheiro">{reais(aplicado.novo)}</span> (era{' '}
            <span className="num">{reais(aplicado.anterior)}</span>).{' '}
            <EfeitoDoPreco alerta={alerta} catalogo={catalogo} />
          </p>
          <BotaoDesfazer
            desfazendo={desfazendo}
            semCatalogo={catalogo === undefined}
            aoDesfazer={() => void desfazer()}
          />
        </>
      )}
      {falha !== null && (
        <p className="dialogo__falha" role="alert">
          {falha}
        </p>
      )}
    </div>
  );
}

function BlocoAlerta(props: {
  alertas: Alerta[] | undefined;
  erro: unknown;
  tentando: boolean;
  aoTentar: () => void;
  aoAplicado: (aplicado: Aplicado) => void;
  aoExplicar: (p: PedidoDeExplicacao) => void;
  aplicado: Aplicado | null;
  catalogo: Catalogo | undefined;
  aoMudarAplicado: (aplicado: Aplicado) => void;
}) {
  const { alertas, erro, tentando, aoTentar } = props;
  let corpo;
  if (erro !== undefined) {
    // A falha dos alertas é lida na fila: a do cálculo, em Margens, é que interrompe (#183).
    corpo = <FalhaNoBloco erro={erro} aoTentar={aoTentar} tentando={tentando} polida />;
  } else if (alertas === undefined) {
    corpo = <Carregando linhas={4} />;
  } else if (alertas.length === 0) {
    corpo = <NenhumAlerta />;
  } else {
    const [primeiro, ...outros] = alertas;
    corpo = primeiro && (
      <AlertaPrincipal alerta={primeiro} outros={outros} aoAplicado={props.aoAplicado} aoExplicar={props.aoExplicar} />
    );
  }
  const total = alertas?.length ?? 0;
  return (
    <Bloco
      titulo="O que fazer agora"
      className="painel__alerta"
      classeDoTitulo="titulo-bloco"
      extra={total > 1 ? <span className="bloco__meta">{inteiro(total)} alertas abertos</span> : undefined}
    >
      {props.aplicado !== null && (
        <PrecoAplicado aplicado={props.aplicado} catalogo={props.catalogo} aoMudar={props.aoMudarAplicado} />
      )}
      {corpo}
    </Bloco>
  );
}

/**
 * A última nota de compra. O catálogo diz qual nota deu o custo atual dos itens. Sem nenhum custo de nota (a empresa
 * nova, ou uma nota em que nenhum item casou), a lista das notas (GET /notas) diz se alguma já foi importada: sem
 * ela, o bloco diria "nenhuma nota" depois de uma nota toda sem par (achado na C3a).
 */
function BlocoNota({ catalogo }: { catalogo: Catalogo | undefined }) {
  const nota = catalogo ? ultimaNota(catalogo) : null;
  const notas = useNotas(catalogo !== undefined && nota === null);
  const daLista = notas.dados?.notas[0];
  let semCusto;
  if (notas.erro !== undefined && notas.dados === undefined) {
    semCusto = <FalhaNoBloco erro={notas.erro} aoTentar={notas.recarregar} tentando={notas.carregando} polida />;
  } else if (notas.dados === undefined) {
    semCusto = <Carregando linhas={2} />;
  } else if (daLista === undefined) {
    semCusto = <p className="texto-suave">Nenhuma nota importada ainda.</p>;
  } else {
    semCusto = (
      <p>
        Nota <span className="num">{daLista.nota.numero}</span>, de{' '}
        <span className="num">{dataDoDocumento(daLista.nota.dataEmissao)}</span>:{' '}
        {daLista.itensCasados === 0 ? (
          <>
            nenhum item casou com o catálogo (<span className="num">{inteiro(daLista.itensSemPar)}</span> sem par).
          </>
        ) : (
          <>
            <span className="num">{inteiro(daLista.itensCasados)}</span>{' '}
            {daLista.itensCasados === 1 ? 'item casado' : 'itens casados'} e{' '}
            <span className="num">{inteiro(daLista.itensSemPar)}</span> sem par.
          </>
        )}
      </p>
    );
  }
  return (
    <Bloco titulo="Última nota de compra" className="painel__lado" extra={<Link para="/notas">Importar nota</Link>}>
      {catalogo === undefined ? (
        <Carregando linhas={2} />
      ) : nota === null ? (
        semCusto
      ) : (
        <p>
          Nota <span className="num">{nota.numero ?? '—'}</span>, de{' '}
          <span className="num">{dataDoDocumento(nota.data)}</span>: atualizou o custo de{' '}
          <span className="num">{inteiro(nota.itens)}</span> {nota.itens === 1 ? 'item' : 'itens'}.
        </p>
      )}
    </Bloco>
  );
}

function BlocoPendencias({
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
  // O "Corrigir" de cada pendência diz de qual item é (#183, F-1).
  const idDaLista = useId();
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
                  <span id={`${idDaLista}-${p.id}`}>{p.descricao}</span>
                  <span className="pendencia__motivo">{estadoEmPalavras(p)}</span>
                </span>
                {item && erro && (
                  <button
                    type="button"
                    className="botao-secundario"
                    aria-describedby={`${idDaLista}-${p.id}`}
                    onClick={() => {
                      aoCorrigir({ item, erro });
                    }}
                  >
                    Corrigir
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

/** A resposta da tela quando nenhum item está abaixo do alvo, no bloco "O que fazer agora". */
function NenhumAlerta() {
  return (
    <div className="margens__achado">
      <p className="achado achado--linha">Nenhum item com a margem abaixo do alvo.</p>
      <p className="texto-suave">
        Quando uma nota de compra baixar a margem de um item, o alerta aparece aqui, com o preço que a recupera.{' '}
        <Link para="/notas">Importar uma nota</Link>
      </p>
    </div>
  );
}

const TITULO_MARGENS = 'Margem de cada item contra o alvo';

/** A legenda do gráfico das margens (melhoria 5 do teste da demo): o que é a barra, o traço e a cor. */
function LegendaDasMargens() {
  return (
    <p className="margens__legenda" aria-hidden="true">
      <span className="margens__chave">
        <span className="margens__amostra margens__amostra--barra" /> margem atual
      </span>
      <span className="margens__chave">
        <span className="margens__amostra margens__amostra--quebra" /> abaixo do alvo
      </span>
      <span className="margens__chave">
        <span className="margens__amostra margens__amostra--alvo" /> alvo do item
      </span>
    </p>
  );
}

function BlocoMargens({ catalogo, calculo, aoCorrigir }: PropsMargens) {
  const classe = 'painel__margens';
  // O "Corrigir" de cada linha diz de qual item é (#183, F-1).
  const idDaTabela = useId();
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
              <span className="so-leitor">Margem contra o alvo</span>
            </th>
            <th scope="col" className="num">
              Margem e alvo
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
                  <span className="tabela__nome" id={`${idDaTabela}-${item.id}`}>
                    {item.descricao}
                  </span>
                  {linha && margem === null && <span className="tabela__sub">{estadoEmPalavras(linha)}</span>}
                </th>
                <td className="tabela__grafico">
                  {margem === null ? (
                    corrigivel && (
                      <button
                        type="button"
                        className="botao-secundario"
                        aria-describedby={`${idDaTabela}-${item.id}`}
                        onClick={() => {
                          aoCorrigir({ item, erro });
                        }}
                      >
                        Corrigir
                      </button>
                    )
                  ) : (
                    <MargemContraAlvo margemPct={margem} alvoPct={item.margemAlvoPct} escalaPct={escala} />
                  )}
                </td>
                <td className="num">
                  <span className={quebra ? 'negativo' : undefined}>{porcentagem(margem)}</span>
                  <span className="tabela__sub">alvo {porcentagem(item.margemAlvoPct)}</span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </Bloco>
  );
}

/** A empresa cadastrada, sem itens no catálogo: os dados do cadastro, como a API os devolve. */
function PainelSemItens({ catalogo }: { catalogo: Catalogo }) {
  const { empresa } = catalogo;
  return (
    <div className="grade">
      <Bloco titulo={TITULO_MARGENS} className="painel__margens">
        <div className="margens__achado">
          <p className="achado achado--linha">Nenhum item no catálogo ainda.</p>
          <p className="texto-suave">
            A margem de cada item contra o alvo e os alertas das notas de compra aparecem aqui quando o catálogo tiver
            itens. <Link para="/catalogo">Cadastrar os itens no Catálogo</Link>
          </p>
        </div>
      </Bloco>
      <Bloco titulo="A empresa" className="painel__metade">
        <dl className="empresa__dados">
          <dt>Razão social</dt>
          <dd>{empresa.razaoSocial}</dd>
          <dt>CNPJ</dt>
          <dd className="num">{cnpj(empresa.cnpj)}</dd>
          <dt>Regime</dt>
          <dd>{NOME_REGIME[empresa.regimeAtual]}</dd>
          <dt>Município</dt>
          <dd>
            {empresa.municipioNome} · {empresa.uf}
          </dd>
          <dt>Cenário</dt>
          <dd>{catalogo.cenario.descricao}</dd>
        </dl>
      </Bloco>
      <BlocoNota catalogo={catalogo} />
    </div>
  );
}

interface PropsResumo {
  catalogo: Catalogo | undefined;
  calculo: Carrinho | undefined;
}

/** Cada produto do catálogo com a margem do cálculo e a situação da bolinha (um fato, uma variável). */
function produtosComSituacao(catalogo: Catalogo, calculo: Carrinho) {
  return catalogo.itens.map((item) => {
    const margem = calculo.itens.find((c) => c.id === item.id)?.margemPct ?? null;
    return { item, margem, situacao: situacaoDoItem(margem, item.margemAlvoPct) };
  });
}

const produtos = (n: number) => (n === 1 ? 'produto' : 'produtos');

/**
 * A faixa de situação do topo (etapa 8, #131): três cartões com contagens que a API já entrega, cada um com a bolinha
 * da situação. As contagens saem do mesmo cálculo do Catálogo e de "Meus produtos". Sem as minibarras do desenho: elas
 * seriam uma série no tempo que a API não tem.
 */
function ResumoDoPainel({ catalogo, calculo }: PropsResumo) {
  const idTitulo = useId();
  const pronto = catalogo !== undefined && calculo !== undefined;
  const conta = { ok: 0, alerta: 0, incompleto: 0 };
  if (pronto) {
    for (const p of produtosComSituacao(catalogo, calculo)) {
      conta[p.situacao] += 1;
    }
  }
  const total = catalogo?.itens.length ?? 0;
  const carregando = <span className="resumo__carregando" aria-hidden="true" />;

  return (
    <section className="resumo" aria-labelledby={idTitulo} aria-busy={!pronto}>
      <h2 id={idTitulo} className="so-leitor">
        Situação dos produtos
      </h2>
      <dl className="resumo__faixa resumo__faixa--tres">
        <div className="resumo__celula">
          <dt className="situacao situacao--ok">Dão o lucro da meta</dt>
          <dd className="num resumo__valor">{pronto ? inteiro(conta.ok) : carregando}</dd>
          <dd className="resumo__nota">{pronto && `de ${inteiro(total)} ${produtos(total)}`}</dd>
        </div>
        <div className="resumo__celula">
          <dt className="situacao situacao--alerta">Precisam de preço novo</dt>
          <dd className={`num resumo__valor${conta.alerta > 0 ? ' negativo' : ''}`}>
            {pronto ? inteiro(conta.alerta) : carregando}
          </dd>
          <dd className="resumo__nota">{pronto && (conta.alerta === 0 ? 'nenhum abaixo da meta' : 'lucro abaixo da meta')}</dd>
        </div>
        <div className="resumo__celula">
          <dt className="situacao situacao--incompleto">Cadastro incompleto</dt>
          <dd className="num resumo__valor">{pronto ? inteiro(conta.incompleto) : carregando}</dd>
          <dd className="resumo__nota">
            {pronto && (conta.incompleto === 0 ? 'tudo certo' : `${produtos(conta.incompleto)} fora das contas`)}
          </dd>
        </div>
      </dl>
    </section>
  );
}

/** A frase do lucro contra a meta, ao lado da bolinha (#132). A cor nunca é a única informação. */
function fraseDaSituacao(situacao: SituacaoDoItem, margem: string | null): string {
  if (situacao === 'incompleto' || margem === null) {
    return 'Falta completar o cadastro';
  }
  return `Lucro ${porcentagem(margem)}, ${situacao === 'alerta' ? 'abaixo da meta' : 'na meta'}`;
}

const MAXIMO_DA_LISTA = 5;
const ORDEM_DA_SITUACAO: Record<SituacaoDoItem, number> = { alerta: 0, incompleto: 1, ok: 2 };

/**
 * "Meus produtos" ao lado de "O que fazer agora" (etapa 8, #132): uma lista curta, primeiro o que precisa de preço
 * novo, depois o cadastro incompleto e por fim o que está na meta, na ordem do catálogo dentro de cada grupo.
 * "Ver todos" leva ao Catálogo.
 */
function BlocoProdutos({ catalogo, calculo, semCalculo }: PropsResumo & { semCalculo: boolean }) {
  const extra = <Link para="/catalogo">Ver todos</Link>;
  if (catalogo === undefined || calculo === undefined) {
    return (
      <Bloco titulo="Meus produtos" className="painel__lado" extra={extra}>
        {semCalculo ? <SemCalculo onde={TITULO_MARGENS} /> : <Carregando linhas={3} />}
      </Bloco>
    );
  }
  const lista = produtosComSituacao(catalogo, calculo)
    .map((p, ordem) => ({ ...p, ordem }))
    .sort((a, b) => ORDEM_DA_SITUACAO[a.situacao] - ORDEM_DA_SITUACAO[b.situacao] || a.ordem - b.ordem)
    .slice(0, MAXIMO_DA_LISTA);
  return (
    <Bloco titulo="Meus produtos" className="painel__lado" extra={extra}>
      <ul className="produtos">
        {lista.map(({ item, margem, situacao }) => (
          <li key={item.id} className="produtos__linha">
            <ImagemDoProduto pequena />
            <span className="produtos__texto">
              <span className="produtos__nome">{item.descricao}</span>
              <span className={`situacao situacao--${situacao} produtos__situacao`}>{fraseDaSituacao(situacao, margem)}</span>
            </span>
            <span className="num dinheiro produtos__preco">{reais(item.precoVenda)}</span>
          </li>
        ))}
      </ul>
    </Bloco>
  );
}

/** A contagem das sugestões pendentes, na conta. Sem pendente (ou fora da conta), nada aparece. */
export function SugestoesPendentes() {
  const papel = usePapelNasSugestoes();
  const sugestoes = useSugestoes();
  const quantas = quantasPendentes(sugestoes.dados);
  if (papel !== 'nenhum' && sugestoes.erro !== undefined && sugestoes.dados === undefined) {
    return <FalhaDasSugestoes sugestoes={sugestoes} className="painel__sugestoes" polida />;
  }
  if (papel === 'nenhum' || quantas === 0) {
    return null;
  }
  const frase =
    papel === 'sugere'
      ? `${sugestoesEmPalavras(quantas)} sua${quantas === 1 ? '' : 's'} ${quantas === 1 ? 'espera' : 'esperam'} o dono ou um membro decidir.`
      : `${sugestoesEmPalavras(quantas)} do contador ${quantas === 1 ? 'espera' : 'esperam'} a decisão de quem edita a empresa.`;
  return (
    <p className="painel__sugestoes">
      {frase} <Link para="/catalogo">Ver no Catálogo</Link>
    </p>
  );
}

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

function PrimeirosPassos() {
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

/**
 * A caixa de pergunta do cabeçalho (etapa 8, #128): o que a pessoa digita abre o chat com a pergunta no rascunho, para
 * ela conferir e enviar. Sem o microfone do desenho: não há entrada por voz. Só aparece onde o shell oferece o chat.
 */
function CaixaDePergunta() {
  const abrirChat = useAbrirChat();
  const [texto, setTexto] = useState('');
  const idCampo = useId();
  if (abrirChat === null) {
    return null;
  }
  return (
    <form
      className="pergunta-rapida"
      role="search"
      aria-label="Pergunte ao ContaAI"
      onSubmit={(evento) => {
        evento.preventDefault();
        abrirChat(texto.trim() === '' ? undefined : texto.trim());
        setTexto('');
      }}
    >
      <label htmlFor={idCampo} className="so-leitor">
        Pergunte qualquer coisa sobre seus preços
      </label>
      <Icone nome="buscar" className="pergunta-rapida__icone" />
      <input
        id={idCampo}
        className="pergunta-rapida__campo"
        type="text"
        enterKeyHint="send"
        autoComplete="off"
        placeholder="Pergunte qualquer coisa sobre seus preços…"
        value={texto}
        onChange={(evento) => {
          setTexto(evento.target.value);
        }}
      />
      <button type="submit" className="pergunta-rapida__enviar" aria-label="Levar a pergunta ao chat">
        <Icone nome="seta" />
      </button>
    </form>
  );
}

export function Painel() {
  // Na empresa da conta, o caminho às configurações (C3b). A demonstração não tem configurações.
  const tipoDaEmpresa = useEmpresaDaTela().tipo;
  const daConta = tipoDaEmpresa === 'conta';
  const acao = daConta ? { acao: <Link para={ROTA_DA_EMPRESA.caminho}>{ROTA_DA_EMPRESA.nome}</Link> } : {};
  const catalogo = useCatalogo();
  const calculo = useCalculo(catalogo.dados, catalogo.dados?.empresa.regimeAtual ?? null);
  const alertas = useAlertasAbertos();
  const [correcao, setCorrecao] = useState<PedidoDeCorrecao | null>(null);
  const [explicacao, setExplicacao] = useState<PedidoDeExplicacao | null>(null);
  const [aplicado, setAplicado] = useState<Aplicado | null>(null);

  const recarregarTudo = () => {
    catalogo.recarregar();
    alertas.recarregar();
  };

  const empresa = catalogo.dados?.empresa;
  // Como no Regime (B8 do teste da demo): o subtítulo não troca de texto quando o cálculo chega. A descrição do cenário
  // já diz que é simulação; a frase das alíquotas fica nas premissas.
  // O cabeçalho do desenho (etapa 8, #128): a saudação pela hora, sem nome (a conta não guarda o nome da pessoa), e a
  // data de hoje no subtítulo. A descrição do cenário continua: os números são de uma simulação.
  const agora = new Date();
  const hoje = diaPorExtenso(agora);
  const subtitulo = [empresa?.razaoSocial, hoje, catalogo.dados?.cenario.descricao].filter(Boolean).join(' · ');
  const cabecalho = {
    titulo: saudacao(agora),
    tituloDaAba: 'Início',
    classeDoTitulo: 'titulo-saudacao',
    aoLado: <CaixaDePergunta />,
  };

  if (catalogo.erro !== undefined && catalogo.dados === undefined) {
    return (
      <Pagina {...cabecalho}>
        <FalhaNoBloco erro={catalogo.erro} aoTentar={catalogo.recarregar} tentando={catalogo.carregando} />
      </Pagina>
    );
  }
  // O cálculo falhou e não há um anterior (#183, E-1): a falha fica em Margens; os outros blocos dizem que dependem
  // dele.
  const semCalculo = calculo.erro !== undefined && calculo.dados === undefined;
  if (catalogo.dados !== undefined && catalogoVazio(catalogo.dados)) {
    // Sem cálculo, a frase de simulação é a descrição do cenário da empresa (como no Regime antes da resposta).
    return (
      <Pagina
        {...cabecalho}
        subtitulo={`${catalogo.dados.empresa.razaoSocial} · ${hoje} · ${catalogo.dados.cenario.descricao}`}
        {...acao}
      >
        <PainelSemItens catalogo={catalogo.dados} />
      </Pagina>
    );
  }

  return (
    <Pagina {...cabecalho} {...(subtitulo ? { subtitulo } : {})} {...acao}>
      <SugestoesPendentes />
      {tipoDaEmpresa === 'demonstracao' && <PrimeirosPassos />}
      <FalhaDaRecarga recurso={catalogo} polida />
      <FalhaDaRecarga recurso={calculo} />
      {/* Sem o cálculo, a faixa não tem número nenhum para mostrar: some, em vez de ficar em "Carregando". */}
      {!semCalculo && <ResumoDoPainel catalogo={catalogo.dados} calculo={calculo.dados} />}
      <div className="grade">
        <BlocoAlerta
          alertas={alertas.dados?.alertas}
          erro={alertas.erro}
          tentando={alertas.carregando}
          aoTentar={alertas.recarregar}
          aoAplicado={(a) => {
            setAplicado(a);
            recarregarTudo();
          }}
          aoExplicar={setExplicacao}
          aplicado={aplicado}
          catalogo={catalogo.dados}
          aoMudarAplicado={(a) => {
            setAplicado(a);
            recarregarTudo();
          }}
        />
        <div className="painel__coluna">
          <BlocoProdutos catalogo={catalogo.dados} calculo={calculo.dados} semCalculo={semCalculo} />
          <BlocoNota catalogo={catalogo.dados} />
          <BlocoPendencias
            catalogo={catalogo.dados}
            calculo={calculo.dados}
            semCalculo={semCalculo}
            aoCorrigir={setCorrecao}
          />
        </div>
        {semCalculo ? (
          <Bloco titulo={TITULO_MARGENS} className="painel__margens">
            <FalhaNoBloco erro={calculo.erro} aoTentar={calculo.recarregar} tentando={calculo.carregando} />
          </Bloco>
        ) : (
          <BlocoMargens catalogo={catalogo.dados} calculo={calculo.dados} aoCorrigir={setCorrecao} />
        )}
        <Bloco titulo="Premissas da simulação" className="painel__premissas">
          {semCalculo ? (
            <SemCalculo onde={TITULO_MARGENS} />
          ) : calculo.dados === undefined ? (
            <Carregando />
          ) : (
            <>
              {calculo.dados.avisoSimulacao && <p className="texto-suave">{calculo.dados.avisoSimulacao}</p>}
              <ComoCalculamos premissas={calculo.dados.premissas} />
            </>
          )}
        </Bloco>
      </div>
      {catalogo.dados && (
        <CorrigirClassificacao
          pedido={correcao}
          catalogo={catalogo.dados}
          aoFechar={() => {
            setCorrecao(null);
          }}
          aoGravar={recarregarTudo}
        />
      )}
      <Explicacao
        pedido={explicacao}
        aoFechar={() => {
          setExplicacao(null);
        }}
      />
    </Pagina>
  );
}
