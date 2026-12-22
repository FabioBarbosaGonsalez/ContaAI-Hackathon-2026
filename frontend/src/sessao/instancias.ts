// A sessão da página: uma instância de cada, ligadas ao cliente da API.

import { criarCliente, type ClienteApi } from '../api/cliente.ts';
import { canalDoNavegador, ligarAvisoEntreAbas } from './abas.ts';
import { carregarSessao, verificarEspaco } from './acoes.ts';
import { SessaoConta } from './conta.ts';
import { SessaoConversa } from './conversa.ts';
import { CAMINHO_DO_DESCADASTRO, GuardaDoConvite } from './convite.ts';
import { CHAVE_ARMAZENAMENTO_ESPACO, SessaoEspaco } from './espaco.ts';
import { middlewareDaSessao } from './middleware.ts';
import { AvisoDeMudanca } from './mudancas.ts';
import { SessaoModo } from './modo.ts';
import { SessaoOrientacao } from './orientacao.ts';

export const sessaoEspaco = new SessaoEspaco();
export const sessaoModo = new SessaoModo();
// Outra aba mudou a conta (entrou, saiu, a empresa, os termos): esta aba pergunta de novo quem entrou. Só no modo
// real e depois do /saude: antes disso, a abertura da página já vai pedir o GET /conta (iniciarSessao).
const avisarOutrasAbas = ligarAvisoEntreAbas(canalDoNavegador(), () => {
  if (sessaoModo.espacoDisponivel()) {
    void sessaoConta.carregar(api, sessaoModo);
  }
});
export const sessaoConta = new SessaoConta(avisarOutrasAbas);

export const api: ClienteApi = criarCliente();

// A conversa do chat (3c-b): só na memória desta aba, de uma empresa vista de uma origem (sessao/conversa.ts).
export const sessaoConversa = new SessaoConversa();
// O chat gravou: a página embaixo do painel pede os dados de novo (sessao/mudancas.ts).
export const avisoDeMudanca = new AvisoDeMudanca();
// A faixa da demonstração fechada e os primeiros passos do Painel (UX-P9): só na memória desta aba.
export const sessaoOrientacao = new SessaoOrientacao();

// O link do convite (/convite#código): o código é lido ao abrir a página e quando só o fragmento muda (o link colado
// numa aba que já estava no convite), e sai do endereço na hora (sessao/convite.ts). A página do convite acompanha o
// guardião (useSyncExternalStore), e o caminho continua o mesmo.
export const guardaDoConvite = new GuardaDoConvite();
// O link de descadastro dos e-mails (/descadastro#código, L6) segue a mesma regra.
export const guardaDoDescadastro = new GuardaDoConvite(CAMINHO_DO_DESCADASTRO);
const lerCodigosDoEndereco = () => {
  guardaDoConvite.lerDoEndereco(globalThis.location, globalThis.history);
  guardaDoDescadastro.lerDoEndereco(globalThis.location, globalThis.history);
};
lerCodigosDoEndereco();
globalThis.addEventListener('hashchange', lerCodigosDoEndereco);
api.use(middlewareDaSessao(sessaoEspaco, sessaoConta));

/**
 * Ao abrir a página: lê o modo da API e, no modo real, pergunta quem entrou (GET /conta) e confere se o espaço
 * salvo ainda existe. Uma falha aqui não derruba a página: o modo fica em erro, e a tela diz que a API está
 * fora do ar.
 */
export async function iniciarSessao(): Promise<void> {
  await carregarSessao({ api, modo: sessaoModo, conta: sessaoConta });
  if (sessaoModo.espacoDisponivel()) {
    // O 404 de um espaço vencido já é tratado pelo middleware; outra falha mantém o espaço salvo.
    await verificarEspaco(api, sessaoEspaco).catch(() => undefined);
  }
}

// Outra aba criou, venceu ou esqueceu o espaço: esta aba acompanha.
globalThis.addEventListener('storage', (evento: StorageEvent) => {
  if (evento.key === null || evento.key === CHAVE_ARMAZENAMENTO_ESPACO) {
    sessaoEspaco.recarregar();
  }
});
