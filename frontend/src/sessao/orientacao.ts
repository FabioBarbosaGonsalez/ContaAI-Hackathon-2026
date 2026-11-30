// A orientação de quem chega à demonstração (UX-P9): a faixa da demonstração fechada, os primeiros passos do Painel
// dispensados e as páginas já vistas, que marcam os passos feitos.
//
// - Só na memória desta aba: nada vai ao localStorage, ao sessionStorage, a cookie ou ao endereço (a Privacidade lista
//   o que fica no navegador, e isto não precisa ficar). Recarregar a página mostra a faixa e os passos de novo.
// - Nenhum dado sai do navegador: as páginas vistas são só os caminhos do app (/catalogo, /regime...).

type Ouvinte = () => void;

export interface EstadoOrientacao {
  faixaFechada: boolean;
  passosDispensados: boolean;
  /** Os caminhos do app abertos nesta aba. */
  vistos: ReadonlySet<string>;
}

const INICIAL: EstadoOrientacao = { faixaFechada: false, passosDispensados: false, vistos: new Set() };

export class SessaoOrientacao {
  private estado: EstadoOrientacao = INICIAL;
  private readonly ouvintes = new Set<Ouvinte>();

  readonly assinar = (ouvinte: Ouvinte): (() => void) => {
    this.ouvintes.add(ouvinte);
    return () => this.ouvintes.delete(ouvinte);
  };

  readonly obter = (): EstadoOrientacao => this.estado;

  fecharFaixa(): void {
    this.mudar({ ...this.estado, faixaFechada: true });
  }

  dispensarPassos(): void {
    this.mudar({ ...this.estado, passosDispensados: true });
  }

  /** A página aberta conta como vista; abrir de novo não muda nada (e não avisa ninguém). */
  marcarVisto(caminho: string): void {
    if (!this.estado.vistos.has(caminho)) {
      this.mudar({ ...this.estado, vistos: new Set([...this.estado.vistos, caminho]) });
    }
  }

  private mudar(novo: EstadoOrientacao): void {
    this.estado = novo;
    for (const ouvinte of this.ouvintes) {
      ouvinte();
    }
  }
}
