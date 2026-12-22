// O alerta de margem por e-mail na tela (L6, #116; ADR 0023): o aceite em Sua conta e a página do descadastro.

import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App.tsx';
import { carregarSessao } from '../sessao/acoes.ts';
import type { Conta } from '../sessao/conta.ts';
import { reiniciarFocoDePagina } from '../shell/Pagina.tsx';
import { CONTA_DE_TESTE, SAUDE_REAL, json, sessaoDeTeste } from '../teste/sessaoDeTeste.ts';
import { FRASE_ALERTA_LIGADO, FRASE_ALERTA_RETIRADO } from './Conta.tsx';
import { FRASE_DESCADASTRADO, FRASE_SEM_CODIGO_DO_DESCADASTRO } from './Descadastro.tsx';
import { VERSAO_AVISO_EMAIL } from './legal.ts';

const CODIGO = 'd'.repeat(43);
const TITULO = 'Alerta de margem por e-mail';
const { aviso } = CONTA_DE_TESTE.alertaPorEmail;
const ACEITE = { versao: VERSAO_AVISO_EMAIL, aceitoEm: '2026-12-22T12:00:00Z' };
const DESLIGADO = CONTA_DE_TESTE;
const SEM_ACEITE: Conta = { ...CONTA_DE_TESTE, alertaPorEmail: { disponivel: true, aceite: null, aviso } };
const COM_ACEITE: Conta = { ...CONTA_DE_TESTE, alertaPorEmail: { disponivel: true, aceite: ACEITE, aviso } };
const NAO_ENTROU = { type: 'about:blank', title: 'Unauthorized', status: 401, detail: 'Entre com a sua conta.' };

beforeAll(() => {
  globalThis.scrollTo = vi.fn();
});

beforeEach(() => {
  reiniciarFocoDePagina();
});

afterEach(cleanup);

type Rotas = Record<string, () => Response>;

async function montar(caminho: string, conta: Conta | null, rotas: Rotas = {}, codigo?: string) {
  history.replaceState(null, '', caminho);
  const sessao = sessaoDeTeste((pedido) => {
    const rota = `${pedido.method} ${new URL(pedido.url).pathname}`;
    const especial = rotas[rota];
    if (especial) {
      return especial();
    }
    if (rota === 'GET /saude') {
      return json(SAUDE_REAL);
    }
    if (rota === 'GET /conta') {
      return conta === null ? json(NAO_ENTROU, 401) : json(conta);
    }
    throw new Error(`pedido inesperado: ${rota}`);
  });
  if (codigo !== undefined) {
    sessao.descadastro.guardar(codigo);
  }
  await carregarSessao(sessao);
  render(<App sessao={sessao} />);
  return { sessao, dePost: () => sessao.pedidos.filter((p) => p.method === 'POST') };
}

async function secao() {
  return within((await screen.findByRole('heading', { name: TITULO })).closest('section') as HTMLElement);
}

describe('o alerta por e-mail em Sua conta', () => {
  it('com o envio desligado e sem aceite, a seção não aparece', async () => {
    await montar('/conta', DESLIGADO);
    await screen.findByRole('heading', { name: 'Chat com IA' });
    expect(screen.queryByRole('heading', { name: TITULO })).toBeNull();
  });

  it('mostra o aviso antes do botão, e aceitar manda a versão dele', async () => {
    const { dePost } = await montar('/conta', SEM_ACEITE, { 'POST /conta/alerta-por-email': () => json(COM_ACEITE) });
    const s = await secao();
    expect(s.getByText(aviso)).toBeDefined();
    fireEvent.click(s.getByRole('button', { name: 'Aceitar e receber os alertas' }));
    expect(await s.findByText(FRASE_ALERTA_LIGADO)).toBeDefined();
    expect(await dePost()[0]?.clone().json()).toEqual({ aceite: VERSAO_AVISO_EMAIL });
    expect(s.getByText(/aviso de 22\/12\/2026/u)).toBeDefined();
    expect(s.getByRole('button', { name: 'Parar de receber' })).toBeDefined();
  });

  it('parar de receber retira o aceite, e o foco fica na seção', async () => {
    const { dePost } = await montar('/conta', COM_ACEITE, {
      'POST /conta/alerta-por-email/retirar': () => json(SEM_ACEITE),
    });
    const s = await secao();
    fireEvent.click(s.getByRole('button', { name: 'Parar de receber' }));
    expect(await s.findByText(FRASE_ALERTA_RETIRADO)).toBeDefined();
    await waitFor(() => {
      expect(document.activeElement).toBe(s.getByRole('heading', { name: TITULO }));
    });
    expect(dePost()).toHaveLength(1);
  });

  it('com o aceite e o envio desligado depois, ainda dá para retirar', async () => {
    await montar('/conta', { ...COM_ACEITE, alertaPorEmail: { disponivel: false, aceite: ACEITE, aviso } });
    const s = await secao();
    expect(s.getByText(/não está enviando e-mails/u)).toBeDefined();
    expect(s.getByRole('button', { name: 'Parar de receber' })).toBeDefined();
  });

  it('a frase do aceite some quando a conta muda por fora (o link do e-mail, noutra aba)', async () => {
    let conta = SEM_ACEITE;
    const { sessao } = await montar('/conta', SEM_ACEITE, {
      'POST /conta/alerta-por-email': () => json(COM_ACEITE),
      'GET /conta': () => json(conta),
    });
    const s = await secao();
    fireEvent.click(s.getByRole('button', { name: 'Aceitar e receber os alertas' }));
    await s.findByText(FRASE_ALERTA_LIGADO);
    conta = SEM_ACEITE;
    await act(() => sessao.conta.carregar(sessao.api, sessao.modo));
    expect(s.queryByText(FRASE_ALERTA_LIGADO)).toBeNull();
  });

  it('a falha aparece e o aceite não muda', async () => {
    await montar('/conta', SEM_ACEITE, {
      'POST /conta/alerta-por-email': () =>
        json({ type: 'about:blank', title: 'Conflict', status: 409, detail: 'O ContaAI ainda não envia e-mails.' }, 409),
    });
    const s = await secao();
    fireEvent.click(s.getByRole('button', { name: 'Aceitar e receber os alertas' }));
    expect(await s.findByText('O ContaAI ainda não envia e-mails.')).toBeDefined();
    expect(s.getByRole('button', { name: 'Aceitar e receber os alertas' })).toBeDefined();
  });
});

describe('a página do descadastro (/descadastro#código)', () => {
  it('sem entrar: abrir não muda nada; o clique descadastra, com o código e sem cookie', async () => {
    const { sessao, dePost } = await montar(
      '/descadastro',
      null,
      { 'POST /email/descadastrar': () => new Response(null, { status: 204 }) },
      CODIGO,
    );
    const botao = await screen.findByRole('button', { name: 'Parar de receber' });
    expect(dePost()).toHaveLength(0);
    fireEvent.click(botao);
    const frase = await screen.findByText(FRASE_DESCADASTRADO);
    await waitFor(() => {
      expect(document.activeElement).toBe(frase); // o botão sumiu: o foco não cai no body (#183, A-1)
    });
    const [pedido] = dePost();
    expect(new URL(pedido?.url ?? '').searchParams.get('codigo')).toBe(CODIGO);
    expect(pedido?.credentials).toBe('omit');
    expect(sessao.descadastro.obter()).toBeNull();
  });

  it('sem o código, explica e aponta para Sua conta', async () => {
    await montar('/descadastro', null);
    expect(await screen.findByText(FRASE_SEM_CODIGO_DO_DESCADASTRO)).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Parar de receber' })).toBeNull();
  });

  it('o código que não vale mais mostra a frase da API', async () => {
    await montar(
      '/descadastro',
      null,
      {
        'POST /email/descadastrar': () =>
          json({ type: 'about:blank', title: 'Not Found', status: 404, detail: 'Este link não vale mais.' }, 404),
      },
      CODIGO,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Parar de receber' }));
    expect(await screen.findByText('Este link não vale mais.')).toBeDefined();
  });

  it('um segundo link na mesma aba, depois do primeiro, pede o clique de novo', async () => {
    const { sessao, dePost } = await montar(
      '/descadastro',
      null,
      { 'POST /email/descadastrar': () => new Response(null, { status: 204 }) },
      CODIGO,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Parar de receber' }));
    await screen.findByText(FRASE_DESCADASTRADO);
    act(() => {
      sessao.descadastro.guardar('e'.repeat(43));
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Parar de receber' }));
    await screen.findByText(FRASE_DESCADASTRADO);
    expect(dePost().map((p) => new URL(p.url).searchParams.get('codigo'))).toEqual([CODIGO, 'e'.repeat(43)]);
  });

  it('a falha de um link não fica na tela do link seguinte', async () => {
    const { sessao } = await montar(
      '/descadastro',
      null,
      {
        'POST /email/descadastrar': () =>
          json({ type: 'about:blank', title: 'Not Found', status: 404, detail: 'Este link não vale mais.' }, 404),
      },
      CODIGO,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Parar de receber' }));
    await screen.findByText('Este link não vale mais.');
    act(() => {
      sessao.descadastro.guardar('e'.repeat(43));
    });
    expect(screen.queryByText('Este link não vale mais.')).toBeNull();
  });

  it('vale também para quem está com os termos antigos, e Sua conta fica em dia', async () => {
    let retirado = false;
    const { sessao } = await montar(
      '/descadastro',
      { ...COM_ACEITE, termosAtuais: false },
      {
        'POST /email/descadastrar': () => {
          retirado = true;
          return new Response(null, { status: 204 });
        },
        'GET /conta': () => json({ ...(retirado ? SEM_ACEITE : COM_ACEITE), termosAtuais: false }),
      },
      CODIGO,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Parar de receber' }));
    await screen.findByText(FRASE_DESCADASTRADO);
    await waitFor(() => {
      const conta = sessao.conta.obter();
      expect(conta.tipo === 'conectada' && conta.conta.alertaPorEmail.aceite).toBeNull();
    });
  });
});
