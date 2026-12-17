// O resumo do Painel: a faixa de situação do topo (etapa 8, #131), "Meus produtos" (#132), a última nota de compra e o
// Painel da empresa sem itens (C3a), com os dados do cadastro.

import { useId } from 'react';
import { useNotas } from '../dados/empresa.ts';
import { cnpj, dataDoDocumento, inteiro, porcentagem, reais } from '../dados/formatar.ts';
import {
  NOME_REGIME,
  situacaoDoItem,
  ultimaNota,
  type SituacaoDoItem,
  type Carrinho,
  type Catalogo,
} from '../dados/pedidos.ts';
import { Link } from '../shell/navegacao.tsx';
import { ImagemDoProduto } from './AlertaDoPainel.tsx';
import { Bloco, Carregando, FalhaNoBloco, SemCalculo } from './comum.tsx';
import { TITULO_MARGENS } from './MargensDoPainel.tsx';

/**
 * A última nota de compra. O catálogo diz qual nota deu o custo atual dos itens. Sem nenhum custo de nota (a empresa
 * nova, ou uma nota em que nenhum item casou), a lista das notas (GET /notas) diz se alguma já foi importada: sem
 * ela, o bloco diria "nenhuma nota" depois de uma nota toda sem par (achado na C3a).
 */
export function BlocoNota({ catalogo }: { catalogo: Catalogo | undefined }) {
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

/** A empresa cadastrada, sem itens no catálogo: os dados do cadastro, como a API os devolve. */
export function PainelSemItens({ catalogo }: { catalogo: Catalogo }) {
  const { empresa } = catalogo;
  return (
    <div className="grade">
      <Bloco titulo={TITULO_MARGENS} className="painel__margens">
        <div className="margens__achado">
          <p className="achado achado--linha">Nenhum item no catálogo ainda.</p>
          <p className="texto-suave">
            A margem de cada item contra a meta e os alertas das notas de compra aparecem aqui quando o catálogo tiver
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
export function ResumoDoPainel({ catalogo, calculo }: PropsResumo) {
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
          <dt className="situacao situacao--ok">Na meta de margem</dt>
          <dd className="num resumo__valor">{pronto ? inteiro(conta.ok) : carregando}</dd>
          <dd className="resumo__nota">{pronto && `de ${inteiro(total)} ${produtos(total)}`}</dd>
        </div>
        <div className="resumo__celula">
          <dt className="situacao situacao--alerta">Precisam de preço novo</dt>
          <dd className={`num resumo__valor${conta.alerta > 0 ? ' negativo' : ''}`}>
            {pronto ? inteiro(conta.alerta) : carregando}
          </dd>
          <dd className="resumo__nota">
            {pronto && (conta.alerta === 0 ? 'nenhum abaixo da meta' : 'margem abaixo da meta')}
          </dd>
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
  return `Margem ${porcentagem(margem)}, ${situacao === 'alerta' ? 'abaixo da meta' : 'na meta'}`;
}

const MAXIMO_DA_LISTA = 5;
const ORDEM_DA_SITUACAO: Record<SituacaoDoItem, number> = { alerta: 0, incompleto: 1, ok: 2 };

/**
 * "Meus produtos" ao lado de "O que fazer agora" (etapa 8, #132): uma lista curta, primeiro o que precisa de preço
 * novo, depois o cadastro incompleto e por fim o que está na meta, na ordem do catálogo dentro de cada grupo.
 * "Ver todos" leva ao Catálogo.
 */
export function BlocoProdutos({ catalogo, calculo, semCalculo }: PropsResumo & { semCalculo: boolean }) {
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
