// Barreira de erro por página: se uma tela quebra ao desenhar (um dado num formato que a tela
// não esperava, por exemplo), só ela mostra o aviso. A barra, o menu e o rodapé continuam funcionando, e
// trocar de página tenta de novo (o Shell troca a `key` a cada caminho).
//
// Se o que falhou foi baixar o arquivo da tela (as telas internas chegam sob demanda, #171), o aviso diz isso e
// oferece recarregar: o React guarda a falha, e só uma página nova baixa o arquivo de novo.
//
// O texto do erro não é exibido: pode trazer detalhes internos, e a pessoa não tem o que fazer com ele.

import { Component, useEffect, useRef, type ErrorInfo, type ReactNode } from 'react';
import { houveNavegacao } from './navegacao.tsx';
import { tituloDoDocumento } from './Pagina.tsx';
import { FalhaAoCarregarTela } from './telasSobDemanda.ts';

/**
 * O aviso no lugar da tela (revisão da L2): a aba passa a dizer o que aconteceu, e quem chegou navegando (teclado,
 * leitor de tela) recebe o foco no título do aviso, como numa página nova (Pagina.tsx). Quem abriu a página direto
 * fica com o foco onde o navegador o pôs; o role="alert" anuncia o aviso nos dois casos.
 */
function AvisoDeErro({ titulo, children }: { titulo: string; children: ReactNode }) {
  const refTitulo = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    document.title = tituloDoDocumento(titulo);
    if (houveNavegacao()) {
      refTitulo.current?.focus({ preventScroll: true });
    }
  }, [titulo]);
  return (
    <div className="pagina__cabecalho" role="alert">
      <h1 ref={refTitulo} tabIndex={-1}>
        {titulo}
      </h1>
      {children}
    </div>
  );
}

/** O mesmo botão nos dois avisos: só uma página nova baixa o arquivo de novo e desenha do zero. */
function BotaoRecarregar() {
  return (
    <p>
      <button
        type="button"
        className="botao-secundario"
        onClick={() => {
          window.location.reload();
        }}
      >
        Recarregar a página
      </button>
    </p>
  );
}

interface Props {
  children: ReactNode;
}

interface Estado {
  quebrou: boolean;
  /** O arquivo da tela não chegou: a tela nem chegou a desenhar. */
  naoCarregou: boolean;
}

export class BarreiraDeErro extends Component<Props, Estado> {
  override state: Estado = { quebrou: false, naoCarregou: false };

  static getDerivedStateFromError(erro: unknown): Estado {
    return { quebrou: true, naoCarregou: erro instanceof FalhaAoCarregarTela };
  }

  override componentDidCatch(erro: Error, info: ErrorInfo): void {
    // Só no console do navegador de quem usa; nada sai da página.
    console.error('A tela quebrou ao desenhar', erro, info.componentStack);
  }

  override render(): ReactNode {
    if (this.state.naoCarregou) {
      return (
        <AvisoDeErro titulo="Não foi possível carregar esta tela">
          <p className="pagina__subtitulo">
            A conexão pode ter caído, ou o ContaAI foi atualizado enquanto a página estava aberta. Recarregar a
            página tenta de novo.
          </p>
          <BotaoRecarregar />
        </AvisoDeErro>
      );
    }
    if (this.state.quebrou) {
      return (
        <AvisoDeErro titulo="Não foi possível mostrar esta tela">
          <p className="pagina__subtitulo">
            Algo deu errado ao mostrar esta tela. As outras telas continuam no menu; recarregar a página tenta de novo.
          </p>
          <BotaoRecarregar />
        </AvisoDeErro>
      );
    }
    return this.props.children;
  }
}
