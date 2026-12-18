// A 3c-a (ADR 0019): o seletor de organização, as pessoas da organização, o convite, o painel do contador e as
// sugestões. O fetch é falso, com as respostas gravadas da API real (src/teste/fixtures/c3a-*: modo real, motores RR
// 1.7.2 e SN 1.0.2, contas fictícias no domínio .test, gravadas em 28/11/2026). O código do convite gravado foi trocado
// por um fixo do mesmo formato: o real só valia no banco temporário da gravação.

import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App.tsx';
import { carregarSessao } from '../sessao/acoes.ts';
import type { Conta } from '../sessao/conta.ts';
import { reiniciarFocoDePagina } from '../shell/Pagina.tsx';
import alertasDaDemo from '../teste/fixtures/alertas.json';
import alertasDaEmpresaNova from '../teste/fixtures/alertas-empresa-nova.json';
import buscaArroz from '../teste/fixtures/c3a-busca-10063021.json';
import carrinhoDaConta from '../teste/fixtures/c3a-carrinho.json';
import carteiraDaContadora from '../teste/fixtures/c3a-carteira-contadora.json';
import catalogoDaConta from '../teste/fixtures/c3a-catalogo.json';
import contaContadora from '../teste/fixtures/c3a-conta-contadora.json';
import contaContadoraAntes from '../teste/fixtures/c3a-conta-contadora-antes.json';
import contaContadoraPropria from '../teste/fixtures/c3a-conta-contadora-propria.json';
import contaDona from '../teste/fixtures/c3a-conta-dona.json';
import conviteAberto from '../teste/fixtures/c3a-convite-aberto.json';
import conviteCriado from '../teste/fixtures/c3a-convite-criado.json';
import convitesPendentes from '../teste/fixtures/c3a-convites.json';
import erroConvite404 from '../teste/fixtures/c3a-erro-convite-404.json';
import erroJaDecidida from '../teste/fixtures/c3a-erro-ja-decidida-409.json';
import integrantes from '../teste/fixtures/c3a-integrantes.json';
import sugestaoAceita from '../teste/fixtures/c3a-sugestao-aceita.json';
import sugestaoClassificacao from '../teste/fixtures/c3a-sugestao-classificacao.json';
import sugestaoPreco from '../teste/fixtures/c3a-sugestao-preco.json';
import sugestaoRecusada from '../teste/fixtures/c3a-sugestao-recusada.json';
import sugestoesPendentes from '../teste/fixtures/c3a-sugestoes.json';
import carrinhoDaDemo from '../teste/fixtures/carrinho-simples_tradicional.json';
import catalogoDaDemo from '../teste/fixtures/catalogo.json';
import carteiraMock from '../../../backend/app/mocks/contador-painel.json';
import notasDaEmpresaNova from '../teste/fixtures/notas-empresa-nova.json';
import { NO_CATALOGO, SAUDE_MOCK, SAUDE_REAL, json } from '../teste/sessaoDeTeste.ts';
import { sessaoDeTeste } from '../teste/sessaoDeTeste.ts';
import { situacaoDaEmpresa } from './Contador.tsx';
import { FRASE_SEM_CODIGO } from './Convite.tsx';
import { TITULO_NOVOS_TERMOS } from './NovosTermos.tsx';
import { FRASE_DO_MOTIVO } from './Sugestoes.tsx';

const CODIGO = conviteCriado.codigo;
const CNPJ = catalogoDaConta.empresa.cnpj;
function itemDaNcm(ncm: string) {
  const item = catalogoDaConta.itens.find((i) => i.ncm === ncm);
  if (item === undefined) {
    throw new Error(`as fixtures da 3c-a mudaram: sem o item da NCM ${ncm}`);
  }
  return item;
}
const CHOCOLATE = itemDaNcm('18063210');
const ARROZ = itemDaNcm('10063021');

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
  url: string;
  corpo: unknown;
  comCookie: boolean;
}

type Rotas = Record<string, (pedido: Pedido) => Response | Promise<Response>>;

interface Opcoes {
  rotas?: Rotas;
  /** O código do convite já lido do endereço (sessao/convite.ts). */
  convite?: string;
  modo?: 'real' | 'mock';
}

/** Monta o app no caminho pedido, com a conta (ou sem, null) e as respostas gravadas. */
async function montar(caminho: string, conta: Conta | null, { rotas = {}, convite, modo = 'real' }: Opcoes = {}) {
  history.replaceState(null, '', caminho);
  const pedidos: Pedido[] = [];
  let contaAtual = conta;
  const sessao = sessaoDeTeste(async (req) => {
    const url = new URL(req.url);
    const texto = req.method === 'GET' ? '' : await req.clone().text();
    const pedido: Pedido = {
      rota: `${req.method} ${url.pathname}`,
      url: req.url,
      corpo: texto === '' ? null : (JSON.parse(texto) as unknown),
      comCookie: req.credentials !== 'omit',
    };
    pedidos.push(pedido);
    const especial = rotas[pedido.rota];
    if (especial) {
      const resposta = await especial(pedido);
      if (resposta.ok && ['POST /conta/organizacao', 'POST /convites/aceitar', 'POST /organizacao/sair'].includes(pedido.rota)) {
        contaAtual = (await resposta.clone().json()) as Conta;
      }
      return resposta;
    }
    switch (pedido.rota) {
      case 'GET /saude':
        return json(modo === 'real' ? SAUDE_REAL : SAUDE_MOCK);
      case 'GET /conta':
        return contaAtual === null
          ? json({ type: 'about:blank', title: 'Unauthorized', status: 401, detail: 'Entre com a sua conta.' }, 401)
          : json(contaAtual);
      case 'POST /conta/organizacao':
        contaAtual = contaContadoraPropria as Conta;
        return json(contaAtual);
      case 'GET /catalogo':
        return json(pedido.comCookie ? catalogoDaConta : catalogoDaDemo);
      case 'POST /carrinho/calcular':
        return json(JSON.stringify(pedido.corpo).includes(CHOCOLATE.id) ? carrinhoDaConta : carrinhoDaDemo);
      case 'GET /alertas':
        return json(pedido.comCookie ? alertasDaEmpresaNova : alertasDaDemo);
      case 'GET /notas':
        return json(notasDaEmpresaNova);
      case 'GET /sugestoes':
        return json(sugestoesPendentes);
      case 'GET /organizacao/integrantes':
        return json(integrantes);
      case 'GET /organizacao/convites':
        return json(convitesPendentes);
      case 'POST /organizacao/convites':
        return json(conviteCriado, 201);
      case 'GET /contador/painel':
        return pedido.comCookie ? json(carteiraDaContadora) : json(carteiraMock, 200, { 'X-ContaAI-Mock': '1' });
      case 'POST /convites/abrir':
        return json(conviteAberto);
      case 'POST /convites/aceitar':
        contaAtual = contaContadora as Conta;
        return json(contaAtual);
      case 'GET /busca/ncm':
        return json(buscaArroz);
      case 'POST /sugestoes':
        return json(JSON.stringify(pedido.corpo).includes('cClassTrib') ? sugestaoClassificacao : sugestaoPreco, 201);
      default:
        if (/^POST \/sugestoes\/[0-9a-f]{32}\/aceitar$/u.test(pedido.rota)) {
          return json(sugestaoAceita);
        }
        if (/^POST \/sugestoes\/[0-9a-f]{32}\/recusar$/u.test(pedido.rota)) {
          return json(sugestaoRecusada);
        }
        return json({ type: 'about:blank', title: 'Not Found', status: 404 }, 404);
    }
  });
  if (convite !== undefined) {
    sessao.convite.guardar(convite);
  }
  render(<App sessao={sessao} />);
  await act(() => carregarSessao(sessao));
  return { sessao, pedidos };
}

const principal = () => within(screen.getByRole('main'));
const barra = () => within(screen.getByRole('banner'));
const rotas = (pedidos: Pedido[]) => pedidos.map((p) => p.rota);
const deRota = (pedidos: Pedido[], rota: string) => pedidos.filter((p) => p.rota === rota);

function abrirMenu() {
  fireEvent.click(barra().getByRole('button', { name: /^Conta:/u }));
  const botao = barra().getByRole('button', { name: /^Conta:/u });
  return within(document.getElementById(botao.getAttribute('aria-controls') ?? '') as HTMLElement);
}

// ---------------------------------------------------------------------------
// Etapa 5: o seletor de organização

describe('o seletor de organização (etapa 5)', () => {
  it('o menu diz a organização e o papel, e lista as outras com o papel e as empresas', async () => {
    await montar('/painel', contaContadora as Conta);
    const menu = abrirMenu();
    expect(menu.getByText('Mercearia Exemplo · Contador (só sugere)')).toBeDefined();
    const outra = menu.getByRole('button', { name: /Escritório Contábil Exemplo/u });
    expect(outra.textContent).toContain('Dono · Sem empresa');
    // A organização da sessão não aparece entre as outras.
    expect(menu.queryByRole('button', { name: /^Mercearia Exemplo/u })).toBeNull();
    expect(menu.getByRole('link', { name: 'Pessoas da organização' }).getAttribute('href')).toBe('/organizacao');
  });

  it('com uma organização só, o menu não mostra o seletor', async () => {
    await montar('/painel', contaDona as Conta);
    const menu = abrirMenu();
    expect(menu.queryByText('Trocar de organização')).toBeNull();
  });

  it('trocar pede POST /conta/organizacao, e a página passa aos dados da outra (sem pedir os da anterior)', async () => {
    const { pedidos } = await montar('/catalogo', contaContadora as Conta);
    await principal().findByText(CHOCOLATE.descricao);
    pedidos.length = 0;
    fireEvent.click(abrirMenu().getByRole('button', { name: /Escritório Contábil Exemplo/u }));
    await principal().findByRole('heading', { level: 2, name: /Sua organização ainda não tem empresa|Cadastre a empresa/u });
    expect(deRota(pedidos, 'POST /conta/organizacao')[0]?.corpo).toEqual({ organizacao: contaContadoraPropria.organizacao.id });
    expect(rotas(pedidos)).not.toContain('GET /catalogo');
    expect(principal().queryByText(CHOCOLATE.descricao)).toBeNull();
    expect(location.pathname).toBe('/catalogo');
  });

  it('a falha da troca diz a frase da API, e a organização continua a mesma', async () => {
    const { sessao } = await montar('/painel', contaContadora as Conta, {
      rotas: {
        'POST /conta/organizacao': () =>
          json({ type: 'about:blank', title: 'Too Many Requests', status: 429, detail: 'Muitas tentativas. Aguarde.' }, 429, {
            'Retry-After': '30',
          }),
      },
    });
    const menu = abrirMenu();
    fireEvent.click(menu.getByRole('button', { name: /Escritório Contábil Exemplo/u }));
    expect(await menu.findByText('Muitas tentativas. Aguarde.')).toBeDefined();
    const estado = sessao.conta.obter();
    expect(estado.tipo === 'conectada' && estado.conta.organizacao.nome).toBe('Mercearia Exemplo');
  });
});

// ---------------------------------------------------------------------------
// Etapa 6: as pessoas da organização

describe('as pessoas da organização (etapa 6)', () => {
  it('o dono vê os integrantes e os convites pendentes, com os e-mails como texto', async () => {
    const { pedidos } = await montar('/organizacao', contaDona as Conta);
    expect(screen.getByRole('heading', { level: 1, name: 'Pessoas da organização' })).toBeDefined();
    const lista = within(principal().getByRole('region', { name: 'Integrantes' }));
    expect(await lista.findByText('contadora@exemplo.test')).toBeDefined();
    expect(lista.getByText(/Dono · você/u)).toBeDefined();
    const pendentes = within(principal().getByRole('region', { name: 'Convites pendentes' }));
    expect(await pendentes.findByText('contadora@exemplo.test')).toBeDefined();
    expect(rotas(pedidos)).toEqual(expect.arrayContaining(['GET /organizacao/integrantes', 'GET /organizacao/convites']));
    // Nenhum pedido de dado da empresa: a página só fala da organização.
    expect(rotas(pedidos)).not.toContain('GET /catalogo');
  });

  it('convidar confere o e-mail e o papel antes de enviar', async () => {
    const { pedidos } = await montar('/organizacao', contaDona as Conta);
    const secao = within(principal().getByRole('region', { name: 'Convidar alguém' }));
    fireEvent.click(secao.getByRole('button', { name: 'Criar o convite' }));
    expect(secao.getByText('Escolha o papel da pessoa.')).toBeDefined();
    fireEvent.change(secao.getByLabelText('E-mail da pessoa'), { target: { value: 'sem-arroba' } });
    fireEvent.click(secao.getByRole('radio', { name: /^Contador/u }));
    fireEvent.click(secao.getByRole('button', { name: 'Criar o convite' }));
    expect(secao.getByLabelText('E-mail da pessoa').getAttribute('aria-invalid')).toBe('true');
    expect(deRota(pedidos, 'POST /organizacao/convites')).toHaveLength(0);
  });

  it('criado, o link aparece uma vez com copiar; o código não vai em nenhum endereço; "Pronto" o tira da tela', async () => {
    const { pedidos } = await montar('/organizacao', contaDona as Conta);
    const secao = within(principal().getByRole('region', { name: 'Convidar alguém' }));
    fireEvent.change(secao.getByLabelText('E-mail da pessoa'), { target: { value: ' contadora@exemplo.test ' } });
    fireEvent.click(secao.getByRole('radio', { name: /^Contador/u }));
    fireEvent.click(secao.getByRole('button', { name: 'Criar o convite' }));
    const link = `${location.origin}/convite#${CODIGO}`;
    expect(await secao.findByText(link)).toBeDefined();
    expect(secao.getByText(conviteCriado.aviso)).toBeDefined();
    expect(secao.getByRole('button', { name: 'Copiar o link' })).toBeDefined();
    expect(deRota(pedidos, 'POST /organizacao/convites')[0]?.corpo).toEqual({
      email: 'contadora@exemplo.test',
      papel: 'contador',
    });
    // A lista dos pendentes é pedida de novo, sem o código.
    await waitFor(() => {
      expect(deRota(pedidos, 'GET /organizacao/convites').length).toBeGreaterThan(1);
    });
    for (const p of pedidos) {
      expect(p.url).not.toContain(CODIGO);
    }
    fireEvent.click(secao.getByRole('button', { name: 'Pronto' }));
    expect(screen.queryByText(link)).toBeNull();
    expect(document.body.textContent).not.toContain(CODIGO);
  });

  it('cancelar o convite pede o cancelamento pelo id, no caminho', async () => {
    const { pedidos } = await montar('/organizacao', contaDona as Conta, {
      rotas: { [`POST /organizacao/convites/${convitesPendentes.convites[0]?.id ?? ''}/cancelar`]: () => new Response(null, { status: 204 }) },
    });
    const pendentes = within(principal().getByRole('region', { name: 'Convites pendentes' }));
    fireEvent.click(await pendentes.findByRole('button', { name: 'Cancelar o convite, contadora@exemplo.test' }));
    await waitFor(() => {
      expect(rotas(pedidos)).toContain(`POST /organizacao/convites/${convitesPendentes.convites[0]?.id ?? ''}/cancelar`);
    });
  });

  it('tirar alguém pede a confirmação na linha; só então o pedido sai', async () => {
    const contadora = integrantes.integrantes.find((i) => !i.voce);
    const rota = `POST /organizacao/integrantes/${contadora?.id ?? ''}/remover`;
    const { pedidos } = await montar('/organizacao', contaDona as Conta, {
      rotas: { [rota]: () => new Response(null, { status: 204 }) },
    });
    const lista = within(principal().getByRole('region', { name: 'Integrantes' }));
    // A contadora não recebe a posse: só um membro.
    await lista.findByText('contadora@exemplo.test');
    expect(lista.queryByRole('button', { name: /^Passar a posse…/u })).toBeNull();
    fireEvent.click(lista.getByRole('button', { name: 'Tirar da organização…, contadora@exemplo.test' }));
    expect(deRota(pedidos, rota)).toHaveLength(0);
    expect(lista.getByText(/O acesso desta pessoa à organização/u)).toBeDefined();
    fireEvent.click(lista.getByRole('button', { name: 'Tirar da organização, contadora@exemplo.test' }));
    await waitFor(() => {
      expect(deRota(pedidos, rota)).toHaveLength(1);
    });
  });

  it('passar a posse a um membro: confirmada, a conta é lida de novo e a página passa ao que o membro vê', async () => {
    const membro = { id: 'd'.repeat(32), email: 'membro@exemplo.test', papel: 'membro', desde: '2026-11-28T18:45:00Z', voce: false };
    const comMembro = { integrantes: [...integrantes.integrantes, membro] };
    const virouMembro = { ...contaDona, organizacao: { ...contaDona.organizacao, papel: 'membro' } };
    let posse = false;
    const { pedidos } = await montar('/organizacao', contaDona as Conta, {
      rotas: {
        'GET /organizacao/integrantes': () => json(comMembro),
        'POST /organizacao/posse': () => {
          posse = true;
          return new Response(null, { status: 204 });
        },
        'GET /conta': () => json(posse ? virouMembro : contaDona),
      },
    });
    const lista = within(principal().getByRole('region', { name: 'Integrantes' }));
    fireEvent.click(await lista.findByRole('button', { name: 'Passar a posse…, membro@exemplo.test' }));
    fireEvent.click(lista.getByRole('button', { name: 'Passar a posse, membro@exemplo.test' }));
    expect(await principal().findByText('Só o dono da organização convida, vê e tira as pessoas e passa a posse.')).toBeDefined();
    expect(deRota(pedidos, 'POST /organizacao/posse')[0]?.corpo).toEqual({ integrante: membro.id });
    expect(principal().queryByRole('region', { name: 'Integrantes' })).toBeNull();
    // A lista some com a confirmação: o foco vai ao título que fica, "A organização", e não ao body (#183, B-2).
    await waitFor(() => {
      expect(document.activeElement).toBe(principal().getByRole('heading', { name: 'A organização' }));
    });
  });

  it('quem não é dono não pede as listas e vê quem administra', async () => {
    const { pedidos } = await montar('/organizacao', contaContadora as Conta);
    expect(principal().getByText('Só o dono da organização convida, vê e tira as pessoas e passa a posse.')).toBeDefined();
    expect(rotas(pedidos)).not.toContain('GET /organizacao/integrantes');
    expect(rotas(pedidos)).not.toContain('GET /organizacao/convites');
    expect(principal().queryByRole('region', { name: 'Convidar alguém' })).toBeNull();
  });

  it('a contadora sai da organização do cliente, com a confirmação, e vai ao Painel da que sobra', async () => {
    const { pedidos } = await montar('/organizacao', contaContadora as Conta, {
      rotas: { 'POST /organizacao/sair': () => json(contaContadoraPropria) },
    });
    const sair = within(principal().getByRole('region', { name: 'Sair da organização' }));
    fireEvent.click(sair.getByRole('button', { name: 'Sair da organização…' }));
    expect(deRota(pedidos, 'POST /organizacao/sair')).toHaveLength(0);
    fireEvent.click(sair.getByRole('button', { name: 'Sair de Mercearia Exemplo' }));
    await waitFor(() => {
      expect(location.pathname).toBe('/painel');
    });
    expect(deRota(pedidos, 'POST /organizacao/sair')).toHaveLength(1);
  });

  it('com uma organização só, a página diz como deixar o ContaAI e não oferece sair', async () => {
    await montar('/organizacao', contaDona as Conta);
    const sair = within(principal().getByRole('region', { name: 'Sair da organização' }));
    expect(sair.getByText(/Esta é a sua única organização/u)).toBeDefined();
    expect(sair.queryByRole('button')).toBeNull();
  });

  it('sem conta, a página pede para entrar', async () => {
    const { pedidos } = await montar('/organizacao', null);
    expect(principal().getByText('Entre para ver as pessoas da organização.')).toBeDefined();
    expect(rotas(pedidos)).toEqual(['GET /saude', 'GET /conta']);
  });
});

// ---------------------------------------------------------------------------
// Etapa 7: abrir o convite

describe('abrir o convite (etapa 7)', () => {
  it('sem o código, a página pede o link completo e não chama a API', async () => {
    const { pedidos } = await montar('/convite', contaContadoraAntes as Conta);
    expect(principal().getByText(FRASE_SEM_CODIGO)).toBeDefined();
    expect(rotas(pedidos)).toEqual(['GET /saude', 'GET /conta']);
  });

  it('sem sessão, pede para entrar com o e-mail convidado ou criar a conta, e guarda o código na aba', async () => {
    const { sessao, pedidos } = await montar('/convite', null, { convite: CODIGO });
    expect(principal().getByText(/O convite é para uma conta do ContaAI com o e-mail/u)).toBeDefined();
    expect(principal().getByRole('link', { name: 'Entrar' }).getAttribute('href')).toBe('/entrar');
    expect(principal().getByRole('link', { name: 'Criar conta' }).getAttribute('href')).toBe('/criar-conta');
    expect(sessao.convite.obter()).toBe(CODIGO);
    expect(rotas(pedidos)).not.toContain('POST /convites/abrir');
  });

  it('quem já entrou e abre Entrar com um convite na aba volta ao convite', async () => {
    await montar('/entrar', contaContadoraAntes as Conta, { convite: CODIGO });
    await waitFor(() => {
      expect(location.pathname).toBe('/convite');
    });
  });

  it('com a sessão, mostra quem convida e o papel; aceitar entra na organização e vai ao Contador', async () => {
    const { sessao, pedidos } = await montar('/convite', contaContadoraAntes as Conta, { convite: CODIGO });
    expect(await principal().findByRole('heading', { level: 2, name: 'Mercearia Exemplo convida você' })).toBeDefined();
    expect(principal().getByText(/Contador \(só sugere\)\. Vê os dados da empresa e só sugere/u)).toBeDefined();
    expect(deRota(pedidos, 'POST /convites/abrir')[0]?.corpo).toEqual({ codigo: CODIGO });
    fireEvent.click(principal().getByRole('button', { name: 'Aceitar o convite' }));
    await waitFor(() => {
      expect(location.pathname).toBe('/contador');
    });
    expect(deRota(pedidos, 'POST /convites/aceitar')[0]?.corpo).toEqual({ codigo: CODIGO });
    expect(sessao.convite.obter()).toBeNull();
    for (const p of pedidos) {
      expect(p.url).not.toContain(CODIGO);
    }
  });

  it('o 404 diz a frase da API e esquece o código', async () => {
    const { sessao } = await montar('/convite', contaContadoraAntes as Conta, {
      convite: CODIGO,
      rotas: { 'POST /convites/abrir': () => json(erroConvite404, 404) },
    });
    expect(await principal().findByText(erroConvite404.detail)).toBeDefined();
    expect(sessao.convite.obter()).toBeNull();
    expect(principal().queryByRole('button', { name: 'Aceitar o convite' })).toBeNull();
  });

  it('a falha ao abrir o convite tenta de novo, e o botão diz que está tentando (revisão da L4, R3-11)', async () => {
    let lidas = 0;
    let liberar: () => void = () => undefined;
    const segunda = new Promise<void>((resolver) => {
      liberar = resolver;
    });
    const { sessao } = await montar('/convite', contaContadoraAntes as Conta, {
      convite: CODIGO,
      rotas: {
        'POST /convites/abrir': async () => {
          lidas += 1;
          if (lidas === 1) {
            return json({ type: 'about:blank', title: 'x', status: 503, detail: 'Fora do ar.' }, 503);
          }
          await segunda;
          return json(conviteAberto);
        },
      },
    });
    expect(await principal().findByText('Fora do ar.')).toBeDefined();
    fireEvent.click(principal().getByRole('button', { name: 'Tentar de novo' }));
    const tentando = await principal().findByRole('button', { name: 'Tentando…' });
    fireEvent.click(tentando);
    expect(lidas).toBe(2);
    liberar();
    expect(await principal().findByRole('button', { name: 'Aceitar o convite' })).toBeDefined();
    expect(sessao.convite.obter()).toBe(CODIGO);
  });

  it('"Agora não" esquece o código, vai ao Painel e não aceita nada', async () => {
    const { sessao, pedidos } = await montar('/convite', contaContadoraAntes as Conta, { convite: CODIGO });
    fireEvent.click(await principal().findByRole('button', { name: 'Agora não' }));
    expect(location.pathname).toBe('/painel');
    expect(sessao.convite.obter()).toBeNull();
    expect(rotas(pedidos)).not.toContain('POST /convites/aceitar');
  });

  it('com os termos antigos, o novo aceite vem antes, e o código continua guardado', async () => {
    const antiga = { ...contaContadoraAntes, termosAtuais: false } as Conta;
    const { sessao, pedidos } = await montar('/convite', antiga, { convite: CODIGO });
    expect(screen.getByRole('heading', { level: 1, name: TITULO_NOVOS_TERMOS })).toBeDefined();
    expect(sessao.convite.obter()).toBe(CODIGO);
    expect(rotas(pedidos)).not.toContain('POST /convites/abrir');
  });

  it('o nome da organização vem como texto, nunca como HTML', async () => {
    await montar('/convite', contaContadoraAntes as Conta, {
      convite: CODIGO,
      rotas: { 'POST /convites/abrir': () => json({ ...conviteAberto, organizacao: '<img src=x onerror=alert(1)>' }) },
    });
    expect(await principal().findByRole('heading', { level: 2, name: '<img src=x onerror=alert(1)> convida você' })).toBeDefined();
    expect(document.querySelector('img')).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Etapa 8: o painel do contador

describe('o painel do contador (etapa 8)', () => {
  it('na demonstração, a carteira de exemplo: só a Distribuidora Serra Azul abre o Painel', async () => {
    const { pedidos } = await montar('/contador', null, { modo: 'mock' });
    const tabela = within(await principal().findByRole('table'));
    expect(tabela.getAllByRole('row')).toHaveLength(1 + carteiraMock.empresas.length);
    expect(tabela.getAllByRole('button', { name: /^Abrir o Painel, /u })).toHaveLength(1);
    // #183, J-2: o botão diz de qual empresa é, para quem lista os botões com o leitor de tela.
    expect(
      tabela.getByRole('button', { name: 'Abrir o Painel, Distribuidora Serra Azul EPP (fictícia)' }),
    ).toBeDefined();
    const serraAzul = tabela.getByText('Distribuidora Serra Azul EPP (fictícia)').closest('tr') as HTMLElement;
    fireEvent.click(within(serraAzul).getByRole('button', { name: /^Abrir o Painel, /u }));
    expect(location.pathname).toBe('/painel');
    expect(deRota(pedidos, 'GET /contador/painel')[0]?.comCookie).toBe(false);
  });

  it('a caixa de entrada: a faixa do topo soma a carteira, e cada linha diz a situação em palavras', async () => {
    await montar('/contador', null, { modo: 'mock' });
    const resumo = await principal().findByRole('region', { name: 'Resumo da carteira' });
    const comAlerta = carteiraMock.empresas.filter((e) => e.alertasAbertos > 0).length;
    const abertos = carteiraMock.empresas.reduce((soma, e) => soma + e.alertasAbertos, 0);
    const celula = (rotulo: string) => within(resumo).getByText(rotulo).closest('div') as HTMLElement;
    expect(within(celula('Empresas')).getByText(String(carteiraMock.empresas.length))).toBeDefined();
    expect(within(celula('Precisam de você')).getByText(String(comAlerta))).toBeDefined();
    expect(within(celula('Alertas abertos')).getByText(String(abertos))).toBeDefined();
    expect(situacaoDaEmpresa({ alertasAbertos: 0 })).toBe('Em dia');
    expect(situacaoDaEmpresa({ alertasAbertos: 1 })).toBe('1 alerta aberto');
    expect(situacaoDaEmpresa({ alertasAbertos: 3 })).toBe('3 alertas abertos');
  });

  it('na própria organização, sem empresa, a contadora vê a carteira dos clientes (não a primeira vez)', async () => {
    await montar('/contador', contaContadoraPropria as Conta);
    const tabela = within(await principal().findByRole('table'));
    const linha = tabela.getByText('Mercearia Exemplo Ltda').closest('tr') as HTMLElement;
    expect(within(linha).getByText('Mercearia Exemplo')).toBeDefined();
    expect(within(linha).getByText('Contador (só sugere)')).toBeDefined();
    expect(principal().queryByText('Cadastre a empresa para começar')).toBeNull();
  });

  it('"Abrir o Painel" de outra organização troca a organização da sessão e vai ao Painel', async () => {
    const { pedidos } = await montar('/contador', contaContadoraPropria as Conta, {
      rotas: { 'POST /conta/organizacao': () => json(contaContadora) },
    });
    const tabela = within(await principal().findByRole('table'));
    fireEvent.click(tabela.getByRole('button', { name: /^Abrir o Painel, /u }));
    await waitFor(() => {
      expect(location.pathname).toBe('/painel');
    });
    expect(deRota(pedidos, 'POST /conta/organizacao')[0]?.corpo).toEqual({
      organizacao: carteiraDaContadora.empresas[0]?.organizacao,
    });
  });

  it('na mesma organização, abre sem trocar', async () => {
    const { pedidos } = await montar('/contador', contaContadora as Conta);
    fireEvent.click(await principal().findByRole('button', { name: /^Abrir o Painel, /u }));
    expect(location.pathname).toBe('/painel');
    expect(rotas(pedidos)).not.toContain('POST /conta/organizacao');
  });

  it('sem empresa na carteira, diz como um cliente a põe lá', async () => {
    await montar('/contador', contaContadoraAntes as Conta, {
      rotas: { 'GET /contador/painel': () => json({ empresas: [], aviso: carteiraDaContadora.aviso }) },
    });
    expect(await principal().findByText('Nenhuma empresa na carteira ainda.')).toBeDefined();
  });
});

// ---------------------------------------------------------------------------
// Etapa 9: as sugestões

describe('as sugestões do contador (etapa 9)', () => {
  it('a contadora vê as pendentes na linha do item, esperando o dono ou um membro', async () => {
    await montar('/catalogo', contaContadora as Conta);
    const linha = (await principal().findByText(ARROZ.descricao, NO_CATALOGO)).closest('tr') as HTMLElement;
    const sugestoes = linha.nextElementSibling as HTMLElement;
    expect(sugestoes.textContent).toContain('Sugestão do contador');
    expect(sugestoes.textContent).toContain(sugestaoClassificacao.motivo);
    expect(within(sugestoes).getByText('Esperando o dono ou um membro aceitar ou recusar.')).toBeDefined();
    expect(within(sugestoes).queryByRole('button', { name: /^Aceitar/u })).toBeNull();
  });

  it('sugerir o preço confere o motivo e o preço, e envia com o CNPJ e o item', async () => {
    const { pedidos } = await montar('/catalogo', contaContadora as Conta);
    const linha = (await principal().findByText(CHOCOLATE.descricao, NO_CATALOGO)).closest('tr') as HTMLElement;
    fireEvent.click(within(linha).getByRole('button', { name: /^Sugerir preço, /u }));
    const dialogo = within(screen.getByRole('dialog', { name: 'Sugerir o preço de venda' }));
    fireEvent.click(dialogo.getByRole('button', { name: 'Enviar a sugestão' }));
    expect(dialogo.getByText(FRASE_DO_MOTIVO)).toBeDefined();
    expect(deRota(pedidos, 'POST /sugestoes')).toHaveLength(0);

    fireEvent.change(dialogo.getByLabelText('Preço sugerido por unidade'), { target: { value: '4,49' } });
    fireEvent.change(dialogo.getByLabelText('Motivo'), { target: { value: `  ${sugestaoPreco.motivo}  ` } });
    const antes = deRota(pedidos, 'GET /sugestoes').length;
    fireEvent.click(dialogo.getByRole('button', { name: 'Enviar a sugestão' }));
    expect(await principal().findByText(/Sugestão enviada para Chocolate ao leite 90 g/u)).toBeDefined();
    expect(deRota(pedidos, 'POST /sugestoes')[0]?.corpo).toEqual({
      cnpj: CNPJ,
      itemId: CHOCOLATE.id,
      valorUnitario: '4.49',
      motivo: sugestaoPreco.motivo,
    });
    await waitFor(() => {
      expect(deRota(pedidos, 'GET /sugestoes').length).toBeGreaterThan(antes);
    });
    // Nada é gravado direto no catálogo.
    expect(rotas(pedidos).some((r) => /\/catalogo\/.+\/(preco|classificacao)$/u.test(r))).toBe(false);
  });

  it('sugerir a classificação oferece só as válidas para a NCM e envia a escolhida', async () => {
    const { pedidos } = await montar('/catalogo', contaContadora as Conta);
    const linha = (await principal().findByText(ARROZ.descricao, NO_CATALOGO)).closest('tr') as HTMLElement;
    fireEvent.click(within(linha).getByRole('button', { name: /^Sugerir classificação, /u }));
    const dialogo = within(screen.getByRole('dialog', { name: 'Sugerir a classificação' }));
    const opcoes = await dialogo.findAllByRole('radio');
    const validas = buscaArroz.candidatos[0]?.classificacoes.map((c) => c.cClassTrib) ?? [];
    expect(opcoes.map((o) => o.getAttribute('value'))).toEqual(validas);
    // A atual não se escolhe.
    expect(opcoes.find((o) => o.getAttribute('value') === ARROZ.cClassTrib)).toHaveProperty('disabled', true);
    fireEvent.click(dialogo.getByRole('radio', { name: /^200038/u }));
    fireEvent.change(dialogo.getByLabelText('Motivo'), { target: { value: sugestaoClassificacao.motivo } });
    fireEvent.click(dialogo.getByRole('button', { name: 'Enviar a sugestão' }));
    await waitFor(() => {
      expect(deRota(pedidos, 'POST /sugestoes')).toHaveLength(1);
    });
    expect(deRota(pedidos, 'POST /sugestoes')[0]?.corpo).toEqual({
      cnpj: CNPJ,
      itemId: ARROZ.id,
      cClassTrib: '200038',
      motivo: sugestaoClassificacao.motivo,
    });
  });

  it('a dona aceita na linha do item: o pedido leva o CNPJ, e o catálogo e as sugestões são pedidos de novo', async () => {
    const { pedidos } = await montar('/catalogo', contaDona as Conta);
    const linha = (await principal().findByText(CHOCOLATE.descricao, NO_CATALOGO)).closest('tr') as HTMLElement;
    const sugestoes = within(linha.nextElementSibling as HTMLElement);
    expect(sugestoes.getByText(/preço de venda de R\$\s4,49 por UN \(hoje R\$\s4,20\)/u)).toBeDefined();
    const catalogos = deRota(pedidos, 'GET /catalogo').length;
    fireEvent.click(sugestoes.getByRole('button', { name: /^Aceitar, preço de R\$\s4,49 para Chocolate/u }));
    expect(await principal().findByText('Sugestão aceita: Chocolate ao leite 90 g passou a ter o preço sugerido.')).toBeDefined();
    expect(deRota(pedidos, `POST /sugestoes/${sugestaoPreco.id}/aceitar`)[0]?.corpo).toEqual({ cnpj: CNPJ });
    await waitFor(() => {
      expect(deRota(pedidos, 'GET /catalogo').length).toBeGreaterThan(catalogos);
    });
  });

  it('a dona recusa: nada muda no item', async () => {
    const { pedidos } = await montar('/catalogo', contaDona as Conta);
    const linha = (await principal().findByText(ARROZ.descricao, NO_CATALOGO)).closest('tr') as HTMLElement;
    fireEvent.click(within(linha.nextElementSibling as HTMLElement).getByRole('button', { name: /^Recusar, classificação \d{6} para Arroz/u }));
    expect(await principal().findByText('Sugestão recusada: Arroz tipo 1, pacote 5 kg não mudou.')).toBeDefined();
    expect(deRota(pedidos, `POST /sugestoes/${sugestaoClassificacao.id}/recusar`)[0]?.corpo).toEqual({ cnpj: CNPJ });
  });

  it('a sugestão já decidida (409) diz a frase da API', async () => {
    await montar('/catalogo', contaDona as Conta, {
      rotas: { [`POST /sugestoes/${sugestaoPreco.id}/aceitar`]: () => json(erroJaDecidida, 409) },
    });
    const linha = (await principal().findByText(CHOCOLATE.descricao, NO_CATALOGO)).closest('tr') as HTMLElement;
    fireEvent.click(within(linha.nextElementSibling as HTMLElement).getByRole('button', { name: /^Aceitar, preço de R\$\s4,49 para Chocolate/u }));
    expect(await principal().findByText(erroJaDecidida.detail)).toBeDefined();
  });

  it('o motivo e o autor vêm como texto, nunca como HTML', async () => {
    const perigosa = { ...sugestaoPreco, motivo: '<img src=x onerror=alert(1)>', autor: '<b>x</b>@exemplo.test' };
    await montar('/catalogo', contaDona as Conta, {
      rotas: { 'GET /sugestoes': () => json({ ...sugestoesPendentes, sugestoes: [perigosa] }) },
    });
    const linha = (await principal().findByText(CHOCOLATE.descricao, NO_CATALOGO)).closest('tr') as HTMLElement;
    expect((linha.nextElementSibling as HTMLElement).textContent).toContain('<img src=x onerror=alert(1)>');
    expect(document.querySelector('main img, main b')).toBeNull();
  });

  it('o Painel da dona conta as pendentes, com o caminho ao Catálogo', async () => {
    await montar('/painel', contaDona as Conta);
    const aviso = await principal().findByText(/2 sugestões do contador esperam a decisão de quem edita a empresa\./u);
    expect(within(aviso).getByRole('link', { name: 'Ver no Catálogo' }).getAttribute('href')).toBe('/catalogo');
  });

  it('o Painel da contadora conta as dela que esperam', async () => {
    await montar('/painel', contaContadora as Conta);
    expect(await principal().findByText(/2 sugestões suas esperam o dono ou um membro decidir\./u)).toBeDefined();
  });

  it('X-3 (#183): no Painel, as sugestões que não carregaram avisam, como no Catálogo', async () => {
    const falha = { type: 'about:blank', title: 'Service Unavailable', status: 503, detail: 'Fora do ar.' };
    await montar('/painel', contaDona as Conta, { rotas: { 'GET /sugestoes': () => json(falha, 503) } });
    // No Painel, lida na fila (role="status"): a falha que interrompe é a do cálculo (#183).
    const aviso = await principal().findByText(/^Não foi possível carregar as sugestões do contador\./u, {
      selector: '[role="status"]',
    });
    expect(within(aviso.parentElement as HTMLElement).getByRole('button', { name: 'Tentar de novo' })).toBeDefined();
  });

  it('no Painel, a recarga das sugestões que falha avisa e mantém a contagem (revisão da L4, R3-1)', async () => {
    let lidas = 0;
    const { sessao } = await montar('/painel', contaDona as Conta, {
      rotas: {
        'GET /sugestoes': () => {
          lidas += 1;
          return lidas === 1
            ? json(sugestoesPendentes)
            : json({ type: 'about:blank', title: 'x', status: 503, detail: 'Fora do ar.' }, 503);
        },
      },
    });
    await principal().findByText(/2 sugestões do contador esperam/u);
    act(() => {
      sessao.mudancas.avisar();
    });
    expect(await principal().findByText(/^Não foi possível atualizar as sugestões do contador/u)).toBeDefined();
    expect(principal().getByText(/2 sugestões do contador esperam/u)).toBeDefined();
  });

  it('na demonstração, nenhuma sugestão é pedida', async () => {
    const { pedidos } = await montar('/catalogo', null);
    await principal().findByRole('table', { name: /^Catálogo no/u });
    expect(rotas(pedidos)).not.toContain('GET /sugestoes');
    expect(principal().queryByRole('button', { name: /^Sugerir preço, /u })).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// #183: a nova tentativa dá sinal, a recarga que falhou não fica escondida, a espera do 429 vale ao cancelar

describe('a conta que não pôde ser conferida (revisão da L4, R3-15)', () => {
  const FRASE = /^Não foi possível conferir a sua conta, e por isso nenhum dado aparece aqui\./u;
  const contaForaDoAr = () => json({ type: 'about:blank', title: 'x', status: 503, detail: 'Fora do ar.' }, 503);

  it.each(['/painel', '/catalogo', '/regime', '/notas', '/clientes', '/contador'])(
    '%s: diz isso e não mostra os dados fictícios no lugar dos da empresa',
    async (caminho) => {
      const { pedidos } = await montar(caminho, contaDona as Conta, { rotas: { 'GET /conta': contaForaDoAr } });
      expect(principal().getByText(FRASE)).toBeDefined();
      // Um pedido de dados que saísse um instante depois também reprova.
      await act(async () => {
        await new Promise((resolver) => setTimeout(resolver, 0));
      });
      expect(rotas(pedidos)).toEqual(['GET /saude', 'GET /conta']);
      expect(screen.queryByText(/a empresa, as notas e o cliente são fictícios/u)).toBeNull();
      expect(barra().getByText('Conta não conferida')).toBeDefined();
      expect(barra().queryByRole('button', { name: /Criar meu espaço/u })).toBeNull();
      expect(barra().queryByRole('button', { name: 'Chat' })).toBeNull();
    },
  );

  it('"Tentar de novo" com a conta de volta mostra os dados da empresa', async () => {
    let fora = true;
    await montar('/painel', contaDona as Conta, {
      rotas: { 'GET /conta': () => (fora ? contaForaDoAr() : json(contaDona)) },
    });
    fora = false;
    fireEvent.click(principal().getByRole('button', { name: 'Tentar de novo' }));
    expect(await principal().findByText(/2 sugestões do contador esperam/u)).toBeDefined();
    expect(principal().queryByText(FRASE)).toBeNull();
  });

  it('a demonstração só aparece se a pessoa a escolhe, e a faixa continua a oferecer a conta', async () => {
    const { sessao, pedidos } = await montar('/painel', contaDona as Conta, { rotas: { 'GET /conta': contaForaDoAr } });
    fireEvent.click(principal().getByRole('link', { name: 'Explorar a demonstração' }));
    expect(await principal().findByLabelText('Seu novo preço')).toBeDefined();
    expect(deRota(pedidos, 'GET /catalogo')[0]?.comCookie).toBe(false);
    expect(screen.getByText(/fictícios\. Não foi possível conferir a sua conta\./u)).toBeDefined();
    // Uma nova falha ao conferir não desfaz a escolha.
    await act(() => sessao.conta.carregar(sessao.api, sessao.modo));
    expect(principal().queryByText(FRASE)).toBeNull();
  });
});

const foraDoAr = () =>
  json({ type: 'about:blank', title: 'Service Unavailable', status: 503, detail: 'O serviço está fora do ar.' }, 503);

describe('estados de falha das telas (#183)', () => {
  it('Organização: o convite cancelado e a recarga que falha avisam, com a lista de antes na tela', async () => {
    const id = convitesPendentes.convites[0]?.id ?? '';
    let lidas = 0;
    await montar('/organizacao', contaDona as Conta, {
      rotas: {
        [`POST /organizacao/convites/${id}/cancelar`]: () => new Response(null, { status: 204 }),
        'GET /organizacao/convites': () => {
          lidas += 1;
          return lidas === 1 ? json(convitesPendentes) : foraDoAr();
        },
      },
    });
    const pendentes = within(principal().getByRole('region', { name: 'Convites pendentes' }));
    fireEvent.click(await pendentes.findByRole('button', { name: 'Cancelar o convite, contadora@exemplo.test' }));
    expect(await pendentes.findByText(/Não foi possível atualizar\./u)).toBeDefined();
    expect(pendentes.getByText('contadora@exemplo.test')).toBeDefined();
  });

  it('Organização: cancelar o convite com 429 espera o Retry-After e desliga o botão', async () => {
    const id = convitesPendentes.convites[0]?.id ?? '';
    const { pedidos } = await montar('/organizacao', contaDona as Conta, {
      rotas: {
        [`POST /organizacao/convites/${id}/cancelar`]: () =>
          json({ type: 'about:blank', title: 'Too Many Requests', status: 429, detail: 'Muitas tentativas.' }, 429, {
            'Retry-After': '30',
          }),
      },
    });
    const pendentes = within(principal().getByRole('region', { name: 'Convites pendentes' }));
    fireEvent.click(await pendentes.findByRole('button', { name: 'Cancelar o convite, contadora@exemplo.test' }));
    expect(await pendentes.findByText('Muitas tentativas.')).toBeDefined();
    const botao = pendentes.getByRole<HTMLButtonElement>('button', { name: /^Aguarde \d+ s, contadora@exemplo\.test$/u });
    // aria-disabled, e não disabled: o botão não perde o foco de quem clicou (#183).
    expect(botao.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(botao);
    expect(deRota(pedidos, `POST /organizacao/convites/${id}/cancelar`)).toHaveLength(1);
  });

  it('Organização: "Tentar de novo" com o pedido a caminho mostra "Tentando…"', async () => {
    let lidas = 0;
    let liberar: (r: Response) => void = () => undefined;
    await montar('/organizacao', contaDona as Conta, {
      rotas: {
        'GET /organizacao/convites': () => {
          lidas += 1;
          return lidas === 1
            ? foraDoAr()
            : new Promise<Response>((resolver) => {
                liberar = resolver;
              });
        },
      },
    });
    const pendentes = within(principal().getByRole('region', { name: 'Convites pendentes' }));
    fireEvent.click(await pendentes.findByRole('button', { name: 'Tentar de novo' }));
    expect(await pendentes.findByRole('button', { name: 'Tentando…' })).toBeDefined();
    await act(async () => {
      liberar(json(convitesPendentes));
      await Promise.resolve();
    });
    expect(await pendentes.findByText('contadora@exemplo.test')).toBeDefined();
  });

  it('Contador: "Tentar de novo" com o pedido a caminho mostra "Tentando…"', async () => {
    let lidas = 0;
    await montar('/contador', contaContadora as Conta, {
      rotas: {
        'GET /contador/painel': () => {
          lidas += 1;
          return lidas === 1 ? foraDoAr() : new Promise<Response>(() => undefined);
        },
      },
    });
    fireEvent.click(await principal().findByRole('button', { name: 'Tentar de novo' }));
    expect(await principal().findByRole('button', { name: 'Tentando…' })).toBeDefined();
  });
});

// ---------------------------------------------------------------------------
// #183, parte 2: o foco não se perde quando o botão some, e o que aparece é anunciado

describe('foco e anúncios na Organização (#183)', () => {
  it('B-1: criado o convite, o foco vai a "Copiar o link", e a região já na tela diz que foi criado', async () => {
    await montar('/organizacao', contaDona as Conta);
    const secao = within(principal().getByRole('region', { name: 'Convidar alguém' }));
    const status = secao.getByRole('status');
    expect(status.textContent).toBe('');
    fireEvent.change(secao.getByLabelText('E-mail da pessoa'), { target: { value: 'contadora@exemplo.test' } });
    fireEvent.click(secao.getByRole('radio', { name: /^Contador/u }));
    fireEvent.click(secao.getByRole('button', { name: 'Criar o convite' }));
    const copiar = await secao.findByRole('button', { name: 'Copiar o link' });
    await waitFor(() => {
      expect(document.activeElement).toBe(copiar);
    });
    expect(secao.getAllByRole('status')).toContain(status);
    // A validade e que o link não volta: quem só ouve não lê o quadro em volta do botão (#202, C21-6).
    expect(status.textContent).toMatch(
      /^Convite criado para contadora@exemplo\.test\. Vale até .+\. Copie o link e mande à pessoa: ele não aparece de novo\.$/u,
    );
  });

  it('M-1: o e-mail do convite tem o teclado de e-mail e não começa com maiúscula', async () => {
    await montar('/organizacao', contaDona as Conta);
    const campo = principal().getByLabelText('E-mail da pessoa');
    expect(campo.getAttribute('inputmode')).toBe('email');
    expect(campo.getAttribute('autocapitalize')).toBe('off');
  });

  it('B-2: a confirmação de tirar recebe o foco; Cancelar o devolve ao botão que a abriu', async () => {
    await montar('/organizacao', contaDona as Conta);
    const lista = within(principal().getByRole('region', { name: 'Integrantes' }));
    fireEvent.click(await lista.findByRole('button', { name: 'Tirar da organização…, contadora@exemplo.test' }));
    const pergunta = lista.getByText(/O acesso desta pessoa à organização/u);
    // A pergunta focada diz quem sai, e nenhum grupo em volta a repete como nome (#202, C21-7).
    expect(pergunta.textContent).toMatch(/^Tirar contadora@exemplo\.test\?/u);
    expect(lista.queryByRole('group')).toBeNull();
    await waitFor(() => {
      expect(document.activeElement).toBe(pergunta);
    });
    fireEvent.click(lista.getByRole('button', { name: 'Cancelar' }));
    await waitFor(() => {
      expect(document.activeElement).toBe(lista.getByRole('button', { name: 'Tirar da organização…, contadora@exemplo.test' }));
    });
  });

  it('B-2: tirada a pessoa, o foco vai ao título "Integrantes"', async () => {
    const contadora = integrantes.integrantes.find((i) => !i.voce);
    const semEla = { integrantes: integrantes.integrantes.filter((i) => i.voce) };
    let tirada = false;
    await montar('/organizacao', contaDona as Conta, {
      rotas: {
        [`POST /organizacao/integrantes/${contadora?.id ?? ''}/remover`]: () => {
          tirada = true;
          return new Response(null, { status: 204 });
        },
        'GET /organizacao/integrantes': () => json(tirada ? semEla : integrantes),
      },
    });
    const lista = within(principal().getByRole('region', { name: 'Integrantes' }));
    fireEvent.click(await lista.findByRole('button', { name: 'Tirar da organização…, contadora@exemplo.test' }));
    const tirar = lista.getByRole('button', { name: 'Tirar da organização, contadora@exemplo.test' });
    tirar.focus();
    fireEvent.click(tirar);
    const titulo = lista.getByRole('heading', { name: 'Integrantes' });
    await waitFor(() => {
      expect(document.activeElement).toBe(titulo);
    });
  });

  it('cancelar o convite: o botão guarda o foco enquanto cancela, e o título o recebe quando a linha sai', async () => {
    const id = convitesPendentes.convites[0]?.id ?? '';
    let cancelado = false;
    let liberar: () => void = () => undefined;
    await montar('/organizacao', contaDona as Conta, {
      rotas: {
        [`POST /organizacao/convites/${id}/cancelar`]: () =>
          new Promise<Response>((resolver) => {
            liberar = () => {
              cancelado = true;
              resolver(new Response(null, { status: 204 }));
            };
          }),
        'GET /organizacao/convites': () => json(cancelado ? { convites: [] } : convitesPendentes),
      },
    });
    const pendentes = within(principal().getByRole('region', { name: 'Convites pendentes' }));
    const botao = await pendentes.findByRole('button', { name: 'Cancelar o convite, contadora@exemplo.test' });
    botao.focus();
    fireEvent.click(botao);
    const cancelando = await pendentes.findByRole('button', { name: 'Cancelando…, contadora@exemplo.test' });
    expect(cancelando.getAttribute('aria-disabled')).toBe('true');
    expect(document.activeElement).toBe(cancelando);
    await act(async () => {
      liberar();
      await Promise.resolve();
    });
    const titulo = pendentes.getByRole('heading', { name: 'Convites pendentes' });
    await waitFor(() => {
      expect(document.activeElement).toBe(titulo);
    });
  });

  it('cancelado o convite, a região já na tela diz qual, e a linha não oferece cancelar de novo (#202, C21-1)', async () => {
    const id = convitesPendentes.convites[0]?.id ?? '';
    let lidas = 0;
    let liberar: () => void = () => undefined;
    const { pedidos } = await montar('/organizacao', contaDona as Conta, {
      rotas: {
        [`POST /organizacao/convites/${id}/cancelar`]: () => new Response(null, { status: 204 }),
        'GET /organizacao/convites': () => {
          lidas += 1;
          return lidas === 1
            ? json(convitesPendentes)
            : new Promise<Response>((resolver) => {
                liberar = () => {
                  resolver(json({ convites: [] }));
                };
              });
        },
      },
    });
    const pendentes = within(principal().getByRole('region', { name: 'Convites pendentes' }));
    const botao = await pendentes.findByRole('button', { name: /^Cancelar o convite/u });
    const regiao = pendentes.getByRole('status');
    expect(regiao.textContent).toBe('');
    fireEvent.click(botao);
    await waitFor(() => {
      expect(regiao.textContent).toBe('Convite para contadora@exemplo.test cancelado.');
    });
    const cancelado = pendentes.getByRole('button', { name: 'Cancelado, contadora@exemplo.test' });
    expect(cancelado.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(cancelado);
    await waitFor(() => {
      expect(lidas).toBe(2); // a lista nova foi pedida e ainda não chegou
    });
    await act(async () => {
      liberar();
      await Promise.resolve();
    });
    expect(await pendentes.findByText('Nenhum convite pendente.')).toBeDefined();
    expect(deRota(pedidos, `POST /organizacao/convites/${id}/cancelar`)).toHaveLength(1);
  });

  it('tirada a pessoa, a região já na tela diz quem, e a linha não volta a mostrar os botões (#202, C21-1)', async () => {
    const contadora = integrantes.integrantes.find((i) => !i.voce);
    let lidas = 0;
    await montar('/organizacao', contaDona as Conta, {
      rotas: {
        [`POST /organizacao/integrantes/${contadora?.id ?? ''}/remover`]: () => new Response(null, { status: 204 }),
        'GET /organizacao/integrantes': () => {
          lidas += 1;
          return lidas === 1 ? json(integrantes) : new Promise<Response>(() => undefined);
        },
      },
    });
    const lista = within(principal().getByRole('region', { name: 'Integrantes' }));
    fireEvent.click(await lista.findByRole('button', { name: /^Tirar da organização…/u }));
    const regiao = lista.getByRole('status');
    expect(regiao.textContent).toBe('');
    fireEvent.click(lista.getByRole('button', { name: /^Tirar da organização,/u }));
    await waitFor(() => {
      expect(regiao.textContent).toBe('contadora@exemplo.test saiu da organização.');
    });
    expect(lista.getByText('Saiu da organização')).toBeDefined();
    expect(lista.queryByRole('button')).toBeNull();
  });
});

describe('foco nas sugestões, no Contador e na conta não conferida (#202)', () => {
  it('tirada a pessoa, a linha não volta a oferecer, mesmo se a lista recarregou durante o pedido (C21-1)', async () => {
    const contadora = integrantes.integrantes.find((i) => !i.voce);
    let lidas = 0;
    let liberar: () => void = () => undefined;
    await montar('/organizacao', contaDona as Conta, {
      rotas: {
        [`POST /organizacao/integrantes/${contadora?.id ?? ''}/remover`]: () =>
          new Promise<Response>((resolver) => {
            liberar = () => {
              resolver(new Response(null, { status: 204 }));
            };
          }),
        'GET /organizacao/integrantes': () => {
          lidas += 1;
          return lidas <= 2 ? json(integrantes) : new Promise<Response>(() => undefined);
        },
      },
    });
    const lista = within(principal().getByRole('region', { name: 'Integrantes' }));
    fireEvent.click(await lista.findByRole('button', { name: /^Tirar da organização…/u }));
    fireEvent.click(lista.getByRole('button', { name: /^Tirar da organização,/u }));
    // Enquanto o pedido não volta, um convite criado recarrega as listas.
    const secao = within(principal().getByRole('region', { name: 'Convidar alguém' }));
    fireEvent.change(secao.getByLabelText('E-mail da pessoa'), { target: { value: 'contadora@exemplo.test' } });
    fireEvent.click(secao.getByRole('radio', { name: /^Contador/u }));
    fireEvent.click(secao.getByRole('button', { name: 'Criar o convite' }));
    await secao.findByRole('button', { name: 'Copiar o link' });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(lidas).toBe(2);
    await act(async () => {
      liberar();
      await Promise.resolve();
    });
    expect(await lista.findByText('Saiu da organização')).toBeDefined();
    expect(lista.queryByRole('button')).toBeNull();
  });

  it('aceita a sugestão, o botão guarda o foco enquanto grava e, quando a linha sai, o título o recebe (R3-16)', async () => {
    let aceita = false;
    let liberar: () => void = () => undefined;
    await montar('/catalogo', contaDona as Conta, {
      rotas: {
        [`POST /sugestoes/${sugestaoPreco.id}/aceitar`]: () =>
          new Promise<Response>((resolver) => {
            liberar = () => {
              aceita = true;
              resolver(json(sugestaoAceita));
            };
          }),
        'GET /sugestoes': () =>
          json(
            aceita
              ? { ...sugestoesPendentes, sugestoes: sugestoesPendentes.sugestoes.filter((s) => s.id !== sugestaoPreco.id) }
              : sugestoesPendentes,
          ),
      },
    });
    const botao = await principal().findByRole('button', { name: /^Aceitar, preço de/u });
    botao.focus();
    fireEvent.click(botao);
    const gravando = await principal().findByRole<HTMLButtonElement>('button', { name: /^Gravando…, preço de/u });
    expect(gravando.disabled).toBe(false);
    expect(gravando.getAttribute('aria-disabled')).toBe('true');
    expect(document.activeElement).toBe(gravando);
    await act(async () => {
      liberar();
      await Promise.resolve();
    });
    await waitFor(() => {
      expect(principal().queryByRole('button', { name: /preço de/u })).toBeNull();
      expect(document.activeElement?.tagName).toBe('H2');
    });
  });

  it('decidida a sugestão, a linha não a oferece de novo até a lista nova chegar (#202)', async () => {
    let lidas = 0;
    const rota = `POST /sugestoes/${sugestaoPreco.id}/aceitar`;
    const { pedidos } = await montar('/catalogo', contaDona as Conta, {
      rotas: {
        'GET /sugestoes': () => {
          lidas += 1;
          return lidas === 1 ? json(sugestoesPendentes) : new Promise<Response>(() => undefined);
        },
      },
    });
    fireEvent.click(await principal().findByRole('button', { name: /^Aceitar, preço de/u }));
    await principal().findByText(/^Sugestão aceita:/u);
    expect(principal().queryByRole('button', { name: /^Aceitar, preço de/u })).toBeNull();
    for (const botao of principal().getAllByRole('button', { name: /, preço de/u })) {
      expect(botao.getAttribute('aria-disabled')).toBe('true');
      fireEvent.click(botao);
    }
    expect(deRota(pedidos, rota)).toHaveLength(1);
    // A sugestão do outro item continua a poder ser decidida.
    const outra = principal().getByRole('button', { name: /^Aceitar, classificação/u });
    expect(outra.getAttribute('aria-disabled')).toBeNull();
  });

  it('Contador: "Abrir o Painel" guarda o foco enquanto troca de organização (R3-17)', async () => {
    const { pedidos } = await montar('/contador', contaContadoraPropria as Conta, {
      rotas: { 'POST /conta/organizacao': () => new Promise<Response>(() => undefined) },
    });
    const [botao] = await principal().findAllByRole<HTMLButtonElement>('button', { name: /^Abrir o Painel/u });
    botao?.focus();
    fireEvent.click(botao as HTMLButtonElement);
    const abrindo = await principal().findByRole<HTMLButtonElement>('button', { name: /^Abrindo…/u });
    expect(abrindo.disabled).toBe(false);
    expect(abrindo.getAttribute('aria-disabled')).toBe('true');
    expect(document.activeElement).toBe(abrindo);
    fireEvent.click(abrindo);
    await waitFor(() => {
      expect(deRota(pedidos, 'POST /conta/organizacao')).toHaveLength(1);
    });
  });

  it.each(['/painel', '/conta'])(
    '%s: "Tentar de novo" que falha outra vez leva o foco ao título, e a falha é um alerta',
    async (caminho) => {
      const { pedidos } = await montar(caminho, contaDona as Conta, { rotas: { 'GET /conta': foraDoAr } });
      const botao = await principal().findByRole('button', { name: 'Tentar de novo' });
      botao.focus();
      fireEvent.click(botao);
      await waitFor(() => {
        expect(deRota(pedidos, 'GET /conta')).toHaveLength(2);
        expect(principal().getByRole('alert').textContent).toMatch(/^Não foi possível conferir a sua conta/u);
        expect(document.activeElement).toBe(principal().getByRole('heading', { level: 1 }));
      });
    },
  );
});
