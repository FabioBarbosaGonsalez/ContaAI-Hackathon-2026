// A 3c-b (ADR 0019): o chat na tela. O fetch é falso, com as respostas gravadas da API real
// (src/teste/fixtures/c3b-*: modo real, motores RR 1.7.2 e SN 1.0.2, contas fictícias no domínio .test, gravadas em
// 28/11/2026). Só caminhos sem custo foram gravados: o roteiro, e a IA "claude" configurada sem chave (o backend para
// antes de chamar a Anthropic: sem aceite, sem cota, ou o 503 do provedor não configurado). Quando um teste muda uma
// resposta gravada (o provedor, um texto com HTML), a mudança está escrita no próprio teste.

import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App.tsx';
import { CABECALHO_ESPACO } from '../api/cliente.ts';
import { MOTIVO_DA_DEMONSTRACAO } from '../dados/empresa.ts';
import type { components } from '../api/esquema.gen.ts';
import { carregarSessao } from '../sessao/acoes.ts';
import type { Conta } from '../sessao/conta.ts';
import { reiniciarFocoDePagina } from '../shell/Pagina.tsx';
import { temChat } from '../shell/rotas.ts';
import alertasDaDemo from '../teste/fixtures/alertas.json';
import buscaChocolate from '../teste/fixtures/c3b2-busca-18063210.json';
import alertasDaConta from '../teste/fixtures/c3b-alertas-conta.json';
import carrinhoDaConta from '../teste/fixtures/c3b-carrinho-conta.json';
import catalogoDaConta from '../teste/fixtures/c3b-catalogo-conta.json';
import chatCadastra from '../teste/fixtures/c3b-chat-cadastra.json';
import chatContaMargem from '../teste/fixtures/c3b-chat-conta-margem.json';
import chatContaSemCota from '../teste/fixtures/c3b-chat-conta-sem-cota.json';
import chatCorrige from '../teste/fixtures/c3b-chat-corrige.json';
import chatMargem from '../teste/fixtures/c3b-chat-margem.json';
import chatSemAceite from '../teste/fixtures/c3b-chat-sem-aceite.json';
import chatSemCota from '../teste/fixtures/c3b-chat-sem-cota.json';
import contaComAceite from '../teste/fixtures/c3b-conta-com-aceite.json';
import contaContadora from '../teste/fixtures/c3b-conta-contadora.json';
import contaDona from '../teste/fixtures/c3b-conta-dona.json';
import contaSemAceite from '../teste/fixtures/c3b-conta-sem-aceite.json';
import erro429 from '../teste/fixtures/c3b-erro-chat-429.json';
import erroIa503 from '../teste/fixtures/c3b-erro-chat-ia-503.json';
import precoAplicadoConta from '../teste/fixtures/c3b-preco-aplicado-conta.json';
import precoAplicadoDemo from '../teste/fixtures/c3b-preco-aplicado-demo.json';
import saudeComIa from '../teste/fixtures/c3b-saude-com-ia.json';
import sugestaoDoChat from '../teste/fixtures/c3b-sugestao-do-chat.json';
import sugestoesDaConta from '../teste/fixtures/c3a-sugestoes.json';
import carrinhoDaDemo from '../teste/fixtures/carrinho-simples_tradicional.json';
import catalogoDaDemo from '../teste/fixtures/catalogo.json';
import notasDaDemo from '../teste/fixtures/notas.json';
import { SAUDE_REAL, json, sessaoDeTeste } from '../teste/sessaoDeTeste.ts';
import {
  FRASE_ACOES_SEM_CATALOGO,
  FRASE_CONTADOR_NAO_CADASTRA,
  FRASE_ITEM_FORA,
  motivoDoPreco,
} from './AcoesDoChat.tsx';
import { FRASE_IA_FORA, NOTA_RESPOSTA_SEGURA, perguntasEmPalavras, quemRespondeu } from './Chat.tsx';
import { FRASE_IA_RETIRADA } from './Conta.tsx';
import { TEXTO_AVISO_IA, VERSAO_AVISO_IA } from './legal.ts';

const CNPJ_DEMO = catalogoDaDemo.empresa.cnpj;
const CNPJ_CONTA = catalogoDaConta.empresa.cnpj;
/** O id de um espaço de avaliação (32 hexadecimais, o formato que a SessaoEspaco aceita). */
const ID_ESPACO = 'a'.repeat(32);
type AcaoDoPreco = components['schemas']['AcaoAplicarPreco'];

/** A ação do preço de uma resposta gravada (o JSON importado tem `tipo: string`; a conferência é aqui). */
function acaoDoPreco(resposta: { acoesPropostas: { tipo: string }[] }): AcaoDoPreco {
  const [acao] = resposta.acoesPropostas;
  if (acao?.tipo !== 'aplicar_preco') {
    throw new Error('as fixtures da 3c-b mudaram: a resposta da margem não traz a ação do preço');
  }
  return acao as AcaoDoPreco;
}
const ACAO_DEMO = acaoDoPreco(chatMargem);
const ACAO_CONTA = acaoDoPreco(chatContaMargem);

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
  globalThis.scrollTo = vi.fn();
});

beforeEach(() => {
  reiniciarFocoDePagina();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

interface Pedido {
  rota: string;
  corpo: unknown;
  comCookie: boolean;
  /** O header X-ContaAI-Token: a tela não o manda mais (issue #182), e os testes conferem que ele não sai. */
  token: string | null;
  espaco: string | null;
}

type Rotas = Record<string, (pedido: Pedido) => Response | Promise<Response>>;

interface Opcoes {
  rotas?: Rotas;
  /** As respostas do POST /chat, na ordem; a última se repete. */
  chat?: Response[];
  saude?: unknown;
  /** A demonstração com o espaço próprio ativo: só nele a demonstração grava (issue #182). */
  espaco?: boolean;
}

async function montar(
  caminho: string,
  conta: Conta | null,
  { rotas = {}, chat = [json(chatMargem)], saude = SAUDE_REAL, espaco = false }: Opcoes = {},
) {
  history.replaceState(null, '', caminho);
  const pedidos: Pedido[] = [];
  let contaAtual = conta;
  let chamadasDoChat = 0;
  const sessao = sessaoDeTeste(async (req) => {
    const url = new URL(req.url);
    const texto = req.method === 'GET' ? '' : await req.clone().text();
    const pedido: Pedido = {
      rota: `${req.method} ${url.pathname}`,
      corpo: texto === '' ? null : (JSON.parse(texto) as unknown),
      comCookie: req.credentials !== 'omit',
      token: req.headers.get('X-ContaAI-Token'),
      espaco: req.headers.get(CABECALHO_ESPACO),
    };
    pedidos.push(pedido);
    const especial = rotas[pedido.rota];
    if (especial) {
      const resposta = await especial(pedido);
      if (resposta.ok && ['POST /conta/ia', 'POST /conta/ia/retirar'].includes(pedido.rota)) {
        contaAtual = (await resposta.clone().json()) as Conta;
      }
      return resposta;
    }
    switch (pedido.rota) {
      case 'GET /saude':
        return json(saude);
      case 'GET /conta':
        return contaAtual === null
          ? json({ type: 'about:blank', title: 'Unauthorized', status: 401, detail: 'Entre com a sua conta.' }, 401)
          : json(contaAtual);
      case 'GET /catalogo':
        return json(pedido.comCookie ? catalogoDaConta : catalogoDaDemo);
      case 'POST /carrinho/calcular':
        return json(pedido.comCookie ? carrinhoDaConta : carrinhoDaDemo);
      case 'GET /alertas':
        return json(pedido.comCookie ? alertasDaConta : alertasDaDemo);
      case 'GET /notas':
        return json(notasDaDemo);
      case 'GET /sugestoes':
        return json(sugestoesDaConta);
      case 'GET /busca/ncm':
        return json(buscaChocolate);
      case 'POST /chat': {
        const resposta = chat[Math.min(chamadasDoChat, chat.length - 1)];
        chamadasDoChat += 1;
        return resposta?.clone() ?? json({}, 500);
      }
      default:
        return json({ type: 'about:blank', title: 'Not Found', status: 404 }, 404);
    }
  });
  if (espaco) {
    sessao.espaco.ativar({ id: ID_ESPACO, expiraEm: Date.now() + 3_600_000 });
  }
  render(<App sessao={sessao} />);
  await act(() => carregarSessao(sessao));
  return { sessao, pedidos };
}

const barra = () => within(screen.getByRole('banner'));
const deRota = (pedidos: Pedido[], rota: string) => pedidos.filter((p) => p.rota === rota);

function painel() {
  return within(screen.getByRole('dialog', { name: 'Chat' }));
}

async function abrirChat() {
  fireEvent.click(await barra().findByRole('button', { name: 'Chat' }));
  return painel();
}

async function perguntar(texto: string) {
  const p = painel();
  const campo = await p.findByLabelText('Sua pergunta');
  await waitFor(() => {
    expect(p.getByRole('button', { name: 'Perguntar' }).getAttribute('aria-disabled')).toBeNull();
  });
  fireEvent.change(campo, { target: { value: texto } });
  fireEvent.click(p.getByRole('button', { name: 'Perguntar' }));
}

/** Clica num exemplo da conversa vazia, depois que ele liga (o catálogo carregado). */
async function clicarNoExemplo(exemplo: string) {
  const botao = await painel().findByRole<HTMLButtonElement>('button', { name: exemplo });
  await waitFor(() => {
    expect(botao.disabled).toBe(false);
  });
  fireEvent.click(botao);
}

interface CorpoDoChat {
  mensagens: { papel: string; texto: string }[];
  contexto?: { cnpj?: string; itens: { id: string }[]; regime: string };
  aceiteIa?: string;
}

// ---------------------------------------------------------------------------
// Etapa 4: o painel

describe('o painel do chat (etapa 4)', () => {
  it('o botão aparece nas páginas com os dados da empresa, e não no Contador, na conta nem nas públicas', () => {
    for (const caminho of ['/painel', '/catalogo', '/regime', '/notas', '/clientes', '/Notas/']) {
      expect(temChat(caminho)).toBe(true);
    }
    for (const caminho of ['/contador', '/conta', '/empresa', '/empresa/nova', '/organizacao', '/convite', '/', '/entrar', '/termos']) {
      expect(temChat(caminho)).toBe(false);
    }
  });

  it('abre o painel lateral pelo botão da barra, e fechar volta à página', async () => {
    await montar('/catalogo', null);
    expect(screen.queryByRole('dialog', { name: 'Chat' })).toBeNull();
    const p = await abrirChat();
    expect(p.getByRole('heading', { name: 'Chat', level: 2 })).toBeDefined();
    fireEvent.click(p.getByRole('button', { name: 'Fechar' }));
    expect(screen.queryByRole('dialog', { name: 'Chat' })).toBeNull();
    expect(await screen.findByRole('heading', { name: 'Catálogo', level: 1 })).toBeDefined();
  });

  it('no computador o painel não é modal (show), e o Esc dentro dele o fecha (L1, #159)', async () => {
    const show = vi.fn(function show(this: HTMLDialogElement) {
      this.setAttribute('open', '');
    });
    const showModal = vi.spyOn(HTMLDialogElement.prototype, 'showModal');
    HTMLDialogElement.prototype.show = show;
    vi.stubGlobal('matchMedia', (consulta: string) => ({ matches: false, media: consulta }));
    try {
      await montar('/catalogo', null);
      const p = await abrirChat();
      expect(show).toHaveBeenCalledTimes(1);
      expect(showModal).not.toHaveBeenCalled();
      fireEvent.keyDown(p.getByLabelText('Sua pergunta'), { key: 'Escape' });
      expect(screen.queryByRole('dialog', { name: 'Chat' })).toBeNull();
      expect(screen.getByRole('heading', { name: 'Catálogo', level: 1 })).toBeDefined();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('no celular o painel continua modal (showModal)', async () => {
    const showModal = vi.spyOn(HTMLDialogElement.prototype, 'showModal');
    vi.stubGlobal('matchMedia', (consulta: string) => ({ matches: true, media: consulta }));
    try {
      await montar('/catalogo', null);
      await abrirChat();
      expect(showModal).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  /** Escreve no campo do chat, depois que o botão liga, e devolve o campo. */
  async function escrever(texto: string) {
    const p = painel();
    const campo = await p.findByLabelText('Sua pergunta');
    await waitFor(() => {
      expect(p.getByRole('button', { name: 'Perguntar' }).getAttribute('aria-disabled')).toBeNull();
    });
    fireEvent.change(campo, { target: { value: texto } });
    return campo;
  }

  it('no computador, Enter envia, e a dica fala do Shift+Enter (#183, J-1)', async () => {
    vi.stubGlobal('matchMedia', (consulta: string) => ({ matches: consulta !== '(pointer: coarse)', media: consulta }));
    try {
      const { pedidos } = await montar('/catalogo', null);
      await abrirChat();
      const campo = await escrever('Quero 20% de margem no chocolate');
      expect(painel().getByText(/^Enter envia; Shift\+Enter quebra a linha\./u)).toBeDefined();
      // fireEvent devolve false quando a tela cancela o padrão: o Enter não vira quebra de linha.
      expect(fireEvent.keyDown(campo, { key: 'Enter' })).toBe(false);
      expect(await painel().findByText(chatMargem.resposta)).toBeDefined();
      expect(deRota(pedidos, 'POST /chat')).toHaveLength(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('em tela de toque, Enter quebra a linha e só o botão envia; a dica não fala do Shift (#183, J-1)', async () => {
    vi.stubGlobal('matchMedia', (consulta: string) => ({ matches: true, media: consulta }));
    try {
      const { pedidos } = await montar('/catalogo', null);
      await abrirChat();
      const campo = await escrever('Quero 20% de margem no chocolate');
      const p = painel();
      expect(p.getByText(/^Enter quebra a linha; o botão Perguntar envia\./u)).toBeDefined();
      expect(p.queryByText(/Shift/u)).toBeNull();
      // O padrão do Enter (a quebra de linha) fica, e nada sai.
      expect(fireEvent.keyDown(campo, { key: 'Enter' })).toBe(true);
      await act(async () => {
        await new Promise((r) => setTimeout(r, 0));
      });
      expect(deRota(pedidos, 'POST /chat')).toHaveLength(0);
      fireEvent.click(p.getByRole('button', { name: 'Perguntar' }));
      expect(await p.findByText(chatMargem.resposta)).toBeDefined();
      expect(deRota(pedidos, 'POST /chat')).toHaveLength(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('em tela de toque com teclado físico, Ctrl+Enter envia, e a dica diz isso (#202, R3-2)', async () => {
    vi.stubGlobal('matchMedia', (consulta: string) => ({ matches: true, media: consulta }));
    try {
      const { pedidos } = await montar('/catalogo', null);
      await abrirChat();
      const campo = await escrever('Quero 20% de margem no chocolate');
      expect(painel().getByText(/Num teclado, Ctrl\+Enter também envia\./u)).toBeDefined();
      expect(fireEvent.keyDown(campo, { key: 'Enter', ctrlKey: true })).toBe(false);
      expect(await painel().findByText(chatMargem.resposta)).toBeDefined();
      expect(deRota(pedidos, 'POST /chat')).toHaveLength(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('no computador, Shift+Enter e o Enter da composição de um acento (IME) não enviam (revisão da L4, R4-8)', async () => {
    const { pedidos } = await montar('/catalogo', null);
    await abrirChat();
    const campo = await escrever('Quero 20% de margem no chocolate');
    expect(fireEvent.keyDown(campo, { key: 'Enter', shiftKey: true })).toBe(true);
    expect(fireEvent.keyDown(campo, { key: 'Enter', isComposing: true })).toBe(true);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(deRota(pedidos, 'POST /chat')).toHaveLength(0);
  });

  it('a pergunta vazia é recusada num alerta, a dica fica, e a segunda recusa é lida de novo (#202, R3-3)', async () => {
    const { pedidos } = await montar('/catalogo', null);
    await abrirChat();
    const campo = await escrever('');
    const p = painel();
    fireEvent.keyDown(campo, { key: 'Enter' });
    const alerta = await p.findByRole('alert');
    expect(alerta.textContent).toBe('Escreva a pergunta.');
    const dica = p.getByText(/^Enter envia; Shift\+Enter quebra a linha\./u);
    expect(campo.getAttribute('aria-invalid')).toBe('true');
    expect(campo.getAttribute('aria-describedby')?.split(' ')).toEqual([alerta.id, dica.id]);
    fireEvent.keyDown(campo, { key: 'Enter' });
    await waitFor(() => {
      expect(p.getByRole('alert')).not.toBe(alerta);
    });
    fireEvent.change(campo, { target: { value: 'O' } });
    expect(p.queryByRole('alert')).toBeNull();
    expect(campo.getAttribute('aria-describedby')).toBe(dica.id);
    expect(deRota(pedidos, 'POST /chat')).toHaveLength(0);
  });

  it('o log já está na tela antes da primeira pergunta, e o foco não se perde quando ela falha (#202)', async () => {
    let liberar: () => void = () => undefined;
    let pedidas = 0;
    await montar('/catalogo', null, {
      rotas: {
        'POST /chat': () => {
          pedidas += 1;
          return pedidas > 1
            ? json(chatMargem)
            : new Promise<Response>((resolver) => {
                liberar = () => {
                  resolver(json(erroIa503, 503));
                };
              });
        },
      },
    });
    await abrirChat();
    const campo = await escrever('Quero 20% de margem no chocolate');
    const p = painel();
    const log = p.getByRole('log', { name: 'Mensagens' });
    expect(log.textContent).toBe('');
    const botao = p.getByRole<HTMLButtonElement>('button', { name: 'Perguntar' });
    botao.focus();
    fireEvent.click(botao);
    // aria-disabled, e não disabled: o botão clicado guarda o foco enquanto a resposta não vem.
    const respondendo = await p.findByRole<HTMLButtonElement>('button', { name: 'Respondendo…' });
    expect(respondendo.disabled).toBe(false);
    expect(respondendo.getAttribute('aria-disabled')).toBe('true');
    expect(p.getByRole('log', { name: 'Mensagens' })).toBe(log);
    expect(log.textContent).toContain('Respondendo…');
    expect(document.activeElement).toBe(respondendo);
    await waitFor(() => {
      expect(pedidas).toBe(1);
    });
    liberar();
    const tentar = await p.findByRole('button', { name: 'Tentar de novo' });
    // "Tentar de novo" some no clique: o foco vai ao campo da pergunta.
    tentar.focus();
    fireEvent.click(tentar);
    expect(document.activeElement).toBe(campo);
    expect(await p.findByText(chatMargem.resposta)).toBeDefined();
  });

  it('a conversa é um log com a lista dentro: a lista não perde o papel (#202, R3-18)', async () => {
    await montar('/catalogo', null);
    await abrirChat();
    await perguntar('Quero 20% de margem no chocolate');
    await painel().findByText(chatMargem.resposta);
    const log = painel().getByRole('log', { name: 'Mensagens' });
    const lista = log.querySelector(':scope > ol');
    expect(lista?.hasAttribute('role')).toBe(false);
    expect(lista?.children).toHaveLength(2);
  });

  it('sem empresa na conta (a primeira vez), a barra não tem o chat', async () => {
    await montar('/painel', { ...contaDona, empresas: [] } as Conta);
    await screen.findByText('Cadastre a empresa para começar');
    expect(barra().queryByRole('button', { name: 'Chat' })).toBeNull();
  });

  it('o Contador não tem o botão do chat', async () => {
    await montar('/contador', null);
    await screen.findByRole('heading', { name: 'Contador', level: 1 });
    expect(barra().queryByRole('button', { name: 'Chat' })).toBeNull();
  });

  it('trocar de empresa (a conta vai à demonstração) apaga a conversa e o rascunho', async () => {
    const { sessao } = await montar('/catalogo', contaDona as Conta, { chat: [json(chatContaMargem)] });
    await abrirChat();
    await perguntar('Quero 25% de margem no chocolate');
    let p = painel();
    await p.findByText(chatContaMargem.resposta);
    fireEvent.change(p.getByLabelText('Sua pergunta'), { target: { value: 'rascunho da conta' } });
    fireEvent.click(p.getByRole('button', { name: 'Fechar' }));
    act(() => {
      sessao.conta.verDemonstracao();
    });
    p = await abrirChat();
    expect(p.getByLabelText<HTMLTextAreaElement>('Sua pergunta').value).toBe('');
    expect(p.queryByText(chatContaMargem.resposta)).toBeNull();
  });

  it('fechar guarda o rascunho', async () => {
    await montar('/painel', null);
    let p = await abrirChat();
    fireEvent.change(p.getByLabelText('Sua pergunta'), { target: { value: 'Por que a cerveja paga mais?' } });
    fireEvent.click(p.getByRole('button', { name: 'Fechar' }));
    p = await abrirChat();
    expect(p.getByLabelText<HTMLTextAreaElement>('Sua pergunta').value).toBe('Por que a cerveja paga mais?');
  });

  it('a caixa do Painel leva a pergunta ao rascunho do chat, sem enviar (#128)', async () => {
    const { pedidos } = await montar('/painel', null);
    const caixa = await screen.findByRole('search', { name: 'Pergunte ao ContaAI' });
    fireEvent.change(within(caixa).getByLabelText('Pergunte qualquer coisa sobre seus preços'), {
      target: { value: 'Por que a cerveja paga mais?' },
    });
    fireEvent.click(within(caixa).getByRole('button', { name: 'Levar a pergunta ao chat' }));
    const p = painel();
    expect(p.getByLabelText<HTMLTextAreaElement>('Sua pergunta').value).toBe('Por que a cerveja paga mais?');
    expect(pedidos.some((pedido) => pedido.rota === 'POST /chat')).toBe(false);
  });

  it('o exemplo pergunta no clique (UX-P5), e o campo volta vazio com a resposta', async () => {
    const { pedidos } = await montar('/catalogo', null);
    const p = await abrirChat();
    await clicarNoExemplo('Quero 20% de margem no chocolate');
    expect(await p.findByText(chatMargem.resposta)).toBeDefined();
    const [pedido] = deRota(pedidos, 'POST /chat');
    const corpo = pedido?.corpo as CorpoDoChat;
    expect(corpo.mensagens).toEqual([{ papel: 'usuario', texto: 'Quero 20% de margem no chocolate' }]);
    expect(p.getByLabelText<HTMLTextAreaElement>('Sua pergunta').value).toBe('');
  });

  it('quando a calculadora falha ao buscar as classificações, a resposta diz por que falta o cartão', async () => {
    const aviso = 'A calculadora oficial não respondeu quando buscamos as classificações possíveis.';
    await montar('/painel', null, { chat: [json({ ...chatMargem, avisoClassificacoes: aviso })] });
    await abrirChat();
    await perguntar('Corrige a classificação da carne');
    expect(await painel().findByText(aviso)).toBeDefined();
  });

  it('o exemplo que falha fica no campo para tentar de novo', async () => {
    await montar('/catalogo', null, { chat: [json(erroIa503, 503)] });
    const p = await abrirChat();
    await clicarNoExemplo('Por que a cerveja paga mais?');
    expect(await p.findByText(FRASE_IA_FORA)).toBeDefined();
    expect(p.getByLabelText<HTMLTextAreaElement>('Sua pergunta').value).toBe('Por que a cerveja paga mais?');
  });
});

// ---------------------------------------------------------------------------
// Etapa 5: a conversa

describe('a conversa (etapa 5)', () => {
  it('manda a pergunta com o contexto do catálogo e mostra a resposta, quem respondeu, a simulação e o aviso', async () => {
    const { pedidos } = await montar('/catalogo', null);
    await abrirChat();
    await perguntar('Quero 20% de margem no chocolate');
    const p = painel();
    expect(await p.findByText(chatMargem.resposta)).toBeDefined();
    expect(p.getByText('Você')).toBeDefined();
    expect(p.getByText('Quero 20% de margem no chocolate')).toBeDefined();
    expect(p.getByText(quemRespondeu('roteiro'))).toBeDefined();
    expect(p.getByText(chatMargem.avisoSimulacao)).toBeDefined();
    expect(p.getByText(chatMargem.aviso)).toBeDefined();
    for (const premissa of chatMargem.premissas) {
      expect(p.getAllByText(premissa.nome).length).toBeGreaterThan(0);
    }
    const [pedido] = deRota(pedidos, 'POST /chat');
    const corpo = pedido?.corpo as CorpoDoChat;
    expect(corpo.mensagens).toEqual([{ papel: 'usuario', texto: 'Quero 20% de margem no chocolate' }]);
    expect(corpo.contexto?.cnpj).toBe(CNPJ_DEMO);
    expect(corpo.contexto?.regime).toBe(catalogoDaDemo.empresa.regimeAtual);
    expect(corpo.contexto?.itens.map((i) => i.id)).toEqual(catalogoDaDemo.itens.map((i) => i.id));
    expect(corpo.aceiteIa).toBeUndefined();
    // O campo volta vazio, pronto para a próxima.
    expect(p.getByLabelText<HTMLTextAreaElement>('Sua pergunta').value).toBe('');
  });

  it('a segunda pergunta leva a conversa de antes', async () => {
    const { pedidos } = await montar('/catalogo', null);
    await abrirChat();
    await perguntar('Quero 20% de margem no chocolate');
    await painel().findByText(chatMargem.resposta);
    await perguntar('E com 25%?');
    await waitFor(() => {
      expect(deRota(pedidos, 'POST /chat')).toHaveLength(2);
    });
    const corpo = deRota(pedidos, 'POST /chat')[1]?.corpo as CorpoDoChat;
    expect(corpo.mensagens.map((m) => m.papel)).toEqual(['usuario', 'assistente', 'usuario']);
    expect(corpo.mensagens[1]?.texto).toBe(chatMargem.resposta);
  });

  it('o texto da resposta é sempre texto: o HTML aparece como foi escrito, sem virar elemento', async () => {
    // Mudança no teste: a resposta gravada ganha um trecho em HTML.
    const comHtml = { ...chatMargem, resposta: '<img src=x onerror=alert(1)><b>negrito</b>' };
    await montar('/catalogo', null, { chat: [json(comHtml)] });
    await abrirChat();
    await perguntar('Oi');
    const texto = await painel().findByText('<img src=x onerror=alert(1)><b>negrito</b>');
    expect(texto.querySelector('img, b')).toBeNull();
  });

  it('diz por que veio do roteiro (avisoIa) e quantas perguntas à IA restam', async () => {
    await montar('/catalogo', null, { chat: [json(chatSemCota)], saude: saudeComIa });
    await abrirChat();
    await perguntar('Quero 20% de margem no chocolate');
    const p = painel();
    expect(await p.findByText(chatSemCota.avisoIa)).toBeDefined();
    expect(p.getByText(perguntasEmPalavras(0))).toBeDefined();
    expect(perguntasEmPalavras(1)).toBe('Resta 1 pergunta à IA hoje.');
    expect(perguntasEmPalavras(7)).toBe('Restam 7 perguntas à IA hoje.');
  });

  it('diz quem respondeu: o roteiro, o Claude ou outro provedor pelo nome', async () => {
    expect(quemRespondeu('roteiro')).toBe('Roteiro do ContaAI, sem IA');
    expect(quemRespondeu('claude')).toBe('IA (Claude, da Anthropic)');
    expect(quemRespondeu('outro')).toBe('IA (outro)');
    // Mudança no teste: o provedor da resposta gravada passa a ser o Claude (gravar uma resposta da IA teria custo).
    await montar('/catalogo', null, { chat: [json({ ...chatMargem, provedor: 'claude', perguntasRestantes: 9 })] });
    await abrirChat();
    await perguntar('Quero 20% de margem no chocolate');
    expect(await painel().findByText('IA (Claude, da Anthropic)')).toBeDefined();
    expect(painel().getByText('Restam 9 perguntas à IA hoje.')).toBeDefined();
  });

  it('a resposta segura do verificador vem com uma nota neutra, sem alerta', async () => {
    // Mudança no teste: a verificação da resposta gravada passa a ser a resposta segura.
    await montar('/catalogo', null, { chat: [json({ ...chatMargem, verificacao: 'resposta_segura' })] });
    await abrirChat();
    await perguntar('Quero 20% de margem no chocolate');
    const nota = await painel().findByText(NOTA_RESPOSTA_SEGURA);
    expect(nota.closest('[role="alert"]')).toBeNull();
  });

  it('nova conversa apaga a de antes', async () => {
    await montar('/catalogo', null);
    await abrirChat();
    await perguntar('Quero 20% de margem no chocolate');
    const p = painel();
    await p.findByText(chatMargem.resposta);
    fireEvent.click(p.getByRole('button', { name: 'Nova conversa' }));
    expect(p.queryByText(chatMargem.resposta)).toBeNull();
    expect(p.getByText('Nenhuma pergunta ainda. Clique num exemplo para perguntar:')).toBeDefined();
  });
});

// ---------------------------------------------------------------------------
// Etapa 6: o aviso do chat com IA

describe('o aviso do chat com IA (etapa 6)', () => {
  it('com o roteiro (a IA desligada), não há aviso: nada sai do ContaAI', async () => {
    await montar('/catalogo', null);
    const p = await abrirChat();
    await p.findByLabelText('Sua pergunta');
    expect(p.queryByText(TEXTO_AVISO_IA)).toBeNull();
    expect(p.queryByRole('checkbox')).toBeNull();
  });

  it('sem conta, a caixa vale só nesta conversa: marcada, o aceite vai no pedido; uma conversa nova a desmarca', async () => {
    const { pedidos } = await montar('/catalogo', null, { saude: saudeComIa, chat: [json(chatSemAceite), json(chatSemCota)] });
    const p = await abrirChat();
    expect(await p.findByText(TEXTO_AVISO_IA)).toBeDefined();
    await perguntar('Quero 20% de margem no chocolate');
    expect(await p.findByText(chatSemAceite.avisoIa)).toBeDefined();
    expect((deRota(pedidos, 'POST /chat')[0]?.corpo as CorpoDoChat).aceiteIa).toBeUndefined();

    fireEvent.click(p.getByRole('checkbox', { name: 'Aceito o envio à Anthropic nesta conversa' }));
    await perguntar('Quero 20% de margem no chocolate');
    await waitFor(() => {
      expect(deRota(pedidos, 'POST /chat')).toHaveLength(2);
    });
    expect((deRota(pedidos, 'POST /chat')[1]?.corpo as CorpoDoChat).aceiteIa).toBe(VERSAO_AVISO_IA);

    await p.findByText(chatSemCota.avisoIa);
    fireEvent.click(p.getByRole('button', { name: 'Nova conversa' }));
    expect(p.getByRole<HTMLInputElement>('checkbox', { name: 'Aceito o envio à Anthropic nesta conversa' }).checked).toBe(false);
  });

  it('na conta, o aceite é gravado (POST /conta/ia), e o chat não manda o aceite no pedido', async () => {
    const { pedidos } = await montar('/catalogo', contaDona as Conta, {
      saude: saudeComIa,
      chat: [json(chatContaSemCota)],
      rotas: { 'POST /conta/ia': () => json(contaComAceite) },
    });
    const p = await abrirChat();
    fireEvent.click(await p.findByRole('button', { name: 'Aceitar e responder com a IA' }));
    expect(await p.findByText(/Responde com a IA: você aceitou o envio à Anthropic/u)).toBeDefined();
    expect(p.getByRole('link', { name: 'Sua conta' }).getAttribute('href')).toBe('/conta');
    expect(deRota(pedidos, 'POST /conta/ia')[0]?.corpo).toEqual({ aceiteIa: VERSAO_AVISO_IA });
    expect(deRota(pedidos, 'POST /conta/ia')[0]?.comCookie).toBe(true);

    await perguntar('Quero 25% de margem no chocolate');
    await p.findByText(chatContaSemCota.resposta);
    const [pedido] = deRota(pedidos, 'POST /chat');
    expect(pedido?.comCookie).toBe(true);
    expect(pedido?.token).toBeNull();
    expect((pedido?.corpo as CorpoDoChat).aceiteIa).toBeUndefined();
    expect((pedido?.corpo as CorpoDoChat).contexto?.cnpj).toBe(CNPJ_CONTA);
  });

  it('gravado o aceite, uma região que já estava na tela diz isso, e o foco vai à pergunta (#202, C21-3)', async () => {
    let liberar: () => void = () => undefined;
    await montar('/catalogo', contaDona as Conta, {
      saude: saudeComIa,
      rotas: {
        'POST /conta/ia': () =>
          new Promise<Response>((resolver) => {
            liberar = () => {
              resolver(json(contaComAceite));
            };
          }),
      },
    });
    const p = await abrirChat();
    const botao = await p.findByRole('button', { name: 'Aceitar e responder com a IA' });
    const regiao = p.getAllByRole('status').find((s) => s.textContent === '');
    expect(regiao).toBeDefined();
    botao.focus();
    fireEvent.click(botao);
    // aria-disabled, e não disabled: o botão guarda o foco enquanto grava (R3-17).
    const gravando = await p.findByRole<HTMLButtonElement>('button', { name: 'Gravando…' });
    expect(gravando.disabled).toBe(false);
    expect(gravando.getAttribute('aria-disabled')).toBe('true');
    await act(async () => {
      await Promise.resolve();
      liberar();
    });
    expect(await p.findByText('Aceite gravado. O chat responde com a IA.')).toBe(regiao);
    await waitFor(() => {
      expect(document.activeElement).toBe(p.getByLabelText('Sua pergunta'));
    });
  });

  it('na conta com o aceite gravado, a caixa não aparece', async () => {
    await montar('/catalogo', contaComAceite as Conta, { saude: saudeComIa });
    const p = await abrirChat();
    expect(await p.findByText(/Responde com a IA/u)).toBeDefined();
    expect(p.queryByText(TEXTO_AVISO_IA)).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Etapa 7: os cartões das ações

describe('os cartões das ações (etapa 7)', () => {
  it('aplicar o preço grava o que o cartão mostra, só com o clique, e a página pede o catálogo de novo', async () => {
    const { pedidos } = await montar('/catalogo', null, {
      espaco: true,
      rotas: { 'POST /catalogo/chocolate-barra/preco': () => json(precoAplicadoDemo) },
    });
    await abrirChat();
    await perguntar('Quero 20% de margem no chocolate');
    const p = painel();
    const cartao = within((await p.findByRole('heading', { name: /^Preço de venda · Chocolate/u })).closest('section') as HTMLElement);
    expect(cartao.getByText('R$ 5,99')).toBeDefined();
    expect(cartao.getByText('R$ 5,67')).toBeDefined();
    expect(deRota(pedidos, 'POST /catalogo/chocolate-barra/preco')).toHaveLength(0);
    const antes = deRota(pedidos, 'GET /catalogo').length;

    // Etapa 8, #129: o cartão mostra o preço da meta; o campo começa vazio e grava o que a pessoa digitou.
    expect(cartao.getByLabelText<HTMLInputElement>('Seu novo preço').value).toBe('');
    expect(cartao.queryByRole('button', { name: /^Aplicar/u })).toBeNull();
    fireEvent.change(cartao.getByLabelText('Seu novo preço'), { target: { value: '5,79' } });
    const mudar = cartao.getByRole('button', { name: 'Mudar o preço' });
    mudar.focus();
    fireEvent.click(mudar);
    expect(await cartao.findByText('Preço mudado: R$ 5,79 por UN.')).toBeDefined();
    // O campo e o botão saem: o foco vai ao título do cartão, e não ao body (#202, C21-2).
    await waitFor(() => {
      expect(document.activeElement).toBe(cartao.getByRole('heading', { name: /^Preço de venda · Chocolate/u }));
    });
    // O "Preço mudado" é lido pelo role="log" da conversa, sem outra região viva dentro dele (#183).
    expect(p.getByRole('log').querySelectorAll('[role="alert"], [role="status"]')).toHaveLength(0);
    const [envio] = deRota(pedidos, 'POST /catalogo/chocolate-barra/preco');
    expect(envio?.corpo).toEqual({
      cnpj: CNPJ_DEMO,
      valorUnitario: '5.79',
    });
    // O pedido vai com o id do espaço, e nunca com o token da demonstração (issue #182).
    expect(envio?.espaco).toBe(ID_ESPACO);
    expect(envio?.token).toBeNull();
    await waitFor(() => {
      expect(deRota(pedidos, 'GET /catalogo').length).toBeGreaterThan(antes);
    });
  });

  it('na demonstração sem espaço próprio, o botão diz por quê e, no clique, oferece o espaço (C6)', async () => {
    const { pedidos } = await montar('/catalogo', null);
    await abrirChat();
    await perguntar('Quero 20% de margem no chocolate');
    const botao = await painel().findByRole('button', { name: 'Mudar o preço' });
    expect((botao as HTMLButtonElement).disabled).toBe(false);
    expect(painel().getAllByText(MOTIVO_DA_DEMONSTRACAO).length).toBeGreaterThan(0);
    fireEvent.click(botao);
    const criar = await painel().findByRole('button', { name: 'Criar meu espaço' });
    const aviso = criar.closest('.gravar__aviso') as HTMLElement;
    expect(aviso.textContent).toContain(MOTIVO_DA_DEMONSTRACAO);
    // Dentro da conversa, o aviso não abre outra região viva (#183): o role="log" já lê o que entra nele.
    expect(aviso.closest('[role="log"]')).not.toBeNull();
    expect(painel().getByRole('log').querySelectorAll('[role="alert"], [role="status"]')).toHaveLength(0);
    expect(pedidos.filter((p) => p.rota.endsWith('/preco'))).toHaveLength(0);
  });

  it('corrigir a classificação grava a escolhida', async () => {
    const { pedidos } = await montar('/catalogo', null, {
      espaco: true,
      chat: [json(chatCorrige)],
      rotas: { 'POST /catalogo/carne-bovina-kg/classificacao': () => json(precoAplicadoDemo) },
    });
    await abrirChat();
    await perguntar('Corrige a classificação da carne');
    const p = painel();
    const acao = chatCorrige.acoesPropostas[0];
    if (acao?.tipo !== 'corrigir_classificacao') {
      throw new Error('as fixtures da 3c-b mudaram: sem a ação da correção');
    }
    const [escolhida] = acao.candidatas;
    fireEvent.click(await p.findByRole('radio', { name: new RegExp(`^${escolhida?.cClassTrib ?? ''}`, 'u') }));
    const gravar = p.getByRole('button', { name: 'Gravar a classificação' });
    gravar.focus();
    fireEvent.click(gravar);
    expect(await p.findByText(`Classificação ${escolhida?.cClassTrib ?? ''} gravada.`)).toBeDefined();
    await waitFor(() => {
      expect(document.activeElement).toBe(p.getByRole('heading', { name: /^Classificação · /u }));
    });
    expect(deRota(pedidos, 'POST /catalogo/carne-bovina-kg/classificacao')[0]?.corpo).toEqual({
      cnpj: CNPJ_DEMO,
      cClassTrib: escolhida?.cClassTrib,
    });
  });

  it('confirmar a classificação abre o cadastro do item com a descrição, a NCM e a classificação', async () => {
    await montar('/catalogo', null, { espaco: true, chat: [json(chatCadastra)] });
    await abrirChat();
    await perguntar('Cadastra arroz polido, cerveja de malte e chocolate não recheado');
    const p = painel();
    const cartao = within((await p.findByRole('heading', { name: 'Classificação · chocolate não recheado' })).closest('section') as HTMLElement);
    // A NCM da cerveja (2203.00.00) tem Imposto Seletivo: o cadastro ainda não a aceita, e as opções dela ficam
    // desligadas. As outras candidatas da resposta gravada (malte, 1107) não têm, e ficam ligadas.
    const cerveja = within((p.getByRole('heading', { name: 'Classificação · cerveja de malte' })).closest('section') as HTMLElement);
    const comSeletivo = within(cerveja.getByText('2203.00.00').closest('fieldset') as HTMLElement);
    expect(comSeletivo.getAllByRole('radio').every((r) => (r as HTMLInputElement).disabled)).toBe(true);
    expect(cerveja.getAllByRole('radio').some((r) => !(r as HTMLInputElement).disabled)).toBe(true);

    const [primeira] = buscaChocolate.candidatos[0]?.classificacoes ?? [];
    fireEvent.click(cartao.getAllByRole('radio', { name: new RegExp(`^${primeira?.cClassTrib ?? ''}`, 'u') })[0] as HTMLElement);
    fireEvent.click(cartao.getByRole('button', { name: 'Cadastrar no catálogo…' }));
    const formulario = within(await screen.findByRole('dialog', { name: 'Cadastrar este item' }));
    expect(formulario.getByLabelText<HTMLInputElement>('Descrição do item').value).toBe('chocolate não recheado');
    expect(await formulario.findByText('1806.32.10', { exact: false })).toBeDefined();
    const marcada = formulario.getAllByRole('radio').find((r) => (r as HTMLInputElement).checked);
    expect((marcada as HTMLInputElement | undefined)?.value).toBe(primeira?.cClassTrib);
  });

  it('um item que saiu do catálogo não tem botão', async () => {
    // Mudança no teste: a ação aponta para um item que não está no catálogo gravado.
    const fora = { ...chatMargem, acoesPropostas: [{ ...ACAO_DEMO, itemId: 'item-que-saiu' }] };
    await montar('/catalogo', null, { espaco: true, chat: [json(fora)] });
    await abrirChat();
    await perguntar('Quero 20% de margem no chocolate');
    expect(await painel().findByText(FRASE_ITEM_FORA)).toBeDefined();
    expect(painel().queryByRole('button', { name: /^Aplicar/u })).toBeNull();
  });

  // #183, J-3: a frase "as ações aparecem quando o catálogo carregar" ficava para sempre se o catálogo tivesse falhado.
  it('com o catálogo que falhou, o cartão diz isso, e um só "Tentar de novo" traz as ações', async () => {
    let catalogoOk = false;
    await montar('/notas', null, {
      espaco: true,
      rotas: {
        'GET /catalogo': () =>
          catalogoOk
            ? json(catalogoDaDemo)
            : json(
                { type: 'about:blank', title: 'Service Unavailable', status: 503, detail: 'Catálogo fora do ar.' },
                503,
              ),
      },
    });
    await abrirChat();
    await perguntar('Quero 20% de margem no chocolate');
    const p = painel();
    expect(await p.findByText(FRASE_ACOES_SEM_CATALOGO)).toBeDefined();
    expect(p.queryByText('As ações aparecem quando o catálogo carregar.')).toBeNull();
    // Um "Tentar de novo" só, no topo do chat: o cartão da resposta só aponta para ele.
    const tentar = p.getAllByRole('button', { name: 'Tentar de novo' });
    expect(tentar).toHaveLength(1);
    expect(tentar[0]?.closest('[role="log"]')).toBeNull();
    catalogoOk = true;
    fireEvent.click(p.getByRole('button', { name: 'Tentar de novo' }));
    expect((await p.findAllByRole('heading', { name: /^Preço de venda · Chocolate/u })).length).toBeGreaterThan(0);
    expect(p.queryByText(FRASE_ACOES_SEM_CATALOGO)).toBeNull();
  });

  it('o contador sugere ao dono no lugar de aplicar (POST /sugestoes), com o preço e o motivo da proposta', async () => {
    const { pedidos } = await montar('/catalogo', contaContadora as Conta, {
      chat: [json(chatContaMargem)],
      rotas: { 'POST /sugestoes': () => json(sugestaoDoChat, 201) },
    });
    await abrirChat();
    await perguntar('Quero 25% de margem no chocolate');
    const p = painel();
    await p.findByText(chatContaMargem.resposta);
    expect(p.queryByRole('button', { name: /^Aplicar/u })).toBeNull();
    fireEvent.click(p.getByRole('button', { name: 'Sugerir ao dono' }));
    const dialogo = within(await screen.findByRole('dialog', { name: 'Sugerir o preço de venda' }));
    // Etapa 8, #129: o preço da meta vira a dica; o campo começa vazio, e quem digita é a pessoa.
    const campo = dialogo.getByLabelText<HTMLInputElement>('Preço sugerido por unidade');
    expect(campo.value).toBe('');
    expect(dialogo.getByText(/^Para voltar à meta: R\$ 6,05\./u)).toBeDefined();
    fireEvent.change(campo, { target: { value: ACAO_CONTA.valorUnitarioSugerido.replace('.', ',') } });
    expect(dialogo.getByLabelText<HTMLTextAreaElement>('Motivo').value).toBe(motivoDoPreco(ACAO_CONTA));
    fireEvent.click(dialogo.getByRole('button', { name: 'Enviar a sugestão' }));
    expect(await p.findByText(/Sugestão enviada para Chocolate ao leite 90 g/u)).toBeDefined();
    expect(deRota(pedidos, 'POST /sugestoes')[0]?.corpo).toEqual({
      cnpj: CNPJ_CONTA,
      itemId: ACAO_CONTA.itemId,
      motivo: motivoDoPreco(ACAO_CONTA),
      valorUnitario: ACAO_CONTA.valorUnitarioSugerido,
    });
    expect(deRota(pedidos, `POST /catalogo/${ACAO_CONTA.itemId}/preco`)).toHaveLength(0);
  });

  it('o contador vê as opções de um produto novo, mas não cadastra', async () => {
    await montar('/catalogo', contaContadora as Conta, { chat: [json(chatCadastra)] });
    await abrirChat();
    await perguntar('Cadastra arroz polido, cerveja de malte e chocolate não recheado');
    expect((await painel().findAllByText(FRASE_CONTADOR_NAO_CADASTRA)).length).toBe(3);
    expect(painel().queryByRole('button', { name: 'Cadastrar no catálogo…' })).toBeNull();
  });

  it('a dona aplica o preço na conta, com o cookie', async () => {
    const { pedidos } = await montar('/catalogo', contaDona as Conta, {
      chat: [json(chatContaMargem)],
      rotas: { [`POST /catalogo/${ACAO_CONTA.itemId}/preco`]: () => json(precoAplicadoConta) },
    });
    await abrirChat();
    await perguntar('Quero 25% de margem no chocolate');
    fireEvent.change(await painel().findByLabelText('Seu novo preço'), { target: { value: '6,05' } });
    fireEvent.click(painel().getByRole('button', { name: 'Mudar o preço' }));
    await painel().findByText('Preço mudado: R$ 6,05 por UN.');
    const [pedido] = deRota(pedidos, `POST /catalogo/${ACAO_CONTA.itemId}/preco`);
    expect(pedido?.comCookie).toBe(true);
    expect(pedido?.corpo).toEqual({ cnpj: CNPJ_CONTA, valorUnitario: ACAO_CONTA.valorUnitarioSugerido });
  });
});

// ---------------------------------------------------------------------------
// Etapa 8: os estados

describe('os estados do chat (etapa 8)', () => {
  it('na demonstração, o chat não pede o token: a pergunta sai sem ele e não há campo de token', async () => {
    // 2026-11-30: todo visitante usa a IA da instalação, dentro da cota do dia (backend, app/agente/cota.py).
    // Desde a issue #182, a tela nem tem mais o token: nenhum pedido o leva.
    const { pedidos } = await montar('/catalogo', null);
    await abrirChat();
    await perguntar('Quero 20% de margem no chocolate');
    const p = painel();
    expect(await p.findByText(chatMargem.resposta)).toBeDefined();
    expect(deRota(pedidos, 'POST /chat').map((x) => x.token)).toEqual([null]);
    expect(p.queryByLabelText('Token de acesso')).toBeNull();
  });

  it('429 espera o Retry-After com o botão desligado, e a pergunta volta ao campo', async () => {
    await montar('/catalogo', null, { chat: [json(erro429, 429, { 'Retry-After': '60' })] });
    await abrirChat();
    await perguntar('Quero 20% de margem no chocolate');
    const p = painel();
    expect(await p.findByText(erro429.detail)).toBeDefined();
    const botao = await p.findByRole('button', { name: /^Aguarde (1 min 00 s|59 s)$/u });
    expect((botao as HTMLButtonElement).getAttribute('aria-disabled')).toBe('true');
    expect(p.getByLabelText<HTMLTextAreaElement>('Sua pergunta').value).toBe('Quero 20% de margem no chocolate');
  });

  it('503 da IA mostra uma frase fixa (o detail é para quem opera) e deixa tentar de novo', async () => {
    const { pedidos } = await montar('/catalogo', null, { chat: [json(erroIa503, 503), json(chatMargem)] });
    await abrirChat();
    await perguntar('Quero 20% de margem no chocolate');
    const p = painel();
    expect(await p.findByText(FRASE_IA_FORA)).toBeDefined();
    expect(p.queryByText(erroIa503.detail)).toBeNull();
    fireEvent.click(p.getByRole('button', { name: 'Tentar de novo' }));
    expect(await p.findByText(chatMargem.resposta)).toBeDefined();
    expect(deRota(pedidos, 'POST /chat')).toHaveLength(2);
  });

  it('tentar de novo não apaga um rascunho novo', async () => {
    await montar('/catalogo', null, { chat: [json(erroIa503, 503), json(chatMargem)] });
    await abrirChat();
    await perguntar('Quero 20% de margem no chocolate');
    const p = painel();
    await p.findByText(FRASE_IA_FORA);
    fireEvent.change(p.getByLabelText('Sua pergunta'), { target: { value: 'Outra pergunta' } });
    fireEvent.click(p.getByRole('button', { name: 'Tentar de novo' }));
    await p.findByText(chatMargem.resposta);
    expect(p.getByText('Quero 20% de margem no chocolate')).toBeDefined();
    expect(p.getByLabelText<HTMLTextAreaElement>('Sua pergunta').value).toBe('Outra pergunta');
  });

  it('503 de um motor mostra o detail do backend', async () => {
    const motor = { type: '/problemas/motor-indisponivel', title: 'Motor indisponível', status: 503, detail: 'O motor de cálculo não respondeu.' };
    await montar('/catalogo', null, { chat: [json(motor, 503)] });
    await abrirChat();
    await perguntar('Calcula o impacto do meu carrinho');
    expect(await painel().findByText('O motor de cálculo não respondeu.')).toBeDefined();
    expect(painel().getByRole('button', { name: 'Tentar de novo' })).toBeDefined();
  });
});

// ---------------------------------------------------------------------------
// Etapa 9: Sua conta

describe('o aceite em Sua conta (etapa 9)', () => {
  it('mostra a versão e a data do aceite, e retirar volta ao roteiro', async () => {
    const { pedidos } = await montar('/conta', contaComAceite as Conta, {
      saude: saudeComIa,
      rotas: { 'POST /conta/ia/retirar': () => json(contaSemAceite) },
    });
    const secao = within((await screen.findByRole('heading', { name: 'Chat com IA' })).closest('section') as HTMLElement);
    expect(secao.getByText(/aviso de 28\/11\/2026/u)).toBeDefined();
    fireEvent.click(secao.getByRole('button', { name: 'Retirar o aceite' }));
    expect(await secao.findByText(FRASE_IA_RETIRADA)).toBeDefined();
    // O botão some com o aceite: o foco vai ao título da seção, e não ao body (#183, A-1).
    await waitFor(() => {
      expect(document.activeElement).toBe(secao.getByRole('heading', { name: 'Chat com IA' }));
    });
    expect(secao.getByText(/Sem aceite: o chat dá respostas prontas/u)).toBeDefined();
    expect(deRota(pedidos, 'POST /conta/ia/retirar')).toHaveLength(1);
    expect(deRota(pedidos, 'POST /conta/ia/retirar')[0]?.comCookie).toBe(true);
  });

  it('sem aceite, diz que o chat dá respostas prontas; o texto do aviso vem do GET /conta', async () => {
    await montar('/conta', contaDona as Conta);
    const secao = within((await screen.findByRole('heading', { name: 'Chat com IA' })).closest('section') as HTMLElement);
    expect(secao.getByText(/Sem aceite/u)).toBeDefined();
    expect(secao.getByText('No momento, o chat do ContaAI está sem IA: dá só respostas prontas.')).toBeDefined();
    expect(secao.getByText(contaDona.avisoIa)).toBeDefined();
    expect(secao.queryByRole('button', { name: 'Retirar o aceite' })).toBeNull();
  });
});
