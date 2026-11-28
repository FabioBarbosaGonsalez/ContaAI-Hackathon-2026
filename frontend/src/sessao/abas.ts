// O aviso entre abas da conta.
//
// O cookie da sessão é um só para todas as abas do navegador. Quando uma aba entra, sai, cadastra ou exclui a
// empresa, ou aceita os termos novos, as outras continuariam com a conta de antes: pediriam o CNPJ que a sessão já
// não alcança (404) ou mostrariam a empresa que já saiu. Com o seletor (3c-a), a organização da sessão também muda.
//
// - O canal é um BroadcastChannel: fica na mesma origem e não volta para quem mandou (MDN, "BroadcastChannel",
//   Baseline desde março de 2022).
// - A mensagem é só um sinal fixo, sem dado da conta: quem recebe pergunta à API (GET /conta), que responde pelo
//   cookie. Uma mensagem diferente do sinal é ignorada.
// - Sem BroadcastChannel (navegador antigo, teste), nada é avisado, e a aba descobre na próxima resposta da API
//   (o 401 já encerra a sessão da tela, middleware.ts).

/** O nome do canal. Não leva nada da conta. */
export const CANAL_DA_CONTA = 'contaai:conta';

/** O único conteúdo que o canal carrega. */
export const SINAL_DA_CONTA = 'mudou';

interface Canal {
  postMessage(mensagem: unknown): void;
  addEventListener(tipo: 'message', ouvinte: (evento: MessageEvent) => void): void;
}

/**
 * Liga o aviso: devolve a função que avisa as outras abas. `aoReceber` é chamado quando outra aba avisa.
 * Com `canal` null, avisar não faz nada.
 */
export function ligarAvisoEntreAbas(canal: Canal | null, aoReceber: () => void): () => void {
  if (canal === null) {
    return () => undefined;
  }
  canal.addEventListener('message', (evento: MessageEvent) => {
    if (evento.data === SINAL_DA_CONTA) {
      aoReceber();
    }
  });
  return () => {
    canal.postMessage(SINAL_DA_CONTA);
  };
}

/** O canal do navegador, ou null quando ele não existe. */
export function canalDoNavegador(): Canal | null {
  return typeof globalThis.BroadcastChannel === 'function' ? new globalThis.BroadcastChannel(CANAL_DA_CONTA) : null;
}
