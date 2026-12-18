// Telas do PR 3a com respostas reais gravadas da API (src/teste/fixtures, modo real com os motores, nota 2
// da demonstração importada). O fetch é falso: os testes conferem o que a tela pede e o que ela mostra.

import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { CABECALHO_ESPACO } from '../api/cliente.ts';
import { App } from '../App.tsx';
import { MOTIVO_DA_DEMONSTRACAO } from '../dados/empresa.ts';
import { reiniciarFocoDePagina } from '../shell/Pagina.tsx';
import alertas from '../teste/fixtures/alertas.json';
import buscaCarne from '../teste/fixtures/busca-carne.json';
import catalogo from '../teste/fixtures/catalogo.json';
import carrinhoHibrido from '../teste/fixtures/carrinho-simples_hibrido.json';
import carrinhoTradicional from '../teste/fixtures/carrinho-simples_tradicional.json';
import explicarCerveja from '../teste/fixtures/explicar-cerveja.json';
import { NO_CATALOGO, SAUDE_MOCK, SAUDE_REAL, json, sessaoDeTeste } from '../teste/sessaoDeTeste.ts';
import {
  Carregando,
  ESPERA_DO_ANUNCIO_MS,
  premissaAValidar,
  resumoDasPremissas,
  TEXTO_CARREGANDO,
} from './comum.tsx';
import {
  achadoDoCatalogo,
  comparacaoDoCatalogo,
  DICAS_DO_CATALOGO,
  fraseDaComparacao,
  impactoDaLinha,
  porUnidade,
} from './contasDoCatalogo.ts';
import { PRIMEIROS_PASSOS } from './PrimeirosPassos.tsx';
import { lerPreco } from './regrasDoCatalogo.ts';

/** Escrita aqui, e não importada: se o texto da tela mudar sem querer, o teste percebe (revisão da L4, R4-7). */
const FRASE_DO_PRECO = 'Informe o preço em reais, maior que zero, com até 2 casas (ex.: 3,99).';

beforeAll(() => {
  // O jsdom não implementa showModal/close do <dialog>; o comportamento real é conferido no Chrome.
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

afterEach(cleanup);

type Rota = (pedido: Request, corpo: unknown) => Response | undefined;

function api(saude: object, extra: Rota = () => undefined) {
  return async (pedido: Request): Promise<Response> => {
    const url = new URL(pedido.url);
    const corpo: unknown = pedido.method === 'POST' && pedido.body ? await pedido.clone().json() : undefined;
    const especial = extra(pedido, corpo);
    if (especial) {
      return especial;
    }
    const chave = `${pedido.method} ${url.pathname}`;
    switch (chave) {
      case 'GET /saude':
        return json(saude);
      case 'GET /catalogo':
        return json(catalogo);
      case 'GET /alertas':
        return json(alertas);
      case 'POST /carrinho/calcular':
        return json((corpo as { regime: string }).regime === 'simples_hibrido' ? carrinhoHibrido : carrinhoTradicional);
      case 'GET /explicar/cerveja-lata':
        return json(explicarCerveja);
      case 'GET /busca/ncm':
        return json(buscaCarne);
      default:
        return json({ type: 'about:blank', title: 'Not Found', status: 404 }, 404);
    }
  };
}

const ID_ESPACO = '0123456789abcdef0123456789abcdef';

/** Monta a tela; com `comEspaco`, num espaço próprio ativo, onde a demonstração deixa gravar. */
async function montar(caminho: string, responder: (p: Request) => Promise<Response>, comEspaco = false) {
  history.replaceState(null, '', caminho);
  const sessao = sessaoDeTeste(responder);
  if (comEspaco) {
    sessao.espaco.ativar({ id: ID_ESPACO, expiraEm: Date.now() + 3_600_000 });
  }
  render(<App sessao={sessao} />);
  await act(() => sessao.modo.carregar(sessao.api));
  return sessao;
}

const corpoDe = async (pedido: Request) => (await pedido.clone().json()) as Record<string, unknown>;

describe('Painel', () => {
  it('o alerta vem em "O que fazer agora": a frase simples, a barra da meta e os dois preços (#130)', async () => {
    await montar('/painel', api(SAUDE_REAL));
    const bloco = await screen.findByRole('region', { name: 'O que fazer agora' });
    await within(bloco).findByText(
      'O custo de cerveja de malte, lata 350 ml subiu de R$ 2,60 para R$ 3,05. Sua margem caiu de 24,12% para 11,19%.',
    );
    expect(within(bloco).getByRole('heading', { level: 3, name: 'Cerveja de malte, lata 350 ml' })).toBeDefined();
    expect(within(bloco).getByRole('img', { name: 'Margem de 11,19% contra a meta de 15,00%' })).toBeDefined();
    expect(within(bloco).getByText(/Nota 1002 de Atacado Exemplo Ltda \(fictício\), emitida em/u)).toBeDefined();
    const preco = (rotulo: string) => within(bloco).getByText(rotulo).parentElement?.textContent;
    expect(preco('Hoje você vende por')).toContain('R$ 3,79');
    expect(preco('Para voltar à sua meta')).toContain('R$ 3,97');
    expect(within(bloco).getByRole('button', { name: 'Por que esse preço?' })).toBeDefined();
    // Etapa 8, #129: o ContaAI só sugere; o campo começa vazio e nenhum botão grava o sugerido pronto.
    expect(within(bloco).getByLabelText<HTMLInputElement>('Seu novo preço').value).toBe('');
    expect(within(bloco).getByRole('button', { name: 'Mudar o preço' })).toBeDefined();
    expect(within(bloco).queryByRole('button', { name: /^Aplicar/u })).toBeNull();
    // A frase de simulação vem da API (o avisoSimulacao do cálculo), no bloco das premissas; chega com o cálculo.
    expect(await screen.findByText(/Simulação de 2027 com alíquotas efetivas do Simples assumidas/u)).toBeDefined();
  });

  it('um fato, uma variável: a margem da cerveja na lista é a do alerta', async () => {
    await montar('/painel', api(SAUDE_REAL));
    const margens = await screen.findByRole('region', { name: 'Margem de cada item contra a meta' });
    const linha = (await within(margens).findByText('Cerveja de malte, lata 350 ml')).closest('tr');
    expect(linha && within(linha).getByText('11,19%').className).toContain('negativo');
    const carne = within(margens).getByText('Carne bovina desossada, resfriada (kg)').closest('tr');
    expect(carne && within(carne).getByText('A NCM não combina com a classificação tributária')).toBeDefined();
    // #183, F-1: o "Corrigir" da linha diz de qual item é.
    const nomeDaCarne = 'Carne bovina desossada, resfriada (kg)';
    expect(carne && within(carne).getByRole('button', { name: `Corrigir, ${nomeDaCarne}` })).toBeTruthy();
  });

  it('sem espaço, o Mudar o preço fica ativo e, no clique, diz por quê e oferece o espaço (C6)', async () => {
    const aplicados: string[] = [];
    await montar(
      '/painel',
      api(SAUDE_REAL, (pedido) => {
        if (pedido.method === 'POST') {
          aplicados.push(new URL(pedido.url).pathname);
        }
        return undefined;
      }),
    );
    const botao = await screen.findByRole<HTMLButtonElement>('button', { name: 'Mudar o preço' });
    expect(botao.disabled).toBe(false);
    expect(botao.getAttribute('aria-describedby')).not.toBeNull();
    // Antes do clique, o motivo discreto; nenhum aviso em destaque.
    expect(screen.getByText(MOTIVO_DA_DEMONSTRACAO)).toBeDefined();
    expect(screen.queryByRole('alert')).toBeNull();

    fireEvent.click(botao);
    const aviso = await screen.findByRole('alert');
    expect(aviso.textContent).toContain(MOTIVO_DA_DEMONSTRACAO);
    expect(within(aviso).getByRole('button', { name: 'Criar meu espaço' })).toBeDefined();
    expect(aplicados.filter((c) => c.endsWith('/aplicar'))).toEqual([]);
  });

  it('no modo mock, a tela diz que é só leitura', async () => {
    await montar('/painel', api(SAUDE_MOCK));
    await screen.findByRole('button', { name: 'Mudar o preço' });
    expect(screen.getByText(/só leitura: nada é gravado/u)).toBeDefined();
  });

  it('mudar o preço grava o preço digitado pelo id do alerta e recarrega os alertas (#129)', async () => {
    const aplicados: string[] = [];
    let aberto = true;
    const sessao = await montar(
      '/painel',
      api(SAUDE_REAL, (pedido) => {
        const url = new URL(pedido.url);
        if (pedido.method === 'POST' && url.pathname.endsWith('/aplicar')) {
          aplicados.push(url.pathname);
          aberto = false;
          return json({ alerta: alertas.alertas[0], precoAnterior: '3.79', precoNovo: '3.97' });
        }
        if (url.pathname === '/alertas' && !aberto) {
          return json({ alertas: [] });
        }
        return undefined;
      }),
      true,
    );
    const bloco = await screen.findByRole('region', { name: 'O que fazer agora' });
    const botao = await within(bloco).findByRole('button', { name: 'Mudar o preço' });
    // Vazio, zero e mais de 2 casas são recusados no campo, sem ir à API.
    for (const valor of ['', '0', '3,999', '-3']) {
      fireEvent.change(within(bloco).getByLabelText('Seu novo preço'), { target: { value: valor } });
      fireEvent.click(botao);
      expect(await within(bloco).findByText(FRASE_DO_PRECO)).toBeDefined();
    }
    expect(aplicados).toEqual([]);
    fireEvent.change(within(bloco).getByLabelText('Seu novo preço'), { target: { value: '3,89' } });
    fireEvent.click(botao);
    await screen.findByText('Nenhum item com a margem abaixo da meta.');
    expect(aplicados).toEqual([`/alertas/${alertas.alertas[0]?.id ?? ''}/aplicar`]);
    const aplicar = sessao.pedidos.find((p) => p.url.endsWith('/aplicar'));
    expect(aplicar?.headers.get(CABECALHO_ESPACO)).toBe(ID_ESPACO);
    expect(aplicar?.headers.has('X-ContaAI-Token')).toBe(false);
    expect(aplicar && (await corpoDe(aplicar))).toEqual({ valorUnitario: '3.89' });
  });

  it('o próximo alerta entra com o campo vazio, e não com o preço do anterior (revisão da L4, R2-11)', async () => {
    const [cerveja] = alertas.alertas;
    const arroz = { ...cerveja, id: 'f'.repeat(32), itemId: 'arroz-5kg', descricaoItem: 'Arroz polido, pacote 5 kg' };
    let aberto = true;
    let liberar: () => void = () => undefined;
    const recarga = new Promise<void>((resolver) => {
      liberar = resolver;
    });
    const responder = api(SAUDE_REAL, (pedido) => {
      const url = new URL(pedido.url);
      if (pedido.method === 'POST' && url.pathname.endsWith('/aplicar')) {
        aberto = false;
        return json({ alerta: cerveja, precoAnterior: '3.79', precoNovo: '3.89' });
      }
      return url.pathname === '/alertas' ? json({ alertas: aberto ? [cerveja, arroz] : [arroz] }) : undefined;
    });
    const sessao = await montar(
      '/painel',
      async (pedido) => {
        if (new URL(pedido.url).pathname === '/alertas' && !aberto) {
          await recarga;
        }
        return responder(pedido);
      },
      true,
    );
    const bloco = await screen.findByRole('region', { name: 'O que fazer agora' });
    await within(bloco).findByRole('heading', { level: 3, name: 'Cerveja de malte, lata 350 ml' });
    fireEvent.change(within(bloco).getByLabelText('Seu novo preço'), { target: { value: '3,89' } });
    within(bloco).getByRole('button', { name: 'Mudar o preço' }).focus();
    fireEvent.click(within(bloco).getByRole('button', { name: 'Mudar o preço' }));
    expect(await within(bloco).findByRole('heading', { level: 3, name: arroz.descricaoItem })).toBeDefined();
    // A lista nova ainda não chegou, e o alerta resolvido já saiu: não há como clicar nele outra vez.
    expect(within(bloco).queryByRole('heading', { level: 3, name: 'Cerveja de malte, lata 350 ml' })).toBeNull();
    await waitFor(() => {
      expect(document.activeElement).toBe(within(bloco).getByRole('heading', { level: 2, name: 'O que fazer agora' }));
    });
    expect(within(bloco).getByLabelText<HTMLInputElement>('Seu novo preço').value).toBe('');
    await act(async () => {
      liberar();
      await recarga;
    });
    expect(within(bloco).getByRole('heading', { level: 3, name: arroz.descricaoItem })).toBeDefined();
    expect(within(bloco).getByLabelText<HTMLInputElement>('Seu novo preço').value).toBe('');
    expect(sessao.pedidos.filter((p) => p.url.endsWith('/aplicar'))).toHaveLength(1);
  });

  it('a recarga dos alertas que falha avisa e mantém os de antes (revisão da L4, R3-9)', async () => {
    let fora = false;
    const sessao = await montar(
      '/painel',
      api(SAUDE_REAL, (pedido) =>
        new URL(pedido.url).pathname === '/alertas' && fora
          ? json({ type: 'about:blank', title: 'x', status: 503, detail: 'Fora do ar.' }, 503)
          : undefined,
      ),
    );
    const bloco = await screen.findByRole('region', { name: 'O que fazer agora' });
    await within(bloco).findByLabelText('Seu novo preço');
    fora = true;
    act(() => {
      sessao.mudancas.avisar();
    });
    const aviso = /Não foi possível atualizar\. Abaixo, os dados de antes\. Fora do ar\./u;
    expect(await within(bloco).findByText(aviso)).toBeDefined();
    expect(within(bloco).getByRole('heading', { level: 3, name: 'Cerveja de malte, lata 350 ml' })).toBeDefined();
  });

  it('resolvido o único alerta, a tela só diz que não há outro com a lista nova (revisão da L4)', async () => {
    let aplicado = false;
    let fora = true;
    await montar(
      '/painel',
      api(SAUDE_REAL, (pedido) => {
        const url = new URL(pedido.url);
        if (pedido.method === 'POST' && url.pathname.endsWith('/aplicar')) {
          aplicado = true;
          return json({ alerta: alertas.alertas[0], precoAnterior: '3.79', precoNovo: '3.97' });
        }
        if (url.pathname !== '/alertas' || !aplicado) {
          return undefined;
        }
        return fora
          ? json({ type: 'about:blank', title: 'x', status: 503, detail: 'Fora do ar.' }, 503)
          : json({ alertas: [] });
      }),
      true,
    );
    const bloco = await screen.findByRole('region', { name: 'O que fazer agora' });
    fireEvent.change(await within(bloco).findByLabelText('Seu novo preço'), { target: { value: '3,97' } });
    fireEvent.click(within(bloco).getByRole('button', { name: 'Mudar o preço' }));
    await within(bloco).findByText(/Não foi possível atualizar\./u);
    expect(within(bloco).queryByText('Nenhum item com a margem abaixo da meta.')).toBeNull();
    expect(within(bloco).queryByLabelText('Seu novo preço')).toBeNull();
    fora = false;
    fireEvent.click(within(bloco).getByRole('button', { name: 'Tentar de novo' }));
    expect(await within(bloco).findByText('Nenhum item com a margem abaixo da meta.')).toBeDefined();
  });

  it('na demonstração, o primeiro Mudar o preço cria o espaço sozinho e segue com a gravação (melhoria 3)', async () => {
    const ordem: string[] = [];
    let aberto = true;
    const sessao = await montar(
      '/painel',
      api(SAUDE_REAL, (pedido) => {
        const url = new URL(pedido.url);
        if (pedido.method === 'POST' && url.pathname === '/espacos') {
          ordem.push('espaco');
          const agora = Date.now();
          return json(
            {
              id: '0123456789abcdef0123456789abcdef',
              criadoEm: new Date(agora).toISOString(),
              expiraEm: new Date(agora + 3_600_000).toISOString(),
              aviso: 'Espaço criado.',
            },
            201,
          );
        }
        if (pedido.method === 'POST' && url.pathname.endsWith('/aplicar')) {
          ordem.push('aplicar');
          aberto = false;
          return json({ alerta: alertas.alertas[0], precoAnterior: '3.79', precoNovo: '3.97' });
        }
        if (pedido.method === 'POST' && url.pathname.endsWith('/preco')) {
          return json({}); // o "Desfazer" (a resposta não é lida)
        }
        if (url.pathname === '/alertas' && !aberto) {
          return json({ alertas: [] });
        }
        return undefined;
      }),
    );
    fireEvent.change(await screen.findByLabelText('Seu novo preço'), { target: { value: '3,97' } });
    const bloco = screen.getByRole('region', { name: 'O que fazer agora' });
    const regiao = within(bloco)
      .getAllByRole('status')
      .find((s) => s.textContent === '');
    expect(regiao).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Mudar o preço' }));
    // Melhoria 4: depois de aplicar, o efeito e o "Desfazer" ficam no bloco.
    const efeito = await screen.findByText(/^Preço aplicado:/u);
    // O quadro é a região que já estava na tela, vazia (#202, C21-2).
    expect(efeito.closest('[role="status"]')).toBe(regiao);
    expect(efeito.textContent).toContain('(era R$ 3,79)');
    expect(screen.getByRole('button', { name: 'Desfazer' })).toBeDefined();
    expect(ordem).toEqual(['espaco', 'aplicar']);
    expect(sessao.espaco.obter().tipo).toBe('ativo');
    const aplicar = sessao.pedidos.find((p) => p.url.endsWith('/aplicar'));
    expect(aplicar?.headers.get('X-ContaAI-Espaco')).toBe('0123456789abcdef0123456789abcdef');

    // #183: desfeito, o botão some; o foco vai ao quadro do preço, que diz que o preço voltou, e não ao body.
    const desfazer = screen.getByRole('button', { name: 'Desfazer' });
    desfazer.focus();
    fireEvent.click(desfazer);
    await waitFor(() => {
      const quadro = document.querySelector('.painel__aplicado');
      expect(quadro?.textContent).toContain('de volta a R$ 3,79');
      expect(document.activeElement).toBe(quadro);
    });
  });

  it('sem alerta aberto, "O que fazer agora" diz isso e leva a importar a próxima nota', async () => {
    await montar(
      '/painel',
      api(SAUDE_REAL, (pedido) => (new URL(pedido.url).pathname === '/alertas' ? json({ alertas: [] }) : undefined)),
    );
    const bloco = await screen.findByRole('region', { name: 'O que fazer agora' });
    await within(bloco).findByText('Nenhum item com a margem abaixo da meta.');
    expect(within(bloco).getByRole('link', { name: 'Importar uma nota' }).getAttribute('href')).toBe('/notas');
    expect(within(bloco).queryByRole('button')).toBeNull();
  });

  it('a faixa de situação (#131): três contagens do mesmo cálculo do Catálogo, cada uma com a bolinha', async () => {
    await montar('/painel', api(SAUDE_REAL));
    const resumo = await screen.findByRole('region', { name: 'Situação dos produtos' });
    const celula = (rotulo: string) => {
      const dt = within(resumo).getByText(rotulo);
      return { dt, dentro: within(dt.parentElement as HTMLElement) };
    };
    // Arroz, chocolate e biscoito dão o lucro da meta; a cerveja (11,19%, meta 15%) precisa de preço novo; a carne não
    // é calculada e fica com o cadastro incompleto.
    await waitFor(() => {
      expect(resumo.getAttribute('aria-busy')).toBe('false');
    });
    const ok = celula('Na meta de margem');
    expect(ok.dt.className).toContain('situacao--ok');
    expect(ok.dentro.getByText('3')).toBeDefined();
    expect(ok.dentro.getByText('de 5 produtos')).toBeDefined();
    const alerta = celula('Precisam de preço novo');
    expect(alerta.dt.className).toContain('situacao--alerta');
    expect(alerta.dentro.getByText('1').className).toContain('negativo');
    const incompleto = celula('Cadastro incompleto');
    expect(incompleto.dt.className).toContain('situacao--incompleto');
    expect(incompleto.dentro.getByText('1')).toBeDefined();
    expect(incompleto.dentro.getByText('produto fora das contas')).toBeDefined();
  });

  it('"Meus produtos" (#132): o que precisa de preço, a frase da margem contra a meta e "Ver todos"', async () => {
    await montar('/painel', api(SAUDE_REAL));
    const bloco = await screen.findByRole('region', { name: 'Meus produtos' });
    const linhas = await within(bloco).findAllByRole('listitem');
    expect(linhas.map((l) => l.querySelector('.produtos__nome')?.textContent)).toEqual([
      'Cerveja de malte, lata 350 ml',
      'Carne bovina desossada, resfriada (kg)',
      'Arroz polido não parboilizado, pacote 5 kg',
      'Chocolate não recheado, barra 90 g',
      'Biscoito doce, pacote 140 g',
    ]);
    const [cerveja, carne, arroz] = linhas as [HTMLElement, HTMLElement, HTMLElement];
    expect(within(cerveja).getByText('Margem 11,19%, abaixo da meta').className).toContain('situacao--alerta');
    expect(within(cerveja).getByText('R$ 3,79')).toBeDefined();
    expect(within(carne).getByText('Falta completar o cadastro').className).toContain('situacao--incompleto');
    expect(within(arroz).getByText('Margem 21,76%, na meta').className).toContain('situacao--ok');
    expect(within(bloco).getByRole('link', { name: 'Ver todos' }).getAttribute('href')).toBe('/catalogo');
  });

  it('corrigir a classificação: as candidatas oficiais da NCM e a escolhida gravada', async () => {
    const gravados: Record<string, unknown>[] = [];
    await montar(
      '/painel',
      api(SAUDE_REAL, (pedido) => {
        if (pedido.method === 'POST' && pedido.url.endsWith('/catalogo/carne-bovina-kg/classificacao')) {
          void corpoDe(pedido).then((c) => gravados.push(c));
          return json({});
        }
        return undefined;
      }),
      true,
    );
    const bloco = await screen.findByRole('region', { name: 'Cadastro a corrigir' });
    // #183, F-1: o "Corrigir" de cada pendência diz de qual item é.
    expect(
      await within(bloco).findByRole('button', { name: /^Corrigir, Carne bovina desossada/u }),
    ).toBeDefined();
    fireEvent.click(await within(bloco).findByRole('button', { name: /^Corrigir, /u }));
    const dialogo = await screen.findByRole('dialog', { name: 'Corrigir a classificação' });
    const opcoes = await within(dialogo).findAllByRole('radio');
    expect(opcoes.map((o) => (o as HTMLInputElement).value)).toEqual(['200003', '000001']);
    // C7: a frase é de quem vende; o código do erro da calculadora fica em "Detalhes técnicos", recolhido.
    expect(within(dialogo).getByText(/não aceita a classificação 200035 para este produto/u)).toBeDefined();
    const detalhes = within(dialogo).getByText('Detalhes técnicos').closest('details');
    expect(detalhes?.open).toBe(false);
    expect(detalhes?.textContent).toMatch(/REG-011|VSN-047/u);
    expect(within(dialogo).getByText(/própria para este tipo de produto/u)).toBeDefined();
    fireEvent.click(within(dialogo).getByLabelText(/200003/u));
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Gravar a classificação' }));
    await waitFor(() => {
      expect(gravados).toEqual([{ cnpj: '36817420000113', cClassTrib: '200003' }]);
    });
  });
});

describe('Primeiros passos na demonstração (UX-P9)', () => {
  it('o Painel lista os passos, marca a página já vista e conta os feitos', async () => {
    const sessao = await montar('/painel', api(SAUDE_REAL));
    const passos = await screen.findByRole('region', { name: 'Primeiros passos' });
    expect(passos.textContent).toContain('0 de 3 feitos');
    const links = within(passos).getAllByRole('link');
    expect(links.map((l) => l.getAttribute('href'))).toEqual(PRIMEIROS_PASSOS.map((p) => p.caminho));
    act(() => {
      sessao.orientacao.marcarVisto('/regime');
    });
    expect(passos.textContent).toContain('1 de 3 feitos');
    const regime = within(passos).getByRole('link', { name: PRIMEIROS_PASSOS[1].titulo }).closest('li');
    expect(regime?.textContent).toContain('(feito)');
  });

  it('abrir a página pelo passo conta como visto', async () => {
    const sessao = await montar('/painel', api(SAUDE_REAL));
    const passos = await screen.findByRole('region', { name: 'Primeiros passos' });
    fireEvent.click(within(passos).getByRole('link', { name: PRIMEIROS_PASSOS[0].titulo }));
    await screen.findByRole('heading', { level: 1, name: 'Catálogo' });
    expect(sessao.orientacao.obter().vistos.has('/catalogo')).toBe(true);
  });

  it('"Dispensar" tira os passos do Painel nesta aba', async () => {
    await montar('/painel', api(SAUDE_REAL));
    const passos = await screen.findByRole('region', { name: 'Primeiros passos' });
    fireEvent.click(within(passos).getByRole('button', { name: 'Dispensar' }));
    expect(screen.queryByRole('region', { name: 'Primeiros passos' })).toBeNull();
  });
});

describe('Catálogo', () => {
  it('os dois regimes são calculados nos motores; a troca só escolhe a tabela e muda o achado', async () => {
    const sessao = await montar('/catalogo', api(SAUDE_REAL));
    await screen.findByText(/No Simples tradicional, arroz polido não parboilizado, pacote 5 kg é o que mais carrega/u);
    const regimesPedidos = () =>
      Promise.all(
        sessao.pedidos.filter((p) => p.url.endsWith('/carrinho/calcular')).map(async (p) => (await corpoDe(p)).regime),
      );
    await waitFor(async () => {
      expect(await regimesPedidos()).toEqual(['simples_tradicional', 'simples_hibrido']);
    });
    fireEvent.click(screen.getByRole('button', { name: 'Simples híbrido' }));
    await screen.findByText(/No Simples híbrido, chocolate não recheado, barra 90 g é o que mais carrega/u);
    expect(screen.getByText(/Com redução de alíquota: arroz polido não parboilizado, pacote 5 kg \(100,00%\)/u)).toBeDefined();
    // A troca não pede o cálculo de novo.
    expect(await regimesPedidos()).toEqual(['simples_tradicional', 'simples_hibrido']);
  });

  it('UX-P2: tradicional × híbrido lado a lado, com a diferença em frase e o crédito do cliente empresa', async () => {
    await montar('/catalogo', api(SAUDE_REAL));
    const bloco = await screen.findByRole('region', { name: 'Tradicional × híbrido' });
    await within(bloco).findByText(
      'No híbrido, o cliente paga R$ 126,99 a mais pelos 4 itens (100 unidades de cada), porque o CBS e o IBS vão ' +
        'destacados na nota. Se o cliente for empresa, ele usa R$ 126,99 de crédito no híbrido, contra R$ 49,52 no ' +
        'tradicional; o consumidor final não usa crédito.',
    );
    const linha = (rotulo: string) => {
      const tr = within(bloco).getByText(rotulo).closest('tr');
      if (!tr) {
        throw new Error(`sem a linha ${rotulo}`);
      }
      return within(tr)
        .getAllByRole('cell')
        .map((c) => c.textContent);
    };
    expect(linha('Preço ao cliente')).toEqual(['R$ 4.217,00', 'R$ 4.343,99']);
    expect(linha('Crédito do cliente empresa')).toEqual(['R$ 49,52', 'R$ 126,99']);
    // Item 8 do teste da demo: a linha "abaixo do alvo" fazia o híbrido parecer melhor e saiu.
    expect(within(bloco).queryByText('Itens com a margem abaixo da meta')).toBeNull();
    // A carne não foi calculada em nenhum dos dois: fica fora, dito na nota.
    expect(within(bloco).getByText(/Fora da comparação.+carne bovina desossada, resfriada \(kg\)\./u)).toBeDefined();
    expect(within(bloco).getByRole('link', { name: 'Regime' }).getAttribute('href')).toBe('/regime');
  });

  it('UX-P2: o preço ao cliente diz se traz o CBS e o IBS destacados', async () => {
    await montar('/catalogo', api(SAUDE_REAL));
    const linhaDe = (nome: string) => screen.getByText(nome, { selector: '.tabela__nome' }).closest('tr');
    await screen.findByText(/No Simples tradicional/u);
    const cerveja = linhaDe('Cerveja de malte, lata 350 ml');
    expect(cerveja && within(cerveja).getByText('CBS e IBS dentro')).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Simples híbrido' }));
    await screen.findByText(/No Simples híbrido/u);
    const cervejaHibrido = linhaDe('Cerveja de malte, lata 350 ml');
    expect(cervejaHibrido && within(cervejaHibrido).getByText('com CBS e IBS da nota')).toBeDefined();
    // A carne, sem cálculo, não ganha a dica.
    const carne = linhaDe('Carne bovina desossada, resfriada (kg)');
    expect(carne && within(carne).queryByText(/CBS e IBS (dentro|da nota)/u)).toBeNull();
  });

  it('UX-P2: antes de 2027 não há comparação, e só o regime escolhido é calculado', async () => {
    const operacao = { ...catalogo.cenario.operacao, data: '2026-10-01' };
    const de2026 = { ...catalogo, cenario: { ...catalogo.cenario, operacao } };
    const sessao = await montar(
      '/catalogo',
      api(SAUDE_REAL, (pedido) => (new URL(pedido.url).pathname === '/catalogo' ? json(de2026) : undefined)),
    );
    await screen.findByText(/No Simples tradicional/u);
    expect(screen.queryByRole('region', { name: 'Tradicional × híbrido' })).toBeNull();
    const regimes = await Promise.all(
      sessao.pedidos.filter((p) => p.url.endsWith('/carrinho/calcular')).map(async (p) => (await corpoDe(p)).regime),
    );
    expect(regimes).toEqual(['simples_tradicional']);
  });

  it('UX-P2: a comparação só soma o item calculado nos dois regimes, e a frase cuida do singular e do empate', () => {
    // A cerveja sem cálculo só no híbrido: sai das duas somas, para não comparar catálogos diferentes.
    const semCerveja = {
      ...carrinhoHibrido,
      itens: carrinhoHibrido.itens.map((i) =>
        i.id === 'cerveja-lata' ? { ...i, estado: 'INCONSISTENCIA_ENTRADA' } : i,
      ),
    };
    const c = comparacaoDoCatalogo(catalogo as never, carrinhoTradicional as never, semCerveja as never);
    expect(c.itens).toBe(3);
    expect(c.fora).toEqual(['Cerveja de malte, lata 350 ml', 'Carne bovina desossada, resfriada (kg)']);
    expect(c.tradicional.precoCliente).toBe(383800);
    expect(c.tradicional.abaixoDoAlvo).toBe(0);
    const um = { itens: 1, fora: [], tradicional: { precoCliente: 500, creditoCliente: 6, abaixoDoAlvo: 0 } };
    expect(fraseDaComparacao({ ...um, hibrido: um.tradicional }, 100)).toBe(
      'O cliente paga o mesmo nos dois regimes pelo item (100 unidades de cada). Se o cliente for empresa, ele usa ' +
        'R$ 0,06 de crédito no híbrido, contra R$ 0,06 no tradicional; o consumidor final não usa crédito.',
    );
  });

  it('cada linha diz o impacto em palavras antes dos números: a redução do arroz no híbrido', async () => {
    await montar('/catalogo', api(SAUDE_REAL));
    await screen.findByText(/No Simples tradicional/u);
    fireEvent.click(screen.getByRole('button', { name: 'Simples híbrido' }));
    await screen.findByText(/No Simples híbrido/u);
    const arroz = screen.getByText('Arroz polido não parboilizado, pacote 5 kg', { selector: '.tabela__nome' }).closest('tr');
    expect(arroz && within(arroz).getByText('Alíquota zerada (redução de 100%)')).toBeDefined();
    expect(screen.getByRole('columnheader', { name: 'Situação' })).toBeDefined();
  });

  it('C8: no tradicional, o arroz leva o selo "Premissa a validar"; no híbrido, não', async () => {
    await montar('/catalogo', api(SAUDE_REAL));
    await screen.findByText(/a cada 100 unidades, contado sem a redução da classificação \(premissa a validar\)\./u);
    const linhaDe = (nome: string) => screen.getByText(nome, { selector: '.tabela__nome' }).closest('tr');
    const arroz = linhaDe('Arroz polido não parboilizado, pacote 5 kg');
    expect(arroz && within(arroz).getByText('Premissa a validar')).toBeDefined();
    // A cerveja (CST 000) não tem redução a validar; a carne, com erro, não foi calculada.
    const cerveja = linhaDe('Cerveja de malte, lata 350 ml');
    const carne = linhaDe('Carne bovina desossada, resfriada (kg)');
    expect(cerveja && within(cerveja).queryByText('Premissa a validar')).toBeNull();
    expect(carne && within(carne).queryByText('Premissa a validar')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Simples híbrido' }));
    await screen.findByText(/No Simples híbrido/u);
    expect(screen.queryByText('Premissa a validar')).toBeNull();
  });

  it('C8: o Explicar do arroz no tradicional abre com a premissa a validar, que sai da lista do fim', async () => {
    const reducao = carrinhoTradicional.premissas.find((p) => p.nome === 'Redução de alíquota dentro do DAS');
    const explicarArroz = { ...explicarCerveja, itemId: 'arroz-5kg', premissas: carrinhoTradicional.premissas };
    await montar(
      '/catalogo',
      api(SAUDE_REAL, (pedido) => (pedido.url.includes('/explicar/arroz-5kg') ? json(explicarArroz) : undefined)),
    );
    const nome = await screen.findByText('Arroz polido não parboilizado, pacote 5 kg', { selector: '.tabela__nome' });
    const linha = nome.closest('tr');
    if (!linha || !reducao) {
      throw new Error('sem linha ou sem premissa');
    }
    fireEvent.click(within(linha).getByRole('button', { name: /^Por que esse valor\?, /u }));
    const lateral = await screen.findByRole('dialog', { name: 'Arroz polido não parboilizado, pacote 5 kg' });
    const topo = await within(lateral).findByRole('region', { name: 'Premissa a validar' });
    // B3 do teste da demo: a premissa abre dizendo por que a lei diz zero e a conta cobra.
    expect(within(topo).getByText('Por que a lei diz zero e a conta não.')).toBeDefined();
    // Vem antes de "Por que paga isso" e não se repete nas premissas do fim.
    const porque = within(lateral).getByRole('region', { name: 'Por que paga isso' });
    expect(topo.compareDocumentPosition(porque) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const premissas = within(lateral).getByRole('region', { name: 'Premissas' });
    expect(within(premissas).queryByText('Redução de alíquota dentro do DAS')).toBeNull();
  });

  it('a carne mostra o erro em palavras e o Corrigir na própria linha', async () => {
    await montar('/catalogo', api(SAUDE_REAL));
    // O nome também está no total, em "Fora das contas" (UX-P7): a linha se acha pelo nome na célula do item.
    const nome = await screen.findByText('Carne bovina desossada, resfriada (kg)', { selector: '.tabela__nome' });
    const linha = nome.closest('tr');
    expect(linha).not.toBeNull();
    if (linha) {
      expect(within(linha).getByText('A NCM não combina com a classificação tributária')).toBeDefined();
      // UX-P6: o Corrigir é a ação principal da linha com erro, a primeira das ações, e as outras dizem o que fazem.
      // #183, F-1: com uma linha por item, cada ação diz de qual item é. O item vai num texto só para o leitor de
      // tela, depois do texto visível: o nome é "Corrigir, Carne…", e a lista de botões do leitor os distingue.
      const carne = 'Carne bovina desossada, resfriada (kg)';
      const acoes = within(linha).getAllByRole('button').map((b) => b.textContent);
      expect(acoes).toEqual(
        ['Corrigir', 'Por que esse valor?', 'Mudar preço', 'Editar cadastro'].map((a) => `${a}, ${carne}`),
      );
      expect(within(linha).getByRole('button', { name: `Corrigir, ${carne}` }).className).toBe('botao-secundario');
    }
  });

  it('a linha sem erro tem as três ações, sem o Corrigir (UX-P6)', async () => {
    await montar('/catalogo', api(SAUDE_REAL));
    const linha = (await screen.findByText('Cerveja de malte, lata 350 ml', NO_CATALOGO)).closest('tr');
    if (!linha) {
      throw new Error('sem linha');
    }
    const acoes = within(linha).getAllByRole('button').map((b) => b.textContent);
    const cerveja = 'Cerveja de malte, lata 350 ml';
    expect(acoes).toEqual(['Por que esse valor?', 'Mudar preço', 'Editar cadastro'].map((a) => `${a}, ${cerveja}`));
  });

  it('os cabeçalhos têm a dica do termo, que abre no clique e fecha com Esc (UX-P7)', async () => {
    await montar('/catalogo', api(SAUDE_REAL));
    const botao = await screen.findByRole('button', { name: 'O que é CBS?' });
    expect(botao.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByText(DICAS_DO_CATALOGO.cbs)).toBeNull();
    fireEvent.click(botao);
    expect(botao.getAttribute('aria-expanded')).toBe('true');
    const dica = document.getElementById(botao.getAttribute('aria-controls') ?? '');
    expect(dica?.getAttribute('role')).toBe('status');
    expect(dica?.textContent).toBe(DICAS_DO_CATALOGO.cbs);
    fireEvent.keyDown(botao, { key: 'Escape' });
    expect(screen.queryByText(DICAS_DO_CATALOGO.cbs)).toBeNull();
    for (const termo of ['IBS', 'o preço ao cliente', 'a margem']) {
      expect(screen.getByRole('button', { name: `O que é ${termo}?` })).toBeDefined();
    }
    // Item 4 do teste da demo: a coluna "Redução" só aparece quando algum item tem redução (no híbrido, o arroz).
    expect(screen.queryByRole('button', { name: 'O que é a redução?' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Simples híbrido' }));
    await screen.findByText(/No Simples híbrido/u);
    expect(await screen.findByRole('button', { name: 'O que é a redução?' })).toBeDefined();
  });

  it('a CBS, o IBS e o preço ao cliente também por unidade, como o preço de venda (UX-P7)', async () => {
    await montar('/catalogo', api(SAUDE_REAL));
    const linha = (await screen.findByText('Cerveja de malte, lata 350 ml', NO_CATALOGO)).closest('tr');
    if (!linha) {
      throw new Error('sem linha');
    }
    // A cerveja no tradicional: CBS R$ 4,40, IBS R$ 0,05 e preço ao cliente R$ 379,00, a cada 100 unidades.
    // Melhoria 6 do teste da demo: por padrão, o valor por unidade em destaque e o do lote embaixo.
    // Item 4 do teste da demo: CBS e IBS numa coluna só, com as parcelas embaixo; item 7: abaixo de 1 centavo, em
    // palavras.
    const tributos = () => linha.querySelector('td[data-rotulo="CBS + IBS"]')?.textContent;
    expect(tributos()).toBe('R$ 0,0445CBS R$ 0,044 + IBS menos de 1 centavopor UN');
    expect(within(linha).getByText('R$ 379,00 a cada 100')).toBeDefined();
    expect(linha.textContent).toContain('R$ 3,79');
    // "A cada 100" troca: o lote em destaque e o valor por unidade embaixo (UX-P7).
    fireEvent.click(screen.getByRole('button', { name: 'A cada 100' }));
    expect(tributos()).toBe('R$ 4,45CBS R$ 4,40 + IBS R$ 0,05a cada 100');
    expect(within(linha).getByText('R$ 3,79 por UN')).toBeDefined();
  });

  it('o total diz qual item ficou fora das contas e leva até a linha dele (UX-P7)', async () => {
    await montar('/catalogo', api(SAUDE_REAL));
    const total = (await screen.findByText(/^Total dos itens calculados/u)).closest('tr');
    if (!total) {
      throw new Error('sem total');
    }
    expect(total.textContent).toContain('Fora das contas:');
    fireEvent.click(within(total).getByRole('button', { name: 'Carne bovina desossada, resfriada (kg)' }));
    const nome = screen.getByText('Carne bovina desossada, resfriada (kg)', { selector: '.tabela__nome' });
    expect(document.activeElement).toBe(nome.closest('th'));
  });

  it('porUnidade divide o total do lote pela quantidade, sem arredondar', () => {
    expect(porUnidade('4.40', '100')).toBeCloseTo(0.044, 10);
    expect(porUnidade('379.00', '100')).toBe(3.79);
    expect(porUnidade(null, '100')).toBeNull();
    expect(porUnidade('4.40', '0')).toBeNull();
  });

  it('as premissas em "Como calculamos", fechado; as a validar no resumo e primeiro na lista (UX-P8)', async () => {
    await montar('/catalogo', api(SAUDE_REAL));
    const bloco = await screen.findByRole('region', { name: 'Premissas do cálculo' });
    const detalhe = (await within(bloco).findByText('Como calculamos')).closest('details');
    expect(detalhe?.open).toBe(false);
    const resumo = detalhe?.querySelector('summary')?.textContent;
    expect(resumo).toBe(
      'Como calculamos7 premissas; 4 a validar: Alíquotas nominais de 2027, Alíquota do Imposto Seletivo, Alíquotas ' +
        'efetivas do Simples (anexo I, atividade 01) e Redução de alíquota dentro do DAS.',
    );
    // Aberto, as a validar vêm primeiro, com o selo; as outras depois, na ordem da API.
    const nomes = Array.from(detalhe?.querySelectorAll('dt') ?? []).map((dt) => dt.textContent);
    expect(nomes).toEqual([
      'Alíquotas nominais de 2027A validar',
      'Alíquota do Imposto SeletivoA validar',
      'Alíquotas efetivas do Simples (anexo I, atividade 01)A validar',
      'Redução de alíquota dentro do DASA validar',
      'Crédito das compras no Simples tradicional',
      'Crédito das compras sem valor informado',
      'ICMS',
    ]);
  });

  it('premissaAValidar: as hipóteses que mudam o resultado, pelo nome do backend', () => {
    const aValidar = [
      'Redução de alíquota dentro do DAS',
      'Margem',
      'Alíquota do Imposto Seletivo',
      'Alíquotas nominais de 2027',
      'Alíquotas nominais de 2027 (crédito das compras)',
      'Alíquotas efetivas do Simples (anexo I, atividade 01)',
    ];
    const semDestaque = [
      'Alíquotas de 2026',
      'Alíquota do Imposto Seletivo na revenda',
      'Crédito das compras no Simples tradicional',
      'Crédito das compras sem valor informado',
      'Carga atual informada',
      'ICMS',
    ];
    expect(aValidar.filter((nome) => !premissaAValidar({ nome }))).toEqual([]);
    expect(semDestaque.filter((nome) => premissaAValidar({ nome }))).toEqual([]);
    expect(resumoDasPremissas([{ nome: 'ICMS' }]).total).toBe('1 premissa, nenhuma a validar.');
    expect(resumoDasPremissas([{ nome: 'ICMS' }, { nome: 'Margem' }])).toEqual({
      total: '2 premissas;',
      aValidar: '1 a validar:',
      nomes: 'Margem.',
    });
  });

  it('explicar abre a lateral com a lei, a memória do motor e as premissas', async () => {
    await montar('/catalogo', api(SAUDE_REAL));
    const linha = (await screen.findByText('Cerveja de malte, lata 350 ml', NO_CATALOGO)).closest('tr');
    if (!linha) {
      throw new Error('sem linha');
    }
    fireEvent.click(within(linha).getByRole('button', { name: /^Por que esse valor\?, /u }));
    const lateral = await screen.findByRole('dialog', { name: 'Cerveja de malte, lata 350 ml' });
    await within(lateral).findByRole('heading', { name: 'Memória de cálculo oficial' });
    // C7: o texto da calculadora (com os termos dela) fica recolhido para quem confere a conta.
    expect(within(lateral).getByText('Ver a conta da calculadora oficial').closest('details')?.open).toBe(false);
    expect(within(lateral).getByText(explicarCerveja.aviso)).toBeDefined();
    fireEvent.click(within(lateral).getByRole('button', { name: 'Fechar' }));
    expect(lateral.hasAttribute('open')).toBe(false);
  });

  it('alterar o preço manda o valor com ponto e 2 casas', async () => {
    const gravados: Record<string, unknown>[] = [];
    await montar(
      '/catalogo',
      api(SAUDE_REAL, (pedido) => {
        if (pedido.method === 'POST' && pedido.url.endsWith('/catalogo/cerveja-lata/preco')) {
          void corpoDe(pedido).then((c) => gravados.push(c));
          return json({});
        }
        return undefined;
      }),
      true,
    );
    const linha = (await screen.findByText('Cerveja de malte, lata 350 ml', NO_CATALOGO)).closest('tr');
    if (!linha) {
      throw new Error('sem linha');
    }
    fireEvent.click(within(linha).getByRole('button', { name: /^Mudar preço, /u }));
    const dialogo = await screen.findByRole('dialog', { name: 'Alterar o preço de venda' });
    fireEvent.change(within(dialogo).getByLabelText('Novo preço por unidade'), { target: { value: '3,99' } });
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Gravar o preço' }));
    await waitFor(() => {
      expect(gravados).toEqual([{ cnpj: '36817420000113', valorUnitario: '3.99' }]);
    });
  });

  it('o preço inválido acusa o próprio campo, sem chamar a API (ADR 0021, etapa 6)', async () => {
    const sessao = await montar('/catalogo', api(SAUDE_REAL), true);
    const linha = (await screen.findByText('Cerveja de malte, lata 350 ml', NO_CATALOGO)).closest('tr');
    if (!linha) {
      throw new Error('sem linha');
    }
    fireEvent.click(within(linha).getByRole('button', { name: /^Mudar preço, /u }));
    const dialogo = await screen.findByRole('dialog', { name: 'Alterar o preço de venda' });
    const campo = within(dialogo).getByLabelText('Novo preço por unidade');
    fireEvent.change(campo, { target: { value: '3,999' } });
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Gravar o preço' }));
    const erro = await within(dialogo).findByText(FRASE_DO_PRECO);
    expect(erro.className).toBe('campo__erro');
    expect(campo.getAttribute('aria-invalid')).toBe('true');
    expect(campo.getAttribute('aria-describedby')).toContain(erro.id);
    expect(sessao.pedidos.filter((p) => p.url.endsWith('/preco'))).toHaveLength(0);
  });

  it('o 429 ao gravar o preço segura o botão pelo Retry-After, e a falha recebe o foco (#183, F-2)', async () => {
    const sessao = await montar(
      '/catalogo',
      api(SAUDE_REAL, (pedido) =>
        pedido.url.endsWith('/preco')
          ? json({ type: 'about:blank', title: 'Too Many Requests', status: 429, detail: 'Muitos pedidos.' }, 429, {
              'Retry-After': '30',
            })
          : undefined,
      ),
      true,
    );
    const linha = (await screen.findByText('Cerveja de malte, lata 350 ml', NO_CATALOGO)).closest('tr');
    if (!linha) {
      throw new Error('sem linha');
    }
    fireEvent.click(within(linha).getByRole('button', { name: /^Mudar preço, /u }));
    const dialogo = await screen.findByRole('dialog', { name: 'Alterar o preço de venda' });
    fireEvent.change(within(dialogo).getByLabelText('Novo preço por unidade'), { target: { value: '3,99' } });
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Gravar o preço' }));
    const falha = await within(dialogo).findByText('Muitos pedidos.');
    expect(falha.getAttribute('role')).toBe('alert');
    await waitFor(() => {
      expect(document.activeElement).toBe(falha);
    });
    const botao = await within(dialogo).findByRole('button', { name: /^Aguarde /u });
    expect((botao as HTMLButtonElement).disabled).toBe(true);
    fireEvent.submit(botao.closest('form') as HTMLFormElement);
    expect(sessao.pedidos.filter((p) => p.url.endsWith('/preco'))).toHaveLength(1);
  });

  it('falha do cálculo aparece dentro do bloco, com Tentar de novo', async () => {
    await montar(
      '/catalogo',
      api(SAUDE_REAL, (pedido) =>
        pedido.url.endsWith('/carrinho/calcular')
          ? json({ type: '/problemas/motor-indisponivel', title: 'Motor oficial indisponível', status: 503, detail: 'x' }, 503)
          : undefined,
      ),
    );
    const alerta = await screen.findByRole('alert');
    expect(within(alerta.parentElement as HTMLElement).getByRole('button', { name: 'Tentar de novo' })).toBeDefined();
    // A falha do regime da tabela não se repete na comparação (UX-P2).
    expect(screen.queryByRole('region', { name: 'Tradicional × híbrido' })).toBeNull();
  });

  it('UX-P2: se só o outro regime falha, a falha fica na comparação e a tabela segue', async () => {
    const falha = { type: '/problemas/motor-indisponivel', title: 'Motor oficial indisponível', status: 503, detail: 'x' };
    await montar(
      '/catalogo',
      api(SAUDE_REAL, (pedido, corpo) =>
        pedido.url.endsWith('/carrinho/calcular') && (corpo as { regime: string }).regime === 'simples_hibrido'
          ? json(falha, 503)
          : undefined,
      ),
    );
    const bloco = await screen.findByRole('region', { name: 'Tradicional × híbrido' });
    const alerta = await within(bloco).findByRole('alert');
    expect(within(alerta.parentElement as HTMLElement).getByRole('button', { name: 'Tentar de novo' })).toBeDefined();
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(screen.getByRole('table', { name: /^Catálogo no Simples tradicional/u })).toBeDefined();
  });
});

describe('estados de falha (#183)', () => {
  const falhaDoMotor = {
    type: '/problemas/motor-indisponivel',
    title: 'Motor oficial indisponível',
    status: 503,
    detail: 'x',
  };
  const calculoFalha = api(SAUDE_REAL, (pedido) =>
    pedido.url.endsWith('/carrinho/calcular') ? json(falhaDoMotor, 503) : undefined,
  );
  const SEM_CALCULO = /^Depende do cálculo, que não carregou: veja o aviso em/u;

  it('E-1: no Painel, sem o cálculo, os blocos que dependem dele dizem isso em vez de carregar', async () => {
    await montar('/painel', calculoFalha);
    const margens = await screen.findByRole('region', { name: 'Margem de cada item contra a meta' });
    const falha = await within(margens).findByRole('alert');
    expect(within(falha.parentElement as HTMLElement).getByRole('button', { name: 'Tentar de novo' })).toBeDefined();
    for (const nome of ['Meus produtos', 'Cadastro a corrigir', 'Premissas da simulação']) {
      const bloco = screen.getByRole('region', { name: nome });
      expect(within(bloco).getByText(SEM_CALCULO)).toBeDefined();
      expect(within(bloco).queryByRole('status')).toBeNull(); // nenhum "Carregando…"
    }
    // A faixa de números some: sem o cálculo, não há número para mostrar.
    expect(screen.queryByRole('region', { name: 'Situação dos produtos' })).toBeNull();
    // A falha é dita uma vez só.
    expect(screen.getAllByRole('alert')).toHaveLength(1);
  });

  it('no Painel, com várias falhas juntas, só a do cálculo interrompe; as outras são lidas na fila', async () => {
    await montar(
      '/painel',
      api(SAUDE_REAL, (pedido) =>
        pedido.url.endsWith('/carrinho/calcular') || new URL(pedido.url).pathname.endsWith('/alertas')
          ? json(falhaDoMotor, 503)
          : undefined,
      ),
    );
    const margens = await screen.findByRole('region', { name: 'Margem de cada item contra a meta' });
    const alerta = await screen.findByRole('region', { name: 'O que fazer agora' });
    expect(await within(alerta).findByText('x')).toBeDefined();
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(within(margens).getByRole('alert')).toBeDefined();
    // A frase já está à vista e passa para a região de status, que nasceu vazia (#202, C21-5).
    expect(await within(alerta).findByText('x', { selector: '[role="status"]' })).toBeDefined();
  });

  it('E-1: no Catálogo, as premissas apontam para a falha da tabela', async () => {
    await montar('/catalogo', calculoFalha);
    const premissas = await screen.findByRole('region', { name: 'Premissas do cálculo' });
    expect(await within(premissas).findByText(/“CBS e IBS por item”\.$/u)).toBeDefined();
  });

  it('K-1: "Tentar de novo" diz "Tentando…" enquanto o pedido novo não volta', async () => {
    const normal = api(SAUDE_REAL);
    let calculos = 0;
    await montar('/painel', (pedido) => {
      if (!pedido.url.endsWith('/carrinho/calcular')) {
        return normal(pedido);
      }
      calculos += 1;
      // O primeiro cálculo falha; o seguinte fica a caminho (a resposta nunca chega neste teste).
      return calculos === 1 ? Promise.resolve(json(falhaDoMotor, 503)) : new Promise<Response>(() => undefined);
    });
    const alerta = await screen.findByRole('alert');
    fireEvent.click(within(alerta.parentElement as HTMLElement).getByRole('button', { name: 'Tentar de novo' }));
    expect(await within(alerta.parentElement as HTMLElement).findByRole('button', { name: 'Tentando…' })).toBeDefined();
  });
});

describe('barreira de erro', () => {
  it('resposta fora do formato quebra só a página: a barra e o rodapé continuam', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await montar(
      '/painel',
      api(SAUDE_REAL, (pedido) => (pedido.url.includes('/catalogo') ? json({ inesperado: true }) : undefined)),
    );
    await screen.findByRole('heading', { level: 1, name: 'Não foi possível mostrar esta tela' });
    expect(screen.getByRole('navigation', { name: 'Principal' })).toBeDefined();
    expect(screen.getByRole('contentinfo')).toBeDefined();
  });
});

describe('o carregamento anunciado (UX-P10)', () => {
  it('a região de status nasce vazia e diz "Carregando…" depois da espera; as barras são só desenho', () => {
    vi.useFakeTimers();
    try {
      render(<Carregando linhas={2} />);
      const status = screen.getByRole('status');
      // Sem aria-busy, que seguraria o anúncio da região viva (revisão da L2).
      expect(status.hasAttribute('aria-busy')).toBe(false);
      expect(status.textContent).toBe('');
      act(() => {
        vi.advanceTimersByTime(ESPERA_DO_ANUNCIO_MS);
      });
      expect(status.textContent).toBe(TEXTO_CARREGANDO);
      expect(status.querySelectorAll('.carregando__barra[aria-hidden="true"]')).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('regras puras', () => {
  it('lerPreco aceita vírgula ou ponto, até 2 casas e positivo', () => {
    expect(lerPreco('3,99')).toBe('3.99');
    expect(lerPreco('R$ 4')).toBe('4');
    expect(lerPreco('3,999')).toBeNull();
    expect(lerPreco('0')).toBeNull();
    expect(lerPreco('-1')).toBeNull();
    expect(lerPreco('1e3')).toBeNull();
  });

  it('o impacto da linha: a margem contra a meta, a redução e o item que não foi calculado', () => {
    const base = { estado: 'CALCULADO' as const, erros: [], motivoEstado: null, reducaoPct: null };
    expect(impactoDaLinha({ margemAlvoPct: '15' }, { ...base, margemPct: '11.19' })).toEqual({
      frase: 'Margem abaixo da meta',
      negativo: true,
      detalhe: null,
    });
    expect(impactoDaLinha({ margemAlvoPct: '15' }, { ...base, margemPct: '15', reducaoPct: '60' })).toEqual({
      frase: 'Margem na meta',
      negativo: false,
      detalhe: 'Alíquota reduzida em 60,00%',
    });
    expect(impactoDaLinha({ margemAlvoPct: '15' }, { ...base, margemPct: '21.76' }).frase).toBe('Margem acima da meta');
    expect(impactoDaLinha({ margemAlvoPct: '15' }, { ...base, margemPct: null, reducaoPct: '100' }).detalhe).toBe(
      'Alíquota zerada (redução de 100%)',
    );
    expect(impactoDaLinha({ margemAlvoPct: '15' }, { ...base, estado: 'FALHA_TECNICA', margemPct: null })).toEqual({
      frase: 'A calculadora oficial falhou neste item',
      negativo: true,
      detalhe: null,
    });
    expect(impactoDaLinha({ margemAlvoPct: '15' }, undefined).frase).toBe('—');
  });

  it('o achado soma CBS e IBS como a tela os mostra', () => {
    const achado = achadoDoCatalogo(carrinhoTradicional as never, 100);
    // Arroz: R$ 32,40 + R$ 0,36 = R$ 32,76 (a conta do inventário, §1).
    expect(achado).toContain('R$ 32,76 de CBS e IBS a cada 100 unidades');
  });
});
