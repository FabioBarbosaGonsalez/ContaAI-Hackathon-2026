// Shell sem barra lateral (direction.json, shell "no-sidebar"):
// - barra preta de 48px, com o texto em branco (pedido do usuário em 2026-11-26), sobre uma coluna centrada;
// - a marca na borda esquerda da coluna;
// - no app: os destinos em texto e, à direita, onde a pessoa está (modo, espaço ou conta). No celular, a barra
//   fica com a marca e um botão de menu, e os destinos vão para uma folha de tela cheia;
// - nas páginas públicas (C2, ADR 0016): só a marca, Entrar e o caminho para a demonstração, sem os destinos do
//   app. Quem entrou vê o caminho ao Painel e o menu da conta (C2b, etapa 9);
// - a página da conta (C2b), o cadastro da empresa (C3a), as configurações da empresa (C3b) e os clientes empresa
//   (C3b2) usam a barra do app, sem marcar nenhum destino;
// - as pessoas da organização e o convite (3c-a) também usam a barra do app, sem marcar destino;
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

import { useRef, useState, type ReactNode } from 'react';
import './shell.css';
import { useEmpresaDaTela } from '../dados/empresa.ts';
import { useConta, useContasLigadas } from '../sessao/ganchos.ts';
import { BarreiraDeErro } from './BarreiraDeErro.tsx';
import { AvisoDemonstracao, BotaoDemonstracao, BotaoMinhaConta } from './demonstracao.tsx';
import { Marca } from './Marca.tsx';
import { MenuDaConta } from './MenuDaConta.tsx';
import { Link, useCaminho } from './navegacao.tsx';
import { CadastroDaEmpresa } from '../telas/CadastroDaEmpresa.tsx';
import { Clientes } from '../telas/Clientes.tsx';
import { ConfiguracoesDaEmpresa } from '../telas/ConfiguracoesDaEmpresa.tsx';
import { Conta } from '../telas/Conta.tsx';
import { Convite } from '../telas/Convite.tsx';
import { NovosTermos } from '../telas/NovosTermos.tsx';
import { BotaoDoChat, PainelDoChat } from '../telas/Chat.tsx';
import { Organizacao } from '../telas/Organizacao.tsx';
import { NaoEncontrada, PAGINAS, PAGINAS_PUBLICAS, PrimeiraVez } from './paginas.tsx';
import { Rodape } from './Rodape.tsx';
import {
  ROTAS,
  ROTA_DOS_CLIENTES,
  ehPaginaDaConta,
  ehPaginaDaEmpresa,
  ehPaginaDaOrganizacao,
  ehPaginaDoCadastro,
  ehPaginaDoConvite,
  ehPaginaDosClientes,
  rotaDe,
  rotaPublicaDe,
  temChat,
} from './rotas.ts';
import { StatusSessao } from './StatusSessao.tsx';

function Destinos({ atual, aoEscolher }: { atual: string | null; aoEscolher?: () => void }) {
  return (
    <ul className="destinos">
      {ROTAS.map((rota) => (
        <li key={rota.caminho}>
          <Link
            para={rota.caminho}
            className="destinos__link"
            aria-current={rota.caminho === atual ? 'page' : undefined}
            onClick={aoEscolher}
          >
            {rota.nome}
          </Link>
        </li>
      ))}
    </ul>
  );
}

interface PropsMoldura {
  barra: ReactNode;
  /** Fora da barra preta: a folha do menu e a faixa da demonstração (elas têm o fundo claro). */
  depoisDaBarra?: ReactNode;
  chave: string;
  children: ReactNode;
}

/** O que toda página tem: pular para o conteúdo, a barra, o conteúdo e o rodapé. */
function Moldura({ barra, depoisDaBarra, chave, children }: PropsMoldura) {
  return (
    <>
      <a className="pular" href="#conteudo">
        Pular para o conteúdo
      </a>
      <header className="barra">
        <div className="coluna barra__linha">
          <Link para="/" className="marca">
            <Marca />
          </Link>
          {barra}
        </div>
      </header>
      {depoisDaBarra}

      <main id="conteudo" className="coluna conteudo" tabIndex={-1}>
        <BarreiraDeErro key={chave}>{children}</BarreiraDeErro>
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
    <Moldura
      chave={caminho}
      barra={
        <div className="barra__publica">
          {conectada ? <BotaoMinhaConta className="botao-texto" /> : <BotaoDemonstracao className="botao-texto" />}
          {conta.tipo === 'conectada' && <MenuDaConta conta={conta.conta} />}
          {mostrarEntrar && (
            <Link para="/entrar" className="botao-texto">
              Entrar
            </Link>
          )}
        </div>
      }
    >
      {children}
    </Moldura>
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

  return (
    <Moldura
      chave={chave}
      depoisDaBarra={
        <>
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
            <StatusSessao descricaoVisivel aoNavegar={fecharMenu} />
          </dialog>
          <AvisoDemonstracao />
          <PainelDoChat
            aberto={chat && chatAberto}
            aoFechar={() => {
              setChatAberto(false);
            }}
          />
        </>
      }
      barra={
        <>
          <nav className="barra__destinos" aria-label="Principal">
            <Destinos atual={atual} />
          </nav>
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
        </>
      }
    >
      {children}
    </Moldura>
  );
}

export function Shell() {
  const caminho = useCaminho();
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

  if (ehPaginaDaConta(caminho)) {
    return (
      <ShellDoApp chave={chave} atual={null}>
        <Conta />
      </ShellDoApp>
    );
  }

  if (contaComTermosAntigos !== null) {
    const rotaDoApp = rotaDe(caminho);
    return (
      <ShellDoApp chave={chave} atual={rotaDoApp?.caminho ?? null}>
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
      <ShellDoApp chave={chave} atual={null}>
        {ehPaginaDaOrganizacao(caminho) ? <Organizacao /> : <Convite />}
      </ShellDoApp>
    );
  }

  if (ehPaginaDoCadastro(caminho) || ehPaginaDaEmpresa(caminho)) {
    return (
      <ShellDoApp chave={chave} atual={null}>
        {ehPaginaDoCadastro(caminho) ? <CadastroDaEmpresa /> : <ConfiguracoesDaEmpresa />}
      </ShellDoApp>
    );
  }

  // O chat (3c-b): nas páginas com os dados da empresa, quando há empresa na tela.
  const comChat = temChat(caminho) && (empresa.tipo === 'demonstracao' || empresa.tipo === 'conta');

  // Os clientes empresa: dados da empresa da tela, como as páginas da barra, mas fora dela (C3b2).
  if (ehPaginaDosClientes(caminho)) {
    return (
      <ShellDoApp chave={chave} atual={null} chat={comChat}>
        {empresa.tipo === 'sem-empresa' ? <PrimeiraVez titulo={ROTA_DOS_CLIENTES.nome} dono={empresa.papel === 'dono'} /> : <Clientes />}
      </ShellDoApp>
    );
  }

  const rota = rotaDe(caminho);
  // Na conta sem empresa, as páginas do app dão lugar à primeira vez, que leva ao cadastro (C3a).
  let pagina: ReactNode;
  if (rota === null) {
    pagina = <NaoEncontrada />;
  } else if (empresa.tipo === 'sem-empresa' && rota.caminho !== '/contador') {
    pagina = <PrimeiraVez titulo={rota.nome} dono={empresa.papel === 'dono'} />;
  } else {
    const PaginaAtual = PAGINAS[rota.caminho];
    pagina = <PaginaAtual />;
  }
  return (
    <ShellDoApp chave={chave} atual={rota?.caminho ?? null} chat={comChat}>
      {pagina}
    </ShellDoApp>
  );
}
