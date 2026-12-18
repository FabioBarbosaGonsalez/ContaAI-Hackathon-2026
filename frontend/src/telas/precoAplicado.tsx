// O efeito do preço aplicado a partir de um alerta (teste da demo, B5 e melhoria 4): a margem de antes, a de agora e o
// alvo, no recibo da nota e no Painel. Nenhum número é refeito: a margem de agora é a do cálculo do catálogo.
//
// E o campo do novo preço (etapa 8, #129): o ContaAI só diz o preço que volta à meta; quem digita o novo preço é a
// pessoa. O campo começa vazio em cada alerta (quem o mostra põe a `key` do alerta), e nenhum botão grava o preço
// sugerido pronto.

import { useId, useState, type SubmitEvent } from 'react';
import { chamar } from '../api/cliente.ts';
import { fraseDaGravacao } from '../api/problema.ts';
import { gravarPreco, useCalculo, useGravacao } from '../dados/empresa.ts';
import { porcentagem, reais } from '../dados/formatar.ts';
import type { Alerta, Catalogo } from '../dados/pedidos.ts';
import { useSessao } from '../sessao/contexto.tsx';
import { BotaoGravar, useFocoAoSumir } from './comum.tsx';
import { Campo } from './formulario.tsx';
import { FRASE_DO_PRECO, lerPreco } from './regrasDoCatalogo.ts';

/**
 * O efeito do preço aplicado na margem (teste da demo, B5 e melhoria 4): a margem de antes, a de agora e o alvo. A
 * margem de agora é a do cálculo do catálogo no regime do alerta (POST /carrinho/calcular), a mesma do Catálogo; só
 * aparece quando o cálculo já usa o preço que está no catálogo.
 */
export function fraseDoEfeito(
  descricao: string,
  margemAntesPct: string,
  margemAgoraPct: string,
  alvoPct: string,
): { frase: string; abaixo: boolean } {
  const agora = Number(margemAgoraPct);
  const alvo = Number(alvoPct);
  const situacao = agora < alvo ? 'ainda abaixo da meta' : agora > alvo ? 'acima da meta' : 'na meta';
  return {
    frase: `${descricao}: margem ${porcentagem(margemAntesPct)} → ${porcentagem(margemAgoraPct)}, ${situacao} de ${porcentagem(alvoPct)}.`,
    abaixo: agora < alvo,
  };
}

export function EfeitoDoPreco({ alerta, catalogo }: { alerta: Alerta; catalogo: Catalogo | undefined }) {
  const calculo = useCalculo(catalogo, alerta.regime);
  const item = catalogo?.itens.find((i) => i.id === alerta.itemId);
  const linha = calculo.dados?.itens.find((i) => i.id === alerta.itemId);
  if (item === undefined || linha === undefined || Number(linha.valorUnitario) !== Number(item.precoVenda)) {
    return calculo.erro === undefined ? <span className="texto-suave">Recalculando a margem…</span> : null;
  }
  if (linha.margemPct === null || linha.margemPct === undefined) {
    return null;
  }
  const { frase, abaixo } = fraseDoEfeito(alerta.descricaoItem, alerta.margemDepoisPct, linha.margemPct, alerta.margemAlvoPct);
  return <strong className={abaixo ? 'negativo' : 'positivo'}>{frase}</strong>;
}

interface PropsNovoPreco {
  /** O preço que volta à meta, calculado pelo backend (precoSugerido do alerta, valorUnitarioSugerido do chat). */
  sugerido: string;
  /** Grava o preço digitado (já conferido, no formato "3.99"). A falha da API fica com quem chama. */
  aoGravar: (valor: string) => Promise<void>;
  /** O botão em tinta (o Painel) ou a pílula cinza (as Notas e o chat). */
  principal?: boolean;
  /** Sem a frase da meta, quando a tela já mostra o preço da meta ao lado (o cartão do chat). */
  semMeta?: boolean;
  /** Aonde o foco vai quando o preço muda e o campo sai da tela; sem ele, ao título da seção em volta. */
  destinoDoFoco?: (formulario: HTMLElement) => HTMLElement | null;
}

/**
 * "Para voltar à sua meta: R$ 3,97", o campo "Seu novo preço" vazio e "Mudar o preço" (etapa 8, #129). Preço vazio,
 * zero, negativo ou com mais de 2 casas é recusado no campo, antes de ir à API. Mudado o preço, o formulário some com o
 * botão que tinha o foco, e o foco não cai no body (#202, C21-2).
 */
export function NovoPreco({ sugerido, aoGravar, principal = false, semMeta = false, destinoDoFoco }: PropsNovoPreco) {
  const gravacao = useGravacao();
  const ref = useFocoAoSumir<HTMLFormElement>(destinoDoFoco);
  const idMotivo = useId();
  const [texto, setTexto] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [gravando, setGravando] = useState(false);

  const gravar = async () => {
    const valor = lerPreco(texto);
    if (valor === null) {
      setErro(FRASE_DO_PRECO);
      return;
    }
    setErro(null);
    setGravando(true);
    try {
      await aoGravar(valor);
    } finally {
      setGravando(false);
    }
  };

  // Enter no campo grava, como o botão (só onde a tela pode gravar; fora disso, o botão diz por quê).
  const aoEnviar = (evento: SubmitEvent<HTMLFormElement>) => {
    evento.preventDefault();
    if (gravacao.pode && !gravando) {
      void gravar();
    }
  };

  return (
    <form ref={ref} className="novo-preco" onSubmit={aoEnviar} noValidate>
      {!semMeta && (
        <p className="novo-preco__meta">
          Para voltar à sua meta: <span className="num dinheiro">{reais(sugerido)}</span>
        </p>
      )}
      <Campo
        rotulo="Seu novo preço"
        ajuda="Em reais, com até 2 casas. O ContaAI não muda o preço sozinho."
        erro={erro}
        className="num"
        inputMode="decimal"
        autoComplete="off"
        value={texto}
        onChange={(evento) => {
          setTexto(evento.target.value);
        }}
      />
      <BotaoGravar
        gravacao={gravacao}
        ocupado={gravando}
        principal={principal}
        idMotivo={idMotivo}
        onClick={() => void gravar()}
      >
        {gravando ? 'Mudando…' : 'Mudar o preço'}
      </BotaoGravar>
    </form>
  );
}

/** O pai do botão: o quadro do preço aplicado (Painel) ou a linha do alerta (recibo da nota). */
function quadroEmVolta(botao: HTMLElement): HTMLElement | null {
  return botao.parentElement;
}

interface PropsBotaoDesfazer {
  desfazendo: boolean;
  /** Sem o catálogo, desfazer não tem o CNPJ para gravar: o botão fica desligado em vez de não fazer nada (I-3). */
  semCatalogo: boolean;
  aoDesfazer: () => void;
}

/**
 * "Desfazer" do preço aplicado, no Painel e no recibo da nota (#183). Enquanto desfaz, aria-disabled, e não
 * disabled, para não perder o foco; desfeito, o botão some, e o foco vai ao quadro em volta, que diz que o preço
 * voltou, e não ao body.
 */
export function BotaoDesfazer({ desfazendo, semCatalogo, aoDesfazer }: PropsBotaoDesfazer) {
  const ref = useFocoAoSumir<HTMLButtonElement>(quadroEmVolta);
  return (
    <button
      ref={ref}
      type="button"
      className="botao-texto"
      disabled={semCatalogo}
      aria-disabled={desfazendo || undefined}
      onClick={() => {
        if (!desfazendo) {
          aoDesfazer();
        }
      }}
    >
      {desfazendo ? 'Desfazendo…' : 'Desfazer'}
    </button>
  );
}

/** O preço que o alerta resolveu: o de antes e o novo, como a API devolveu. */
export interface PrecoDoAlerta {
  anterior: string;
  novo: string;
}

/**
 * Os dois pedidos do preço de um alerta, que o Painel e o recibo da nota faziam cada um com a sua cópia (#183, E-3):
 * `aplicar` resolve o alerta com o preço que a pessoa digitou (etapa 8, #129), e `desfazer` lança de novo o preço de
 * antes pelo POST /catalogo/{item_id}/preco, o mesmo de "Mudar preço" (o alerta continua fechado: a API não reabre
 * alerta). A falha de qualquer um fica em `falha`; cada um devolve se deu certo.
 */
export function usePrecoDoAlerta(alerta: Alerta) {
  const { api } = useSessao();
  const [falha, setFalha] = useState<string | null>(null);
  const [desfazendo, setDesfazendo] = useState(false);
  // O quadro do preço aplicado (Painel) continua montado quando outro alerta é resolvido: a falha do anterior não passa
  // para ele (revisão da L4, R2-11).
  const [alertaDaFalha, setAlertaDaFalha] = useState(alerta.id);
  if (alertaDaFalha !== alerta.id) {
    setAlertaDaFalha(alerta.id);
    setFalha(null);
  }

  const aplicar = async (valor: string): Promise<PrecoDoAlerta | null> => {
    setFalha(null);
    try {
      const { dados } = await chamar(
        api.POST('/alertas/{alerta_id}/aplicar', {
          params: { path: { alerta_id: alerta.id } },
          body: { valorUnitario: valor },
        }),
      );
      return { anterior: dados.precoAnterior, novo: dados.precoNovo };
    } catch (erro) {
      setFalha(fraseDaGravacao(erro, 'Não foi possível mudar o preço.'));
      return null;
    }
  };

  // Sem o catálogo não há o CNPJ para gravar: o BotaoDesfazer já fica desligado nesse caso (I-3).
  const desfazer = async (catalogo: Catalogo | undefined, anterior: string): Promise<boolean> => {
    if (catalogo === undefined) {
      return false;
    }
    setDesfazendo(true);
    setFalha(null);
    try {
      await gravarPreco(api, catalogo.empresa.cnpj, alerta.itemId, anterior);
      return true;
    } catch (erro) {
      setFalha(fraseDaGravacao(erro, 'Não foi possível desfazer.'));
      return false;
    } finally {
      setDesfazendo(false);
    }
  };

  return { falha, desfazendo, aplicar, desfazer };
}
