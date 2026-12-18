// O chat na tela (3c-b, ADR 0019).
//
// - Onde fica (decisão B): um botão na barra abre o painel lateral em toda página com os dados da empresa (rotas.ts,
//   temChat). No celular, o painel ocupa a tela e bloqueia a página; fechar volta à página de onde veio, no mesmo lugar
//   (o painel é um <dialog> sobre a página, e o endereço não muda). Em tela larga (1900 px ou mais; L1, #159, e P14),
//   ele não é modal: fica ao lado, a página abre espaço e continua usável (chatModal).
// - A conversa (sessao/conversa.ts): só na memória desta aba, de uma empresa vista de uma origem. O rascunho da
//   pergunta também: fechar o painel o guarda, trocar de empresa o apaga.
// - O texto da pergunta e da resposta é sempre texto (o React escapa; nada vira HTML nem link). A resposta diz quem a
//   escreveu (a IA ou o roteiro, sem IA), por que veio do roteiro (`avisoIa`), as perguntas que restam à IA hoje, se é
//   simulação (com as premissas) e termina com o aviso do backend.
// - O aviso do chat com IA (LGPD, art. 33, VIII; decisão F): só quando a IA existe nesta instalação (`chatComIa` do
//   /saude). Na conta, o aceite fica gravado (POST /conta/ia) e se retira em Sua conta. Sem conta, a caixa vale só
//   nesta conversa. Sem o aceite, o roteiro responde, e nada sai do ContaAI.
// - O chat não pede o token da demonstração (2026-11-30): todo visitante usa a IA da instalação, dentro da cota do dia
//   (sem conta, a da pessoa e a da demonstração somada; o backend, app/agente/cota.py).
// - Os erros (etapa 8): o 401 na conta é a sessão que acabou; o 429 espera o Retry-After; o 503 diz se foi a IA ou um
//   motor (o `detail` do backend) e deixa tentar de novo. A resposta segura (o verificador trocou a resposta) é uma
//   nota neutra, sem alarme.

import { useEffect, useId, useRef, useState, type KeyboardEvent, type RefObject, type SubmitEvent } from 'react';
import './chat.css';
import { ErroApi } from '../api/problema.ts';
import { contextoDoCatalogo, useChaveDaConversa, useConversa } from '../dados/chat.ts';
import { useCatalogo, useEmpresaDaTela } from '../dados/empresa.ts';
import { inteiro } from '../dados/formatar.ts';
import type { Catalogo } from '../dados/pedidos.ts';
import { MAX_CARACTERES, caracteres, type EntradaDaConversa } from '../sessao/conversa.ts';
import { useSessao } from '../sessao/contexto.tsx';
import { useConta, useModo } from '../sessao/ganchos.ts';
import { Link, useCaminho } from '../shell/navegacao.tsx';
import { ROTA_DA_CONTA } from '../shell/rotas.ts';
import { AcoesDaResposta } from './AcoesDoChat.tsx';
import { DentroDeRegiaoViva, FalhaNoBloco, ListaDePremissas, useFocoAoSumir } from './comum.tsx';
import { useDialogo } from './Dialogos.tsx';
import { AvisoDeFalha, CaixaDeMarcar, falhaDe, formatarRestante, useEspera } from './formulario.tsx';
import { TEXTO_AVISO_IA, VERSAO_AVISO_IA } from './legal.ts';

const TITULO_DO_CHAT = 'Chat';

/** O provedor que não é IA (ChatResposta.provedor). */
const PROVEDOR_ROTEIRO = 'roteiro';

/** Quem escreveu a resposta, como a tela diz. Um provedor desconhecido aparece pelo nome que a API deu. */
export function quemRespondeu(provedor: string): string {
  if (provedor === PROVEDOR_ROTEIRO) {
    return 'Roteiro do ContaAI, sem IA';
  }
  return provedor === 'claude' ? 'IA (Claude, da Anthropic)' : `IA (${provedor})`;
}

/** "Resta 1 pergunta à IA hoje", "Restam 3 perguntas...", "Acabaram as perguntas...". */
export function perguntasEmPalavras(restantes: number): string {
  if (restantes <= 0) {
    return 'Acabaram as perguntas à IA de hoje. A cota volta à meia-noite de Brasília.';
  }
  return restantes === 1
    ? 'Resta 1 pergunta à IA hoje.'
    : `Restam ${inteiro(restantes)} perguntas à IA hoje.`;
}

/** A nota da resposta trocada pelo verificador (P2): sem alarme, porque nada errado chegou à pessoa. */
export const NOTA_RESPOSTA_SEGURA =
  'A IA citou um número que não estava nos resultados do cálculo, e o ContaAI trocou a resposta por esta. Os números ' +
  'que valem estão nos cartões e nas tabelas.';

/** O tipo do 503 do provedor de IA (backend, app/api/problemas.py). */
const TIPO_IA_INDISPONIVEL = '/problemas/ia-indisponivel';
export const FRASE_IA_FORA =
  'A IA está fora do ar agora. Tente de novo em alguns minutos; o Painel, o Catálogo e as outras páginas continuam ' +
  'funcionando.';
const FRASE_SEM_CONTEXTO =
  'Sem o catálogo, o chat só busca classificações e explica erros da calculadora oficial: ele não calcula.';

/** Perguntas do roteiro da demonstração (backend/tests/test_perguntas.py): servem de exemplo na conversa vazia. */
export const EXEMPLOS_DA_DEMONSTRACAO = [
  'Cadastra arroz polido, cerveja de malte e chocolate não recheado',
  'Quero 20% de margem no chocolate',
  'Por que a cerveja paga mais?',
  'O que mudou este mês?',
] as const;

/** Na conta, os itens são outros: só as perguntas do roteiro que não citam um produto da demonstração. */
export const EXEMPLOS_DA_CONTA = [
  'Calcula o impacto do meu carrinho',
  'O que mudou este mês?',
  'O que é o erro REG-011?',
] as const;

/**
 * Os exemplos da demonstração pela página aberta (melhoria 12 do teste da demo): aberto em Notas, o chat sugere "O que
 * mudou este mês?", e não os exemplos do Catálogo. Só perguntas do roteiro (backend/tests/test_perguntas.py), que o
 * chat sem IA também responde.
 */
const EXEMPLOS_POR_PAGINA: Readonly<Record<string, readonly string[]>> = {
  '/painel': ['O que mudou este mês?', 'Por que a cerveja paga mais?', 'Por que a carne deu erro?'],
  '/catalogo': EXEMPLOS_DA_DEMONSTRACAO,
  '/regime': ['Vale ir para o híbrido para vender ao Bom Preço?', 'Por que a cerveja paga mais?'],
  '/notas': ['O que mudou este mês?', 'Qual preço para ter 15% de margem na cerveja?', 'Qual a margem do arroz?'],
};

export function exemplosDaPagina(caminho: string, daConta: boolean): readonly string[] {
  if (daConta) {
    return EXEMPLOS_DA_CONTA;
  }
  return EXEMPLOS_POR_PAGINA[caminho.replace(/\/+$/u, '') || '/'] ?? EXEMPLOS_DA_DEMONSTRACAO;
}

// ---------------------------------------------------------------------------
// O botão na barra

export function BotaoDoChat({ aoAbrir }: { aoAbrir: () => void }) {
  return (
    <button type="button" className="barra__chat botao-secundario" aria-haspopup="dialog" onClick={aoAbrir}>
      {TITULO_DO_CHAT}
    </button>
  );
}

// ---------------------------------------------------------------------------
// Uma resposta

function Resposta({
  entrada,
  catalogo,
  catalogoFalhou,
}: {
  entrada: Extract<EntradaDaConversa, { papel: 'assistente' }>;
  catalogo: Catalogo | undefined;
  catalogoFalhou: boolean;
}) {
  const { resposta } = entrada;
  return (
    <div className="chat__resposta">
      <p className="chat__quem">{quemRespondeu(resposta.provedor)}</p>
      {resposta.avisoIa !== null && resposta.avisoIa !== undefined && <p className="aviso-neutro chat__nota">{resposta.avisoIa}</p>}
      <p className="chat__texto">{resposta.resposta}</p>
      {resposta.verificacao === 'resposta_segura' && <p className="chat__nota texto-suave">{NOTA_RESPOSTA_SEGURA}</p>}
      {resposta.simulado && (
        <div className="chat__simulacao">
          <p className="chat__nota">{resposta.avisoSimulacao ?? 'Simulação: usa premissas, e não alíquotas oficiais.'}</p>
          {resposta.premissas.length > 0 && <ListaDePremissas premissas={resposta.premissas} compacta />}
        </div>
      )}
      {resposta.avisoClassificacoes !== null && resposta.avisoClassificacoes !== undefined && (
        <p className="aviso-neutro chat__nota">{resposta.avisoClassificacoes}</p>
      )}
      {resposta.acoesPropostas.length > 0 && (
        <AcoesDaResposta acoes={resposta.acoesPropostas} catalogo={catalogo} catalogoFalhou={catalogoFalhou} />
      )}
      <p className="chat__aviso">{resposta.aviso}</p>
      {resposta.perguntasRestantes !== null && resposta.perguntasRestantes !== undefined && (
        <p className="chat__restantes texto-suave">{perguntasEmPalavras(resposta.perguntasRestantes)}</p>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// O aviso do chat com IA (etapa 6)

type Aceite =
  /** A IA não existe nesta instalação (o roteiro, ou o modo mock): não há o que aceitar. */
  | { tipo: 'sem-ia' }
  | { tipo: 'conta'; aceito: boolean }
  | { tipo: 'conversa'; aceito: boolean };

function useAceite(aceiteDaConversa: string | null): Aceite {
  const modo = useModo();
  const conta = useConta();
  const empresa = useEmpresaDaTela();
  if (modo.tipo !== 'pronto' || !modo.saude.chatComIa) {
    return { tipo: 'sem-ia' };
  }
  if (empresa.tipo === 'conta' && conta.tipo === 'conectada') {
    return { tipo: 'conta', aceito: conta.conta.aceiteIa?.versao === VERSAO_AVISO_IA };
  }
  return { tipo: 'conversa', aceito: aceiteDaConversa === VERSAO_AVISO_IA };
}

interface PropsAvisoDaIa {
  aceite: Exclude<Aceite, { tipo: 'sem-ia' }>;
  chave: string;
  /** O campo da pergunta: aonde o foco vai quando o pedido do aceite sai da tela. */
  campoDaPergunta: () => HTMLElement | null;
}

/**
 * O pedido do aceite, ou a frase de quem já aceitou. A região de status fica montada nos dois casos, vazia até o aceite
 * ser gravado: uma região viva que nasce com o texto nem sempre é lida (#202, C21-3).
 */
function AvisoDaIa({ aceite, chave, campoDaPergunta }: PropsAvisoDaIa) {
  const [gravado, setGravado] = useState(false);
  const aceitoNaConta = aceite.tipo === 'conta' && aceite.aceito;
  return (
    <>
      <p className="so-leitor" role="status">
        {gravado && aceitoNaConta ? 'Aceite gravado. O chat responde com a IA.' : ''}
      </p>
      {aceitoNaConta ? (
        <p className="chat__ia texto-suave">
          Responde com a IA: você aceitou o envio à Anthropic (EUA). Retire o aceite em{' '}
          <Link para={ROTA_DA_CONTA.caminho}>{ROTA_DA_CONTA.nome}</Link>.
        </p>
      ) : (
        <PedidoDoAceite
          aceite={aceite}
          chave={chave}
          campoDaPergunta={campoDaPergunta}
          aoGravar={() => {
            setGravado(true);
          }}
        />
      )}
    </>
  );
}

function PedidoDoAceite({ aceite, chave, campoDaPergunta, aoGravar }: PropsAvisoDaIa & { aoGravar: () => void }) {
  const sessao = useSessao();
  const idTitulo = useId();
  const ref = useFocoAoSumir<HTMLElement>(campoDaPergunta);
  const [enviando, setEnviando] = useState(false);
  const [falha, setFalha] = useState<string | null>(null);

  const aceitarNaConta = async () => {
    if (enviando) {
      return;
    }
    setEnviando(true);
    setFalha(null);
    try {
      await sessao.conta.aceitarIa(sessao.api, VERSAO_AVISO_IA);
      aoGravar();
    } catch (e) {
      setFalha(falhaDe(e, 'Não foi possível gravar o aceite. Tente de novo.').texto);
    } finally {
      setEnviando(false);
    }
  };

  return (
    <section ref={ref} className="chat__aviso-ia" aria-labelledby={idTitulo}>
      <h3 id={idTitulo}>Responder com a IA</h3>
      <p>{TEXTO_AVISO_IA}</p>
      {aceite.tipo === 'conversa' ? (
        <>
          <CaixaDeMarcar
            checked={aceite.aceito}
            onChange={(e) => {
              sessao.conversa.marcarAceite(chave, e.target.checked ? VERSAO_AVISO_IA : null);
            }}
          >
            Aceito o envio à Anthropic nesta conversa
          </CaixaDeMarcar>
          <p className="campo__ajuda">
            Sem conta, o aceite vale só nesta conversa: desmarque a caixa para retirá-lo. Uma conversa nova começa sem ele.
          </p>
        </>
      ) : (
        <>
          <AvisoDeFalha texto={falha} />
          <p className="chat__comandos">
            <button
              type="button"
              className="botao-principal"
              // aria-disabled, e não disabled: o botão clicado não perde o foco enquanto grava (#202, R3-17).
              aria-disabled={enviando || undefined}
              onClick={() => void aceitarNaConta()}
            >
              {enviando ? 'Gravando…' : 'Aceitar e responder com a IA'}
            </button>
          </p>
          <p className="campo__ajuda">
            Sem o aceite, o chat dá respostas prontas, sem IA. O aceite fica gravado na conta, com a versão do aviso.
          </p>
        </>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------
// A conversa

interface Problema {
  texto: string;
  pergunta: string;
  repetir: boolean;
}

interface PropsConversa {
  rascunho: string;
  aoEscrever: (texto: string) => void;
  aoFechar: () => void;
}

function Conversa({ rascunho, aoEscrever, aoFechar }: PropsConversa) {
  const sessao = useSessao();
  const estado = useConversa();
  const chave = useChaveDaConversa();
  const catalogo = useCatalogo();
  const empresa = useEmpresaDaTela();
  const caminho = useCaminho();
  const aceite = useAceite(estado.aceiteIa);
  const espera = useEspera();
  const [problema, setProblema] = useState<Problema | null>(null);
  const [recusa, setRecusa] = useState<string | null>(null);
  // Cada recusa é um alerta novo: a segunda pergunta vazia é dita de novo (#202, R3-3).
  const [vezDaRecusa, setVezDaRecusa] = useState(0);
  // Em tela de toque, o teclado não tem Shift+Enter: o Enter quebra a linha e só o botão envia (#183, J-1).
  const [toque] = useState(telaDeToque);
  const idTitulo = useId();
  const idCampo = useId();
  const idAjuda = useId();
  const idRecusa = useId();
  const refCampo = useRef<HTMLTextAreaElement>(null);
  const refFim = useRef<HTMLDivElement>(null);
  const refRascunho = useRef(rascunho);
  useEffect(() => {
    refRascunho.current = rascunho;
  }, [rascunho]);

  // Uma falha de outra empresa não aparece na nova (o estado da conversa já foi apagado na troca).
  const [chaveDoProblema, setChaveDoProblema] = useState(chave);
  if (chaveDoProblema !== chave) {
    setChaveDoProblema(chave);
    setProblema(null);
    setRecusa(null);
  }

  useEffect(() => {
    refCampo.current?.focus();
  }, []);

  const quantas = estado.entradas.length;
  useEffect(() => {
    if (quantas > 0 || estado.pendente !== null) {
      const fim = refFim.current;
      // O jsdom dos testes não tem scrollIntoView.
      if (fim !== null && 'scrollIntoView' in fim) {
        fim.scrollIntoView({ block: 'end' });
      }
    }
  }, [quantas, estado.pendente]);

  // O catálogo que falhou não impede a pergunta: o chat vai sem contexto e diz o que não faz.
  const semCatalogo = catalogo.dados === undefined && catalogo.erro !== undefined;
  const contexto = catalogo.dados !== undefined && (empresa.tipo === 'demonstracao' || empresa.tipo === 'conta')
    ? contextoDoCatalogo(catalogo.dados, empresa.cnpj)
    : null;
  const pronto = chave !== null && (catalogo.dados !== undefined || semCatalogo);
  const ocupado = estado.pendente !== null;
  const vazia = quantas === 0 && !ocupado;

  const perguntar = async (texto: string) => {
    if (chave === null || !pronto || ocupado || espera.aguardando) {
      return;
    }
    setProblema(null);
    setRecusa(null);
    const resultado = await sessao.conversa.perguntar(sessao.api, {
      chave,
      texto,
      contexto,
      aceiteIa: aceite.tipo === 'conversa' && aceite.aceito ? VERSAO_AVISO_IA : null,
    });
    if (resultado.tipo === 'respondida') {
      // O campo só é limpo se ainda tem a pergunta respondida: um rascunho novo (escrito enquanto ela esperava, ou
      // antes de "Tentar de novo") fica.
      if (refRascunho.current.trim() === texto.trim()) {
        aoEscrever('');
      }
      refCampo.current?.focus();
    } else if (resultado.tipo === 'recusada') {
      setVezDaRecusa((v) => v + 1);
      if (resultado.motivo === 'vazia') {
        setRecusa('Escreva a pergunta.');
      } else if (resultado.motivo === 'longa') {
        setRecusa(`A pergunta passa de ${inteiro(MAX_CARACTERES)} caracteres. Encurte e pergunte de novo.`);
      }
    } else if (resultado.tipo === 'falhou') {
      // A pergunta que falhou continua no campo (ele só é limpo com a resposta).
      tratarFalha(resultado.erro, resultado.pergunta);
    }
  };

  const tratarFalha = (erro: ErroApi, pergunta: string) => {
    const falha = falhaDe(erro, 'Não foi possível responder. Tente de novo.');
    const { esperaS } = falha;
    // A IA fora do ar ou sem configuração: uma frase fixa. O `detail` desse tipo fala com quem opera o servidor.
    const texto = erro.problema?.type === TIPO_IA_INDISPONIVEL ? FRASE_IA_FORA : falha.texto;
    if (esperaS !== null) {
      espera.iniciar(esperaS);
    }
    // 503 (a IA ou um motor fora do ar), a rede e o tempo: tentar de novo pode dar certo. 401 na conta: a sessão
    // acabou, e a faixa da demonstração já diz; 422: a pergunta não passou na validação.
    const repetir = erro.tipo !== 'resposta' || erro.status === 503 || erro.status === 502;
    setProblema({ texto, pergunta, repetir });
  };

  const enviar = (evento: SubmitEvent<HTMLFormElement>) => {
    evento.preventDefault();
    void perguntar(rascunho);
  };

  const enviarComEnter = (evento: KeyboardEvent<HTMLTextAreaElement>) => {
    // No computador, Enter envia e Shift+Enter quebra a linha; em tela de toque, o Enter é a quebra de linha. Nos dois,
    // Ctrl+Enter (ou Cmd+Enter) envia: é o caminho de quem usa um teclado físico no tablet (#202, R3-2).
    // Durante a composição de um acento (IME), o Enter é da composição.
    const envia = evento.ctrlKey || evento.metaKey || (!toque && !evento.shiftKey);
    if (evento.key === 'Enter' && envia && !evento.nativeEvent.isComposing) {
      evento.preventDefault();
      void perguntar(rascunho);
    }
  };

  const tamanho = caracteres(rascunho);
  const exemplos = exemplosDaPagina(caminho, empresa.tipo === 'conta');
  let rotuloDoEnvio = 'Perguntar';
  if (ocupado) {
    rotuloDoEnvio = 'Respondendo…';
  } else if (espera.aguardando && espera.restanteMs !== null) {
    rotuloDoEnvio = `Aguarde ${formatarRestante(espera.restanteMs)}`;
  }

  return (
    <>
      <div className="lateral__topo">
        <div>
          <h2 id="chat-titulo">{TITULO_DO_CHAT}</h2>
          <p className="texto-suave">Classificação, preço, margem e alertas da empresa. Toda conta vem das calculadoras oficiais.</p>
        </div>
        <div className="chat__comandos">
          {(quantas > 0 || ocupado) && (
            <button
              type="button"
              className="botao-texto"
              onClick={() => {
                sessao.conversa.esquecer();
                aoEscrever('');
                setProblema(null);
                setRecusa(null);
                refCampo.current?.focus();
              }}
            >
              Nova conversa
            </button>
          )}
          <button type="button" className="botao-secundario" onClick={aoFechar}>
            Fechar
          </button>
        </div>
      </div>

      {aceite.tipo !== 'sem-ia' && chave !== null && (
        // A chave é a da conversa: o "Aceite gravado" de uma empresa não passa para a outra.
        <AvisoDaIa key={chave} aceite={aceite} chave={chave} campoDaPergunta={() => refCampo.current} />
      )}
      {semCatalogo && (
        <>
          <p className="aviso-neutro">{FRASE_SEM_CONTEXTO}</p>
          {/* O único "Tentar de novo" do catálogo no chat (#183, J-3): as respostas só apontam para cá. */}
          <FalhaNoBloco erro={catalogo.erro} aoTentar={catalogo.recarregar} tentando={catalogo.carregando} />
        </>
      )}

      <section className="chat__conversa" aria-labelledby={idTitulo}>
        <h3 id={idTitulo} className="so-leitor">
          Conversa
        </h3>
        {vazia && (
          <div className="chat__vazio">
            <p className="texto-suave">Nenhuma pergunta ainda. Clique num exemplo para perguntar:</p>
            <ul className="chat__exemplos">
              {exemplos.map((exemplo) => (
                <li key={exemplo}>
                  {/* O exemplo pergunta (UX-P5). Ele vai também para o campo: se a pergunta falhar, fica lá
                      para tentar de novo, como a digitada; com a resposta, o campo volta vazio. */}
                  <button
                    type="button"
                    className="botao-texto"
                    disabled={!pronto || espera.aguardando}
                    onClick={() => {
                      aoEscrever(exemplo);
                      refRascunho.current = exemplo;
                      refCampo.current?.focus(); // os exemplos saem da tela com a pergunta (#202)
                      void perguntar(exemplo);
                    }}
                  >
                    {exemplo}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
        {/* role="log": a resposta nova é lida quando chega, sem tirar o foco do campo. Fica em volta da lista, e não
            nela, para a lista continuar lista (#202, R3-18), e já está na tela, vazio, antes da primeira pergunta. */}
        <div role="log" aria-label="Mensagens" className={vazia ? 'so-leitor' : undefined}>
          {!vazia && (
            <ol className="chat__mensagens">
              {/* O log lê o que entra nele: o que fica dentro não abre outra região viva (#183). */}
              <DentroDeRegiaoViva>
                {estado.entradas.map((entrada, i) => (
                  // A conversa só cresce no fim (e é apagada inteira): a posição identifica a mensagem.
                  <li
                    key={i}
                    className={entrada.papel === 'usuario' ? 'chat__mensagem chat__mensagem--pessoa' : 'chat__mensagem'}
                  >
                    {entrada.papel === 'usuario' ? (
                      <>
                        <p className="chat__quem">Você</p>
                        <p className="chat__texto">{entrada.texto}</p>
                      </>
                    ) : (
                      <Resposta entrada={entrada} catalogo={catalogo.dados} catalogoFalhou={semCatalogo} />
                    )}
                  </li>
                ))}
                {estado.pendente !== null && (
                  <li className="chat__mensagem chat__mensagem--pessoa">
                    <p className="chat__quem">Você</p>
                    <p className="chat__texto">{estado.pendente}</p>
                  </li>
                )}
                {estado.pendente !== null && (
                  <li className="chat__mensagem">
                    <p className="chat__quem texto-suave">
                      Respondendo… Com a IA, a resposta pode levar até um minuto e meio.
                    </p>
                  </li>
                )}
              </DentroDeRegiaoViva>
            </ol>
          )}
        </div>
        <div ref={refFim} />
      </section>

      {problema !== null && (
        <div className="chat__falha">
          <AvisoDeFalha texto={problema.texto} />
          {problema.repetir && (
            <p className="chat__comandos">
              <button
                type="button"
                className="botao-secundario"
                disabled={ocupado || espera.aguardando}
                onClick={() => {
                  refCampo.current?.focus(); // este botão sai da tela com a falha (#202)
                  void perguntar(problema.pergunta);
                }}
              >
                Tentar de novo
              </button>
            </p>
          )}
        </div>
      )}

      <form className="chat__campo" noValidate onSubmit={enviar}>
        <div className="campo">
          <label htmlFor={idCampo}>Sua pergunta</label>
          <textarea
            ref={refCampo}
            id={idCampo}
            name="pergunta"
            className="campo__texto"
            rows={3}
            value={rascunho}
            aria-describedby={recusa === null ? idAjuda : `${idRecusa} ${idAjuda}`}
            aria-invalid={recusa === null ? undefined : true}
            onChange={(e) => {
              aoEscrever(e.target.value);
              setRecusa(null);
            }}
            onKeyDown={enviarComEnter}
          />
          {recusa !== null && (
            <p key={vezDaRecusa} id={idRecusa} className="campo__erro" role="alert">
              {recusa}
            </p>
          )}
          <p id={idAjuda} className="campo__ajuda">
            {toque ? DICA_TOQUE : DICA_TECLADO} {inteiro(tamanho)} de {inteiro(MAX_CARACTERES)} caracteres.
          </p>
        </div>
        <p className="chat__comandos">
          <button
            type="submit"
            className="botao-principal"
            // aria-disabled, e não disabled: o botão clicado não perde o foco (#202). A guarda é do `perguntar`.
            aria-disabled={!pronto || ocupado || espera.aguardando || undefined}
          >
            {rotuloDoEnvio}
          </button>
        </p>
      </form>
    </>
  );
}

// ---------------------------------------------------------------------------
// O painel

/** O rascunho guardado com a chave da conversa: trocar de empresa o apaga, como a conversa. */
interface Rascunho {
  chave: string | null;
  texto: string;
}

/**
 * Até onde o chat é modal (P14, decisão do usuário em 2026-12-14; ADR 0022, decisão 16): no celular ele é a tela
 * inteira, e até 1899 px é o painel lateral que bloqueia a página, com o véu. A partir de 1900 px ele fica ao lado, e a
 * página abre espaço para ele (chat.css): é a menor janela em que a página encolhida ainda cabe sem rolar de lado.
 */
const CHAT_MODAL = '(max-width: 1899px)';

/**
 * O chat é modal até 1899 px. Em tela larga, ele é um painel ao lado, e a página, encolhida, continua respondendo ao
 * clique e ao teclado sem nada atrás dele (WCAG 2.2, 2.4.11). Sem matchMedia (o jsdom dos testes), fica o modal.
 */
function chatModal(): boolean {
  return typeof window.matchMedia !== 'function' || window.matchMedia(CHAT_MODAL).matches;
}

/** Tela de toque: o ponteiro principal é o dedo, e o teclado virtual não tem Shift+Enter (#183, J-1). */
const PONTEIRO_DE_TOQUE = '(pointer: coarse)';

/** Sem matchMedia (o jsdom dos testes), vale o computador: Enter envia. */
function telaDeToque(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia(PONTEIRO_DE_TOQUE).matches;
}

const DICA_TECLADO = 'Enter envia; Shift+Enter quebra a linha.';
const DICA_TOQUE = 'Enter quebra a linha; o botão Perguntar envia. Num teclado, Ctrl+Enter também envia.';

/** O Esc fecha o chat também quando ele não é modal (o navegador só faz isso sozinho no modal). */
function useFecharComEsc(ref: RefObject<HTMLDialogElement | null>) {
  useEffect(() => {
    const dialogo = ref.current;
    if (dialogo === null) {
      return undefined;
    }
    const aoTeclar = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || !dialogo.open || dialogo.matches(':modal')) {
        return;
      }
      // Só o Esc de dentro do próprio chat: um diálogo aberto a partir dele (as ações) cuida do próprio Esc.
      if (e.target instanceof Element && e.target.closest('dialog') !== dialogo) {
        return;
      }
      e.preventDefault();
      dialogo.close();
    };
    dialogo.addEventListener('keydown', aoTeclar);
    return () => {
      dialogo.removeEventListener('keydown', aoTeclar);
    };
  }, [ref]);
}

/** Uma pergunta vinda de fora do chat (a caixa do Painel). `vez` muda a cada envio, mesmo com o mesmo texto. */
export interface PerguntaDeFora {
  texto: string;
  vez: number;
}

export function PainelDoChat({
  aberto,
  aoFechar,
  pergunta = null,
}: {
  aberto: boolean;
  aoFechar: () => void;
  /** A pergunta digitada fora do chat (etapa 8, #128): entra no rascunho, sem ser enviada. */
  pergunta?: PerguntaDeFora | null;
}) {
  const ref = useDialogo(aberto, chatModal);
  useFecharComEsc(ref);
  const chave = useChaveDaConversa();
  const [rascunho, setRascunho] = useState<Rascunho>({ chave, texto: '' });
  // Uma pergunta nova de fora troca o rascunho (o estado anterior guardado como o React recomenda).
  const [ultimaVez, setUltimaVez] = useState(pergunta?.vez ?? 0);
  if (pergunta !== null && pergunta.vez !== ultimaVez) {
    setUltimaVez(pergunta.vez);
    setRascunho({ chave, texto: pergunta.texto });
  }
  const texto = rascunho.chave === chave ? rascunho.texto : '';
  return (
    <dialog ref={ref} className="lateral chat" aria-labelledby="chat-titulo" onClose={aoFechar}>
      {aberto && (
        <Conversa
          rascunho={texto}
          aoEscrever={(novo) => {
            setRascunho({ chave, texto: novo });
          }}
          aoFechar={aoFechar}
        />
      )}
    </dialog>
  );
}

