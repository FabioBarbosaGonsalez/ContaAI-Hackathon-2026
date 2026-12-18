// Catálogo e impacto (inventário §2): "quanto de CBS/IBS cada item carrega e quanto sobra?".
//
// A tabela é o catálogo calculado num regime, um lote de referência por item. Os dois regimes são calculados nos
// motores, e o bloco "Tradicional × híbrido" (UX-P2) os põe lado a lado, com somas dos valores que a tabela mostra;
// nenhuma alíquota é refeita na tela. A troca de regime só escolhe a tabela. A tabela fica em TabelaDoCatalogo.tsx, a
// comparação em ComparacaoDeRegimes.tsx e as contas em contasDoCatalogo.ts. As ações de cada linha: explicar
// ("Por que esse valor?"), mudar o preço e, na linha que precisa, corrigir a classificação, que ali é a ação
// principal (UX-P6). Desde a C3b2: cadastrar o item e, em cada linha, editar o cadastro e arquivar
// (CadastroDoItem.tsx).
//
// As sugestões do contador (3c-a, decisão F): o contador sugere o preço ou a classificação na linha do item (no lugar
// de "Mudar preço" e de "Corrigir", que gravariam direto); as pendentes aparecem logo abaixo da linha do item, e o
// dono e o membro aceitam ou recusam ali (Sugestoes.tsx).

import { useId, useState } from 'react';
import { catalogoVazio, useCalculo, useCatalogo, useGravacao } from '../dados/empresa.ts';
import { inteiro } from '../dados/formatar.ts';
import { antesDaComparacao, NOME_REGIME, type ItemCatalogo, type Regime } from '../dados/pedidos.ts';
import { usePapelNasSugestoes, useSugestoes } from '../dados/sugestoes.ts';
import { Link } from '../shell/navegacao.tsx';
import { Pagina } from '../shell/Pagina.tsx';
import {
  AvisoDeGravar,
  Bloco,
  Carregando,
  ComoCalculamos,
  FalhaDaRecarga,
  FalhaDasSugestoes,
  FalhaNoBloco,
  SemCalculo,
  useBarreiraDeGravar,
} from './comum.tsx';
import { AlterarItem, CadastrarItem } from './CadastroDoItem.tsx';
import { Comparacao } from './ComparacaoDeRegimes.tsx';
import { achadoDoCatalogo, itensSemReducao } from './contasDoCatalogo.ts';
import { AlterarPreco, CorrigirClassificacao, type PedidoDeCorrecao } from './Dialogos.tsx';
import { Explicacao, type PedidoDeExplicacao } from './Explicacao.tsx';
import { Sugerir, type PedidoDeSugestao } from './Sugestoes.tsx';
import { Tabela } from './TabelaDoCatalogo.tsx';
import './telas.css';

const REGIMES: Regime[] = ['simples_tradicional', 'simples_hibrido'];
/** O bloco da tabela, onde fica a falha do cálculo; as premissas apontam para ele quando o cálculo falha. */
const TITULO_DA_TABELA = 'CBS e IBS por item';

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
