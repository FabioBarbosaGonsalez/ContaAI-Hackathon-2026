// O aviso de que os dados da empresa da tela mudaram fora da página (3c-b, etapa 7): o chat aplica um preço, grava uma
// classificação, cadastra um item ou o contador sugere, e a página aberta embaixo do painel pede o catálogo, os alertas,
// as notas e as sugestões de novo (useRecurso.recarregar: o que está na tela fica até o novo chegar).
//
// O aviso não leva dado nenhum: quem recebe pergunta à API. Só vale nesta aba (outra aba fica com o que pediu).

type Ouvinte = () => void;

export class AvisoDeMudanca {
  private readonly ouvintes = new Set<Ouvinte>();

  readonly assinar = (ouvinte: Ouvinte): (() => void) => {
    this.ouvintes.add(ouvinte);
    return () => this.ouvintes.delete(ouvinte);
  };

  avisar(): void {
    for (const ouvinte of this.ouvintes) {
      ouvinte();
    }
  }
}
