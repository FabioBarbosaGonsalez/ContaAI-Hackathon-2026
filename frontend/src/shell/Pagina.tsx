// Moldura de cada página: o título (h1), o nome na aba do navegador, o endereço canônico e o foco depois de navegar.

import { useEffect, useRef, type ReactNode } from 'react';
import { atualizarEnderecoCanonico } from './canonico.ts';
import { houveNavegacao, reiniciarNavegacao, useCaminho } from './navegacao.tsx';

const PRODUTO = 'ContaAI';

/** O nome na aba: o da página e o do produto (o build gera o mesmo nas páginas públicas, paginas.ts). */
export function tituloDoDocumento(nome: string): string {
  return `${nome} · ${PRODUTO}`;
}

interface PropsPagina {
  titulo: string;
  /** Uma frase cinza sobre os dados da página (opcional). */
  subtitulo?: string;
  /** Um link ao lado dos dados da página, abaixo do título (opcional): ex. as configurações da empresa no Painel. */
  acao?: ReactNode;
  /** O nome na aba, quando é outro que o título (o Painel: o título é a saudação, a aba diz "Início"). */
  tituloDaAba?: string;
  /** A classe do h1 (o Painel usa a da saudação, base.css). */
  classeDoTitulo?: string;
  /** O que fica à direita do título, na mesma linha (a caixa de pergunta do Painel). */
  aoLado?: ReactNode;
  children?: ReactNode;
}

/**
 * Na primeira página aberta, o foco fica onde o navegador o pôs; só as navegações seguintes o movem. Se a pessoa
 * navegou antes de a primeira página aparecer (a tela chega sob demanda, #171), a página já é uma navegação.
 */
let primeiraPagina = true;

export function Pagina({ titulo, subtitulo, acao, tituloDaAba, classeDoTitulo, aoLado, children }: PropsPagina) {
  const refTitulo = useRef<HTMLHeadingElement>(null);
  const caminho = useCaminho();

  useEffect(() => {
    atualizarEnderecoCanonico(caminho);
  }, [caminho]);

  useEffect(() => {
    document.title = tituloDoDocumento(tituloDaAba ?? titulo);
    if (primeiraPagina) {
      primeiraPagina = false;
      if (!houveNavegacao()) {
        return;
      }
    }
    // Quem usa leitor de tela ou teclado ouve o novo título e segue dele (a página não recarrega).
    refTitulo.current?.focus({ preventScroll: true });
  }, [titulo, tituloDaAba]);

  return (
    <>
      <div className={aoLado === undefined ? 'pagina__cabecalho' : 'pagina__cabecalho pagina__cabecalho--com-lado'}>
        <div className="pagina__titulos">
          <h1 ref={refTitulo} tabIndex={-1} className={classeDoTitulo}>
            {titulo}
          </h1>
          {subtitulo !== undefined && <p className="pagina__subtitulo">{subtitulo}</p>}
          {acao !== undefined && <p className="pagina__acao">{acao}</p>}
        </div>
        {aoLado}
      </div>
      {children}
    </>
  );
}

/** Só para os testes: volta ao estado de página recém-aberta. */
export function reiniciarFocoDePagina(): void {
  primeiraPagina = true;
  reiniciarNavegacao();
}
