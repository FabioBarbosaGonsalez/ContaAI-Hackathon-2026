// Peças comuns das telas (app-screens §4, §7 e §11 da skill).
//
// Todo texto vindo da API é exibido como texto do React, nunca como HTML (docs/seguranca.md).

import { useEffect, useId, useState, type ReactNode } from 'react';
import { ErroApi } from '../api/problema.ts';
import { DESCRICAO_ESPACO, useCriarEspaco } from '../shell/StatusSessao.tsx';
import type { Gravacao } from '../dados/empresa.ts';
import { porcentagem } from '../dados/formatar.ts';
import { PREMISSA_REDUCAO_NO_DAS, type Premissa } from '../dados/pedidos.ts';

interface PropsBloco {
  titulo: string;
  /** À direita do título: o período, a ação do bloco ou um link. */
  extra?: ReactNode;
  className?: string;
  /** A classe do título: `titulo-bloco` deixa o título maior, no bloco principal da tela (etapa 8). */
  classeDoTitulo?: string;
  children: ReactNode;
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

function mensagemDeErro(erro: unknown): string {
  return erro instanceof ErroApi ? erro.message : 'Não foi possível carregar.';
}

/**
 * "Tentar de novo", que diz "Tentando…" enquanto o pedido novo não volta (#183, K-1): sem isso, o clique não dava sinal
 * e a pessoa clicava de novo. aria-disabled, e não disabled, para o botão não perder o foco de quem clicou.
 */
function BotaoTentar({ aoTentar, tentando }: { aoTentar: () => void; tentando: boolean }) {
  return (
    <button
      type="button"
      className="botao-texto"
      aria-disabled={tentando || undefined}
      onClick={() => {
        if (!tentando) {
          aoTentar();
        }
      }}
    >
      {tentando ? 'Tentando…' : 'Tentar de novo'}
    </button>
  );
}

interface PropsFalhaNoBloco {
  erro: unknown;
  aoTentar: () => void;
  /** O pedido novo está a caminho (o `carregando` do recurso). */
  tentando?: boolean;
}

/** Falha dentro do bloco que falhou, com "Tentar de novo" (app-screens §11), nunca uma faixa na tela toda. */
export function FalhaNoBloco({ erro, aoTentar, tentando = false }: PropsFalhaNoBloco) {
  return (
    <div className="falha" role="alert">
      <p>{mensagemDeErro(erro)}</p>
      <BotaoTentar aoTentar={aoTentar} tentando={tentando} />
    </div>
  );
}

/**
 * No lugar de um bloco que depende do cálculo, quando o cálculo falhou (#183, E-1): antes o bloco ficava em
 * "Carregando" para sempre. A falha, com "Tentar de novo", aparece uma vez só, no bloco `onde`.
 */
export function SemCalculo({ onde }: { onde: string }) {
  return <p className="texto-suave">Depende do cálculo, que não carregou: veja o aviso em “{onde}”.</p>;
}

/** O que as sugestões do contador precisam para dizer que não carregaram (o recurso de dados/sugestoes.ts). */
interface RecursoDasSugestoes {
  erro: unknown;
  carregando: boolean;
  recarregar: () => void;
}

/**
 * As sugestões do contador não carregaram (#183, X-3): o mesmo aviso no Catálogo e no Painel. No Painel, antes, a
 * falha sumia sem aviso, e o contador não sabia que havia sugestão por ver.
 */
export function FalhaDasSugestoes({ sugestoes, className }: { sugestoes: RecursoDasSugestoes; className: string }) {
  return (
    <p className={className} role="alert">
      Não foi possível carregar as sugestões do contador.{' '}
      <BotaoTentar aoTentar={sugestoes.recarregar} tentando={sugestoes.carregando} />
    </p>
  );
}

/** O que FalhaDaRecarga lê de um recurso (o `EstadoRecurso` de dados/recurso.ts). */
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
export function FalhaDaRecarga({ recurso }: { recurso: RecursoQueRecarrega }) {
  if (recurso.erro === undefined || recurso.dados === undefined) {
    return null;
  }
  const causa = recurso.erro instanceof ErroApi ? ` ${recurso.erro.message}` : '';
  return (
    <div className="falha" role="alert">
      <p>Não foi possível atualizar. Abaixo, os dados de antes.{causa}</p>
      <BotaoTentar aoTentar={recurso.recarregar} tentando={recurso.carregando} />
    </div>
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
          ? `Sem margem calculada; alvo de ${porcentagem(alvoPct)}`
          : `Margem de ${porcentagem(margemPct)} contra o alvo de ${porcentagem(alvoPct)}`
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
  return (
    <>
      <button type="button" className="botao-principal" disabled={criando} onClick={() => void criar()}>
        {criando ? 'Criando o espaço…' : 'Criar meu espaço'}
      </button>
      {erro !== null && (
        <p className="gravar__nota" role="alert">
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
  const extra = className ? ` ${className}` : '';
  if (tentou === 'criando') {
    return (
      <p id={id} className={`gravar__motivo${extra}`} role="status">
        Criando o seu espaço de teste…
      </p>
    );
  }
  if (tentou === 'criado') {
    return (
      <p id={id} className={`gravar__aviso gravar__aviso--pronto${extra}`} role="status">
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
      <div id={id} className={`gravar__aviso${extra}`} role="alert">
        <p className="gravar__aviso-texto">{gravacao.motivo}</p>
        <p className="gravar__nota">Não foi possível criar o seu espaço de teste sozinho. {tentou.erro}</p>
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
    <div id={id} className={`gravar__aviso${extra}`} role="alert">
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
}

/** Botão que grava. Sem poder gravar, ele continua ativo e, no clique, diz por quê em destaque (C6). */
export function BotaoGravar({ gravacao, ocupado = false, principal = false, onClick, children, idMotivo }: PropsBotaoGravar) {
  const { tentou, barrar } = useBarreiraDeGravar(gravacao);
  return (
    <div className="gravar">
      <button
        type="button"
        className={principal ? 'botao-principal' : 'botao-secundario'}
        disabled={ocupado}
        aria-describedby={gravacao.pode ? undefined : idMotivo}
        onClick={() => {
          if (!barrar(undefined, onClick)) {
            onClick();
          }
        }}
      >
        {children}
      </button>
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
