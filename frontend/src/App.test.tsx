import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App.tsx';
import { AVISO_LEGAL } from './shell/aviso.ts';
import { reiniciarFocoDePagina } from './shell/Pagina.tsx';
import { DESCRICAO_ESPACO } from './shell/StatusSessao.tsx';
import { ROTAS, ROTAS_PUBLICAS, ROTA_DOS_CLIENTES, destinosDaLateral } from './shell/rotas.ts';
import carteiraMock from '../../backend/app/mocks/contador-painel.json';
import { SAUDE_MOCK, SAUDE_REAL, json, sessaoDeTeste, type Responder } from './teste/sessaoDeTeste.ts';

const ID = '0123456789abcdef0123456789abcdef';

beforeAll(() => {
  // O jsdom não implementa showModal/close do <dialog>; o comportamento real é conferido no Chrome.
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    this.removeAttribute('open');
  };
  globalThis.scrollTo = vi.fn();
});

beforeEach(() => {
  history.replaceState(null, '', '/');
  reiniciarFocoDePagina();
});

afterEach(cleanup);

async function montar(responder: Responder, caminho = '/painel') {
  history.replaceState(null, '', caminho);
  const sessao = sessaoDeTeste(responder);
  render(<App sessao={sessao} />);
  await act(() => sessao.modo.carregar(sessao.api));
  return sessao;
}

const barra = () => within(screen.getByRole('banner'));

/** A saúde do modo mock e, no Contador (3c-a), a carteira de exemplo dos mocks do backend (lida direto de lá). */
const comCarteira: Responder = (pedido) =>
  new URL(pedido.url).pathname === '/contador/painel'
    ? json(carteiraMock, 200, { 'X-ContaAI-Mock': '1' })
    : json(SAUDE_MOCK);

describe('navegação', () => {
  it('a lateral tem os destinos em linguagem simples, com a página atual marcada', async () => {
    await montar(comCarteira, '/contador');
    const nav = within(screen.getByRole('navigation', { name: 'Principal' }));
    // Na demonstração, sem conta: a grade de quatro e o contador, sem Minha empresa.
    expect(nav.getAllByRole('link').map((l) => l.textContent)).toEqual([
      'Início',
      'Meus produtos',
      'Notas de compra',
      'Vale mudar?',
      'Meu contador',
    ]);
    expect(nav.getByRole('link', { name: 'Meu contador' }).getAttribute('aria-current')).toBe('page');
    expect(nav.getByRole('link', { name: 'Início' }).getAttribute('aria-current')).toBeNull();
    expect(await screen.findByRole('heading', { level: 1, name: 'Contador' })).toBeDefined();
    // O título da aba vem do efeito da Pagina, logo depois do h1 aparecer: espera, em vez de ler no meio (revisão da
    // L2; falhava às vezes com a tela sob demanda, #171).
    await waitFor(() => {
      expect(document.title).toBe('Contador · ContaAI');
    });
  });

  it('clique comum troca a página sem recarregar, põe o foco no título e o voltar funciona', async () => {
    await montar(() => json(SAUDE_MOCK));
    const link = within(screen.getByRole('navigation', { name: 'Principal' })).getByRole('link', { name: 'Notas de compra' });

    fireEvent.click(link);
    expect(location.pathname).toBe('/notas');
    // A tela chega sob demanda (#171): o foco vai ao título quando ela aparece.
    const titulo = await screen.findByRole('heading', { level: 1, name: 'Notas' });
    expect(document.activeElement).toBe(titulo);

    act(() => {
      history.back();
    });
    // O jsdom dispara o popstate de forma assíncrona.
    await screen.findByRole('heading', { level: 1, name: /^(Bom dia|Boa tarde|Boa noite)$/ });
  });

  it('Ctrl+clique fica com o navegador (abrir em nova aba)', async () => {
    await montar(() => json(SAUDE_MOCK));
    const link = within(screen.getByRole('navigation', { name: 'Principal' })).getByRole('link', { name: 'Vale mudar?' });
    const evento = new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true });
    link.dispatchEvent(evento);
    expect(evento.defaultPrevented).toBe(false);
    expect(location.pathname).toBe('/painel');
  });

  it('na primeira página o foco não é movido', async () => {
    await montar(() => json(SAUDE_MOCK), '/regime');
    expect(document.activeElement).toBe(document.body);
  });

  it('aceita a barra final e maiúsculas', async () => {
    await montar(comCarteira, '/Contador/');
    expect(screen.getByRole('heading', { level: 1, name: 'Contador' })).toBeDefined();
  });

  it('endereço desconhecido mostra a página não encontrada, com caminho de volta', async () => {
    await montar(() => json(SAUDE_MOCK), '/nao-existe');
    expect(screen.getByRole('heading', { level: 1, name: 'Página não encontrada' })).toBeDefined();
    expect(within(screen.getByRole('main')).getByRole('link', { name: 'Voltar ao início' }).getAttribute('href')).toBe('/');
  });

  it('todo link do shell aponta para um caminho fixo da tela', async () => {
    await montar(() => json(SAUDE_MOCK));
    const caminhos = new Set<string>([...ROTAS, ...ROTAS_PUBLICAS, ROTA_DOS_CLIENTES].map((r) => r.caminho));
    for (const link of screen.getAllByRole('link', { hidden: true })) {
      const href = link.getAttribute('href') ?? '';
      expect(caminhos.has(href) || href === '#conteudo').toBe(true);
    }
  });

  it('os destinos da lateral: Minha empresa só com a empresa da conta, e o contador quando pedido', () => {
    const nomes = (empresaDaConta: boolean, comContador: boolean) => {
      const { principais, outros } = destinosDaLateral({ empresaDaConta, comContador });
      return [principais.map((d) => d.nome), outros.map((d) => d.nome)];
    };
    expect(nomes(false, true)).toEqual([['Início', 'Meus produtos', 'Notas de compra', 'Vale mudar?'], ['Meu contador']]);
    expect(nomes(true, true)).toEqual([
      ['Início', 'Meus produtos', 'Notas de compra', 'Vale mudar?'],
      ['Minha empresa', 'Meu contador'],
    ]);
    expect(nomes(true, false)[1]).toEqual(['Minha empresa']);
  });

  it('nos clientes, que não estão na lateral, nenhum destino fica marcado', async () => {
    await montar(() => json(SAUDE_MOCK), '/clientes');
    const destinos = within(screen.getByRole('navigation', { name: 'Principal' })).getAllByRole('link');
    expect(destinos.map((l) => l.getAttribute('aria-current'))).toEqual(destinos.map(() => null));
  });

  it('"Dúvida? Pergunte ao ContaAI", no pé da lateral, abre o chat', async () => {
    await montar(() => json(SAUDE_MOCK));
    fireEvent.click(await screen.findByRole('button', { name: 'Dúvida? Pergunte ao ContaAI' }));
    expect(screen.getAllByRole('dialog').some((d) => d.hasAttribute('open') && d.getAttribute('aria-label') !== 'Menu')).toBe(true);
  });

  it('o menu do celular abre, navega e fecha', async () => {
    await montar(() => json(SAUDE_MOCK));
    fireEvent.click(barra().getByRole('button', { name: 'Menu' }));
    const folha = screen.getByRole('dialog', { name: 'Menu' });
    expect(folha.hasAttribute('open')).toBe(true);

    fireEvent.click(within(folha).getByRole('link', { name: 'Meu contador' }));
    expect(location.pathname).toBe('/contador');
    expect(folha.hasAttribute('open')).toBe(false);
  });
});

describe('estado da sessão na barra', () => {
  it('modo mock: só leitura, sem botão de espaço', async () => {
    await montar(() => json(SAUDE_MOCK));
    const status = within(barra().getByRole('status'));
    expect(status.getByText('Dados de demonstração, só leitura')).toBeDefined();
    expect(status.queryByRole('button')).toBeNull();
  });

  it('API fora do ar: diz e oferece tentar de novo', async () => {
    let fora = true;
    const sessao = await montar(() => (fora ? new Response(null, { status: 503, headers: { 'Content-Length': '0' } }) : json(SAUDE_MOCK)));
    const status = within(barra().getByRole('status'));
    expect(status.getByText('Sem conexão com o ContaAI.')).toBeDefined();

    fora = false;
    await act(async () => {
      fireEvent.click(status.getByRole('button', { name: 'Tentar de novo' }));
      await sessao.modo.carregar(sessao.api);
    });
    expect(within(barra().getByRole('status')).getByText('Dados de demonstração, só leitura')).toBeDefined();
  });

  it('modo real: cria o espaço, mostra o aviso da API e o prazo, e sai', async () => {
    const agora = Date.now();
    const sessao = await montar((pedido) => {
      if (new URL(pedido.url).pathname === '/espacos') {
        return json(
          {
            id: ID,
            criadoEm: new Date(agora).toISOString(),
            expiraEm: new Date(agora + 120 * 60_000).toISOString(),
            aviso: 'Espaço com uma cópia própria dos dados fictícios.',
          },
          201,
        );
      }
      return json(SAUDE_REAL);
    });
    expect(within(barra().getByRole('status')).getByText('Demonstração compartilhada')).toBeDefined();
    // O botão diz o que faz a quem usa leitor de tela.
    expect(
      barra().getByRole('button', { name: 'Criar meu espaço de teste' }).getAttribute('aria-describedby'),
    ).toBeTruthy();
    expect(
      barra().getByRole('button', { name: 'Criar meu espaço de teste', description: DESCRICAO_ESPACO }),
    ).toBeDefined();

    await act(async () => {
      fireEvent.click(barra().getByRole('button', { name: 'Criar meu espaço de teste' }));
      await vi.waitFor(() => {
        expect(sessao.espaco.obter().tipo).toBe('ativo');
      });
    });
    expect(barra().getByText(/vence em/).textContent).toMatch(/Seu espaço · vence em (2 h|1 h 59 min)/);
    // O aviso da API fala do header e do token, para quem integra a API: a tela não o mostra.
    expect(screen.queryByText('Espaço com uma cópia própria dos dados fictícios.')).toBeNull();
    // O id é a chave do espaço: nunca aparece na tela nem no endereço.
    expect(document.body.textContent).not.toContain(ID);
    expect(location.href).not.toContain(ID);

    // B6 (teste da demo): sair pede confirmação, e o botão que fica onde estava "Sair do espaço" é o de continuar.
    act(() => {
      fireEvent.click(barra().getByRole('button', { name: 'Sair do espaço' }));
    });
    expect(sessao.espaco.obter().tipo).toBe('ativo');
    expect(barra().getByText('Ao sair, você perde o que fez no seu espaço.')).toBeDefined();
    act(() => {
      fireEvent.click(barra().getByRole('button', { name: 'Continuar no espaço' }));
    });
    expect(sessao.espaco.obter().tipo).toBe('ativo');
    act(() => {
      fireEvent.click(barra().getByRole('button', { name: 'Sair do espaço' }));
    });
    act(() => {
      fireEvent.click(barra().getByRole('button', { name: 'Sair mesmo assim' }));
    });
    expect(sessao.espaco.obter().tipo).toBe('ausente');
    expect(barra().getByRole('button', { name: 'Criar meu espaço de teste' })).toBeDefined();
  });

  it('espaços esgotados: mostra o motivo e o tempo de espera', async () => {
    await montar((pedido) =>
      new URL(pedido.url).pathname === '/espacos'
        ? json(
            { type: '/problemas/espacos-esgotados', title: 'Espaços esgotados', status: 503, detail: 'Todos os espaços de avaliação estão em uso.' },
            503,
            { 'Retry-After': '600' },
          )
        : json(SAUDE_REAL),
    );
    act(() => {
      fireEvent.click(barra().getByRole('button', { name: 'Criar meu espaço de teste' }));
    });
    await barra().findByText(/Tente de novo em 10 min/);
    expect(barra().getByText('Todos os espaços de avaliação estão em uso. Tente de novo em 10 min.')).toBeDefined();
    // A falha é anunciada (#183, D-1): antes, ela ficava fora de qualquer região viva.
    expect(barra().getByRole('alert').textContent).toBe(
      'Todos os espaços de avaliação estão em uso. Tente de novo em 10 min.',
    );
  });

  it('enquanto cria, o botão diz "Criando o seu espaço de teste…" e guarda o foco (#183, K-6)', async () => {
    await montar((pedido) =>
      new URL(pedido.url).pathname === '/espacos' ? new Promise<Response>(() => undefined) : json(SAUDE_REAL),
    );
    const botao = barra().getByRole('button', { name: 'Criar meu espaço de teste' });
    botao.focus();
    act(() => {
      fireEvent.click(botao);
    });
    const criando = await barra().findByRole('button', { name: 'Criando o seu espaço de teste…' });
    expect(criando.getAttribute('aria-disabled')).toBe('true');
    expect(document.activeElement).toBe(criando);
  });

  it('espaço vencido: diz e oferece criar outro', async () => {
    const sessao = await montar(() => json(SAUDE_REAL));
    act(() => {
      sessao.espaco.marcarExpirado();
    });
    expect(barra().getByText('Seu espaço venceu.')).toBeDefined();
    expect(barra().getByRole('button', { name: 'Criar outro espaço de teste' })).toBeDefined();
  });

  it('texto da API é mostrado como texto, nunca como HTML', async () => {
    await montar((pedido) =>
      new URL(pedido.url).pathname === '/espacos'
        ? json({ title: 'x', status: 503, detail: '<img src=x onerror=alert(1)>' }, 503)
        : json(SAUDE_REAL),
    );
    act(() => {
      fireEvent.click(barra().getByRole('button', { name: 'Criar meu espaço de teste' }));
    });
    await barra().findByText('<img src=x onerror=alert(1)>');
    expect(document.querySelector('img')).toBeNull();
  });
});

describe('rodapé', () => {
  // A igualdade com AVISO_LEGAL do backend é conferida em backend/tests/test_contrato.py: o Vite só deixa ler fora
  // de frontend/ o que está em server.fs.allow (desde a C2c, só data/demo/notas), e abrir o backend valeria para o
  // servidor de desenvolvimento.
  it('mostra o aviso legal', async () => {
    await montar(() => json(SAUDE_MOCK));
    expect(within(screen.getByRole('contentinfo')).getByText(AVISO_LEGAL)).toBeDefined();
  });

  it('mostra as versões dos motores em execução', async () => {
    await montar(() => json(SAUDE_MOCK));
    const motores = within(screen.getByRole('list', { name: 'Calculadoras oficiais' }));
    expect(motores.getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'Regime regular 1.7.2 · banco V0073',
      'Simples Nacional 1.0.2 · banco V0073',
    ]);
  });

  it('avisa motor fora do ar e versão diferente da fixada', async () => {
    const [rr, sn] = SAUDE_MOCK.motores;
    await montar(() =>
      json({
        ...SAUDE_MOCK,
        status: 'degradado',
        motores: [
          { ...rr, ok: false, versaoEmExecucao: null, banco: null, coerente: false },
          { ...sn, versaoEmExecucao: '1.0.3', coerente: false },
        ],
      }),
    );
    const itens = within(screen.getByRole('list', { name: 'Calculadoras oficiais' })).getAllByRole('listitem');
    expect(itens.map((li) => li.textContent)).toEqual([
      'Regime regular 1.7.2 · fora do ar',
      'Simples Nacional 1.0.3 · banco V0073 · versão diferente da fixada',
    ]);
  });
});
