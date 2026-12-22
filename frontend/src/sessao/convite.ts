// O código do convite (3c-a, decisão A; ADR 0019).
//
// O dono copia o link `/convite#código` e o manda à pessoa por conta própria (o ContaAI não envia e-mail).
//
// - O que vem depois do `#` não vai ao servidor nem aos logs de acesso, e o navegador não o põe no Referer
//   (RFC 9110, seção 10.1.3: o Referer não leva o fragmento).
// - A tela lê o código assim que a página abre (ou quando só o fragmento muda, `hashchange`) e o tira do endereço com
//   `history.replaceState`: a entrada do histórico fica sem ele.
// - O código fica só na memória desta aba: nada vai ao localStorage, ao sessionStorage, a cookie ou ao endereço. Sem
//   sessão, a pessoa entra ou cria a conta nesta mesma aba (a navegação não recarrega a página) e volta ao convite.
//   Recarregar a página o perde: basta abrir o link de novo.
// - Depois de aceito, recusado ou recusado pela API (404), o código é esquecido.
// - Só um código no formato da API (43 caracteres de base64url, CodigoDoConviteRequisicao) é guardado; o resto é
//   ignorado e o endereço é limpo do mesmo jeito.

/** O caminho da página do convite. */
export const CAMINHO_DO_CONVITE = '/convite';

/**
 * O caminho do link de descadastro dos e-mails (L6, #116; ADR 0023), `/descadastro#código`. O código tem o mesmo formato
 * e o mesmo cuidado do convite, num guardião próprio.
 */
export const CAMINHO_DO_DESCADASTRO = '/descadastro';

/** O formato do código no contrato (`^[A-Za-z0-9_-]{43}$`). */
export const FORMATO_DO_CODIGO = /^[A-Za-z0-9_-]{43}$/u;

type Ouvinte = () => void;

export class GuardaDoConvite {
  private codigo: string | null = null;
  private readonly ouvintes = new Set<Ouvinte>();
  private readonly caminho: string;

  /** `caminho`: a página cujo fragmento é lido. */
  constructor(caminho: string = CAMINHO_DO_CONVITE) {
    this.caminho = caminho;
  }

  readonly assinar = (ouvinte: Ouvinte): (() => void) => {
    this.ouvintes.add(ouvinte);
    return () => this.ouvintes.delete(ouvinte);
  };

  /** O código guardado, ou null. */
  readonly obter = (): string | null => this.codigo;

  /** Há um convite esperando a pessoa entrar. */
  pendente(): boolean {
    return this.codigo !== null;
  }

  /** Guarda o código, se estiver no formato da API. Devolve se guardou. */
  guardar(codigo: string): boolean {
    if (!FORMATO_DO_CODIGO.test(codigo)) {
      return false;
    }
    this.mudar(codigo);
    return true;
  }

  /** Esquece o código (aceito, recusado ou recusado pela API). */
  esquecer(): void {
    if (this.codigo !== null) {
      this.mudar(null);
    }
  }

  /**
   * Na página do link (o convite ou o descadastro) com um fragmento: guarda o código e tira o fragmento do endereço. Fora dela, não mexe em
   * nada. Devolve se o endereço tinha um fragmento lido.
   */
  lerDoEndereco(
    local: Pick<Location, 'pathname' | 'hash' | 'search'>,
    historico: Pick<History, 'replaceState'>,
  ): boolean {
    const caminho = local.pathname.length > 1 ? local.pathname.replace(/\/+$/u, '').toLowerCase() : local.pathname;
    if (caminho !== this.caminho || local.hash.length <= 1) {
      return false;
    }
    this.guardar(local.hash.slice(1));
    // O fragmento sai do endereço e do histórico, guardado ou não. A consulta, se houver, também sai.
    historico.replaceState(null, '', this.caminho);
    return true;
  }

  private mudar(codigo: string | null): void {
    this.codigo = codigo;
    for (const ouvinte of this.ouvintes) {
      ouvinte();
    }
  }
}

/** O link que o dono copia: a origem da própria tela, o caminho fixo e o código no fragmento. */
export function linkDoConvite(origem: string, codigo: string): string {
  if (!FORMATO_DO_CODIGO.test(codigo)) {
    throw new Error('Código do convite fora do formato');
  }
  return `${origem}${CAMINHO_DO_CONVITE}#${codigo}`;
}
