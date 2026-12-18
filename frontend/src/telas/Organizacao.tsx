// As pessoas da organização (3c-a, etapa 6, decisão D; ADR 0019), pelo menu da conta.
//
// - Todo integrante vê a organização da sessão, o próprio papel e o caminho para sair dela.
// - Só o dono (PAPEIS_QUE_ADMINISTRAM, a mesma lista do backend) vê os integrantes com os e-mails, convida, cancela
//   convites, tira alguém e passa a posse. As listas só são pedidas ao dono: a API responde 403 aos outros.
// - O convite é um link de uso único, por 7 dias e preso ao e-mail (decisão D2 da 3c-B). O ContaAI não manda e-mail:
//   o link aparece uma vez, logo depois de criar, com o botão de copiar. A tela o monta com a origem dela e o código
//   no fragmento (`/convite#código`, sessao/convite.ts). Ele some da tela em "Pronto" ou ao sair da página; o banco
//   só guarda o SHA-256 do código, e a lista dos pendentes não o traz.
// - Tirar alguém e passar a posse pedem a confirmação na própria linha. Passar a posse faz de quem passou um membro:
//   a conta é lida de novo, e a página passa a mostrar o que o membro vê.
// - Sair: a sessão passa à organização mais antiga que sobra (a API responde com a conta). A recusa (a última
//   organização, a única pessoa, o dono com outro membro) vem com a frase da API.
// - Os e-mails vêm da API e vão como texto (o React escapa).

import { useEffect, useRef, useState, type SubmitEvent } from 'react';
import { chamar } from '../api/cliente.ts';
import { NOME_DO_PAPEL, PAPEIS_QUE_ADMINISTRAM } from '../dados/empresa.ts';
import { instante } from '../dados/formatar.ts';
import type { Esquemas } from '../dados/pedidos.ts';
import { useRecurso } from '../dados/recurso.ts';
import type { Conta } from '../sessao/conta.ts';
import { useSessao } from '../sessao/contexto.tsx';
import { linkDoConvite } from '../sessao/convite.ts';
import { useConta } from '../sessao/ganchos.ts';
import { navegar } from '../shell/navegacao.tsx';
import { Pagina } from '../shell/Pagina.tsx';
import { INICIO_DO_APP, ROTA_DA_ORGANIZACAO } from '../shell/rotas.ts';
import { Carregando, DoItem, FalhaDaRecarga, FalhaNoBloco, useFocoAoSumir } from './comum.tsx';
import {
  AvisoDeFalha,
  BotaoCopiar,
  Campo,
  GrupoDeOpcoes,
  falhouAoEnviar,
  rotuloDoEnvio,
  useBotaoQueAbre,
  useEspera,
  type Opcao,
} from './formulario.tsx';
import { REGRAS_DA_CONTA } from './legal.ts';
import { PortaDaConta } from './PortaDaConta.tsx';
import { EMAIL_MAXIMO, conferirEmail } from './regrasDeEntrada.ts';
import './conta.css';
import './telas.css';

type ConviteCriado = Esquemas['ConviteCriadoResposta'];
type ConvitePendente = Esquemas['ConvitePendente'];
type Integrante = Esquemas['IntegranteDaOrganizacao'];
type PapelDoConvite = Esquemas['ConviteRequisicao']['papel'];

/** O que cada papel faz, nas palavras da tela. A fonte é o backend (PAPEIS_QUE_EDITAM e as sugestões, ADR 0019). */
export const O_QUE_O_PAPEL_FAZ: Record<Conta['organizacao']['papel'], string> = {
  dono: 'Vê e muda os dados da empresa, convida e tira pessoas e passa a posse.',
  membro: 'Vê e muda os dados da empresa: o catálogo, os clientes, as notas, os preços e as classificações.',
  contador: 'Vê os dados da empresa e só sugere preço e classificação; o dono ou um membro aceita ou recusa.',
};

const OPCOES_DO_PAPEL: readonly Opcao[] = [
  { valor: 'membro', rotulo: 'Membro', detalhe: O_QUE_O_PAPEL_FAZ.membro },
  { valor: 'contador', rotulo: 'Contador', detalhe: O_QUE_O_PAPEL_FAZ.contador },
];

export const FRASE_ESCOLHA_O_PAPEL = 'Escolha o papel da pessoa.';

function ehPapelDoConvite(valor: string | null): valor is PapelDoConvite {
  return valor === 'membro' || valor === 'contador';
}

function Resumo({ conta }: { conta: Conta }) {
  const { organizacao } = conta;
  return (
    <section className="conta__secao" aria-labelledby="org-resumo">
      <h2 id="org-resumo" tabIndex={-1}>
        A organização
      </h2>
      <dl className="lado__lista">
        <div className="lado__item">
          <dt>Nome</dt>
          <dd>{organizacao.nome}</dd>
        </div>
        <div className="lado__item">
          <dt>O seu papel</dt>
          <dd>
            {NOME_DO_PAPEL[organizacao.papel]}. {O_QUE_O_PAPEL_FAZ[organizacao.papel]}
          </dd>
        </div>
      </dl>
    </section>
  );
}

/**
 * O link do convite, mostrado uma vez só. O botão "Criar o convite", que tinha o foco, some quando o link aparece: o
 * foco vai a "Copiar o link" (#183, B-1), e a frase de que foi criado entra na região de status do Convidar.
 */
function LinkCriado({ convite, aoConcluir }: { convite: ConviteCriado; aoConcluir: () => void }) {
  const link = linkDoConvite(globalThis.location.origin, convite.codigo);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.querySelector<HTMLButtonElement>('button')?.focus();
  }, []);
  return (
    <div ref={ref} className="convite__criado">
      <p>
        Convite para <span translate="no">{convite.email}</span> como {NOME_DO_PAPEL[convite.papel].toLowerCase()}. Vale
        até {instante(convite.expiraEm)}.
      </p>
      <p className="conta__aviso">{convite.aviso}</p>
      <p className="convite__link num" translate="no">
        {link}
      </p>
      <p className="conta__acoes">
        <BotaoCopiar texto={link} rotulo="Copiar o link" />
        <button type="button" className="botao-secundario" onClick={aoConcluir}>
          Pronto
        </button>
      </p>
    </div>
  );
}

function Convidar({ aoConvidar }: { aoConvidar: () => void }) {
  const sessao = useSessao();
  const espera = useEspera();
  const refEmail = useRef<HTMLInputElement>(null);
  const refPapel = useRef<HTMLInputElement>(null);
  const [email, setEmail] = useState('');
  const [papel, setPapel] = useState<PapelDoConvite | null>(null);
  const [erros, setErros] = useState<{ email: string | null; papel: string | null }>({ email: null, papel: null });
  const [falha, setFalha] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [criado, setCriado] = useState<ConviteCriado | null>(null);

  const enviar = async (evento: SubmitEvent<HTMLFormElement>) => {
    evento.preventDefault();
    if (enviando || espera.aguardando) {
      return;
    }
    const novos = { email: conferirEmail(email), papel: papel === null ? FRASE_ESCOLHA_O_PAPEL : null };
    setErros(novos);
    if (novos.email !== null || novos.papel !== null || papel === null) {
      setFalha(null);
      (novos.email === null ? refPapel : refEmail).current?.focus();
      return;
    }
    setEnviando(true);
    setFalha(null);
    try {
      const { dados } = await chamar(
        sessao.api.POST('/organizacao/convites', { body: { email: email.trim(), papel } }),
      );
      setCriado(dados);
      setEmail('');
      setPapel(null);
      aoConvidar();
    } catch (e) {
      falhouAoEnviar(e, setFalha, espera.iniciar);
    } finally {
      setEnviando(false);
    }
  };

  return (
    <section className="conta__secao" aria-labelledby="org-convidar">
      <h2 id="org-convidar">Convidar alguém</h2>
      <p>
        O ContaAI não envia e-mail: depois de criar o convite, copie o link e mande à pessoa por conta própria. Ele vale
        uma vez, por {String(REGRAS_DA_CONTA.diasDoConvite)} dias, e só para a conta com o e-mail convidado. A
        organização tem até {String(REGRAS_DA_CONTA.maxIntegrantes)} pessoas, contando os convites pendentes.
      </p>
      {/* Montada antes da frase, para o leitor de tela a ler (uma região que nasce com o texto nem sempre é lida). */}
      <p className="so-leitor" role="status">
        {criado !== null &&
          `Convite criado para ${criado.email}. Vale até ${instante(criado.expiraEm)}. ` +
            'Copie o link e mande à pessoa: ele não aparece de novo.'}
      </p>
      {criado !== null ? (
        <LinkCriado
          convite={criado}
          aoConcluir={() => {
            setCriado(null);
            setTimeout(() => {
              refEmail.current?.focus();
            }, 0);
          }}
        />
      ) : (
        <form className="formulario" noValidate onSubmit={(e) => void enviar(e)}>
          <AvisoDeFalha texto={falha} />
          <Campo
            ref={refEmail}
            rotulo="E-mail da pessoa"
            name="email"
            type="email"
            inputMode="email"
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            maxLength={EMAIL_MAXIMO}
            value={email}
            erro={erros.email}
            onChange={(e) => {
              setEmail(e.target.value);
              setErros((x) => ({ ...x, email: null }));
            }}
          />
          <GrupoDeOpcoes
            ref={refPapel}
            legenda="Papel"
            nome="papel"
            opcoes={OPCOES_DO_PAPEL}
            valor={papel}
            erro={erros.papel}
            aoEscolher={(valor) => {
              if (ehPapelDoConvite(valor)) {
                setPapel(valor);
                setErros((x) => ({ ...x, papel: null }));
              }
            }}
          />
          <p className="conta__acoes">
            <button type="submit" className="botao-principal" disabled={enviando || espera.aguardando}>
              {rotuloDoEnvio(enviando, espera.restanteMs, 'Criando…', 'Criar o convite')}
            </button>
          </p>
        </form>
      )}
    </section>
  );
}

/**
 * Um convite pendente. O botão fica com aria-disabled enquanto cancela, e não disabled, para não perder o foco de quem
 * clicou; quando a linha some, o foco vai ao título da lista (#183).
 */
function LinhaDoConvite(props: { convite: ConvitePendente; ocupado: boolean; rotulo: string; aoCancelar: () => void }) {
  const { convite, ocupado } = props;
  const ref = useFocoAoSumir<HTMLLIElement>();
  return (
    <li ref={ref} className="org__linha">
      <span className="org__quem">
        <span translate="no">{convite.email}</span>
        <span className="campo__ajuda">
          {NOME_DO_PAPEL[convite.papel]} · vale até {instante(convite.expiraEm)}
        </span>
      </span>
      <button
        type="button"
        className="botao-secundario"
        aria-disabled={ocupado || undefined}
        onClick={() => {
          if (!ocupado) {
            props.aoCancelar();
          }
        }}
      >
        {props.rotulo}
        <DoItem nome={convite.email} />
      </button>
    </li>
  );
}

function Pendentes({ organizacao, versao, aoMudar }: { organizacao: string; versao: number; aoMudar: () => void }) {
  const sessao = useSessao();
  const convites = useRecurso(`convites:${organizacao}`, (sinal) =>
    chamar(sessao.api.GET('/organizacao/convites', { signal: sinal })),
  );
  const { recarregar } = convites;
  useEffect(() => {
    if (versao > 0) {
      recarregar(); // a lista de antes fica na tela até a nova chegar
    }
  }, [versao, recarregar]);
  const espera = useEspera();
  const [cancelando, setCancelando] = useState<string | null>(null);
  const [cancelados, setCancelados] = useState<readonly string[]>([]);
  const [aviso, setAviso] = useState('');
  const [falha, setFalha] = useState<string | null>(null);

  const cancelar = async (convite: ConvitePendente) => {
    if (cancelando !== null || espera.aguardando) {
      return;
    }
    setCancelando(convite.id);
    setFalha(null);
    setAviso('');
    try {
      await chamar(
        sessao.api.POST('/organizacao/convites/{convite_id}/cancelar', {
          params: { path: { convite_id: convite.id } },
        }),
      );
      setCancelados((ids) => [...ids, convite.id]);
      setAviso(`Convite para ${convite.email} cancelado.`);
      aoMudar();
    } catch (e) {
      falhouAoEnviar(e, setFalha, espera.iniciar);
    } finally {
      setCancelando(null);
    }
  };

  let corpo;
  if (convites.erro !== undefined && convites.dados === undefined) {
    corpo = (
      <FalhaNoBloco erro={convites.erro} aoTentar={convites.recarregar} tentando={convites.carregando} />
    );
  } else if (convites.dados === undefined) {
    corpo = <Carregando linhas={2} />;
  } else if (convites.dados.convites.length === 0) {
    corpo = <p className="campo__ajuda">Nenhum convite pendente.</p>;
  } else {
    corpo = (
      <ul className="org__lista">
        {convites.dados.convites.map((c) => {
          // Cancelado, o convite fica na lista de antes até a nova chegar: o botão não o oferece de novo (#202, C21-1).
          const cancelado = cancelados.includes(c.id);
          return (
            <LinhaDoConvite
              key={c.id}
              convite={c}
              ocupado={cancelado || cancelando !== null || espera.aguardando}
              rotulo={
                cancelado
                  ? 'Cancelado'
                  : rotuloDoEnvio(cancelando === c.id, espera.restanteMs, 'Cancelando…', 'Cancelar o convite')
              }
              aoCancelar={() => void cancelar(c)}
            />
          );
        })}
      </ul>
    );
  }

  return (
    <section className="conta__secao" aria-labelledby="org-pendentes">
      <h2 id="org-pendentes">Convites pendentes</h2>
      <p className="campo__ajuda">
        Cancelado, o link deixa de valer. O link não aparece de novo: para outro, crie um convite novo.
      </p>
      {/* Já na tela antes da frase: uma região viva que nasce com o texto nem sempre é lida (#202, C21-1). */}
      <p className="so-leitor" role="status">
        {aviso}
      </p>
      <AvisoDeFalha texto={falha} />
      <FalhaDaRecarga recurso={convites} />
      {corpo}
    </section>
  );
}

type Confirmacao = { tipo: 'tirar' | 'posse'; integrante: Integrante } | null;

const PERGUNTA_DA_CONFIRMACAO = {
  tirar:
    'O acesso desta pessoa à organização e as sessões dela aqui acabam na hora. Ela pode voltar com um convite novo.',
  posse:
    'A pessoa passa ao papel de dono, e você passa ao de membro: deixa de convidar, de tirar pessoas e de passar a ' +
    'posse.',
} as const;

interface PropsConfirmacaoNaLinha {
  tipo: 'tirar' | 'posse';
  email: string;
  ocupado: boolean;
  rotulo: string;
  aoConfirmar: () => void;
  aoCancelar: () => void;
}

/**
 * A confirmação de tirar alguém ou passar a posse, na linha (#183, B-2). Os botões que a abrem somem, então o foco vai
 * à pergunta, e não ao botão que confirma: um Enter sem querer não tira ninguém. Cancelar devolve o foco ao botão que
 * abriu; depois de tirar, o foco vai ao título da lista. A pergunta e o botão dizem de quem se trata, e nada em volta
 * leva a pergunta como nome: um grupo com ela a fazia ser lida duas vezes (#202, C21-7).
 */
function ConfirmacaoNaLinha({ tipo, email, ocupado, rotulo, aoConfirmar, aoCancelar }: PropsConfirmacaoNaLinha) {
  const refPergunta = useRef<HTMLParagraphElement>(null);
  const ref = useFocoAoSumir<HTMLDivElement>();
  useEffect(() => {
    refPergunta.current?.focus();
  }, []);
  return (
    <div ref={ref} className="org__confirmacao">
      <p ref={refPergunta} tabIndex={-1}>
        {tipo === 'tirar' ? 'Tirar ' : 'Passar a posse a '}
        <span translate="no">{email}</span>? {PERGUNTA_DA_CONFIRMACAO[tipo]}
      </p>
      <p className="conta__acoes">
        <button
          type="button"
          className={tipo === 'tirar' ? 'botao-perigo' : 'botao-principal'}
          aria-disabled={ocupado || undefined}
          onClick={() => {
            if (!ocupado) {
              aoConfirmar();
            }
          }}
        >
          {rotulo}
          <DoItem nome={email} />
        </button>
        <button type="button" className="botao-secundario" disabled={ocupado} onClick={aoCancelar}>
          Cancelar
        </button>
      </p>
    </div>
  );
}

function Integrantes({ organizacao, versao, aoMudar }: { organizacao: string; versao: number; aoMudar: () => void }) {
  const sessao = useSessao();
  const lista = useRecurso(`integrantes:${organizacao}`, (sinal) =>
    chamar(sessao.api.GET('/organizacao/integrantes', { signal: sinal })),
  );
  const { recarregar } = lista;
  useEffect(() => {
    if (versao > 0) {
      recarregar();
    }
  }, [versao, recarregar]);
  const [confirmando, setConfirmando] = useState<Confirmacao>(null);
  // Quem foi tirado, com a lista em que ainda aparece: quem volta por um convite novo vem noutra lista, com os botões.
  const [tirados, setTirados] = useState<readonly { id: string; lista: unknown }[]>([]);
  // A lista da tela quando o pedido volta: ela pode ter recarregado enquanto ele estava a caminho.
  const refDados = useRef(lista.dados);
  useEffect(() => {
    refDados.current = lista.dados;
  }, [lista.dados]);
  const [aviso, setAviso] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [falha, setFalha] = useState<string | null>(null);
  const espera = useEspera();
  const refLista = useRef<HTMLUListElement>(null);

  const confirmar = async () => {
    if (confirmando === null || enviando || espera.aguardando) {
      return;
    }
    setEnviando(true);
    setFalha(null);
    setAviso('');
    const { tipo, integrante } = confirmando;
    try {
      if (tipo === 'tirar') {
        await chamar(
          sessao.api.POST('/organizacao/integrantes/{integrante_id}/remover', {
            params: { path: { integrante_id: integrante.id } },
          }),
        );
        setConfirmando(null);
        const naTela = refDados.current;
        setTirados((t) => [...t, { id: integrante.id, lista: naTela }]);
        setAviso(`${integrante.email} saiu da organização.`);
        aoMudar();
      } else {
        // Quem passou vira membro: a conta é lida de novo, e a página deixa de mostrar esta lista. A lista sai com o
        // foco: ele vai ao título que fica, "A organização" (#183, B-2).
        await sessao.conta.transferirPosse(sessao.api, integrante.id);
        setTimeout(() => {
          document.getElementById('org-resumo')?.focus();
        }, 0);
      }
    } catch (e) {
      falhouAoEnviar(e, setFalha, espera.iniciar);
    } finally {
      setEnviando(false);
    }
  };

  let corpo;
  if (lista.erro !== undefined && lista.dados === undefined) {
    corpo = <FalhaNoBloco erro={lista.erro} aoTentar={lista.recarregar} tentando={lista.carregando} />;
  } else if (lista.dados === undefined) {
    corpo = <Carregando linhas={3} />;
  } else {
    corpo = (
      <ul ref={refLista} className="org__lista">
        {lista.dados.integrantes.map((i) => {
          const aqui = confirmando?.integrante.id === i.id ? confirmando : null;
          const saiu = tirados.some((t) => t.id === i.id && t.lista === lista.dados);
          return (
            <li key={i.id} className="org__linha">
              <span className="org__quem">
                <span translate="no">{i.email}</span>
                <span className="campo__ajuda">
                  {NOME_DO_PAPEL[i.papel]}
                  {i.voce ? ' · você' : ''} · desde {instante(i.desde)}
                </span>
              </span>
              {/* Até a lista nova chegar, a linha não volta a oferecer o que já foi feito (#202, C21-1). */}
              {saiu && <span className="campo__ajuda">Saiu da organização</span>}
              {!saiu && !i.voce && i.papel !== 'dono' && aqui === null && (
                <span className="conta__acoes">
                  {i.papel === 'membro' && (
                    <button
                      type="button"
                      className="botao-secundario"
                      data-abre={`posse-${i.id}`}
                      disabled={confirmando !== null}
                      onClick={() => {
                        setFalha(null);
                        setConfirmando({ tipo: 'posse', integrante: i });
                      }}
                    >
                      Passar a posse…
                      <DoItem nome={i.email} />
                    </button>
                  )}
                  <button
                    type="button"
                    className="botao-secundario"
                    data-abre={`tirar-${i.id}`}
                    disabled={confirmando !== null}
                    onClick={() => {
                      setFalha(null);
                      setConfirmando({ tipo: 'tirar', integrante: i });
                    }}
                  >
                    Tirar da organização…
                    <DoItem nome={i.email} />
                  </button>
                </span>
              )}
              {aqui !== null && (
                <ConfirmacaoNaLinha
                  tipo={aqui.tipo}
                  email={i.email}
                  ocupado={enviando || espera.aguardando}
                  rotulo={rotuloDoEnvio(
                    enviando,
                    espera.restanteMs,
                    'Gravando…',
                    aqui.tipo === 'tirar' ? 'Tirar da organização' : 'Passar a posse',
                  )}
                  aoConfirmar={() => void confirmar()}
                  aoCancelar={() => {
                    const { tipo, integrante } = aqui;
                    setConfirmando(null);
                    setFalha(null);
                    // O foco volta ao botão que abriu a confirmação, que reaparece na linha.
                    setTimeout(() => {
                      refLista.current?.querySelector<HTMLElement>(`[data-abre="${tipo}-${integrante.id}"]`)?.focus();
                    }, 0);
                  }}
                />
              )}
            </li>
          );
        })}
      </ul>
    );
  }

  return (
    <section className="conta__secao" aria-labelledby="org-integrantes">
      <h2 id="org-integrantes">Integrantes</h2>
      <p className="so-leitor" role="status">
        {aviso}
      </p>
      <AvisoDeFalha texto={falha} />
      <FalhaDaRecarga recurso={lista} />
      {corpo}
    </section>
  );
}

function Sair({ conta }: { conta: Conta }) {
  const sessao = useSessao();
  const espera = useEspera();
  const { aberto: confirmando, abrir, fechar, refAbrir } = useBotaoQueAbre();
  const [enviando, setEnviando] = useState(false);
  const [falha, setFalha] = useState<string | null>(null);
  const unica = conta.organizacoes.length <= 1;

  const sair = async () => {
    if (enviando || espera.aguardando) {
      return;
    }
    setEnviando(true);
    setFalha(null);
    try {
      await sessao.conta.sairDaOrganizacao(sessao.api);
      navegar(INICIO_DO_APP, { substituir: true });
    } catch (e) {
      falhouAoEnviar(e, setFalha, espera.iniciar);
      setEnviando(false);
    }
  };

  return (
    <section className="conta__secao conta__perigo" aria-labelledby="org-sair">
      <h2 id="org-sair">Sair da organização</h2>
      <p>
        {unica
          ? 'Esta é a sua única organização. Para deixar o ContaAI, exclua a conta em Sua conta.'
          : 'Você deixa de ver os dados desta organização, e a tela passa à sua organização mais antiga. Para voltar, só com um convite novo.'}
      </p>
      {!unica && (
        <>
          <AvisoDeFalha texto={falha} />
          {confirmando ? (
            <p className="conta__acoes">
              <button
                type="button"
                className="botao-perigo"
                disabled={enviando || espera.aguardando}
                onClick={() => void sair()}
              >
                {rotuloDoEnvio(enviando, espera.restanteMs, 'Saindo…', `Sair de ${conta.organizacao.nome}`)}
              </button>
              <button
                type="button"
                className="botao-secundario"
                disabled={enviando}
                onClick={() => {
                  fechar();
                  setFalha(null);
                }}
              >
                Cancelar
              </button>
            </p>
          ) : (
            <p>
              <button
                ref={refAbrir}
                type="button"
                className="botao-secundario"
                onClick={() => {
                  abrir();
                }}
              >
                Sair da organização…
              </button>
            </p>
          )}
        </>
      )}
    </section>
  );
}

function Conteudo() {
  const estado = useConta();
  // Sobe a cada mudança (convite criado ou cancelado, pessoa tirada): as listas são pedidas de novo.
  const [versao, setVersao] = useState(0);
  if (estado.tipo !== 'conectada') {
    return null; // a PortaDaConta só mostra este conteúdo a quem entrou
  }
  const { conta } = estado;
  const administra = PAPEIS_QUE_ADMINISTRAM.has(conta.organizacao.papel);
  const mudou = () => {
    setVersao((v) => v + 1);
  };
  return (
    <div className="cadastro__principal org">
      <Resumo conta={conta} />
      {administra ? (
        <>
          <Convidar aoConvidar={mudou} />
          <Pendentes organizacao={conta.organizacao.id} versao={versao} aoMudar={mudou} />
          <Integrantes organizacao={conta.organizacao.id} versao={versao} aoMudar={mudou} />
        </>
      ) : (
        <p className="campo__ajuda">Só o dono da organização convida, vê e tira as pessoas e passa a posse.</p>
      )}
      <Sair conta={conta} />
    </div>
  );
}

export function Organizacao() {
  return (
    <Pagina titulo={ROTA_DA_ORGANIZACAO.nome}>
      <PortaDaConta exige="conta" paraQue="ver as pessoas da organização">
        <Conteudo />
      </PortaDaConta>
    </Pagina>
  );
}
