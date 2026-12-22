// Shell com barra lateral em blocos (ADR 0021, etapa 2; direction.json, shell "sidebar-blocks"):
// - no app: a barra lateral de vidro, à esquerda, com a marca e os destinos (rotas.ts, destinosDaLateral; etapa 8: a
//   grade de quatro com ícone, a lista abaixo e o "Dúvida? Pergunte ao ContaAI" no pé, que abre o chat), e
//   o cabeçalho no topo da coluna de conteúdo, com onde a pessoa está (modo, espaço ou conta), o chat e o menu da
//   conta. O cabeçalho é o banner da página. Abaixo de 900px a lateral some: o cabeçalho fica com a marca, o chat e um
//   botão de menu, e os destinos vão para uma folha de tela cheia;
// - nas páginas públicas (C2, ADR 0016): uma barra de vidro com a marca, Entrar e o caminho para a demonstração, sem
//   os destinos do app. Quem entrou vê o caminho ao Painel e o menu da conta (C2b, etapa 9);
// - a página da conta (C2b), as configurações da empresa (C3b), os clientes empresa (C3b2) e as pessoas da
//   organização (3c-a) têm o seu destino marcado na lateral; o cadastro da empresa (C3a) e o convite, nenhum;
// - com os termos de uso numa versão antiga (`termosAtuais: false`, 3c-B), as páginas com os dados da conta dão lugar
//   ao novo aceite (NovosTermos.tsx): as da barra, a empresa, os clientes, as pessoas da organização e o convite. Sua
//   conta, as páginas públicas e a demonstração ficam livres. O código de um convite continua guardado na aba;
// - o conteúdo da página é montado de novo quando a organização da sessão muda (o seletor, 3c-a): nada do que a
//   página guardava da anterior (um formulário, uma frase de "salvo") passa para a nova. Sair não conta como troca;
// - o Contador não depende da empresa da organização da sessão (as empresas dos clientes ficam em outras): ele não
//   dá lugar à primeira vez.
// - o chat (3c-b, decisão B): nas páginas com os dados da empresa (temChat), a barra tem o botão que abre o painel
//   lateral (telas/Chat.tsx). Ele fica fora da chave do conteúdo: navegar não o fecha nem apaga o rascunho, e numa
//   página sem chat ele fecha.

import { Suspense, useEffect, useRef, useState, type ReactNode } from 'react';
import './shell.css';
import { useEmpresaDaTela } from '../dados/empresa.ts';
import { useSessao } from '../sessao/contexto.tsx';
import { useConta, useContasLigadas } from '../sessao/ganchos.ts';
import { BarreiraDeErro } from './BarreiraDeErro.tsx';
import { AvisoDemonstracao, BotaoDemonstracao, BotaoMinhaConta } from './demonstracao.tsx';
import { Icone } from './Icones.tsx';
import { Marca } from './Marca.tsx';
import { MenuDaConta } from './MenuDaConta.tsx';
import { Link, useCaminho } from './navegacao.tsx';
// Os estilos das telas, no ponto em que as telas internas os traziam antes de chegarem sob demanda (#171): a ordem
// dos arquivos no CSS do build é a ordem dos imports, e a cascata depende dela.
import '../telas/conta.css';
import '../telas/empresa.css';
import '../telas/publicas.css';
import '../telas/telas.css';
import { BotaoDoChat, PainelDoChat, type PerguntaDeFora } from '../telas/Chat.tsx';
import { Carregando } from '../telas/comum.tsx';
import { ContextoAbrirChat } from './abrirChat.ts';
import { ContaNaoConferida, NaoEncontrada, PAGINAS, PAGINAS_PUBLICAS, PrimeiraVez } from './paginas.tsx';
import { Rodape } from './Rodape.tsx';
import {
  ROTA_DOS_CLIENTES,
  destinoAtual,
  destinosDaLateral,
  ehPaginaDaConta,
  ehPaginaDaEmpresa,
  ehPaginaDaOrganizacao,
  ehPaginaDoCadastro,
  ehPaginaDoConvite,
  ehPaginaDoDescadastro,
  ehPaginaDosClientes,
  rotaDe,
  rotaPublicaDe,
  temChat,
  type DestinoDaLateral,
} from './rotas.ts';
import { StatusSessao } from './StatusSessao.tsx';
import {
  CadastroDaEmpresa,
  Clientes,
  ConfiguracoesDaEmpresa,
  Conta,
  Convite,
  Descadastro,
  NovosTermos,
  Organizacao,
} from './telasSobDemanda.ts';

interface PropsDestinos {
  atual: string | null;
  aoEscolher?: () => void;
}

/** Os destinos do app: a grade de quatro com ícone e a lista abaixo (etapa 8). Na lateral e na folha do celular. */
function Destinos({ atual, aoEscolher }: PropsDestinos) {
  const empresa = useEmpresaDaTela();
  const conta = useConta();
  // Melhoria 15 do teste da demo: na conta, o Contador só aparece para quem é contador em alguma organização (o
  // endereço continua abrindo). Na demonstração, fica, com a carteira de exemplo.
  const naConta = conta.tipo === 'conectada' && !conta.naDemo;
  const comContador = !naConta || conta.conta.organizacoes.some((o) => o.papel === 'contador');
  const { principais, outros } = destinosDaLateral({ empresaDaConta: empresa.tipo === 'conta', comContador });
  const link = (destino: DestinoDaLateral, classe: string) => (
    <li key={destino.caminho}>
      <Link
        para={destino.caminho}
        className={classe}
        aria-current={destino.caminho === atual ? 'page' : undefined}
        onClick={aoEscolher}
      >
        <Icone nome={destino.icone} className="destinos__icone" />
        <span>{destino.nome}</span>
      </Link>
    </li>
  );
  return (
    <div className="destinos">
      <ul className="destinos__grade">{principais.map((d) => link(d, 'destinos__bloco'))}</ul>
      {outros.length > 0 && <ul className="destinos__lista">{outros.map((d) => link(d, 'destinos__link'))}</ul>}
    </div>
  );
}

/** O pé da lateral: "Dúvida? Pergunte ao ContaAI", que abre o chat (só nas páginas com chat). */
function BotaoDuvida({ aoAbrir }: { aoAbrir: () => void }) {
  return (
    <button type="button" className="duvida" aria-haspopup="dialog" onClick={aoAbrir}>
      <Icone nome="duvida" className="duvida__icone" />
      <span className="duvida__texto">
        <span className="duvida__titulo">Dúvida?</span>{' '}
        <span className="duvida__sub">Pergunte ao ContaAI</span>
      </span>
      <Icone nome="seta" className="duvida__seta" />
    </button>
  );
}

/**
 * O conteúdo e o rodapé, com a barreira de erro por página. As telas internas chegam sob demanda (#171): enquanto o
 * arquivo da tela não chega, o lugar dela mostra o Carregando.
 */
function Conteudo({ chave, children }: { chave: string; children: ReactNode }) {
  return (
    <>
      <main id="conteudo" className="coluna conteudo" tabIndex={-1}>
        <BarreiraDeErro key={chave}>
          <Suspense fallback={<Carregando linhas={4} />}>{children}</Suspense>
        </BarreiraDeErro>
      </main>
      <Rodape />
    </>
  );
}

function ShellPublico({ caminho, children }: { caminho: string; children: ReactNode }) {
  const conta = useConta();
  const contasLigadas = useContasLigadas();
  const conectada = conta.tipo === 'conectada';
  // Entrar só aparece quando as contas existem (modo real), já se sabe que ninguém entrou, e fora da própria página.
  const mostrarEntrar =
    contasLigadas && !conectada && conta.tipo !== 'carregando' && conta.tipo !== 'desligada' && caminho !== '/entrar';
  return (
    <div className="publico">
      <a className="pular" href="#conteudo">
        Pular para o conteúdo
      </a>
      <header className="barra barra--publica">
        <div className="coluna barra__linha vidro">
          <Link para="/" className="marca">
            <Marca />
          </Link>
          <div className="barra__publica">
            {conectada ? <BotaoMinhaConta className="botao-texto" /> : <BotaoDemonstracao className="botao-texto" />}
            {conta.tipo === 'conectada' && <MenuDaConta conta={conta.conta} />}
            {mostrarEntrar && (
              <Link para="/entrar" className="botao-texto">
                Entrar
              </Link>
            )}
          </div>
        </div>
      </header>
      <Conteudo chave={caminho}>{children}</Conteudo>
    </div>
  );
}

interface PropsShellDoApp {
  chave: string;
  atual: string | null;
  /** A página mostra os dados da empresa: a barra tem o botão do chat (3c-b). */
  chat?: boolean;
  children: ReactNode;
}

function ShellDoApp({ chave, atual, chat = false, children }: PropsShellDoApp) {
  const refMenu = useRef<HTMLDialogElement>(null);
  const abrirMenu = () => refMenu.current?.showModal();
  const fecharMenu = () => refMenu.current?.close();
  // O painel fica montado entre as páginas (a conversa e o rascunho continuam); numa página sem chat, ele fecha.
  const [chatAberto, setChatAberto] = useState(false);
  const [pergunta, setPergunta] = useState<PerguntaDeFora | null>(null);
  // Abre o chat; com uma pergunta (a caixa do Painel, #128), ela vai para o rascunho.
  const abrirChat = (texto?: string) => {
    if (texto !== undefined) {
      setPergunta((anterior) => ({ texto, vez: (anterior?.vez ?? 0) + 1 }));
    }
    setChatAberto(true);
  };

  return (
    <div className="app">
      <a className="pular" href="#conteudo">
        Pular para o conteúdo
      </a>
      <aside className="app__lateral vidro">
        <Link para="/" className="marca app__marca">
          <Marca />
        </Link>
        <nav aria-label="Principal">
          <Destinos atual={atual} />
        </nav>
        {chat && (
          <div className="app__pe">
            <BotaoDuvida
              aoAbrir={() => {
                setChatAberto(true);
              }}
            />
          </div>
        )}
      </aside>

      <div className="app__corpo">
        <header className="barra barra--app">
          <div className="coluna barra__linha">
            <Link para="/" className="marca barra__marca">
              <Marca />
            </Link>
            <div className="barra__status">
              <StatusSessao />
            </div>
            {chat && (
              <BotaoDoChat
                aoAbrir={() => {
                  setChatAberto(true);
                }}
              />
            )}
            <button type="button" className="barra__menu botao-secundario" aria-haspopup="dialog" onClick={abrirMenu}>
              Menu
            </button>
          </div>
        </header>
        <dialog ref={refMenu} className="folha" aria-label="Menu">
          <div className="folha__topo">
            <span className="marca">
              <Marca />
            </span>
            <button type="button" className="botao-secundario" onClick={fecharMenu}>
              Fechar
            </button>
          </div>
          <nav aria-label="Principal no celular">
            <Destinos atual={atual} aoEscolher={fecharMenu} />
          </nav>
          {chat && (
            <BotaoDuvida
              aoAbrir={() => {
                fecharMenu();
                setChatAberto(true);
              }}
            />
          )}
          <StatusSessao descricaoVisivel aoNavegar={fecharMenu} />
        </dialog>
        <AvisoDemonstracao />
        <PainelDoChat
          aberto={chat && chatAberto}
          aoFechar={() => {
            setChatAberto(false);
          }}
          pergunta={pergunta}
        />
        <ContextoAbrirChat value={chat ? abrirChat : null}>
          <Conteudo chave={chave}>{children}</Conteudo>
        </ContextoAbrirChat>
      </div>
    </div>
  );
}

export function Shell() {
  const caminho = useCaminho();
  const sessao = useSessao();
  // A página aberta conta como vista nos primeiros passos do Painel (UX-P9), só na memória desta aba.
  useEffect(() => {
    sessao.orientacao.marcarVisto(caminho);
  }, [sessao, caminho]);
  const empresa = useEmpresaDaTela();
  const conta = useConta();
  // Só na conta: quem está vendo a demonstração vê dados fictícios, que os pedidos buscam sem o cookie.
  const contaComTermosAntigos = conta.tipo === 'conectada' && !conta.naDemo && !conta.conta.termosAtuais ? conta.conta : null;
  // A chave do conteúdo leva a última organização da conta vista nesta aba: trocar de organização monta a página de
  // novo. Sair, a sessão que acaba e a demonstração não a mudam (a página de Sua conta continua a dizer que a conta foi
  // excluída, por exemplo). O estado anterior é guardado como o React recomenda ("Storing information from previous
  // renders", em react.dev, useState).
  const orgDaConta = conta.tipo === 'conectada' && !conta.naDemo ? conta.conta.organizacao.id : null;
  const [ultimaOrg, setUltimaOrg] = useState<string | null>(orgDaConta);
  if (orgDaConta !== null && orgDaConta !== ultimaOrg) {
    setUltimaOrg(orgDaConta);
  }
  const chave = `${caminho}|${orgDaConta ?? ultimaOrg ?? ''}`;

  const publica = rotaPublicaDe(caminho);
  if (publica !== null) {
    const PaginaPublica = PAGINAS_PUBLICAS[publica.caminho];
    return (
      <ShellPublico caminho={caminho}>
        <PaginaPublica />
      </ShellPublico>
    );
  }

  // O link dos e-mails (L6): antes dos termos antigos, porque parar de receber não pode depender de outro aceite.
  if (ehPaginaDoDescadastro(caminho)) {
    return (
      <ShellPublico caminho={caminho}>
        <Descadastro />
      </ShellPublico>
    );
  }

  if (ehPaginaDaConta(caminho)) {
    return (
      <ShellDoApp chave={chave} atual={destinoAtual(caminho)}>
        <Conta />
      </ShellDoApp>
    );
  }

  if (contaComTermosAntigos !== null) {
    const rotaDoApp = rotaDe(caminho);
    return (
      <ShellDoApp chave={chave} atual={destinoAtual(caminho)}>
        {rotaDoApp === null &&
        !ehPaginaDoCadastro(caminho) &&
        !ehPaginaDaEmpresa(caminho) &&
        !ehPaginaDosClientes(caminho) &&
        !ehPaginaDaOrganizacao(caminho) &&
        !ehPaginaDoConvite(caminho) ? (
          <NaoEncontrada />
        ) : (
          <NovosTermos conta={contaComTermosAntigos} />
        )}
      </ShellDoApp>
    );
  }

  if (ehPaginaDaOrganizacao(caminho) || ehPaginaDoConvite(caminho)) {
    return (
      <ShellDoApp chave={chave} atual={destinoAtual(caminho)}>
        {ehPaginaDaOrganizacao(caminho) ? <Organizacao /> : <Convite />}
      </ShellDoApp>
    );
  }

  if (ehPaginaDoCadastro(caminho) || ehPaginaDaEmpresa(caminho)) {
    return (
      <ShellDoApp chave={chave} atual={destinoAtual(caminho)}>
        {ehPaginaDoCadastro(caminho) ? <CadastroDaEmpresa /> : <ConfiguracoesDaEmpresa />}
      </ShellDoApp>
    );
  }

  // O chat (3c-b): nas páginas com os dados da empresa, quando há empresa na tela.
  const comChat = temChat(caminho) && (empresa.tipo === 'demonstracao' || empresa.tipo === 'conta');

  // Os clientes empresa: dados da empresa da tela, como as páginas da barra, mas fora dela (C3b2).
  if (ehPaginaDosClientes(caminho)) {
    return (
      <ShellDoApp chave={chave} atual={destinoAtual(caminho)} chat={comChat}>
        {empresa.tipo === 'sem-empresa' ? (
          <PrimeiraVez titulo={ROTA_DOS_CLIENTES.nome} dono={empresa.papel === 'dono'} />
        ) : empresa.tipo === 'conta-nao-conferida' ? (
          <ContaNaoConferida titulo={ROTA_DOS_CLIENTES.nome} />
        ) : (
          <Clientes />
        )}
      </ShellDoApp>
    );
  }

  const rota = rotaDe(caminho);
  // Sem saber se há conta (revisão da L4, R3-15), nenhuma página mostra dados. Na conta sem empresa, as páginas do app
  // dão lugar à primeira vez, que leva ao cadastro (C3a).
  let pagina: ReactNode;
  if (rota === null) {
    pagina = <NaoEncontrada />;
  } else if (empresa.tipo === 'conta-nao-conferida') {
    pagina = <ContaNaoConferida titulo={rota.nome} />;
  } else if (empresa.tipo === 'sem-empresa' && rota.caminho !== '/contador') {
    pagina = <PrimeiraVez titulo={rota.nome} dono={empresa.papel === 'dono'} />;
  } else {
    const PaginaAtual = PAGINAS[rota.caminho];
    pagina = <PaginaAtual />;
  }
  return (
    <ShellDoApp chave={chave} atual={destinoAtual(caminho)} chat={comChat}>
      {pagina}
    </ShellDoApp>
  );
}
