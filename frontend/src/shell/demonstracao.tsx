// A demonstração e a conta (C2, ADR 0016):
// - quem não tem conta vê a demonstração sem cadastro (plano v2.1, decisão 1);
// - quem tem conta também pode vê-la, como todo mundo, e volta à conta pela faixa (C2, decisão 2);
// - a faixa diz, em toda página do app fora da conta, que os dados são fictícios (P10), e leva a Criar conta (C2b)
//   quando as contas existem e ninguém entrou.

import type { MouseEvent } from 'react';
import { useSessao } from '../sessao/contexto.tsx';
import type { EstadoConta } from '../sessao/conta.ts';
import { useConta, useContasLigadas, useModo, useOrientacao } from '../sessao/ganchos.ts';
import { Link, cliqueSimples } from './navegacao.tsx';
import { INICIO_DO_APP } from './rotas.ts';

export const TEXTO_DEMONSTRACAO = 'Demonstração: a empresa, as notas e o cliente são fictícios.';

/** O espaço e a conta, lado a lado na faixa (UX-P9). */
export const TEXTO_ESPACO_OU_CONTA =
  'Para gravar sem cadastro, crie um espaço de teste. Para usar com a sua empresa:';

/**
 * Enquanto o espaço é criado, na barra e no aviso de gravar: um texto só (#183, D-2). O nome do espaço segue uma
 * regra: "espaço de teste" no primeiro uso de cada tela, "seu espaço" depois.
 */
export const TEXTO_CRIANDO_ESPACO = 'Criando o seu espaço de teste…';

/** Na barra, com a faixa fechada: os dados continuam fictícios, e a tela diz isso (P10). */
export const TEXTO_DADOS_FICTICIOS = 'dados fictícios';

interface PropsBotao {
  className?: string;
  /** Ex.: fechar a folha do menu. */
  aoEscolher?: () => void;
}

/** Abre o app na demonstração. Quem tem conta continua conectado; os pedidos de dados saem sem o cookie. */
export function BotaoDemonstracao({ className, aoEscolher }: PropsBotao) {
  const { conta } = useSessao();
  const aoClicar = (evento: MouseEvent<HTMLAnchorElement>) => {
    // Também no Ctrl+clique: a aba nova abre sem a escolha (ela não é guardada), e esta aba fica como está.
    if (cliqueSimples(evento)) {
      conta.verDemonstracao();
    }
    aoEscolher?.();
  };
  return (
    <Link para={INICIO_DO_APP} className={className} onClick={aoClicar}>
      Explorar a demonstração
    </Link>
  );
}

/**
 * Volta aos dados da conta, no Painel. O texto não é "Minha conta": a página da conta (/conta) se chama "Sua
 * conta", e um link com quase o mesmo nome levaria a outro lugar.
 */
export function BotaoMinhaConta({ className, aoEscolher, texto = 'Ir ao Painel' }: PropsBotao & { texto?: string }) {
  const { conta } = useSessao();
  const aoClicar = (evento: MouseEvent<HTMLAnchorElement>) => {
    if (cliqueSimples(evento)) {
      conta.voltarParaConta();
    }
    aoEscolher?.();
  };
  return (
    <Link para={INICIO_DO_APP} className={className} onClick={aoClicar}>
      {texto}
    </Link>
  );
}

/**
 * Quem pode fechar a faixa (UX-P9): quem está sem conta, que já leu o aviso. A faixa que avisa a sessão encerrada ou
 * a falha ao conferir a conta não fecha (traz a ação que resolve), e na demonstração de quem tem conta ela leva de
 * volta à conta.
 */
export function faixaFechavel(conta: EstadoConta): boolean {
  return conta.tipo === 'anonima' || conta.tipo === 'desligada';
}

/** A faixa sob a barra, nas páginas do app fora da conta. */
export function AvisoDemonstracao() {
  const sessao = useSessao();
  const modo = useModo();
  const conta = useConta();
  const contasLigadas = useContasLigadas();
  const { faixaFechada } = useOrientacao();
  // Fora da demonstração não há faixa: na conta, e quando não deu para conferir a conta e a pessoa não escolheu a
  // demonstração (a página e a barra já dizem isso).
  if (modo.tipo !== 'pronto' || ((conta.tipo === 'conectada' || conta.tipo === 'erro') && !conta.naDemo)) {
    return null;
  }
  // Fechada, a barra continua dizendo que os dados são fictícios (StatusSessao, P10).
  const fechavel = faixaFechavel(conta);
  if (fechavel && faixaFechada) {
    return null;
  }

  let complemento = null;
  let texto = TEXTO_DEMONSTRACAO;
  if (conta.tipo === 'encerrada') {
    texto = 'Sua sessão terminou, e você voltou à demonstração. A empresa, as notas e o cliente são fictícios.';
    complemento = (
      <span className="aviso-demo__acoes">
        <Link para="/entrar" className="botao-texto">
          Entrar de novo
        </Link>
        <button
          type="button"
          className="botao-texto"
          onClick={() => {
            sessao.conta.dispensarAviso();
          }}
        >
          Entendi
        </button>
      </span>
    );
  } else if (conta.tipo === 'erro') {
    texto = `${TEXTO_DEMONSTRACAO} Não foi possível conferir a sua conta.`;
    complemento = (
      <button type="button" className="botao-texto" onClick={() => void sessao.conta.carregar(sessao.api, sessao.modo)}>
        Tentar de novo
      </button>
    );
  } else if (conta.tipo === 'conectada') {
    complemento = <BotaoMinhaConta className="botao-texto" texto="Voltar à minha conta" />;
  } else if (contasLigadas && conta.tipo === 'anonima') {
    // UX-P9: "Criar meu espaço" (na barra) e "Criar conta" (aqui) pareciam o mesmo chamado. A frase diz para que
    // serve cada um: o espaço testa a gravação nos dados fictícios, sem cadastro; a conta é para a empresa de verdade.
    complemento = (
      <span className="aviso-demo__acoes">
        <span className="aviso-demo__escolha">{TEXTO_ESPACO_OU_CONTA}</span>
        <Link para="/criar-conta" className="botao-texto">
          Criar conta
        </Link>
      </span>
    );
  }

  return (
    <div className="aviso-demo">
      {/* role="status": a troca para "sua sessão terminou" é lida sem tirar o foco de onde a pessoa está. */}
      <div className="coluna aviso-demo__linha" role="status">
        <p>{texto}</p>
        {complemento}
        {fechavel && (
          <button
            type="button"
            className="botao-texto aviso-demo__fechar"
            onClick={() => {
              sessao.orientacao.fecharFaixa();
            }}
          >
            Fechar aviso
          </button>
        )}
      </div>
    </div>
  );
}
