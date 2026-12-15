// As sugestões do contador (3c-a, etapa 9, decisão F; ADR 0019).
//
// - O contador sugere, no Catálogo, um preço de venda ou uma classificação para um item, com o motivo (que o cliente
//   lê). A classificação é uma das válidas para a NCM do item nos dados abertos do motor RR, as mesmas da correção
//   (useCandidatas): o backend recusa outra.
// - O dono e o membro aceitam ou recusam na linha do item. Aceitar lança o preço ou a classificação como a tela
//   lançaria, e o Catálogo é pedido de novo. Nada muda na empresa antes disso (P3: nada é gravado sem o clique).
// - O motivo, o e-mail do contador e os valores vêm da API e vão como texto (o React escapa).

import { useId, useState, type SubmitEvent } from 'react';
import { chamar } from '../api/cliente.ts';
import { instante, ncm as formatarNcm, reais } from '../dados/formatar.ts';
import type { Catalogo, ItemCatalogo } from '../dados/pedidos.ts';
import type { PapelNasSugestoes, Sugestao } from '../dados/sugestoes.ts';
import { useSessao } from '../sessao/contexto.tsx';
import { Carregando, FalhaNoBloco } from './comum.tsx';
import { Molde, OpcaoCandidata, lerPreco, useCandidatas } from './Dialogos.tsx';
import { falhaDe } from './formulario.tsx';

/** O tamanho máximo do motivo (SugestaoRequisicao.motivo, `maxLength` do contrato). */
export const MOTIVO_MAXIMO = 500;

export const FRASE_DO_MOTIVO = 'Escreva o motivo da sugestão: o cliente lê.';
export const FRASE_DO_PRECO = 'Informe o preço em reais, com até 2 casas (ex.: 3,99).';
export const FRASE_DA_CLASSIFICACAO = 'Escolha uma das classificações.';

/** O motivo sem os espaços das pontas, ou null se ficou vazio ou passou do tamanho. */
export function lerMotivo(texto: string): string | null {
  const limpo = texto.trim();
  return limpo.length > 0 && limpo.length <= MOTIVO_MAXIMO ? limpo : null;
}

export type TipoDaSugestao = 'preco' | 'classificacao';

export interface PedidoDeSugestao {
  item: ItemCatalogo;
  tipo: TipoDaSugestao;
  /**
   * O que o chat propôs (3c-b, decisão C): o preço ou a classificação já vêm no formulário, e o motivo vem escrito com
   * os números da proposta. O contador confere, muda o que quiser e envia.
   */
  doChat?: { valorUnitario?: string; cClassTrib?: string; motivo: string };
}

/** "4.37" → "4,37", como a pessoa digita. */
function paraDigitar(valor: string): string {
  return valor.replace('.', ',');
}

function CampoDoMotivo({ erro, inicial }: { erro: string | null; inicial: string }) {
  const id = useId();
  const idAjuda = `${id}-ajuda`;
  const idErro = `${id}-erro`;
  return (
    <div className="campo">
      <label htmlFor={id}>Motivo</label>
      <textarea
        id={id}
        name="motivo"
        className="campo__texto"
        rows={3}
        maxLength={MOTIVO_MAXIMO}
        defaultValue={inicial}
        required
        aria-invalid={erro === null ? undefined : true}
        aria-describedby={erro === null ? idAjuda : `${idAjuda} ${idErro}`}
      />
      <p id={idAjuda} className="campo__ajuda">
        O cliente lê o motivo junto da sugestão. Até {String(MOTIVO_MAXIMO)} caracteres.
      </p>
      {erro !== null && (
        <p id={idErro} className="campo__erro">
          {erro}
        </p>
      )}
    </div>
  );
}

interface PropsSugerir {
  pedido: PedidoDeSugestao | null;
  catalogo: Catalogo;
  aoFechar: () => void;
  aoSugerido: (frase: string) => void;
}

/** O contador sugere o preço de venda ou a classificação de um item (POST /sugestoes). */
export function Sugerir({ pedido, catalogo, aoFechar, aoSugerido }: PropsSugerir) {
  const { api } = useSessao();
  const idPreco = useId();
  const nomeClassificacao = useId();
  const [falha, setFalha] = useState<string | null>(null);
  const [erroMotivo, setErroMotivo] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const item = pedido?.item ?? null;
  const tipo = pedido?.tipo ?? null;
  const { busca, candidatas } = useCandidatas(tipo === 'classificacao' ? item : null, catalogo.cenario.operacao.data);

  const fechar = () => {
    setFalha(null);
    setErroMotivo(null);
    aoFechar();
  };

  const enviar = async (evento: SubmitEvent<HTMLFormElement>) => {
    evento.preventDefault();
    if (item === null || tipo === null || enviando) {
      return;
    }
    const formulario = new FormData(evento.currentTarget);
    const motivoLido = formulario.get('motivo');
    const motivo = typeof motivoLido === 'string' ? lerMotivo(motivoLido) : null;
    let valor: { valorUnitario: string } | { cClassTrib: string } | null = null;
    let fraseDoValor: string | null = null;
    if (tipo === 'preco') {
      const texto = formulario.get('preco');
      const preco = typeof texto === 'string' ? lerPreco(texto) : null;
      valor = preco === null ? null : { valorUnitario: preco };
      fraseDoValor = preco === null ? FRASE_DO_PRECO : null;
    } else {
      const escolhida = formulario.get(nomeClassificacao);
      valor = typeof escolhida === 'string' ? { cClassTrib: escolhida } : null;
      fraseDoValor = valor === null ? FRASE_DA_CLASSIFICACAO : null;
    }
    setErroMotivo(motivo === null ? FRASE_DO_MOTIVO : null);
    if (valor === null || motivo === null) {
      setFalha(fraseDoValor);
      return;
    }
    setEnviando(true);
    setFalha(null);
    try {
      await chamar(
        api.POST('/sugestoes', { body: { cnpj: catalogo.empresa.cnpj, itemId: item.id, motivo, ...valor } }),
      );
      aoSugerido(`Sugestão enviada para ${item.descricao}: o dono ou um membro aceita ou recusa.`);
      fechar();
    } catch (e) {
      setFalha(falhaDe(e, 'Não foi possível enviar a sugestão.').texto);
    } finally {
      setEnviando(false);
    }
  };

  const titulo = tipo === 'classificacao' ? 'Sugerir a classificação' : 'Sugerir o preço de venda';
  return (
    <Molde aberto={pedido !== null} titulo={titulo} aoFechar={fechar}>
      {item !== null && (
        <form className="dialogo__corpo" noValidate onSubmit={(e) => void enviar(e)}>
          {tipo === 'preco' ? (
            <>
              <p>
                {item.descricao}. Preço atual <span className="num dinheiro">{reais(item.precoVenda)}</span> por{' '}
                {item.unidade}.
              </p>
              <div className="campo">
                <label htmlFor={idPreco}>Preço sugerido por unidade</label>
                {/* Etapa 8, #129: com o preço que o ContaAI calculou no chat, o campo começa vazio e esse preço vira
                    a dica; quem digita o preço é a pessoa. Sem ele, o campo traz o preço de hoje, para ajustar. */}
                <input
                  id={idPreco}
                  name="preco"
                  className="num"
                  inputMode="decimal"
                  autoComplete="off"
                  defaultValue={pedido?.doChat?.valorUnitario === undefined ? paraDigitar(item.precoVenda) : ''}
                  aria-describedby={`${idPreco}-ajuda`}
                  required
                />
                <p id={`${idPreco}-ajuda`} className="campo__ajuda">
                  {pedido?.doChat?.valorUnitario === undefined
                    ? 'Em reais, com até 2 casas.'
                    : `Para voltar à meta: ${reais(pedido.doChat.valorUnitario)}. Digite o preço que quer sugerir, ` +
                      'em reais, com até 2 casas.'}
                </p>
              </div>
            </>
          ) : (
            <>
              <p>
                {item.descricao}, NCM <span className="num">{formatarNcm(item.ncm)}</span>. Classificação atual{' '}
                <span className="num">{item.cClassTrib}</span>.
              </p>
              <p className="texto-suave">
                As opções são as classificações válidas para esta NCM nos dados abertos da calculadora oficial, na data
                do cenário.
              </p>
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
                    <OpcaoCandidata
                      key={c.cClassTrib}
                      c={c}
                      nome={nomeClassificacao}
                      atual={c.cClassTrib === item.cClassTrib}
                      marcada={c.cClassTrib === pedido?.doChat?.cClassTrib}
                    />
                  ))}
                </fieldset>
              )}
            </>
          )}
          <CampoDoMotivo erro={erroMotivo} inicial={pedido?.doChat?.motivo ?? ''} />
          <p className="campo__ajuda">Nada muda na empresa até o dono ou um membro aceitar.</p>
          {falha !== null && (
            <p className="dialogo__falha" role="alert">
              {falha}
            </p>
          )}
          <div className="dialogo__acoes">
            <button type="button" className="botao-secundario" onClick={fechar}>
              Cancelar
            </button>
            <button
              type="submit"
              className="botao-principal"
              disabled={enviando || (tipo === 'classificacao' && candidatas.length === 0)}
            >
              {enviando ? 'Enviando…' : 'Enviar a sugestão'}
            </button>
          </div>
        </form>
      )}
    </Molde>
  );
}

/** O que a sugestão propõe, com o valor de hoje ao lado. */
export function oQueSugere(s: Sugestao, item: ItemCatalogo): string {
  if (s.tipo === 'preco') {
    return `preço de venda de ${reais(s.valorUnitario)} por ${item.unidade} (hoje ${reais(item.precoVenda)})`;
  }
  return `classificação ${s.cClassTrib ?? '—'} (hoje ${item.cClassTrib})`;
}

interface PropsLinha {
  sugestoes: readonly Sugestao[];
  item: ItemCatalogo;
  cnpj: string;
  papel: PapelNasSugestoes;
  /** A decisão foi gravada: a frase para mostrar, e o Catálogo e as sugestões são pedidos de novo. */
  aoDecidir: (frase: string) => void;
}

/** As sugestões pendentes de um item, na linha dele: quem decide aceita ou recusa; o contador vê que esperam. */
export function SugestoesDoItem({ sugestoes, item, cnpj, papel, aoDecidir }: PropsLinha) {
  const { api } = useSessao();
  const [ocupada, setOcupada] = useState<string | null>(null);
  const [falha, setFalha] = useState<string | null>(null);

  const decidir = async (s: Sugestao, acao: 'aceitar' | 'recusar') => {
    setOcupada(s.id);
    setFalha(null);
    try {
      const caminho = acao === 'aceitar' ? '/sugestoes/{sugestao_id}/aceitar' : '/sugestoes/{sugestao_id}/recusar';
      await chamar(api.POST(caminho, { params: { path: { sugestao_id: s.id } }, body: { cnpj } }));
      const oQue = s.tipo === 'preco' ? 'o preço sugerido' : 'a classificação sugerida';
      aoDecidir(
        acao === 'aceitar'
          ? `Sugestão aceita: ${item.descricao} passou a ter ${oQue}.`
          : `Sugestão recusada: ${item.descricao} não mudou.`,
      );
    } catch (e) {
      setFalha(falhaDe(e, 'Não foi possível gravar a decisão.').texto);
    } finally {
      setOcupada(null);
    }
  };

  return (
    <ul className="sugestoes">
      {sugestoes.map((s) => (
        <li key={s.id} className="sugestoes__item">
          <p className="sugestoes__texto">
            <span className="sugestoes__selo">Sugestão do contador</span> <span translate="no">{s.autor}</span>, em{' '}
            {instante(s.criadaEm)}: {oQueSugere(s, item)}. Motivo: {s.motivo}
          </p>
          {papel === 'decide' ? (
            <p className="sugestoes__acoes">
              <button
                type="button"
                className="botao-secundario"
                disabled={ocupada !== null}
                onClick={() => void decidir(s, 'aceitar')}
              >
                {ocupada === s.id ? 'Gravando…' : 'Aceitar'}
              </button>
              <button
                type="button"
                className="botao-texto"
                disabled={ocupada !== null}
                onClick={() => void decidir(s, 'recusar')}
              >
                Recusar
              </button>
            </p>
          ) : (
            <p className="campo__ajuda">Esperando o dono ou um membro aceitar ou recusar.</p>
          )}
        </li>
      ))}
      {falha !== null && (
        <li>
          <p className="dialogo__falha" role="alert">
            {falha}
          </p>
        </li>
      )}
    </ul>
  );
}
