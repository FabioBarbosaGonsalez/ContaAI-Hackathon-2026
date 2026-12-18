// Os cartões das ações que o chat propõe (3c-b, etapa 7; ADR 0019).
//
// - O backend monta as ações a partir dos resultados das ferramentas, nunca do texto da IA. Nada é aplicado sem o
//   clique (P3): cada cartão tem o seu botão, e o que ele grava é o que o cartão mostra.
// - Aplicar o preço e corrigir a classificação gravam no catálogo como a tela grava (POST /catalogo/{id}/preco e
//   /classificacao). Quem pode é quem grava (useGravacao): na demonstração sem espaço, o clique não grava e diz por quê,
//   com o botão de criar o espaço (C6).
// - O contador só sugere (decisão C): no lugar de aplicar e de corrigir, "Sugerir ao dono" abre a sugestão (POST
//   /sugestoes) com o valor da proposta e um motivo escrito com os números dela, que ele confere antes de enviar.
// - Confirmar a classificação de um produto novo (decisão D): "Cadastrar no catálogo" abre o formulário do item (C3b)
//   com a descrição, a NCM e a classificação escolhidas. O contador não cadastra item: o cartão só mostra as opções.
// - Depois de gravar, a página embaixo do painel pede os dados de novo (sessao/mudancas.ts).

import { useId, useState, type ReactNode, type SubmitEvent } from 'react';
import { chamar } from '../api/cliente.ts';
import type { components } from '../api/esquema.gen.ts';
import { fraseDaGravacao } from '../api/problema.ts';
import { gravarPreco, useGravacao } from '../dados/empresa.ts';
import { ncm as formatarNcm, porcentagem, reais } from '../dados/formatar.ts';
import { alcanceDaClassificacao, recusaEmPalavras, type Catalogo, type ItemCatalogo } from '../dados/pedidos.ts';
import { usePapelNasSugestoes } from '../dados/sugestoes.ts';
import { useSessao } from '../sessao/contexto.tsx';
import { CadastrarItem, FRASE_DO_SELETIVO, type ItemDoChat } from './CadastroDoItem.tsx';
import {
  AvisoDeGravar,
  DetalhesTecnicos,
  FalhaEmLinha,
  useBarreiraDeGravar,
  useFocoAoSumir,
  usePapelVivo,
} from './comum.tsx';
import { OpcaoCandidata } from './Dialogos.tsx';
import { NovoPreco } from './precoAplicado.tsx';
import { Sugerir, type PedidoDeSugestao } from './Sugestoes.tsx';

type Acao = components['schemas']['ChatResposta']['acoesPropostas'][number];
type AplicarPreco = components['schemas']['AcaoAplicarPreco'];
type CorrigirClassificacao = components['schemas']['AcaoCorrigirClassificacao'];
type ConfirmarClassificacao = components['schemas']['AcaoConfirmarClassificacao'];

export const FRASE_ITEM_FORA = 'Este item não está mais no catálogo da empresa.';
/** Recarregar a página apagaria a conversa: depois de uma gravação sem resposta, a pessoa confere no Catálogo. */
const CONFIRA_NO_CATALOGO = 'confira no Catálogo antes de repetir.';
export const FRASE_CONTADOR_NAO_CADASTRA = 'O contador só sugere: quem cadastra o item é o dono ou um membro.';

/** O motivo da sugestão de preço, só com os números da proposta (o contador confere e muda o que quiser). */
export function motivoDoPreco(acao: AplicarPreco): string {
  return (
    `Preço para a meta de margem de ${porcentagem(acao.margemAlvoPct)}: ` +
    `com ${reais(acao.valorUnitarioSugerido)} a margem fica em ${porcentagem(acao.margemObtidaPct)} (cálculo do ContaAI com as calculadoras oficiais).`
  );
}

/** O motivo da sugestão de classificação, em palavras: o erro da calculadora fica nos detalhes técnicos do cartão. */
function motivoDaClassificacao(cClassTribAtual: string): string {
  return recusaEmPalavras(cClassTribAtual);
}

function Cartao({ titulo, children }: { titulo: string; children: ReactNode }) {
  const id = useId();
  return (
    <section className="chat__acao" aria-labelledby={id}>
      <h4 id={id} className="chat__acao__titulo">
        {titulo}
      </h4>
      {children}
    </section>
  );
}

// Feito (e a FalhaEmLinha, de comum.tsx) ficam dentro do role="log" da conversa, que já os lê quando entram: sem
// região viva própria lá (#183).
function Feito({ texto }: { texto: string }) {
  const papel = usePapelVivo('status');
  return (
    <p className="chat__acao__feito" role={papel}>
      {texto}
    </p>
  );
}

// ---------------------------------------------------------------------------
// Aplicar o preço

function CartaoDoPreco({ acao, item, catalogo, aoSugerir }: { acao: AplicarPreco; item: ItemCatalogo; catalogo: Catalogo; aoSugerir: (p: PedidoDeSugestao) => void }) {
  const sessao = useSessao();
  const papel = usePapelNasSugestoes();
  const [feito, setFeito] = useState<string | null>(null);
  const [falha, setFalha] = useState<string | null>(null);
  const atual = acao.valorUnitarioAtual ?? item.precoVenda;

  // O preço que a pessoa digitou (etapa 8, #129): o chat só mostra o preço que volta à meta.
  const aplicar = async (valor: string) => {
    setFalha(null);
    try {
      await gravarPreco(sessao.api, catalogo.empresa.cnpj, item.id, valor);
      setFeito(`Preço mudado: ${reais(valor)} por ${item.unidade}.`);
      sessao.mudancas.avisar();
    } catch (e) {
      setFalha(fraseDaGravacao(e, 'Não foi possível mudar o preço.', CONFIRA_NO_CATALOGO));
    }
  };

  return (
    <Cartao titulo={`Preço de venda · ${item.descricao}`}>
      <dl className="chat__acao__dados">
        <div>
          <dt>Hoje</dt>
          <dd className="num dinheiro">{reais(atual)}</dd>
        </div>
        <div>
          <dt>Para voltar à meta</dt>
          <dd className="num dinheiro">{reais(acao.valorUnitarioSugerido)}</dd>
        </div>
        <div>
          <dt>Meta de margem</dt>
          <dd className="num">{porcentagem(acao.margemAlvoPct)}</dd>
        </div>
        <div>
          <dt>Margem obtida</dt>
          <dd className="num">{porcentagem(acao.margemObtidaPct)}</dd>
        </div>
      </dl>
      {feito !== null ? (
        <Feito texto={feito} />
      ) : papel === 'sugere' ? (
        <p className="chat__comandos">
          <button
            type="button"
            className="botao-secundario"
            onClick={() => {
              aoSugerir({
                item,
                tipo: 'preco',
                doChat: { valorUnitario: acao.valorUnitarioSugerido, motivo: motivoDoPreco(acao) },
              });
            }}
          >
            Sugerir ao dono
          </button>
        </p>
      ) : (
        <>
          <FalhaEmLinha texto={falha} />
          <NovoPreco sugerido={acao.valorUnitarioSugerido} semMeta aoGravar={aplicar} />
        </>
      )}
    </Cartao>
  );
}

// ---------------------------------------------------------------------------
// Corrigir a classificação

interface PropsFormularioDaCorrecao {
  onSubmit: (evento: SubmitEvent<HTMLFormElement>) => void;
  children: ReactNode;
}

/** Gravada a classificação, o formulário some com o botão que tinha o foco, e ele vai ao título do cartão (#202). */
function FormularioDaCorrecao({ onSubmit, children }: PropsFormularioDaCorrecao) {
  const ref = useFocoAoSumir<HTMLFormElement>();
  return (
    <form ref={ref} className="chat__acao__formulario" onSubmit={onSubmit}>
      {children}
    </form>
  );
}

function CartaoDaCorrecao({ acao, item, catalogo, aoSugerir }: { acao: CorrigirClassificacao; item: ItemCatalogo; catalogo: Catalogo; aoSugerir: (p: PedidoDeSugestao) => void }) {
  const sessao = useSessao();
  const gravacao = useGravacao();
  const barreira = useBarreiraDeGravar(gravacao);
  const papel = usePapelNasSugestoes();
  const nome = useId();
  const idMotivo = useId();
  const [gravando, setGravando] = useState(false);
  const [feito, setFeito] = useState<string | null>(null);
  const [falha, setFalha] = useState<string | null>(null);

  const escolhida = (formulario: HTMLFormElement): string | null => {
    const valor = new FormData(formulario).get(nome);
    return typeof valor === 'string' ? valor : null;
  };

  const gravar = async (formulario: HTMLFormElement) => {
    if (gravando || barreira.barrar()) {
      return;
    }
    const cClassTrib = escolhida(formulario);
    if (cClassTrib === null) {
      setFalha('Escolha uma das classificações.');
      return;
    }
    setGravando(true);
    setFalha(null);
    try {
      await chamar(
        sessao.api.POST('/catalogo/{item_id}/classificacao', {
          params: { path: { item_id: item.id } },
          body: { cnpj: catalogo.empresa.cnpj, cClassTrib },
        }),
      );
      setFeito(`Classificação ${cClassTrib} gravada.`);
      sessao.mudancas.avisar();
    } catch (e) {
      setFalha(fraseDaGravacao(e, 'Não foi possível gravar a classificação.', CONFIRA_NO_CATALOGO));
    } finally {
      setGravando(false);
    }
  };

  return (
    <Cartao titulo={`Classificação · ${item.descricao}`}>
      <p>{recusaEmPalavras(item.cClassTrib)} Escolha uma das opções abaixo.</p>
      <DetalhesTecnicos>
        NCM <span className="num">{formatarNcm(acao.ncm)}</span> · classificação{' '}
        <span className="num">{item.cClassTrib}</span> · erro da calculadora <span className="num">{acao.erro.codigo}</span>
        : {acao.erro.titulo}
      </DetalhesTecnicos>
      {feito !== null ? (
        <Feito texto={feito} />
      ) : (
        <FormularioDaCorrecao
          onSubmit={(e) => {
            e.preventDefault();
            const formulario = e.currentTarget;
            if (papel === 'sugere') {
              const cClassTrib = escolhida(formulario);
              const motivo = motivoDaClassificacao(item.cClassTrib);
              aoSugerir({ item, tipo: 'classificacao', doChat: cClassTrib === null ? { motivo } : { cClassTrib, motivo } });
            } else {
              void gravar(formulario);
            }
          }}
        >
          <fieldset className="candidatas">
            <legend>Classificações válidas para a NCM, nos dados abertos</legend>
            {acao.candidatas.map((c) => (
              <OpcaoCandidata key={c.cClassTrib} c={c} nome={nome} atual={c.cClassTrib === item.cClassTrib} />
            ))}
          </fieldset>
          <FalhaEmLinha texto={falha} />
          {papel === 'sugere' ? (
            <p className="chat__comandos">
              <button type="submit" className="botao-secundario">
                Sugerir ao dono
              </button>
            </p>
          ) : (
            <div className="gravar">
              <button
                type="submit"
                className="botao-secundario"
                aria-disabled={gravando || undefined}
                aria-describedby={gravacao.pode ? undefined : idMotivo}
              >
                {gravando ? 'Gravando…' : 'Gravar a classificação'}
              </button>
              <AvisoDeGravar gravacao={gravacao} tentou={barreira.tentou} id={idMotivo} />
            </div>
          )}
        </FormularioDaCorrecao>
      )}
    </Cartao>
  );
}

// ---------------------------------------------------------------------------
// Confirmar a classificação de um produto novo

function CartaoDaConfirmacao({ acao, aoCadastrar }: { acao: ConfirmarClassificacao; aoCadastrar: (item: ItemDoChat) => void }) {
  const gravacao = useGravacao();
  const barreira = useBarreiraDeGravar(gravacao);
  const papel = usePapelNasSugestoes();
  const nome = useId();
  const idMotivo = useId();
  const [falha, setFalha] = useState<string | null>(null);
  // O catálogo é de mercadorias, com NCM: um candidato de serviço (só NBS) não entra.
  const candidatos = acao.candidatos.filter((c): c is typeof c & { ncm: string } => typeof c.ncm === 'string');
  const contador = papel === 'sugere';

  return (
    <Cartao titulo={`Classificação · ${acao.itemDescricao}`}>
      <p className="texto-suave">A classificação fiscal é decisão sua ou do seu contador. O cálculo só vem depois de confirmar.</p>
      <form
        className="chat__acao__formulario"
        onSubmit={(e) => {
          e.preventDefault();
          if (barreira.barrar()) {
            return;
          }
          const valor = new FormData(e.currentTarget).get(nome);
          const [ncm, cClassTrib] = typeof valor === 'string' ? valor.split('|') : [];
          if (ncm === undefined || cClassTrib === undefined) {
            setFalha('Escolha a NCM e a classificação.');
            return;
          }
          setFalha(null);
          aoCadastrar({ descricao: acao.itemDescricao, ncm, cClassTrib });
        }}
      >
        {candidatos.map((c) => (
          <fieldset key={c.ncm} className="candidatas">
            <legend>
              NCM <span className="num">{formatarNcm(c.ncm)}</span> · {c.descricao}
            </legend>
            {c.tributadoPeloImpostoSeletivo && <p className="campo__ajuda">{FRASE_DO_SELETIVO}</p>}
            {c.classificacoes.map((cl) => (
              <OpcaoDoNovo
                key={cl.cClassTrib}
                valor={`${c.ncm}|${cl.cClassTrib}`}
                nome={nome}
                c={cl}
                desligada={c.tributadoPeloImpostoSeletivo || contador}
              />
            ))}
          </fieldset>
        ))}
        <FalhaEmLinha texto={falha} />
        {contador ? (
          <p className="gravar__motivo">{FRASE_CONTADOR_NAO_CADASTRA}</p>
        ) : (
          <div className="gravar">
            <button
              type="submit"
              className="botao-secundario"
              aria-describedby={gravacao.pode ? undefined : idMotivo}
            >
              Cadastrar no catálogo…
            </button>
            <AvisoDeGravar gravacao={gravacao} tentou={barreira.tentou} id={idMotivo} />
          </div>
        )}
      </form>
    </Cartao>
  );
}

interface PropsOpcaoDoNovo {
  valor: string;
  nome: string;
  c: ConfirmarClassificacao['candidatos'][number]['classificacoes'][number];
  /** A NCM com Imposto Seletivo (o cadastro ainda não aceita) ou o contador (não cadastra). */
  desligada: boolean;
}

function OpcaoDoNovo({ valor, nome, c, desligada }: PropsOpcaoDoNovo) {
  const id = useId();
  return (
    <div className="candidata">
      <input id={id} type="radio" name={nome} value={valor} disabled={desligada} />
      <label htmlFor={id} className="candidata__texto">
        <span className="candidata__linha">
          <span className="num">{c.cClassTrib}</span>
          <span>{c.descricao}</span>
        </span>
        <span className="candidata__meta">
          Redução de <span className="num">{porcentagem(c.reducaoPct)}</span>
          {` · ${alcanceDaClassificacao(c.especificaDoProduto)}`}
        </span>
      </label>
    </div>
  );
}

// ---------------------------------------------------------------------------
// As ações de uma resposta

function chaveDaAcao(acao: Acao): string {
  return acao.tipo === 'confirmar_classificacao' ? `${acao.tipo}:${acao.itemDescricao}` : `${acao.tipo}:${acao.itemId}`;
}

export const FRASE_ACOES_SEM_CATALOGO =
  'As ações não aparecem porque o catálogo não carregou: “Tentar de novo” fica no topo do chat.';

interface PropsAcoesDaResposta {
  acoes: readonly Acao[];
  catalogo: Catalogo | undefined;
  /**
   * O catálogo falhou (#183, J-3): sem isso, ele ficava igual ao que ainda carrega, e a frase prometia para sempre. O
   * "Tentar de novo" fica uma vez só, no topo do chat, e não em cada resposta.
   */
  catalogoFalhou?: boolean;
}

export function AcoesDaResposta({ acoes, catalogo, catalogoFalhou = false }: PropsAcoesDaResposta) {
  const sessao = useSessao();
  const [sugestao, setSugestao] = useState<PedidoDeSugestao | null>(null);
  const [cadastro, setCadastro] = useState<ItemDoChat | null>(null);
  const [frase, setFrase] = useState<string | null>(null);

  if (catalogo === undefined) {
    if (catalogoFalhou) {
      return <p className="texto-suave">{FRASE_ACOES_SEM_CATALOGO}</p>;
    }
    return <p className="texto-suave">As ações aparecem quando o catálogo carregar.</p>;
  }

  return (
    <div className="chat__acoes">
      {acoes.map((acao) => {
        if (acao.tipo === 'confirmar_classificacao') {
          return (
            <CartaoDaConfirmacao
              key={chaveDaAcao(acao)}
              acao={acao}
              aoCadastrar={(item) => {
                setFrase(null);
                setCadastro(item);
              }}
            />
          );
        }
        const item = catalogo.itens.find((i) => i.id === acao.itemId);
        if (item === undefined) {
          return (
            <Cartao key={chaveDaAcao(acao)} titulo={acao.tipo === 'aplicar_preco' ? 'Preço de venda' : 'Classificação'}>
              <p className="texto-suave">{FRASE_ITEM_FORA}</p>
            </Cartao>
          );
        }
        return acao.tipo === 'aplicar_preco' ? (
          <CartaoDoPreco key={chaveDaAcao(acao)} acao={acao} item={item} catalogo={catalogo} aoSugerir={setSugestao} />
        ) : (
          <CartaoDaCorrecao key={chaveDaAcao(acao)} acao={acao} item={item} catalogo={catalogo} aoSugerir={setSugestao} />
        );
      })}
      {frase !== null && <Feito texto={frase} />}
      <Sugerir
        pedido={sugestao}
        catalogo={catalogo}
        aoFechar={() => {
          setSugestao(null);
        }}
        aoSugerido={(texto) => {
          setFrase(texto);
          sessao.mudancas.avisar();
        }}
      />
      <CadastrarItem
        aberto={cadastro !== null}
        catalogo={catalogo}
        origem={null}
        doChat={cadastro}
        aoFechar={() => {
          setCadastro(null);
        }}
        aoCadastrado={(item) => {
          setCadastro(null);
          setFrase(`Item cadastrado no catálogo: ${item.descricao}.`);
          sessao.mudancas.avisar();
        }}
      />
    </div>
  );
}
