// "O que fazer agora", no Painel (etapa 8, #130): o primeiro alerta aberto com a frase simples, a barra da margem
// contra a meta e o campo do novo preço; os outros alertas; o preço que o "Aplicar" acabou de lançar, com o "Desfazer";
// e a resposta da tela quando não há alerta. Também a imagem do produto, que "Meus produtos" (ResumoDoPainel.tsx) usa.

import { dataDoDocumento, inteiro, noMeioDaFrase, porcentagem, reais } from '../dados/formatar.ts';
import { NOME_REGIME, type Alerta, type Catalogo } from '../dados/pedidos.ts';
import type { EstadoRecurso } from '../dados/recurso.ts';
import { Icone } from '../shell/Icones.tsx';
import { Link } from '../shell/navegacao.tsx';
import { Bloco, Carregando, escalaDeMargens, FalhaDaRecarga, FalhaEmLinha, FalhaNoBloco, useFocoAoSumir } from './comum.tsx';
import { BotaoDesfazer, EfeitoDoPreco, NovoPreco, usePrecoDoAlerta, type PrecoDoAlerta } from './precoAplicado.tsx';
import type { PedidoDeExplicacao } from './Explicacao.tsx';

/**
 * A frase simples do alerta (etapa 8, #130), montada só com os números do alerta: o que aconteceu com o custo e o que
 * isso fez com o lucro. "O custo de cerveja de malte, lata 350 ml subiu de R$ 2,60 para R$ 3,05. Seu lucro caiu de
 * 24,12% para 11,19%."
 */
function frasePrincipal(a: Alerta): string {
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
      ? `Sua margem ficou em ${porcentagem(a.margemDepoisPct)}.`
      : `Sua margem ${lucroAgora < lucroAntes ? 'caiu' : 'subiu'} de ${porcentagem(a.margemAntesPct)} para ${porcentagem(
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
        aria-label={
          `Margem de ${porcentagem(alerta.margemDepoisPct)} contra a meta de ${porcentagem(alerta.margemAlvoPct)}`
        }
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
          Margem hoje{' '}
          <strong className={`num${abaixo ? ' negativo' : ''}`}>{porcentagem(alerta.margemDepoisPct)}</strong>
        </span>
        <span>
          Sua meta <strong className="num">{porcentagem(alerta.margemAlvoPct)}</strong>
        </span>
      </p>
    </div>
  );
}

/** O preço que o "Aplicar" do Painel acabou de lançar (melhoria 4): o efeito na margem e o "Desfazer". */
export interface Aplicado extends PrecoDoAlerta {
  alerta: Alerta;
  desfeito: boolean;
}

interface PropsAlerta {
  alerta: Alerta;
  outros: Alerta[];
  aoAplicado: (aplicado: Aplicado) => void;
  aoExplicar: (pedido: PedidoDeExplicacao) => void;
}

function AlertaPrincipal({ alerta, outros, aoAplicado, aoExplicar }: PropsAlerta) {
  const preco = usePrecoDoAlerta(alerta);
  // Resolvido, o alerta sai da tela com o botão que tinha o foco: o foco vai ao título do bloco, e não ao body.
  const refAcoes = useFocoAoSumir<HTMLDivElement>();

  // O preço que a pessoa digitou (etapa 8, #129): o alerta fica resolvido com ele, e não com o sugerido.
  const aplicar = async (valor: string) => {
    const feito = await preco.aplicar(valor);
    if (feito !== null) {
      aoAplicado({ alerta, ...feito, desfeito: false });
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
        <div ref={refAcoes} className="agora__acoes">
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
      <FalhaEmLinha texto={preco.falha} />
      <p className="texto-suave origem">
        Nota {alerta.origem.numero} de {alerta.origem.emitente}, emitida em{' '}
        {dataDoDocumento(alerta.origem.dataEmissao)}. A margem é a do {NOME_REGIME[alerta.regime]}, com o preço de hoje.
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
 * e "Desfazer", que lança de novo o preço anterior (o alerta continua fechado: a API não reabre alerta). O quadro em
 * volta, com o role="status", é do BlocoAlerta.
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
  const { alerta } = aplicado;
  const preco = usePrecoDoAlerta(alerta);
  const desfazer = async () => {
    if (await preco.desfazer(catalogo, aplicado.anterior)) {
      aoMudar({ ...aplicado, desfeito: true });
    }
  };
  return (
    <>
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
            desfazendo={preco.desfazendo}
            semCatalogo={catalogo === undefined}
            aoDesfazer={() => void desfazer()}
          />
        </>
      )}
      <FalhaEmLinha texto={preco.falha} />
    </>
  );
}

export function BlocoAlerta(props: {
  recurso: EstadoRecurso<{ alertas: Alerta[] }>;
  aoAplicado: (aplicado: Aplicado) => void;
  aoExplicar: (p: PedidoDeExplicacao) => void;
  aplicado: Aplicado | null;
  catalogo: Catalogo | undefined;
  aoMudarAplicado: (aplicado: Aplicado) => void;
}) {
  const { recurso, aplicado } = props;
  // O alerta que a pessoa acabou de resolver sai da lista de antes, enquanto a nova não chega (ou se ela falhar): um
  // segundo clique pediria à API um alerta já fechado. Com a lista nova, quem diz o que está aberto é a API.
  const listaDeAntes = recurso.carregando || recurso.erro !== undefined;
  const alertas = recurso.dados?.alertas.filter((a) => !listaDeAntes || a.id !== aplicado?.alerta.id);
  let corpo;
  if (recurso.erro !== undefined && alertas === undefined) {
    // A falha dos alertas é lida na fila: a do cálculo, em Margens, é que interrompe (#183).
    corpo = (
      <FalhaNoBloco erro={recurso.erro} aoTentar={recurso.recarregar} tentando={recurso.carregando} polida />
    );
  } else if (alertas === undefined || (alertas.length === 0 && recurso.carregando)) {
    corpo = <Carregando linhas={4} />;
  } else if (alertas.length === 0 && recurso.erro !== undefined) {
    corpo = null; // só a lista nova diria que não há outro alerta: fica o aviso da recarga que falhou
  } else if (alertas.length === 0) {
    corpo = <NenhumAlerta />;
  } else {
    const [primeiro, ...outros] = alertas;
    corpo = primeiro && (
      // A chave é o alerta: o preço digitado e a falha são dele, e não passam para o próximo (revisão da L4, R2-11).
      <AlertaPrincipal
        key={primeiro.id}
        alerta={primeiro}
        outros={outros}
        aoAplicado={props.aoAplicado}
        aoExplicar={props.aoExplicar}
      />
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
      {/* Já na tela antes do preço mudado: uma região viva que nasce com o texto nem sempre é lida (#202, C21-2). */}
      <div
        className={aplicado === null ? 'so-leitor' : 'painel__aplicado'}
        role="status"
        tabIndex={aplicado === null ? undefined : -1}
      >
        {aplicado !== null && (
          <PrecoAplicado aplicado={aplicado} catalogo={props.catalogo} aoMudar={props.aoMudarAplicado} />
        )}
      </div>
      <FalhaDaRecarga recurso={recurso} polida />
      {corpo}
    </Bloco>
  );
}

/** A resposta da tela quando nenhum item está abaixo da meta, no bloco "O que fazer agora". */
function NenhumAlerta() {
  return (
    <div className="margens__achado">
      <p className="achado achado--linha">Nenhum item com a margem abaixo da meta.</p>
      <p className="texto-suave">
        Quando uma nota de compra baixar a margem de um item, o alerta aparece aqui, com o preço que a recupera.{' '}
        <Link para="/notas">Importar uma nota</Link>
      </p>
    </div>
  );
}
