// Onde a pessoa está: o modo da API e, no modo real, a conta, a demonstração compartilhada ou o próprio espaço.

import { useEffect, useId, useState } from 'react';
import { ErroApi, fraseDoErro } from '../api/problema.ts';
import { carregarSessao, criarEspaco } from '../sessao/acoes.ts';
import { useSessao } from '../sessao/contexto.tsx';
import { useConta, useEspaco, useModo, useOrientacao } from '../sessao/ganchos.ts';
import { BotaoDemonstracao, faixaFechavel, TEXTO_CRIANDO_ESPACO, TEXTO_DADOS_FICTICIOS } from './demonstracao.tsx';
import { MenuDaConta } from './MenuDaConta.tsx';
import { formatarPrazo } from './prazo.ts';

/**
 * O que é o espaço, para quem avalia (ADR 0010). O aviso que POST /espacos devolve é escrito para quem
 * integra a API (fala do header e do token) e não é mostrado na tela.
 */
export const DESCRICAO_ESPACO =
  'Uma cópia só sua dos dados fictícios, que não muda a demonstração dos outros.';

/** A hora atual, atualizada a cada 30 s (o prazo é mostrado em minutos). */
function useAgora(): number {
  const [agora, setAgora] = useState(() => Date.now());
  useEffect(() => {
    const relogio = setInterval(() => {
      setAgora(Date.now());
    }, 30_000);
    return () => {
      clearInterval(relogio);
    };
  }, []);
  return agora;
}

/**
 * A frase comum do erro (#183, D-3), com o prazo escrito: aqui o Retry-After também vem no 503 dos espaços esgotados,
 * e não só no 429, e a barra não tem botão de envio para segurar com uma contagem.
 */
function mensagemDeErroAoCriar(erro: unknown): string {
  const frase = fraseDoErro(erro, 'Não foi possível criar o seu espaço.');
  if (erro instanceof ErroApi && erro.retryAfterS !== null && erro.retryAfterS > 0) {
    return `${frase} Tente de novo em ${formatarPrazo(erro.retryAfterS * 1000)}.`;
  }
  return frase;
}

/** Cria o espaço próprio (POST /espacos). Usado na barra e no aviso de quem tenta gravar na demonstração. */
export function useCriarEspaco() {
  const sessao = useSessao();
  const [criando, setCriando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  /** Devolve null quando criou, ou a mensagem do erro (que também fica em `erro`). */
  const criar = async (): Promise<string | null> => {
    setCriando(true);
    setErro(null);
    try {
      await criarEspaco(sessao.api, sessao.espaco);
      return null;
    } catch (e) {
      const mensagem = mensagemDeErroAoCriar(e);
      setErro(mensagem);
      return mensagem;
    } finally {
      setCriando(false);
    }
  };
  return { criar, criando, erro };
}

interface PropsStatus {
  /** Na folha do menu, a descrição do espaço aparece (na barra, fica só para leitor de tela), e o menu da conta
   *  aparece aberto. */
  descricaoVisivel?: boolean;
  /** Na folha do menu: fecha a folha quando um link leva a outra página. */
  aoNavegar?: () => void;
}

export function StatusSessao({ descricaoVisivel = false, aoNavegar }: PropsStatus) {
  const sessao = useSessao();
  const modo = useModo();
  const espaco = useEspaco();
  const conta = useConta();
  const agora = useAgora();
  const idDescricao = useId();
  const { criar, criando, erro } = useCriarEspaco();
  const { faixaFechada } = useOrientacao();
  const contaNaoConferida = conta.tipo === 'erro' && !conta.naDemo;
  const naDemonstracao = !contaNaoConferida && !(conta.tipo === 'conectada' && !conta.naDemo);
  // Com a faixa da demonstração fechada (UX-P9), a barra diz que os dados são fictícios (P10).
  const ficticios = faixaFechada && faixaFechavel(conta) ? ` · ${TEXTO_DADOS_FICTICIOS}` : '';

  // B6 (teste da demo): "Sair do espaço" aparece onde estava "Criar meu espaço", e um clique duplo criava e saía. Sair
  // pede confirmação, com "Continuar no espaço" no lugar do botão, para o segundo clique não apagar nada.
  const [confirmandoSaida, setConfirmandoSaida] = useState(false);
  const sair = () => {
    setConfirmandoSaida(false);
    sessao.espaco.esquecer();
  };

  let conteudo;
  if (modo.tipo === 'carregando') {
    conteudo = <span className="status__texto">Conectando ao ContaAI…</span>;
  } else if (modo.tipo === 'erro') {
    conteudo = (
      <>
        <span className="status__texto">Sem conexão com o ContaAI.</span>
        <button type="button" className="botao-texto" onClick={() => void carregarSessao(sessao)}>
          Tentar de novo
        </button>
      </>
    );
  } else if (modo.saude.modo === 'mock') {
    conteudo = <span className="status__texto">Dados de demonstração, só leitura</span>;
  } else if (conta.tipo === 'carregando') {
    conteudo = <span className="status__texto">Conferindo a sua conta…</span>;
  } else if (conta.tipo === 'conectada' && !conta.naDemo) {
    // A organização e o e-mail ficam no menu da conta, ao lado (MenuDaConta.tsx).
    conteudo = <BotaoDemonstracao className="botao-texto" {...(aoNavegar ? { aoEscolher: aoNavegar } : {})} />;
  } else if (contaNaoConferida) {
    // Sem isso, a barra dizia "Demonstração compartilhada" a quem pode ter conta (revisão da L4, R3-15). O "Tentar de
    // novo" fica na página.
    conteudo = <span className="status__texto">Conta não conferida</span>;
  } else if (espaco.tipo === 'ativo') {
    conteudo = (
      <>
        <span className="status__texto">
          Seu espaço · vence em {formatarPrazo(espaco.espaco.expiraEm - agora)}
          {ficticios}
        </span>
        {confirmandoSaida ? (
          <span className="status__confirmar">
            <span className="status__texto">Ao sair, você perde o que fez no seu espaço.</span>
            <button
              type="button"
              className="botao-secundario"
              onClick={() => {
                setConfirmandoSaida(false);
              }}
            >
              Continuar no espaço
            </button>
            <button type="button" className="botao-texto" onClick={sair}>
              Sair mesmo assim
            </button>
          </span>
        ) : (
          <button
            type="button"
            className="botao-texto"
            onClick={() => {
              setConfirmandoSaida(true);
            }}
          >
            Sair do espaço
          </button>
        )}
      </>
    );
  } else {
    conteudo = (
      <>
        <span className="status__texto">
          {espaco.tipo === 'expirado' ? 'Seu espaço venceu.' : 'Demonstração compartilhada'}
          {ficticios}
        </span>
        {/* aria-disabled, e não disabled, enquanto cria: o botão não perde o foco de quem clicou (#183, K-6). */}
        <button
          type="button"
          className="botao-secundario"
          aria-disabled={criando || undefined}
          aria-describedby={idDescricao}
          onClick={() => {
            if (!criando) {
              void criar();
            }
          }}
        >
          {criando
            ? TEXTO_CRIANDO_ESPACO
            : espaco.tipo === 'expirado'
              ? 'Criar outro espaço de teste'
              : 'Criar meu espaço de teste'}
        </button>
      </>
    );
  }

  return (
    <div className="status">
      <div className="status__topo">
        {/* role="status": quem usa leitor de tela ouve a troca de estado sem perder o foco. */}
        <div className="status__linha" role="status">
          {conteudo}
        </div>
        {/* Fora do role="status": o menu é um controle, e não um anúncio. Aparece também na demonstração, para
            sair sem voltar à conta. */}
        {conta.tipo === 'conectada' && (
          <MenuDaConta
            conta={conta.conta}
            naFolha={descricaoVisivel}
            {...(aoNavegar ? { aoNavegar } : {})}
          />
        )}
      </div>
      {modo.tipo === 'pronto' && modo.saude.modo === 'real' && naDemonstracao && (
        <p id={idDescricao} className={descricaoVisivel ? 'status__descricao' : 'so-leitor'}>
          {DESCRICAO_ESPACO}
        </p>
      )}
      {/* Fora do role="status" da linha: a falha de criar o espaço é anunciada como alerta (#183, D-1). */}
      {erro !== null && (
        <p className="status__nota" role="alert">
          {erro}
        </p>
      )}
    </div>
  );
}
