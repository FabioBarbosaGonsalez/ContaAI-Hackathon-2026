// Diálogos que gravam no catálogo: corrigir a classificação (REG-011/VSN-047) e alterar o preço.
//
// Nada é gravado sem o clique (P3). As candidatas vêm de GET /busca/ncm para a NCM do item, na data do
// cenário: o backend só aceita uma delas e tira o CST da fundamentação oficial (ADR 0011).

import { useEffect, useId, useRef, useState, type ReactNode, type SubmitEvent } from 'react';
import { chamar } from '../api/cliente.ts';
import { ErroApi } from '../api/problema.ts';
import { useCnpjDaTela, useGravacao } from '../dados/empresa.ts';
import { ncm as formatarNcm, porcentagem, reais } from '../dados/formatar.ts';
import { alcanceDaClassificacao, recusaEmPalavras, type Candidata, type Catalogo, type ErroMotor, type ItemCatalogo } from '../dados/pedidos.ts';
import { useRecurso } from '../dados/recurso.ts';
import { marcarOrigem } from '../estilo/origem.ts';
import { useSessao } from '../sessao/contexto.tsx';
import {
  AvisoDeGravar,
  Carregando,
  ComRegiaoVivaPropria,
  DetalhesTecnicos,
  FalhaNoBloco,
  useBarreiraDeGravar,
} from './comum.tsx';
import { Campo } from './formulario.tsx';

/**
 * Abre e fecha o <dialog> conforme `aberto`. `modal` decide, a cada abertura, se ele bloqueia a página (showModal, o
 * padrão) ou fica ao lado dela (show: o chat no computador, Chat.tsx).
 */
export function useDialogo(aberto: boolean, modal: () => boolean = () => true) {
  const ref = useRef<HTMLDialogElement>(null);
  const refModal = useRef(modal);
  useEffect(() => {
    refModal.current = modal;
  });
  useEffect(() => {
    const dialogo = ref.current;
    if (!dialogo) {
      return;
    }
    if (aberto && !dialogo.open) {
      // O gatilho é quem tinha o foco antes de abrir; o diálogo nasce dele (estilo/origem.ts).
      const gatilho = document.activeElement;
      if (refModal.current()) {
        dialogo.showModal();
      } else {
        dialogo.show();
      }
      marcarOrigem(dialogo, gatilho);
    } else if (!aberto && dialogo.open) {
      dialogo.close();
    }
  }, [aberto]);
  return ref;
}

function mensagemDaFalha(erro: unknown): string {
  return erro instanceof ErroApi ? erro.message : 'Não foi possível gravar.';
}

interface PropsMolde {
  aberto: boolean;
  titulo: string;
  aoFechar: () => void;
  children: ReactNode;
  /** Os formulários do catálogo e dos clientes: mais largos que os diálogos de um campo só. */
  largo?: boolean;
}

export function Molde({ aberto, titulo, aoFechar, children, largo = false }: PropsMolde) {
  const ref = useDialogo(aberto);
  const idTitulo = useId();
  return (
    <dialog ref={ref} className={largo ? 'dialogo dialogo--largo' : 'dialogo'} aria-labelledby={idTitulo} onClose={aoFechar}>
      <h2 id={idTitulo}>{titulo}</h2>
      <ComRegiaoVivaPropria>{aberto && children}</ComRegiaoVivaPropria>
    </dialog>
  );
}

// ---------------------------------------------------------------------------
// Corrigir a classificação

export interface PedidoDeCorrecao {
  item: ItemCatalogo;
  erro: ErroMotor;
}

interface PropsOpcaoCandidata {
  c: Candidata;
  nome: string;
  atual: boolean;
  /** Já vem marcada (a classificação que o chat propôs, 3c-b). */
  marcada?: boolean;
}

export function OpcaoCandidata({ c, nome, atual, marcada = false }: PropsOpcaoCandidata) {
  const id = useId();
  return (
    <div className="candidata">
      <input id={id} type="radio" name={nome} value={c.cClassTrib} disabled={atual} defaultChecked={marcada && !atual} />
      <label htmlFor={id} className="candidata__texto">
        <span className="candidata__linha">
          <span className="num">{c.cClassTrib}</span>
          <span>{c.descricao}</span>
        </span>
        <span className="candidata__meta">
          Redução de <span className="num">{porcentagem(c.reducaoPct)}</span>
          {` · ${alcanceDaClassificacao(c.especificaDoProduto)}`}
          {atual ? ' · a classificação atual' : ''}
        </span>
      </label>
    </div>
  );
}

/**
 * As classificações válidas para a NCM do item, na data do cenário (GET /busca/ncm). Servem à correção e à sugestão
 * do contador (3c-a): o backend só aceita uma delas.
 */
export function useCandidatas(item: ItemCatalogo | null | undefined, data: string) {
  const { api } = useSessao();
  const busca = useRecurso(item?.ncm ? `busca:${item.ncm}:${data}` : null, (sinal) =>
    chamar(api.GET('/busca/ncm', { params: { query: { q: item?.ncm ?? '', data } }, signal: sinal })),
  );
  const candidatas = busca.dados?.candidatos.find((c) => c.ncm === item?.ncm)?.classificacoes ?? [];
  return { busca, candidatas };
}

interface PropsCorrigir {
  pedido: PedidoDeCorrecao | null;
  catalogo: Catalogo;
  aoFechar: () => void;
  aoGravar: () => void;
}

export function CorrigirClassificacao({ pedido, catalogo, aoFechar, aoGravar }: PropsCorrigir) {
  const { api } = useSessao();
  const gravacao = useGravacao();
  const barreira = useBarreiraDeGravar(gravacao);
  const nome = useId();
  const [falha, setFalha] = useState<string | null>(null);
  const [gravando, setGravando] = useState(false);
  const data = catalogo.cenario.operacao.data;

  const item = pedido?.item;
  const { busca, candidatas } = useCandidatas(item, data);

  const fechar = () => {
    setFalha(null);
    barreira.limpar();
    aoFechar();
  };

  const gravar = async (evento: SubmitEvent<HTMLFormElement>) => {
    evento.preventDefault();
    if (barreira.barrar()) {
      return;
    }
    const escolhida = new FormData(evento.currentTarget).get(nome);
    if (!item || typeof escolhida !== 'string') {
      setFalha('Escolha uma das classificações.');
      return;
    }
    setGravando(true);
    setFalha(null);
    try {
      await chamar(
        api.POST('/catalogo/{item_id}/classificacao', {
          params: { path: { item_id: item.id } },
          body: { cnpj: catalogo.empresa.cnpj, cClassTrib: escolhida },
        }),
      );
      aoGravar();
      fechar();
    } catch (erro) {
      setFalha(mensagemDaFalha(erro));
    } finally {
      setGravando(false);
    }
  };

  return (
    <Molde aberto={pedido !== null} titulo="Corrigir a classificação" aoFechar={fechar}>
      {pedido && item && (
        <form className="dialogo__corpo" onSubmit={(e) => void gravar(e)}>
          <p>
            {item.descricao}. {recusaEmPalavras(item.cClassTrib)} Escolha uma das opções abaixo.
          </p>
          <p className="texto-suave">
            As opções são as classificações que valem para este produto, pela lista oficial da Receita, na data do
            cenário. A escolha é sua; confira com o contador.
          </p>
          <DetalhesTecnicos>
            NCM <span className="num">{formatarNcm(item.ncm)}</span> · classificação{' '}
            <span className="num">{item.cClassTrib}</span> · erro da calculadora{' '}
            <span className="num">{pedido.erro.codigo}</span>: {pedido.erro.titulo}
          </DetalhesTecnicos>
          {busca.erro !== undefined ? (
            <FalhaNoBloco erro={busca.erro} aoTentar={busca.recarregar} tentando={busca.carregando} />
          ) : busca.dados === undefined ? (
            <Carregando linhas={2} />
          ) : candidatas.length === 0 ? (
            <p>Não há classificação válida para esta NCM nos dados abertos.</p>
          ) : (
            <fieldset className="candidatas">
              <legend className="so-leitor">Classificações válidas para a NCM</legend>
              {candidatas.map((c) => (
                <OpcaoCandidata key={c.cClassTrib} c={c} nome={nome} atual={c.cClassTrib === item.cClassTrib} />
              ))}
            </fieldset>
          )}
          {falha !== null && (
            <p className="dialogo__falha" role="alert">
              {falha}
            </p>
          )}
          <AvisoDeGravar gravacao={gravacao} tentou={barreira.tentou} />
          <div className="dialogo__acoes">
            <button type="button" className="botao-secundario" onClick={fechar}>
              Cancelar
            </button>
            <button type="submit" className="botao-principal" disabled={gravando || candidatas.length === 0}>
              Gravar a classificação
            </button>
          </div>
        </form>
      )}
    </Molde>
  );
}

// ---------------------------------------------------------------------------
// Alterar o preço de venda

interface PropsPreco {
  item: ItemCatalogo | null;
  aoFechar: () => void;
  aoGravar: () => void;
}

/** "3,97" ou "3.97" → "3.97"; até 2 casas, sem sinal. Fora disso, null. */
export function lerPreco(texto: string): string | null {
  const limpo = texto.trim().replace(/^R\$\s*/u, '').replace(',', '.');
  return /^\d{1,9}(\.\d{1,2})?$/u.test(limpo) && Number(limpo) > 0 ? limpo : null;
}

export function AlterarPreco({ item, aoFechar, aoGravar }: PropsPreco) {
  const { api } = useSessao();
  const gravacao = useGravacao();
  const barreira = useBarreiraDeGravar(gravacao);
  const cnpj = useCnpjDaTela();
  // O erro do campo fica no campo (como nos formulários da conta, ADR 0021, etapa 6); a falha da API, no quadro.
  const [erroDoCampo, setErroDoCampo] = useState<string | null>(null);
  const [falha, setFalha] = useState<string | null>(null);
  const [gravando, setGravando] = useState(false);

  const fechar = () => {
    setFalha(null);
    setErroDoCampo(null);
    barreira.limpar();
    aoFechar();
  };

  const gravar = async (evento: SubmitEvent<HTMLFormElement>) => {
    evento.preventDefault();
    if (barreira.barrar()) {
      return;
    }
    const texto = new FormData(evento.currentTarget).get('preco');
    const valor = typeof texto === 'string' ? lerPreco(texto) : null;
    if (!item || valor === null) {
      setErroDoCampo('Informe o preço em reais, com até 2 casas (ex.: 3,99).');
      return;
    }
    setErroDoCampo(null);
    if (cnpj === null) {
      return; // sem empresa na tela, o diálogo nem abre (o catálogo não carrega)
    }
    setGravando(true);
    setFalha(null);
    try {
      await chamar(
        api.POST('/catalogo/{item_id}/preco', {
          params: { path: { item_id: item.id } },
          body: { cnpj, valorUnitario: valor },
        }),
      );
      aoGravar();
      fechar();
    } catch (erro) {
      setFalha(mensagemDaFalha(erro));
    } finally {
      setGravando(false);
    }
  };

  return (
    <Molde aberto={item !== null} titulo="Alterar o preço de venda" aoFechar={fechar}>
      {item && (
        <form className="dialogo__corpo" onSubmit={(e) => void gravar(e)}>
          <p>
            {item.descricao}. Preço atual <span className="num dinheiro">{reais(item.precoVenda)}</span> por{' '}
            {item.unidade}.
          </p>
          <Campo
            rotulo="Novo preço por unidade"
            ajuda="Em reais, com até 2 casas."
            erro={erroDoCampo}
            name="preco"
            className="num"
            inputMode="decimal"
            autoComplete="off"
            defaultValue={item.precoVenda.replace('.', ',')}
            required
          />
          {falha !== null && (
            <p className="dialogo__falha" role="alert">
              {falha}
            </p>
          )}
          <AvisoDeGravar gravacao={gravacao} tentou={barreira.tentou} />
          <div className="dialogo__acoes">
            <button type="button" className="botao-secundario" onClick={fechar}>
              Cancelar
            </button>
            <button type="submit" className="botao-principal" disabled={gravando}>
              Gravar o preço
            </button>
          </div>
        </form>
      )}
    </Molde>
  );
}
