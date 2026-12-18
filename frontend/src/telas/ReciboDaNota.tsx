// O recibo da nota de compra (Notas, "o que mudou no custo com esta nota?"): o achado, os alertas com "Aplicar" e
// "Desfazer", os itens casados, os itens sem par com "Cadastrar este item" e as premissas. Nenhum número é refeito
// aqui: o recibo vem pronto do backend, e o texto da nota (do fornecedor) é mostrado como texto, nunca como HTML.

import { useId, useState } from 'react';
import { useGravacao } from '../dados/empresa.ts';
import {
  cnpj as formatarCnpj,
  dataDoDocumento,
  inteiro,
  ncm,
  porcentagem,
  reais,
  reaisPorUnidade,
  TRACO,
} from '../dados/formatar.ts';
import type { Alerta, Catalogo, LinhaSemPar, ReciboNota } from '../dados/pedidos.ts';
import type { EstadoRecurso } from '../dados/recurso.ts';
import { Link } from '../shell/navegacao.tsx';
import { achadoDoRecibo, nomeDoItem, type ItemCasado } from './achadoDaNota.ts';
import {
  Bloco,
  BotaoGravar,
  FalhaDosAlertasAbertos,
  FalhaEmLinha,
  FalhaNoBloco,
  ListaDePremissas,
} from './comum.tsx';
import { BotaoDesfazer, EfeitoDoPreco, NovoPreco, usePrecoDoAlerta, type PrecoDoAlerta } from './precoAplicado.tsx';
import { ACAO_MUDAR_PRECO, cadastravelDaNota, type OrigemDaNota } from './regrasDoCatalogo.ts';

const FONTE_DO_CREDITO: Record<NonNullable<ItemCasado['fonteCredito']>, string> = {
  nfe: 'da nota',
  motor: 'estimado',
};

/** O preço lançado pelo "Aplicar" nesta tela, para mostrar o efeito e poder desfazer. */
interface PrecoAplicado extends PrecoDoAlerta {
  /** O "Desfazer" já voltou o preço anterior. */
  desfeito: boolean;
}

/** A linha do alerta: aonde o foco vai quando o campo do novo preço sai dela. */
const linhaDoAlerta = (no: HTMLElement) => no.closest('li');

function AlertaDoRecibo(props: {
  alerta: Alerta;
  aberto: boolean | null;
  catalogo: Catalogo | undefined;
  aoAplicado: () => void;
}) {
  const { alerta, aberto, catalogo, aoAplicado } = props;
  const preco = usePrecoDoAlerta(alerta);
  const [aplicado, setAplicado] = useState<PrecoAplicado | null>(null);

  const aplicar = async (valor: string) => {
    const feito = await preco.aplicar(valor);
    if (feito !== null) {
      setAplicado({ ...feito, desfeito: false });
      aoAplicado();
    }
  };

  const desfazer = async () => {
    if (aplicado !== null && (await preco.desfazer(catalogo, aplicado.anterior))) {
      setAplicado({ ...aplicado, desfeito: true });
      aoAplicado();
    }
  };

  // B5: depois de aplicar, a linha deixa de dizer "a margem fica em 11,19%… preço de hoje R$ 3,79" e passa a dizer
  // o que mudou.
  const jaAplicado = aplicado !== null || aberto === false || (alerta.aplicadoEm !== null && alerta.aplicadoEm !== undefined);

  const mudouAqui = aplicado !== null && !aplicado.desfeito;

  let acao;
  if (aplicado !== null) {
    acao = aplicado.desfeito ? (
      <p className="texto-suave">
        Preço de volta a {reais(aplicado.anterior)}. Para mudar de novo, use “{ACAO_MUDAR_PRECO}” no{' '}
        <Link para="/catalogo">Catálogo</Link>.
      </p>
    ) : (
      // Sem o catálogo (ainda carregando, ou que falhou: o recibo diz isso), o "Desfazer" não tem como pedir o preço
      // de volta (#183, I-3): fica desligado em vez de não fazer nada.
      <BotaoDesfazer
        desfazendo={preco.desfazendo}
        semCatalogo={catalogo === undefined}
        aoDesfazer={() => void desfazer()}
      />
    );
  } else if (alerta.precoSugerido === null) {
    acao = <p className="texto-suave">{alerta.motivoSemPreco ?? 'Não há preço que alcance a meta de margem.'}</p>;
  } else if (jaAplicado) {
    acao = null;
  } else {
    acao = <NovoPreco sugerido={alerta.precoSugerido} aoGravar={aplicar} destinoDoFoco={linhaDoAlerta} />;
  }

  return (
    <li className="recibo__alerta">
      <div className="recibo__alerta-texto">
        <span>{alerta.descricaoItem}</span>
        {/* Já na tela, vazia, antes de mudar o preço: uma região viva que nasce com o texto nem sempre é lida (#202,
            C21-2). O preço que já estava aplicado ao abrir o recibo não é novidade e fica fora dela. */}
        <span className={mudouAqui ? 'texto-suave recibo__efeito' : 'so-leitor'} role="status">
          {mudouAqui && (
            <>
              Preço aplicado: <span className="num dinheiro">{reais(aplicado.novo)}</span> (era{' '}
              <span className="num">{reais(aplicado.anterior)}</span>).{' '}
              <EfeitoDoPreco alerta={alerta} catalogo={catalogo} />
            </>
          )}
        </span>
        {jaAplicado && aplicado === null && (
          <span className="texto-suave recibo__efeito">
            Preço aplicado: <span className="num dinheiro">{reais(alerta.precoSugerido)}</span>.{' '}
            <EfeitoDoPreco alerta={alerta} catalogo={catalogo} />
          </span>
        )}
        {(!jaAplicado || aplicado?.desfeito === true) && (
          <span className="texto-suave">
            Com o custo novo, a margem fica em <span className="num negativo">{porcentagem(alerta.margemDepoisPct)}</span>{' '}
            (a meta é <span className="num">{porcentagem(alerta.margemAlvoPct)}</span>). Preço de hoje:{' '}
            <span className="num">{reais(alerta.precoAtual)}</span>
            {alerta.precoSugerido !== null && (
              <>
                ; o que volta à meta: <span className="num dinheiro">{reais(alerta.precoSugerido)}</span>
              </>
            )}
            .
          </span>
        )}
      </div>
      {acao}
      <FalhaEmLinha texto={preco.falha} />
    </li>
  );
}

function TabelaCasados({ recibo, catalogo }: { recibo: ReciboNota; catalogo: Catalogo | undefined }) {
  return (
    <div className="tabela__moldura">
      <table className="tabela tabela--lista tabela--linhas">
        <caption className="so-leitor">Itens da nota {recibo.nota.numero} que casaram com o catálogo</caption>
        <thead>
          <tr>
            <th scope="col">Item</th>
            <th scope="col" className="num">
              Quantidade
            </th>
            <th scope="col" className="num">
              Custo antes
            </th>
            <th scope="col" className="num">
              Custo da nota
            </th>
            <th scope="col" className="num">
              Variação
            </th>
            <th scope="col" className="num">
              Crédito por unidade
            </th>
          </tr>
        </thead>
        <tbody>
          {recibo.itensCasados.map((i) => (
            <tr key={`${i.itemId}:${String(i.nItem)}`}>
              <th scope="row" className="tabela__item">
                <span className="tabela__nome">{nomeDoItem(catalogo, i.itemId, i.descricaoNota)}</span>
                <span className="tabela__sub">
                  código <span className="num">{i.codigoFornecedor}</span> · NCM <span className="num">{ncm(i.ncm)}</span>
                </span>
              </th>
              <td data-rotulo="Quantidade" className="num">
                {inteiro(i.quantidade)}
              </td>
              <td data-rotulo="Custo antes" className="num">
                {reais(i.custoAnterior)}
              </td>
              <td data-rotulo="Custo da nota" className="num">
                {reais(i.custoNovo)}
                {!i.atualizaCusto && <span className="tabela__sub tabela__sub--texto">entrou no histórico, custo mantido</span>}
              </td>
              <td data-rotulo="Variação" className="num">
                {i.variacaoPct === null ? TRACO : `${Number(i.variacaoPct) > 0 ? '+' : ''}${porcentagem(i.variacaoPct)}`}
              </td>
              <td data-rotulo="Crédito por unidade" className="num">
                {i.creditoCompraUnitario === null ? TRACO : reaisPorUnidade(i.creditoCompraUnitario)}
                {i.fonteCredito !== null && <span className="tabela__sub tabela__sub--texto">{FONTE_DO_CREDITO[i.fonteCredito]}</span>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function LinhaSemParDaNota({
  linha,
  recibo,
  catalogo,
  aoCadastrar,
}: {
  linha: LinhaSemPar;
  recibo: ReciboNota;
  catalogo: Catalogo | undefined;
  aoCadastrar: (origem: OrigemDaNota) => void;
}) {
  const gravacao = useGravacao();
  const idMotivo = useId();
  const cadastravel = cadastravelDaNota(linha, recibo.nota, recibo.itensSemPar);
  let acao = null;
  if (linha.itemCadastrado) {
    const nome = catalogo?.itens.find((i) => i.id === linha.itemCadastrado)?.descricao;
    acao = <span className="pendencia__feito">Cadastrado no catálogo{nome ? `: ${nome}` : ''}.</span>;
  } else if (cadastravel.pode) {
    const { origem } = cadastravel;
    acao = (
      <BotaoGravar
        gravacao={gravacao}
        ocupado={catalogo === undefined}
        idMotivo={idMotivo}
        onClick={() => {
          aoCadastrar(origem);
        }}
      >
        Cadastrar este item
      </BotaoGravar>
    );
  } else if (cadastravel.motivo !== null) {
    acao = <span className="texto-suave tabela__sub">{cadastravel.motivo}</span>;
  }
  return (
    <li className="pendencia pendencia--com-acao">
      <span className="pendencia__texto">
        <span>{linha.descricaoNota}</span>
        <span className="texto-suave tabela__sub">
          código <span className="num">{linha.codigoFornecedor}</span> · NCM <span className="num">{ncm(linha.ncm)}</span>
          {linha.unidade ? (
            <>
              {' '}
              · <span className="num">{linha.unidade}</span>
            </>
          ) : null}
          {linha.custoUnitario !== null && linha.custoUnitario !== undefined ? (
            <>
              {' '}
              · custo <span className="num">{reaisPorUnidade(linha.custoUnitario)}</span>
            </>
          ) : null}
        </span>
        {!linha.itemCadastrado && <span className="pendencia__motivo">{linha.motivo ?? 'Sem par no catálogo.'}</span>}
      </span>
      {acao}
    </li>
  );
}

function SemPar({
  recibo,
  catalogo,
  aoCadastrar,
}: {
  recibo: ReciboNota;
  catalogo: Catalogo | undefined;
  aoCadastrar: (origem: OrigemDaNota) => void;
}) {
  const faltam = recibo.itensSemPar.filter((i) => !i.itemCadastrado).length;
  return (
    <div className="recibo__secao">
      <h3>
        Itens que não casaram com o catálogo (<span className="num">{inteiro(recibo.itensSemPar.length)}</span>)
      </h3>
      <p className="texto-suave">
        Não mudaram custo. Um item casa quando o código do fornecedor, a NCM e a unidade batem com o cadastro.
        {faltam > 0 ? ' Um código sem cadastro vira item daqui, com o custo desta nota.' : ''}
      </p>
      <ul className="lista">
        {recibo.itensSemPar.map((i) => (
          <LinhaSemParDaNota
            key={`${i.codigoFornecedor}:${String(i.nItem)}`}
            linha={i}
            recibo={recibo}
            catalogo={catalogo}
            aoCadastrar={aoCadastrar}
          />
        ))}
      </ul>
    </div>
  );
}

/**
 * O catálogo não carregou (#183, I-2): "Cadastrar este item" e "Desfazer" dependem dele e ficavam desligados sem dizer
 * por quê. Aparece uma vez no recibo, com "Tentar de novo".
 */
function CatalogoQueFalhou({ recurso }: { recurso: EstadoRecurso<Catalogo> }) {
  return (
    <div className="recibo__secao">
      <p className="texto-suave">
        O catálogo não carregou: “Cadastrar este item” e “Desfazer” ficam desligados até ele carregar.
      </p>
      <FalhaNoBloco erro={recurso.erro} aoTentar={recurso.recarregar} tentando={recurso.carregando} />
    </div>
  );
}

interface PropsRecibo {
  recibo: ReciboNota;
  catalogo: Catalogo | undefined;
  /** O recurso do catálogo, para o recibo dizer quando ele falhou. */
  recursoDoCatalogo: EstadoRecurso<Catalogo>;
  /** Os ids dos alertas abertos agora, ou null sem a lista (aí quem decide é o backend, com 409). */
  abertos: ReadonlySet<string> | null;
  /** O recurso da lista dos alertas abertos, para o recibo dizer quando ela falhou. */
  recursoDosAlertas: EstadoRecurso<unknown>;
  aoAplicado: () => void;
  aoCadastrar: (origem: OrigemDaNota) => void;
}

export function Recibo(props: PropsRecibo) {
  const { recibo, catalogo, recursoDoCatalogo, abertos, recursoDosAlertas, aoAplicado, aoCadastrar } = props;
  const { nota } = recibo;
  const dependeDoCatalogo = recibo.alertas.length > 0 || recibo.itensSemPar.some((i) => !i.itemCadastrado);
  const catalogoFalhou = catalogo === undefined && recursoDoCatalogo.erro !== undefined && dependeDoCatalogo;
  return (
    <Bloco
      titulo={`Recibo da nota ${nota.numero}`}
      className="notas__recibo"
      extra={
        <span className="bloco__meta">
          {nota.serie ? `série ${nota.serie} · ` : ''}emitida em {dataDoDocumento(nota.dataEmissao)}
        </span>
      }
    >
      {recibo.jaImportada && (
        <p className="aviso-neutro" role="status">
          Esta nota já tinha sido importada: nada foi gravado de novo. Este é o recibo da primeira vez.
        </p>
      )}
      <p className="achado">{achadoDoRecibo(recibo, catalogo)}</p>
      {catalogoFalhou && <CatalogoQueFalhou recurso={recursoDoCatalogo} />}
      <dl className="recibo__dados">
        <div>
          <dt>Emitente</dt>
          <dd>
            {nota.emitente.nome}
            <span className="tabela__sub num">{formatarCnpj(nota.emitente.cnpj)}</span>
          </dd>
        </div>
        <div>
          <dt>Crédito das compras</dt>
          <dd>
            {nota.temGrupoIbsCbs
              ? 'Lido da própria nota, que traz a CBS e o IBS destacados.'
              : 'A nota não traz a CBS e o IBS destacados: o crédito foi estimado sobre o custo.'}
          </dd>
        </div>
        {nota.homologacao && (
          <div>
            <dt>Ambiente</dt>
            <dd>Nota de teste, sem valor fiscal.</dd>
          </div>
        )}
      </dl>
      {recibo.alertas.length > 0 && (
        <div className="recibo__secao">
          <h3>Margem abaixo da meta depois desta nota</h3>
          <FalhaDosAlertasAbertos alertas={recursoDosAlertas} />
          <ul className="lista">
            {recibo.alertas.map((a) => (
              <AlertaDoRecibo
                key={a.id}
                alerta={a}
                aberto={abertos === null ? null : abertos.has(a.id)}
                catalogo={catalogo}
                aoAplicado={aoAplicado}
              />
            ))}
          </ul>
          <p className="texto-suave origem">
            Os alertas abertos também ficam no <Link para="/painel">Painel</Link>.
          </p>
        </div>
      )}
      {recibo.itensCasados.length > 0 && (
        <div className="recibo__secao">
          <h3>
            Itens que casaram com o catálogo (<span className="num">{inteiro(recibo.itensCasados.length)}</span>)
          </h3>
          <TabelaCasados recibo={recibo} catalogo={catalogo} />
        </div>
      )}
      {recibo.itensSemPar.length > 0 && <SemPar recibo={recibo} catalogo={catalogo} aoCadastrar={aoCadastrar} />}
      {recibo.premissas.length > 0 && (
        <div className="recibo__secao">
          <h3>Premissas</h3>
          {recibo.avisoSimulacao && <p className="texto-suave">{recibo.avisoSimulacao}</p>}
          <ListaDePremissas premissas={recibo.premissas} compacta />
        </div>
      )}
    </Bloco>
  );
}
