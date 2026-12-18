// Peças comuns das telas (app-screens §4, §7 e §11 da skill).
//
// Todo texto vindo da API é exibido como texto do React, nunca como HTML (docs/seguranca.md).

import {
  createContext,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react';
import { ErroApi, fraseDoErro } from '../api/problema.ts';
import { DESCRICAO_ESPACO, useCriarEspaco } from '../shell/StatusSessao.tsx';
import { TEXTO_CRIANDO_ESPACO } from '../shell/demonstracao.tsx';
import type { Gravacao } from '../dados/empresa.ts';
import { porcentagem } from '../dados/formatar.ts';
import { PREMISSA_REDUCAO_NO_DAS, type Premissa } from '../dados/pedidos.ts';
import { falhaDe, rotuloDoEnvio, useRestante } from './formulario.tsx';

interface PropsBloco {
  titulo: string;
  /** À direita do título: o período, a ação do bloco ou um link. */
  extra?: ReactNode;
  className?: string;
  /** A classe do título: `titulo-bloco` deixa o título maior, no bloco principal da tela (etapa 8). */
  classeDoTitulo?: string;
  children: ReactNode;
}

/**
 * De qual item é o botão repetido numa lista (#183, F-1/J-2), só para o leitor de tela: o nome do botão vira
 * "Mudar preço, Arroz 5 kg", e a lista de botões do leitor de tela distingue um do outro. É o padrão do texto
 * escondido dentro do botão (GOV.UK Design System): o nome começa pelo texto visível, então o comando de voz pelo
 * texto continua valendo (WCAG 2.5.3), e a tradução automática da página leva o item junto.
 */
export function DoItem({ nome }: { nome: string }) {
  return <span className="so-leitor">, {nome}</span>;
}

/** Um bloco da tela: cartão de vidro, título em frase e conteúdo. */
export function Bloco({ titulo, extra, className, classeDoTitulo, children }: PropsBloco) {
  return (
    <section className={`bloco${className ? ` ${className}` : ''}`} aria-label={titulo}>
      <div className="bloco__cabecalho">
        <h2 className={classeDoTitulo}>{titulo}</h2>
        {extra}
      </div>
      {children}
    </section>
  );
}

const RegiaoViva = createContext(false);

/**
 * O que está dentro de uma região que já anuncia o que entra nela (o `role="log"` do chat). As peças de falha e de
 * aviso daqui não abrem outra região viva lá dentro (#183): aninhadas, a mesma frase podia ser lida duas vezes.
 */
export function DentroDeRegiaoViva({ children }: { children: ReactNode }) {
  return <RegiaoViva.Provider value>{children}</RegiaoViva.Provider>;
}

/**
 * Um diálogo aberto de dentro do log (o "Sugerir" e o "Cadastrar" do chat) não faz parte do que o log lê: as peças
 * dele voltam a ter as próprias regiões vivas, e a falha de gravar ali é anunciada (#183).
 */
export function ComRegiaoVivaPropria({ children }: { children: ReactNode }) {
  return <RegiaoViva.Provider value={false}>{children}</RegiaoViva.Provider>;
}

/** O papel de região viva da peça, ou nenhum dentro de uma região que já anuncia (DentroDeRegiaoViva). */
export function usePapelVivo<P extends 'alert' | 'status'>(papel: P): P | undefined {
  return useContext(RegiaoViva) ? undefined : papel;
}

/**
 * A falha de um envio, na linha do que falhou (aplicar ou desfazer um preço, importar uma nota, enviar uma sugestão):
 * uma peça só para o que estava copiado em onze lugares (#183, I-1). Dentro do `role="log"` do chat não abre outra
 * região viva; fora dele, é um `role="alert"`, como antes.
 */
export function FalhaEmLinha({ texto, id }: { texto: string | null; id?: string }) {
  const papel = usePapelVivo('alert');
  return texto === null ? null : (
    <p id={id} className="dialogo__falha" role={papel}>
      {texto}
    </p>
  );
}

/**
 * O primeiro título da seção (ou do diálogo) em volta do nó: aonde o foco vai quando o que o tinha some. Fora de uma
 * seção (a falha da recarga no topo do Painel e das Notas), é o título da página (#202, C21-9).
 */
function tituloEmVolta(no: HTMLElement): HTMLElement | null {
  const volta = no.parentElement?.closest('section, dialog') ?? no.closest('main');
  return volta?.querySelector<HTMLElement>('h1, h2, h3, h4') ?? null;
}

/**
 * O foco não se perde quando o elemento que o tinha some (#183): se o foco estava dentro dele, vai ao `destino`
 * (por padrão, o título da seção em volta). Sem isso, o foco caía no body, e quem usa teclado ou leitor de tela
 * voltava ao topo da página. A limpeza do efeito de layout roda antes de o React tirar o nó da página: é ali que dá
 * para saber se o foco estava dentro.
 */
export function useFocoAoSumir<T extends HTMLElement>(destino: (no: T) => HTMLElement | null = tituloEmVolta) {
  const ref = useRef<T>(null);
  const refDestino = useRef(destino);
  useLayoutEffect(() => {
    refDestino.current = destino;
  });
  useLayoutEffect(() => {
    const no = ref.current;
    return () => {
      if (no === null || !no.contains(document.activeElement)) {
        return;
      }
      const alvo = refDestino.current(no);
      setTimeout(() => {
        const ativo = document.activeElement;
        if (alvo?.isConnected && (ativo === null || ativo === document.body)) {
          if (!alvo.hasAttribute('tabindex') && !alvo.matches('a[href], button, input, select, textarea')) {
            alvo.tabIndex = -1;
          }
          alvo.focus();
        }
      }, 0);
    };
  }, []);
  return ref;
}

/**
 * Quantas tentativas terminaram de novo em falha: a chave do alerta, para ele nascer outra vez e a falha repetida ser
 * lida (#183). Sem isso, a mesma frase voltava ao mesmo alerta e o leitor de tela ficava calado.
 */
function useRodadaDaFalha(tentando: boolean): number {
  const [rodada, setRodada] = useState(0);
  const [tentavaAntes, setTentavaAntes] = useState(tentando);
  if (tentando !== tentavaAntes) {
    setTentavaAntes(tentando);
    if (!tentando) {
      setRodada((r) => r + 1);
    }
  }
  return rodada;
}

/** Quanto a região vazia fica na tela antes de receber a frase: o tempo de o leitor de tela conhecê-la. */
const ESPERA_DA_REGIAO_MS = 100;

/**
 * Uma frase lida na fila (role="status") que já aparece na tela ao nascer (#202, C21-5). Uma região viva que nasce com
 * o texto nem sempre é lida: ela nasce vazia, e a frase, que até ali é só desenho (aria-hidden), passa para dentro dela
 * logo depois. Para quem vê, nada muda. Sem `papel` (dentro do log do chat, que já lê o que entra), é só o texto.
 */
function FrasePolida({ texto, papel }: { texto: string; papel: 'status' | undefined }) {
  const [naRegiao, setNaRegiao] = useState(false);
  useEffect(() => {
    const relogio = setTimeout(() => {
      setNaRegiao(true);
    }, ESPERA_DA_REGIAO_MS);
    return () => {
      clearTimeout(relogio);
    };
  }, []);
  if (papel === undefined) {
    return <span>{texto}</span>;
  }
  return (
    <>
      {!naRegiao && <span aria-hidden="true">{texto}</span>}
      <span role={papel}>{naRegiao ? texto : ''}</span>
    </>
  );
}

interface PropsFalha {
  texto: string;
  /** O erro do pedido: se é um 429, "Tentar de novo" espera o Retry-After. */
  erro: unknown;
  aoTentar: () => void;
  tentando: boolean;
  /** A falha numa frase só (`<p>`), no meio de um bloco; sem ela, a falha que ocupa o bloco (`.falha`). */
  classeEmLinha?: string;
  /** Ver PropsFalhaNoBloco.polida. */
  polida?: boolean;
}

/**
 * A falha com "Tentar de novo" (#183). A frase é o alerta, que nasce de novo a cada tentativa que falha; o
 * "Tentando de novo…" entra numa região de status que já estava na tela, vazia, porque uma região viva que nasce com o
 * texto nem sempre é lida (o mesmo motivo do Carregando). Se a tentativa dá certo e a falha some com o foco dentro, o
 * foco vai ao título do bloco.
 */
function Falha({ texto, erro, aoTentar, tentando, classeEmLinha, polida = false }: PropsFalha) {
  const alerta = usePapelVivo('alert');
  const status = usePapelVivo('status');
  const rodada = useRodadaDaFalha(tentando);
  const ref = useFocoAoSumir<HTMLElement>();
  const anuncio = status && (
    <span className="so-leitor" role={status}>
      {tentando ? 'Tentando de novo…' : ''}
    </span>
  );
  if (classeEmLinha !== undefined) {
    return (
      <p ref={ref as RefObject<HTMLParagraphElement>} className={classeEmLinha}>
        {polida ? (
          <FrasePolida key={rodada} texto={texto} papel={status} />
        ) : (
          <span key={rodada} role={alerta}>
            {texto}
          </span>
        )}{' '}
        <BotaoTentar erro={erro} aoTentar={aoTentar} tentando={tentando} />
        {anuncio}
      </p>
    );
  }
  return (
    <div ref={ref as RefObject<HTMLDivElement>} className="falha">
      {polida ? (
        <p key={rodada}>
          <FrasePolida texto={texto} papel={status} />
        </p>
      ) : (
        <p key={rodada} role={alerta}>
          {texto}
        </p>
      )}
      <BotaoTentar erro={erro} aoTentar={aoTentar} tentando={tentando} />
      {anuncio}
    </div>
  );
}

interface PropsBotaoTentar {
  erro: unknown;
  aoTentar: () => void;
  tentando: boolean;
}

/**
 * "Tentar de novo", que diz "Tentando…" enquanto o pedido novo não volta (#183, K-1): sem isso, o clique não dava sinal
 * e a pessoa clicava de novo. Num 429, espera o Retry-After, como o botão dos formulários: tentar antes só renovaria o
 * limite (revisão da L4, R3-8). O prazo conta de quando o erro chegou, e montar a falha de novo não o recomeça.
 * aria-disabled, e não disabled, para o botão não perder o foco de quem clicou.
 */
function BotaoTentar({ erro, aoTentar, tentando }: PropsBotaoTentar) {
  const { esperaS } = falhaDe(erro);
  const ate = erro instanceof ErroApi && esperaS !== null ? erro.recebidoEm + esperaS * 1000 : null;
  const restanteMs = useRestante(ate);
  const parado = tentando || (restanteMs !== null && restanteMs > 0);
  return (
    <button
      type="button"
      className="botao-texto"
      aria-disabled={parado || undefined}
      onClick={() => {
        if (!parado) {
          aoTentar();
        }
      }}
    >
      {tentando ? 'Tentando…' : rotuloDoEnvio(false, restanteMs, '', 'Tentar de novo')}
    </button>
  );
}

interface PropsFalhaNoBloco {
  erro: unknown;
  aoTentar: () => void;
  /** O pedido novo está a caminho (o `carregando` do recurso). */
  tentando?: boolean;
  /**
   * A falha de um bloco secundário, lida na fila (role="status") e não como alerta (#183): numa tela com várias falhas
   * juntas (o Painel), cada alerta cortava a leitura do anterior. Fica como alerta a falha do que a tela existe para
   * mostrar.
   */
  polida?: boolean;
}

/** Falha dentro do bloco que falhou, com "Tentar de novo" (app-screens §11), nunca uma faixa na tela toda. */
export function FalhaNoBloco({ erro, aoTentar, tentando = false, polida = false }: PropsFalhaNoBloco) {
  const texto = fraseDoErro(erro, 'Não foi possível carregar.');
  return <Falha texto={texto} erro={erro} aoTentar={aoTentar} tentando={tentando} polida={polida} />;
}

/**
 * No lugar de um bloco que depende do cálculo, quando o cálculo falhou (#183, E-1): antes o bloco ficava em
 * "Carregando" para sempre. A falha, com "Tentar de novo", aparece uma vez só, no bloco `onde`.
 */
export function SemCalculo({ onde }: { onde: string }) {
  return <p className="texto-suave">Depende do cálculo, que não carregou: veja o aviso em “{onde}”.</p>;
}

/**
 * As sugestões do contador não carregaram (#183, X-3): o mesmo aviso no Catálogo e no Painel. No Painel, antes, a
 * falha sumia sem aviso, e o contador não sabia que havia sugestão por ver. Se só a recarga falhou, as de antes
 * continuam na tela, e a frase diz isso (revisão da L4, R3-1).
 */
export function FalhaDasSugestoes(props: { sugestoes: RecursoQueRecarrega; className: string; polida?: boolean }) {
  const { sugestoes, className, polida = false } = props;
  return (
    <Falha
      texto={
        sugestoes.dados === undefined
          ? 'Não foi possível carregar as sugestões do contador.'
          : 'Não foi possível atualizar as sugestões do contador: pode haver mudança que ainda não aparece aqui.'
      }
      erro={sugestoes.erro}
      aoTentar={sugestoes.recarregar}
      tentando={sugestoes.carregando}
      classeEmLinha={className}
      polida={polida}
    />
  );
}

/**
 * No recibo da nota, a lista dos alertas abertos falhou (revisão da L4, R3-10): sem ela, um alerta já resolvido pode
 * voltar a pedir "Seu novo preço". A API recusa resolver o mesmo alerta duas vezes; o aviso diz por que isso acontece.
 */
export function FalhaDosAlertasAbertos({ alertas }: { alertas: RecursoQueRecarrega }) {
  return alertas.erro === undefined ? null : (
    <Falha
      texto="Não foi possível conferir se estes alertas continuam abertos: algum pode já ter o preço mudado."
      erro={alertas.erro}
      aoTentar={alertas.recarregar}
      tentando={alertas.carregando}
      polida
    />
  );
}

/** O que os avisos de falha leem de um recurso (o `EstadoRecurso` de dados/recurso.ts). */
interface RecursoQueRecarrega {
  dados: unknown;
  erro: unknown;
  carregando: boolean;
  recarregar: () => void;
}

/**
 * A recarga falhou e a tela continua com os dados de antes (#183, K-2): o recurso guarda os dois (dados/recurso.ts), e
 * sem este aviso a lista velha passava por nova (o item gravado que não aparece, a nota importada que não entra). Sem
 * erro, ou sem dados (aí a tela mostra a FalhaNoBloco inteira), não aparece.
 */
export function FalhaDaRecarga({ recurso, polida = false }: { recurso: RecursoQueRecarrega; polida?: boolean }) {
  if (recurso.erro === undefined || recurso.dados === undefined) {
    return null;
  }
  const causa = recurso.erro instanceof ErroApi ? ` ${recurso.erro.message}` : '';
  return (
    <Falha
      texto={`Não foi possível atualizar. Abaixo, os dados de antes.${causa}`}
      erro={recurso.erro}
      aoTentar={recurso.recarregar}
      tentando={recurso.carregando}
      polida={polida}
    />
  );
}

/**
 * Códigos e textos das calculadoras oficiais, recolhidos (C7): quem vende lê a frase comum; quem confere (o contador,
 * a banca) abre e vê o código exato do erro ou a memória de cálculo.
 */
export function DetalhesTecnicos({ children, resumo = 'Detalhes técnicos' }: { children: ReactNode; resumo?: string }) {
  return (
    <details className="detalhes-tecnicos">
      <summary>{resumo}</summary>
      <div className="detalhes-tecnicos__corpo">{children}</div>
    </details>
  );
}

/** Quanto o carregamento espera antes de ser anunciado: o que chega antes disso não vira anúncio (UX-P10). */
export const ESPERA_DO_ANUNCIO_MS = 500;
export const TEXTO_CARREGANDO = 'Carregando…';

/**
 * Carregando: o lugar final, com barras cinza do tamanho do dado, sem brilho nem mudança de layout.
 *
 * O leitor de tela ouve "Carregando…" (UX-P10): a região `role="status"` (aria-live polite) nasce vazia e só ganha o
 * texto depois de montada, porque uma região viva que já nasce com o texto nem sempre é lida. O texto espera
 * ESPERA_DO_ANUNCIO_MS: o dado que chega antes não é anunciado. As barras são só desenho (aria-hidden).
 *
 * Sem aria-busy (revisão da L2): numa região viva, aria-busy="true" pede ao leitor de tela que segure os anúncios
 * dela, e o "Carregando…" podia nunca ser lido. Desde o #171, é também o aviso de espera de cada tela sob demanda.
 */
export function Carregando({ linhas = 3 }: { linhas?: number }) {
  const [anunciar, setAnunciar] = useState(false);
  useEffect(() => {
    const relogio = setTimeout(() => {
      setAnunciar(true);
    }, ESPERA_DO_ANUNCIO_MS);
    return () => {
      clearTimeout(relogio);
    };
  }, []);
  return (
    <div className="carregando" role="status">
      <span className="so-leitor">{anunciar ? TEXTO_CARREGANDO : ''}</span>
      {Array.from({ length: linhas }, (_, i) => (
        <span key={i} className="carregando__barra" aria-hidden="true" />
      ))}
    </div>
  );
}

/**
 * As premissas a validar (UX-P8): as que são hipótese e não vêm da lei, e mudam o resultado. A API não marca isso;
 * o critério é pelo nome que o backend dá (app/cenarios/premissas.py): a redução dentro do DAS (a mesma do selo da
 * C8), a margem sem o restante do DAS e as alíquotas que o usuário informa ("não são alíquotas oficiais"): as
 * nominais (também as do crédito das compras, na nota), a do Imposto Seletivo e as efetivas do Simples. Ficam fora as
 * que citam a lei, as de referência da calculadora (antes de 2027), a do Imposto Seletivo na revenda (conferida: sem
 * efeito) e as simplificações do produto (o ICMS, o crédito sem valor informado).
 */
const NOMES_A_VALIDAR: ReadonlySet<string> = new Set([
  PREMISSA_REDUCAO_NO_DAS,
  'Margem',
  'Alíquota do Imposto Seletivo',
]);
const PREFIXOS_A_VALIDAR = ['Alíquotas nominais de ', 'Alíquotas efetivas do Simples'] as const;

export function premissaAValidar(premissa: Pick<Premissa, 'nome'>): boolean {
  return NOMES_A_VALIDAR.has(premissa.nome) || PREFIXOS_A_VALIDAR.some((p) => premissa.nome.startsWith(p));
}

const LISTA_EM_FRASE = new Intl.ListFormat('pt-BR', { style: 'long', type: 'conjunction' });

/** O resumo de uma linha de "Como calculamos": quantas premissas e, quando há, quais estão a validar. */
export function resumoDasPremissas(premissas: readonly Pick<Premissa, 'nome'>[]): {
  total: string;
  aValidar: string | null;
  nomes: string | null;
} {
  const total = premissas.length === 1 ? '1 premissa' : `${String(premissas.length)} premissas`;
  const nomes = premissas.filter(premissaAValidar).map((p) => p.nome);
  if (nomes.length === 0) {
    return { total: `${total}, nenhuma a validar.`, aValidar: null, nomes: null };
  }
  return {
    total: `${total};`,
    aValidar: `${String(nomes.length)} a validar:`,
    nomes: `${LISTA_EM_FRASE.format(nomes)}.`,
  };
}

/**
 * As premissas do Painel, do Catálogo e do Regime, recolhidas em "Como calculamos" (UX-P8): abertas, ocupavam metade
 * da tela. Fechado, o resumo de uma linha fica à vista, com os nomes das premissas a validar; aberto, elas vêm
 * primeiro e com o selo. O aviso de simulação continua no topo de cada tela (P6). `children` entra no fim, aberto junto
 * (no Regime, as simplificações do cálculo).
 */
export function ComoCalculamos({ premissas, children }: { premissas: readonly Premissa[]; children?: ReactNode }) {
  if (premissas.length === 0 && children === undefined) {
    return <ListaDePremissas premissas={premissas} />;
  }
  const resumo = resumoDasPremissas(premissas);
  const ordenadas = [...premissas.filter(premissaAValidar), ...premissas.filter((p) => !premissaAValidar(p))];
  return (
    <details className="como-calculamos">
      <summary>
        <span className="como-calculamos__titulo">Como calculamos</span>
        <span className="como-calculamos__resumo">
          {resumo.total}
          {resumo.aValidar !== null && (
            <>
              {' '}
              <span className="selo-premissa">{resumo.aValidar}</span> <span>{resumo.nomes}</span>
            </>
          )}
        </span>
      </summary>
      <div className="como-calculamos__corpo">
        {premissas.length > 0 && <ListaDePremissas premissas={ordenadas} compacta comSelo />}
        {children}
      </div>
    </details>
  );
}

interface PropsListaDePremissas {
  premissas: readonly Premissa[];
  compacta?: boolean;
  /** As premissas a validar com o selo (UX-P8). */
  comSelo?: boolean;
}

/** As premissas de todo resultado simulado, junto dele (P6, P7, P8). */
export function ListaDePremissas({ premissas, compacta = false, comSelo = false }: PropsListaDePremissas) {
  if (premissas.length === 0) {
    return <p className="texto-suave">Sem premissas: o resultado não é simulado.</p>;
  }
  return (
    <dl className={compacta ? 'premissas premissas--compacta' : 'premissas'}>
      {premissas.map((p) => (
        <div key={p.nome} className="premissas__linha">
          <dt>
            <span>{p.nome}</span>
            {comSelo && premissaAValidar(p) && <span className="selo-premissa premissas__selo">A validar</span>}
          </dt>
          <dd>
            <span className="premissas__valor">{p.valor}</span>
            {compacta ? (
              // Na versão compacta o nome e o valor ficam sempre à vista; a fonte abre com um clique.
              <details className="premissas__detalhe">
                <summary>Fonte</summary>
                <span className="premissas__fonte">{p.fonte}</span>
              </details>
            ) : (
              <span className="premissas__fonte">{p.fonte}</span>
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}

interface PropsMargem {
  margemPct: string | null | undefined;
  alvoPct: string;
  /** O fim da escala, igual para todas as linhas do bloco (as barras se comparam). */
  escalaPct: number;
}

/**
 * A margem contra o alvo (app-screens §6.1, "drifted from its target"): a barra é a margem, o traço é o
 * alvo. Só a que fica abaixo do alvo leva cor. Sem margem (item não calculado), não há barra.
 */
export function MargemContraAlvo({ margemPct, alvoPct, escalaPct }: PropsMargem) {
  const largura = 240;
  const altura = 12;
  const x = (pct: number) => Math.max(0, Math.min(largura, (pct / escalaPct) * largura));
  const margem = margemPct === null || margemPct === undefined ? null : Number(margemPct);
  const alvo = Number(alvoPct);
  const quebra = margem !== null && margem < alvo;
  return (
    <svg
      className="margem-alvo"
      viewBox={`0 0 ${String(largura)} ${String(altura)}`}
      width={largura}
      height={altura}
      role="img"
      aria-label={
        margem === null
          ? `Sem margem calculada; meta de ${porcentagem(alvoPct)}`
          : `Margem de ${porcentagem(margemPct)} contra a meta de ${porcentagem(alvoPct)}`
      }
    >
      <rect x="0" y="5" width={largura} height="2" className="margem-alvo__trilho" />
      {margem !== null && (
        <rect
          x="0"
          y="2"
          width={x(margem)}
          height="8"
          className={quebra ? 'margem-alvo__barra margem-alvo__barra--quebra' : 'margem-alvo__barra'}
        />
      )}
      <rect x={x(alvo) - 1} y="0" width="2" height={altura} className="margem-alvo__alvo" />
    </svg>
  );
}

/** O fim da escala: o maior valor do bloco arredondado para cima, de 10 em 10 pontos. */
export function escalaDeMargens(valores: readonly (string | null | undefined)[]): number {
  const maior = Math.max(10, ...valores.filter((v): v is string => typeof v === 'string').map(Number));
  return Math.ceil(maior / 10) * 10;
}

/**
 * O que aconteceu na última tentativa de gravar: nada (false), barrada (true) ou, na demonstração compartilhada, o
 * espaço criado sozinho ('criando', 'criado' ou o erro da criação).
 */
export type Tentativa = boolean | 'criando' | 'criado' | { erro: string };

/**
 * A barreira de quem ainda não pode gravar (C6). O botão de gravar não fica desligado: no clique, a barreira impede
 * o pedido e o aviso aparece em destaque, com o caminho para liberar.
 *
 * Na demonstração compartilhada (teste da demo, melhoria 3), a primeira ação de gravar cria o espaço sozinha, em vez
 * de mandar a pessoa ao botão do topo. Com `depois`, a ação continua assim que o espaço existe (os pedidos levam o
 * espaço novo: o middleware lê o espaço a cada pedido); sem ele, o aviso diz para clicar de novo.
 * `barrar` devolve true quando impediu; num envio de formulário, ele também cancela o evento.
 */
export function useBarreiraDeGravar(gravacao: Gravacao) {
  const [tentou, setTentou] = useState<Tentativa>(false);
  const { criar } = useCriarEspaco();
  const barrar = (evento?: { preventDefault: () => void }, depois?: () => void): boolean => {
    if (gravacao.pode) {
      return false;
    }
    evento?.preventDefault();
    if (gravacao.espaco) {
      if (tentou !== 'criando') {
        setTentou('criando');
        void criar().then((erro) => {
          if (erro !== null) {
            setTentou({ erro });
          } else if (depois) {
            setTentou(false);
            depois();
          } else {
            setTentou('criado');
          }
        });
      }
      return true;
    }
    setTentou(true);
    return true;
  };
  /** Ao fechar o diálogo: na próxima vez, o aviso começa discreto de novo. */
  const limpar = () => {
    setTentou(false);
  };
  return { tentou, barrar, limpar };
}

/** O botão de criar o espaço dentro do aviso, com o erro da criação logo abaixo. */
function CriarEspacoNoAviso() {
  const { criar, criando, erro } = useCriarEspaco();
  const alerta = usePapelVivo('alert');
  // aria-disabled enquanto cria, como o botão da barra (#183, K-6): o botão não perde o foco de quem clicou.
  return (
    <>
      <button
        type="button"
        className="botao-principal"
        aria-disabled={criando || undefined}
        onClick={() => {
          if (!criando) {
            void criar();
          }
        }}
      >
        {criando ? TEXTO_CRIANDO_ESPACO : 'Criar meu espaço'}
      </button>
      {erro !== null && (
        <p className="gravar__nota" role={alerta}>
          {erro}
        </p>
      )}
    </>
  );
}

/**
 * Por que ainda não grava. Antes do clique, uma linha discreta; depois de uma tentativa, um aviso em destaque, lido
 * pelo leitor de tela (um elemento novo com role="alert"), com o botão de criar o espaço na demonstração.
 */
export function AvisoDeGravar({
  gravacao,
  tentou,
  id,
  className,
}: {
  gravacao: Gravacao;
  tentou: Tentativa;
  id?: string;
  className?: string;
}) {
  const alerta = usePapelVivo('alert');
  const status = usePapelVivo('status');
  const extra = className ? ` ${className}` : '';
  if (tentou === 'criando') {
    return (
      <p id={id} className={`gravar__motivo${extra}`} role={status}>
        {TEXTO_CRIANDO_ESPACO}
      </p>
    );
  }
  if (tentou === 'criado') {
    return (
      <p id={id} className={`gravar__aviso gravar__aviso--pronto${extra}`} role={status}>
        Seu espaço está pronto: {DESCRICAO_ESPACO.charAt(0).toLowerCase() + DESCRICAO_ESPACO.slice(1)} Clique de novo
        para gravar.
      </p>
    );
  }
  if (gravacao.pode) {
    return null;
  }
  if (typeof tentou === 'object') {
    return (
      <div id={id} className={`gravar__aviso${extra}`} role={alerta}>
        <p className="gravar__aviso-texto">{gravacao.motivo}</p>
        <p className="gravar__nota">Não foi possível criar o seu espaço sozinho. {tentou.erro}</p>
        <CriarEspacoNoAviso />
      </div>
    );
  }
  if (!tentou) {
    return (
      <p id={id} className={`gravar__motivo${extra}`}>
        {gravacao.motivo}
      </p>
    );
  }
  return (
    <div id={id} className={`gravar__aviso${extra}`} role={alerta}>
      <p className="gravar__aviso-texto">{gravacao.motivo}</p>
      {gravacao.espaco && <CriarEspacoNoAviso />}
    </div>
  );
}

interface PropsBotaoGravar {
  gravacao: Gravacao;
  ocupado?: boolean;
  principal?: boolean;
  onClick: () => void;
  children: ReactNode;
  idMotivo: string;
  /** Por que o botão está desligado, quando é por algo que a pessoa faz na tela (#202, C21-8): à vista e lido nele. */
  falta?: string | null;
}

/**
 * Botão que grava. Sem poder gravar, ele continua ativo e, no clique, diz por quê em destaque (C6). Ocupado, fica com
 * aria-disabled, e não disabled (#183): o botão clicado guarda o foco enquanto grava ("Importar nota"), em vez de o
 * foco cair no body.
 */
export function BotaoGravar(props: PropsBotaoGravar) {
  const { gravacao, ocupado = false, principal = false, onClick, children, idMotivo, falta = null } = props;
  const { tentou, barrar } = useBarreiraDeGravar(gravacao);
  const idFalta = `${idMotivo}-falta`;
  const descricao = [gravacao.pode ? null : idMotivo, falta === null ? null : idFalta].filter((id) => id !== null);
  return (
    <div className="gravar">
      <button
        type="button"
        className={principal ? 'botao-principal' : 'botao-secundario'}
        aria-disabled={ocupado || undefined}
        aria-describedby={descricao.length === 0 ? undefined : descricao.join(' ')}
        onClick={() => {
          if (ocupado) {
            return;
          }
          if (!barrar(undefined, onClick)) {
            onClick();
          }
        }}
      >
        {children}
      </button>
      {falta !== null && (
        <p id={idFalta} className="gravar__motivo">
          {falta}
        </p>
      )}
      <AvisoDeGravar gravacao={gravacao} tentou={tentou} id={idMotivo} />
    </div>
  );
}

/**
 * A dica de um termo (UX-P7), no padrão do "toggletip": o "?" ao lado do termo abre uma frase curta, lida pelo leitor
 * de tela quando aparece (role="status"). Fecha com outro clique, com Esc ou quando o foco sai. Não usa `title`, que
 * não abre no toque nem no teclado.
 */
export function Dica({ termo, children }: { termo: string; children: ReactNode }) {
  const [aberta, setAberta] = useState(false);
  const id = useId();
  return (
    <span className="dica">
      <button
        type="button"
        className="dica__botao"
        aria-label={`O que é ${termo}?`}
        aria-expanded={aberta}
        aria-controls={id}
        onClick={() => {
          setAberta((a) => !a);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            setAberta(false);
          }
        }}
        onBlur={() => {
          setAberta(false);
        }}
      >
        ?
      </button>
      <span id={id} role="status" className="dica__texto" hidden={!aberta}>
        {aberta ? children : null}
      </span>
    </span>
  );
}
