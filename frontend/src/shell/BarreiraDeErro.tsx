// Barreira de erro por página: se uma tela quebra ao desenhar (uma resposta da API num formato que a tela
// não esperava, por exemplo), só ela mostra o aviso. A barra, o menu e o rodapé continuam funcionando, e
// trocar de página tenta de novo (o Shell troca a `key` a cada caminho).
//
// Se o que falhou foi baixar o arquivo da tela (as telas internas chegam sob demanda, #171), o aviso diz isso e
// oferece recarregar: o React guarda a falha, e só uma página nova baixa o arquivo de novo.
//
// O texto do erro não é exibido: pode trazer detalhes internos, e a pessoa não tem o que fazer com ele.

import { Component, type ErrorInfo, type ReactNode } from 'react';
import { FalhaAoCarregarTela } from './telasSobDemanda.ts';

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
        <div className="pagina__cabecalho" role="alert">
          <h1>Não foi possível carregar esta tela</h1>
          <p className="pagina__subtitulo">
            A conexão pode ter caído, ou o ContaAI foi atualizado enquanto a página estava aberta. Recarregar a
            página tenta de novo.
          </p>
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
        </div>
      );
    }
    if (this.state.quebrou) {
      return (
        <div className="pagina__cabecalho" role="alert">
          <h1>Não foi possível mostrar esta tela</h1>
          <p className="pagina__subtitulo">
            A API respondeu num formato que a tela não reconhece. As outras telas continuam disponíveis no menu;
            recarregar a página tenta de novo.
          </p>
        </div>
      );
    }
    return this.props.children;
  }
}
