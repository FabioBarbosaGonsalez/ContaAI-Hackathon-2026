// Explicação lateral (inventário §2): "por que este item paga isso?".
//
// Lê GET /explicar/{itemId} no regime pedido: a redução, a fundamentação legal dos dados abertos, a memória
// de cálculo do motor oficial e as premissas. Nada aqui é escrito pela tela: só rótulos.

import { useEffect, useRef } from 'react';
import { chamar } from '../api/cliente.ts';
import { useCnpjDaTela, useOrigemDosDados } from '../dados/empresa.ts';
import { porcentagem } from '../dados/formatar.ts';
import {
  calculado,
  estadoEmPalavras,
  NOME_REGIME,
  PREMISSA_REDUCAO_NO_DAS,
  type Explicacao as DadosExplicacao,
  type Regime,
} from '../dados/pedidos.ts';
import { useRecurso } from '../dados/recurso.ts';
import { useSessao } from '../sessao/contexto.tsx';
import { Carregando, DetalhesTecnicos, FalhaNoBloco, ListaDePremissas } from './comum.tsx';

const NOME_MEMORIA: Record<string, string> = {
  cbs: 'CBS',
  ibs: 'IBS',
  ibsUF: 'IBS estadual',
  ibsMun: 'IBS municipal',
  impostoSeletivo: 'Imposto Seletivo',
  is: 'Imposto Seletivo',
};

export interface PedidoDeExplicacao {
  itemId: string;
  descricao: string;
  regime: Regime;
}

function Conteudo({ dados }: { dados: DadosExplicacao }) {
  const memoria = Object.entries(dados.memoria ?? {});
  // A premissa que muda a leitura do resultado sobe para o topo (C8) e sai da lista, para não aparecer duas vezes.
  const aValidar = calculado(dados) ? dados.premissas.find((p) => p.nome === PREMISSA_REDUCAO_NO_DAS) : undefined;
  return (
    <>
      <p className="lateral__estado">
        {NOME_REGIME[dados.regime]} · {estadoEmPalavras({ ...dados, motivoEstado: null })}
      </p>

      {aValidar && (
        <section className="lateral__secao lateral__a-validar" aria-label="Premissa a validar">
          <span className="selo-premissa">Premissa a validar</span>
          {/* B3 (teste da demo): a lei abaixo diz "reduzidas a zero" e a conta cobra. A primeira frase diz por quê. */}
          <p>
            <strong>Por que a lei diz zero e a conta não.</strong> A redução da lei abaixo vale para quem destaca a CBS e
            o IBS na nota (o regime regular e o Simples híbrido). No {NOME_REGIME[dados.regime]}, a CBS e o IBS vão
            dentro do DAS, por uma alíquota única do anexo, e a calculadora oficial do Simples não aplica a redução. Não
            verificamos na lei se ela vale dentro do DAS: por isso a conta cobra, e o contador precisa confirmar.
          </p>
        </section>
      )}

      <section className="lateral__secao" aria-label="Por que paga isso">
        <h3>Por que paga isso</h3>
        {dados.reducaoPct !== null && dados.reducaoPct !== undefined && (
          <p>
            Redução de <span className="num">{porcentagem(dados.reducaoPct)}</span> na alíquota de CBS e IBS.
          </p>
        )}
        {dados.fundamentacoes.length === 0 ? (
          <p className="texto-suave">Sem fundamentação específica: tributação integral.</p>
        ) : (
          dados.fundamentacoes.map((f) => (
            <div key={f.cClassTrib} className="lateral__lei">
              {/* Só o que vem dos dados abertos: o texto curto já diz o artigo ou a lei. */}
              <p>
                <strong>{f.textoCurto}</strong> · classificação <span className="num">{f.cClassTrib}</span>
              </p>
              <p className="lateral__texto-lei">{f.texto}</p>
            </div>
          ))
        )}
        {dados.erros.length > 0 && (
          // O código e o título vêm da calculadora oficial (C7): a frase do estado, acima, já diz o que houve.
          <DetalhesTecnicos resumo="Detalhes técnicos do erro">
            {dados.erros.map((e) => (
              <p key={e.codigo}>
                <span className="num">{e.codigo}</span> {e.titulo}
                {e.detalhe ? `: ${e.detalhe}` : ''}
              </p>
            ))}
          </DetalhesTecnicos>
        )}
      </section>

      <section className="lateral__secao" aria-label="Memória de cálculo oficial">
        <h3>Memória de cálculo oficial</h3>
        {memoria.length === 0 ? (
          <p className="texto-suave">A calculadora oficial não devolveu a memória deste item.</p>
        ) : (
          // O texto da calculadora, como ela o escreve (com termos dela, como "pendente/suspenso"): fica recolhido
          // para quem confere a conta (C7).
          <DetalhesTecnicos resumo="Ver a conta da calculadora oficial">
            <dl className="memoria">
              {memoria.map(([tributo, texto]) => (
                <div key={tributo}>
                  <dt>{NOME_MEMORIA[tributo] ?? tributo}</dt>
                  <dd>{texto}</dd>
                </div>
              ))}
            </dl>
          </DetalhesTecnicos>
        )}
      </section>

      <section className="lateral__secao" aria-label="Premissas">
        <h3>Premissas</h3>
        <ListaDePremissas premissas={dados.premissas.filter((p) => p !== aValidar)} />
      </section>

      <p className="lateral__aviso">{dados.aviso}</p>
    </>
  );
}

export function Explicacao({ pedido, aoFechar }: { pedido: PedidoDeExplicacao | null; aoFechar: () => void }) {
  const { api } = useSessao();
  const origem = useOrigemDosDados();
  const cnpj = useCnpjDaTela();
  const ref = useRef<HTMLDialogElement>(null);

  const chave =
    pedido && origem && cnpj !== null ? `explicar:${pedido.itemId}:${pedido.regime}:${cnpj}:${origem}` : null;
  const recurso = useRecurso(chave, (sinal) => {
    if (!pedido || cnpj === null) {
      return Promise.reject(new Error('sem item'));
    }
    return chamar(
      api.GET('/explicar/{item_id}', {
        params: { path: { item_id: pedido.itemId }, query: { regime: pedido.regime, cnpj } },
        signal: sinal,
      }),
    );
  });

  useEffect(() => {
    const dialogo = ref.current;
    if (!dialogo) {
      return;
    }
    if (pedido && !dialogo.open) {
      dialogo.showModal();
    } else if (!pedido && dialogo.open) {
      dialogo.close();
    }
  }, [pedido]);

  return (
    <dialog ref={ref} className="lateral" aria-labelledby="lateral-titulo" onClose={aoFechar}>
      <div className="lateral__topo">
        <h2 id="lateral-titulo">{pedido?.descricao ?? 'Explicação'}</h2>
        <button type="button" className="botao-secundario" onClick={aoFechar}>
          Fechar
        </button>
      </div>
      {recurso.erro !== undefined ? (
        <FalhaNoBloco erro={recurso.erro} aoTentar={recurso.recarregar} tentando={recurso.carregando} />
      ) : recurso.dados === undefined ? (
        <Carregando linhas={6} />
      ) : (
        <Conteudo dados={recurso.dados} />
      )}
    </dialog>
  );
}
