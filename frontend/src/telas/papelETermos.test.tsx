// Os achados do mapa da 3c-a, consertados antes dela (plano v2.1, "Achados antes da 3c-a"):
// - o papel na gravação: o contador vê os botões desligados, com o motivo, e nada vai à API;
// - o novo aceite dos termos: com `termosAtuais: false`, as páginas com os dados da conta dão lugar ao aceite.
// O fetch é falso, com as respostas gravadas da API (src/teste/fixtures, as mesmas da C3b2).

import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App.tsx';
import { MOTIVO_DO_CONTADOR } from '../dados/empresa.ts';
import { carregarSessao } from '../sessao/acoes.ts';
import type { Conta } from '../sessao/conta.ts';
import { reiniciarFocoDePagina } from '../shell/Pagina.tsx';
import alertasDaDemo from '../teste/fixtures/alertas.json';
import alertasDaEmpresaNova from '../teste/fixtures/alertas-empresa-nova.json';
import catalogoComItens from '../teste/fixtures/c3b2-catalogo-com-itens.json';
import notasDaConta from '../teste/fixtures/c3b2-notas.json';
import carrinhoDaDemo from '../teste/fixtures/carrinho-simples_tradicional.json';
import catalogoDaDemo from '../teste/fixtures/catalogo.json';
import catalogoDaEmpresaNova from '../teste/fixtures/catalogo-empresa-nova.json';
import { CONTA_DE_TESTE, NO_CATALOGO, SAUDE_REAL, json, sessaoDeTeste } from '../teste/sessaoDeTeste.ts';
import { VERSAO_TERMOS } from './legal.ts';
import { FRASE_ACEITE_NOVOS_TERMOS, TITULO_NOVOS_TERMOS } from './NovosTermos.tsx';

const CNPJ = catalogoDaEmpresaNova.empresa.cnpj;
const ORGANIZACAO = { id: 'c'.repeat(32), nome: 'Cliente de teste' };

function contaCom(papel: Conta['organizacao']['papel'], extra: Partial<Conta> = {}): Conta {
  return {
    ...CONTA_DE_TESTE,
    organizacao: { ...ORGANIZACAO, papel },
    empresas: [CNPJ],
    organizacoes: [{ ...ORGANIZACAO, papel, empresas: [CNPJ] }],
    ...extra,
  };
}

const TERMOS_ANTIGOS: Partial<Conta> = {
  termos: { versao: '2026-11-26', aceitosEm: '2026-11-26T12:00:00Z' },
  termosAtuais: false,
};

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
}

type Rotas = Record<string, (pedido: Pedido) => Response>;

interface Opcoes {
  catalogo?: object;
  rotas?: Rotas;
}

async function montar(caminho: string, conta: Conta, { catalogo = catalogoDaEmpresaNova, rotas = {} }: Opcoes = {}) {
  history.replaceState(null, '', caminho);
  const pedidos: Pedido[] = [];
  const sessao = sessaoDeTeste(async (req) => {
    const url = new URL(req.url);
    const texto = req.method === 'GET' ? '' : await req.clone().text();
    const pedido: Pedido = {
      rota: `${req.method} ${url.pathname}`,
      corpo: texto === '' ? null : (JSON.parse(texto) as unknown),
      comCookie: req.credentials !== 'omit',
    };
    pedidos.push(pedido);
    const especial = rotas[pedido.rota];
    if (especial) {
      return especial(pedido);
    }
    switch (pedido.rota) {
      case 'GET /saude':
        return json(SAUDE_REAL);
      case 'GET /conta':
        return json(conta);
      case 'GET /catalogo':
        return json(pedido.comCookie ? catalogo : catalogoDaDemo);
      case 'POST /carrinho/calcular':
        return json(carrinhoDaDemo);
      case 'GET /alertas':
        return json(pedido.comCookie ? alertasDaEmpresaNova : alertasDaDemo);
      case 'GET /notas':
        return json(notasDaConta);
      default:
        return json({ type: 'about:blank', title: 'Not Found', status: 404 }, 404);
    }
  });
  render(<App sessao={sessao} />);
  await act(() => carregarSessao(sessao));
  return { sessao, pedidos };
}

const principal = () => within(screen.getByRole('main'));
const deRota = (pedidos: Pedido[], rota: string) => pedidos.filter((p) => p.rota === rota);
const ROTAS_DE_DADOS = ['GET /catalogo', 'GET /alertas', 'GET /notas', 'POST /carrinho/calcular'];

function motivoDe(botao: HTMLElement): string | null | undefined {
  return document.getElementById(botao.getAttribute('aria-describedby') ?? '')?.textContent;
}

// ---------------------------------------------------------------------------
// Achado 1: o papel na gravação

describe('o papel na gravação (só o dono e o membro mudam os dados da empresa)', () => {
  it('o contador vê o cadastro do item com o motivo, e o clique diz por quê sem abrir o formulário (C6)', async () => {
    await montar('/catalogo', contaCom('contador'));
    const botao = await principal().findByRole('button', { name: 'Cadastrar o primeiro item' });
    expect(botao).toHaveProperty('disabled', false);
    expect(motivoDe(botao)).toBe(MOTIVO_DO_CONTADOR);
    fireEvent.click(botao);
    const aviso = (await principal().findAllByRole('alert')).find((a) => a.textContent === MOTIVO_DO_CONTADOR);
    if (aviso === undefined) {
      throw new Error('o aviso do contador não apareceu');
    }
    // O contador não cria espaço: o caminho dele é sugerir.
    expect(within(aviso).queryByRole('button', { name: 'Criar meu espaço' })).toBeNull();
    expect(screen.queryByRole('dialog', { name: 'Cadastrar item' })).toBeNull();
  });

  // O botão "Alterar" só abre o diálogo (ver o item), como na demonstração sem espaço: o envio dentro dele é que é
  // barrado, com o motivo em destaque (C6). "Mudar preço" vira "Sugerir preço" (3c-a): o contador sugere, não grava.
  it('o contador abre o item, mas o envio é barrado, sugere no lugar do preço, e nada vai à API', async () => {
    const { pedidos } = await montar('/catalogo', contaCom('contador'), { catalogo: catalogoComItens });
    const linha = (await principal().findByText('Arroz tipo 1, pacote 5 kg', NO_CATALOGO)).closest('tr') as HTMLElement;

    expect(within(linha).queryByRole('button', { name: /^Mudar preço, /u })).toBeNull();
    fireEvent.click(within(linha).getByRole('button', { name: /^Sugerir preço, /u }));
    const sugerir = within(screen.getByRole('dialog', { name: 'Sugerir o preço de venda' }));
    expect(sugerir.getByRole('button', { name: 'Enviar a sugestão' })).toHaveProperty('disabled', false);
    fireEvent.click(sugerir.getByRole('button', { name: 'Cancelar' }));

    fireEvent.click(within(linha).getByRole('button', { name: /^Editar cadastro, /u }));
    const item = within(screen.getByRole('dialog', { name: 'Editar o cadastro do item' }));
    expect(item.getAllByText(MOTIVO_DO_CONTADOR).length).toBeGreaterThan(0);
    fireEvent.click(item.getByRole('button', { name: 'Salvar o item' }));
    expect((await item.findAllByRole('alert')).some((a) => a.textContent === MOTIVO_DO_CONTADOR)).toBe(true);
    fireEvent.click(item.getByRole('button', { name: 'Arquivar o item…' }));
    // O arquivamento não chega a pedir a confirmação.
    expect(item.queryByRole('button', { name: /^Arquivar Arroz/u })).toBeNull();

    const gravacoes = pedidos.filter((p) => !p.rota.startsWith('GET ') && p.rota !== 'POST /carrinho/calcular');
    expect(gravacoes).toEqual([]);
  });

  it('o contador não importa nota: escolhe o arquivo, e o clique diz por quê (C6)', async () => {
    const { pedidos } = await montar('/notas', contaCom('contador'));
    const botao = await principal().findByRole('button', { name: 'Importar nota' });
    const campo = principal().getByLabelText('Arquivo XML da NF-e');
    expect(campo).toHaveProperty('disabled', false);
    fireEvent.change(campo, { target: { files: [new File(['<NFe/>'], 'nfe.xml', { type: 'text/xml' })] } });
    expect(motivoDe(botao)).toBe(MOTIVO_DO_CONTADOR);
    fireEvent.click(botao);
    expect((await principal().findByRole('alert')).textContent).toBe(MOTIVO_DO_CONTADOR);
    expect(deRota(pedidos, 'POST /nfe/importar')).toHaveLength(0);
  });

  it('o membro grava, como o dono', async () => {
    await montar('/catalogo', contaCom('membro'));
    const botao = await principal().findByRole('button', { name: 'Cadastrar o primeiro item' });
    expect(botao).toHaveProperty('disabled', false);
    expect(principal().queryByText(MOTIVO_DO_CONTADOR)).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Achado 3: o novo aceite dos termos

describe('o novo aceite dos termos de uso', () => {
  it('com os termos antigos, o Painel dá lugar ao aceite, e nenhum dado da empresa é pedido', async () => {
    const { pedidos } = await montar('/painel', contaCom('dono', TERMOS_ANTIGOS));
    expect(await principal().findByRole('heading', { level: 1, name: TITULO_NOVOS_TERMOS })).toBeTruthy();
    expect(principal().getByText(/Você aceitou a versão de 26\/11\/2026\./u)).toBeTruthy();
    expect(principal().getByRole('link', { name: 'Ler os termos de uso' }).getAttribute('href')).toBe('/termos');
    for (const rota of ROTAS_DE_DADOS) {
      expect(deRota(pedidos, rota)).toHaveLength(0);
    }
  });

  it('a conta de antes do B0 (sem aceite gravado) também aceita', async () => {
    await montar('/painel', contaCom('dono', { termos: null, termosAtuais: false }));
    expect(await principal().findByText(/Não há registro de aceite dos termos nesta conta\./u)).toBeTruthy();
  });

  it.each(['/catalogo', '/regime', '/notas', '/contador', '/empresa', '/empresa/nova', '/clientes'])(
    '%s também pede o aceite',
    async (caminho) => {
      await montar(caminho, contaCom('dono', TERMOS_ANTIGOS));
      expect(await principal().findByRole('heading', { level: 1, name: TITULO_NOVOS_TERMOS })).toBeTruthy();
    },
  );

  it('sem marcar a caixa, nada vai à API, e a caixa diz por quê', async () => {
    const { pedidos } = await montar('/painel', contaCom('dono', TERMOS_ANTIGOS));
    fireEvent.click(await principal().findByRole('button', { name: 'Aceitar e continuar' }));
    expect(principal().getByText(FRASE_ACEITE_NOVOS_TERMOS)).toBeTruthy();
    expect(document.activeElement).toBe(principal().getByRole('checkbox'));
    expect(deRota(pedidos, 'POST /conta/termos')).toHaveLength(0);
  });

  it('aceitar manda a versão atual com o cookie, e a página pedida aparece', async () => {
    const aceita = contaCom('dono', { termos: { versao: VERSAO_TERMOS, aceitosEm: '2026-11-28T15:00:00Z' }, termosAtuais: true });
    const { pedidos } = await montar('/painel', contaCom('dono', TERMOS_ANTIGOS), {
      rotas: { 'POST /conta/termos': () => json(aceita) },
    });
    fireEvent.click(await principal().findByRole('checkbox', { name: /Li e aceito os termos de uso/u }));
    fireEvent.click(principal().getByRole('button', { name: 'Aceitar e continuar' }));
    expect(await principal().findByRole('heading', { level: 1, name: /^(Bom dia|Boa tarde|Boa noite)$/ })).toBeTruthy();
    const [envio] = deRota(pedidos, 'POST /conta/termos');
    expect(envio?.corpo).toEqual({ termosAceitos: VERSAO_TERMOS });
    expect(envio?.comCookie).toBe(true);
    expect(deRota(pedidos, 'GET /catalogo').every((p) => p.comCookie)).toBe(true);
  });

  it('a recusa da API aparece no formulário, e a página não muda', async () => {
    const recusa = { type: 'about:blank', title: 'Unprocessable Entity', status: 422, detail: 'Use a versão atual dos termos.' };
    await montar('/painel', contaCom('dono', TERMOS_ANTIGOS), { rotas: { 'POST /conta/termos': () => json(recusa, 422) } });
    fireEvent.click(await principal().findByRole('checkbox', { name: /Li e aceito/u }));
    fireEvent.click(principal().getByRole('button', { name: 'Aceitar e continuar' }));
    expect(await principal().findByRole('alert')).toHaveProperty('textContent', recusa.detail);
    expect(principal().getByRole('heading', { level: 1, name: TITULO_NOVOS_TERMOS })).toBeTruthy();
  });

  it('Sua conta continua aberta (baixar os dados e excluir a conta) e diz que há uma versão nova', async () => {
    await montar('/conta', contaCom('dono', TERMOS_ANTIGOS));
    expect(await principal().findByRole('heading', { level: 1, name: 'Sua conta' })).toBeTruthy();
    expect(principal().getByText(/Há uma versão nova/u)).toBeTruthy();
    expect(principal().getByRole('heading', { name: 'Baixar os seus dados' })).toBeTruthy();
  });

  it('a demonstração continua livre: dados fictícios, sem o cookie', async () => {
    const { pedidos } = await montar('/painel', contaCom('dono', TERMOS_ANTIGOS));
    fireEvent.click(await principal().findByRole('link', { name: 'Explorar a demonstração' }));
    expect(await principal().findByRole('heading', { level: 1, name: /^(Bom dia|Boa tarde|Boa noite)$/ })).toBeTruthy();
    const catalogo = deRota(pedidos, 'GET /catalogo');
    expect(catalogo.length).toBeGreaterThan(0);
    expect(catalogo.every((p) => !p.comCookie)).toBe(true);
  });

  it('os termos de uso (página pública) abrem sem o aceite', async () => {
    await montar('/termos', contaCom('dono', TERMOS_ANTIGOS));
    expect(await principal().findByRole('heading', { level: 1, name: 'Termos de uso' })).toBeTruthy();
  });

  it('com os termos atuais, nada muda', async () => {
    await montar('/painel', contaCom('dono'));
    expect(await principal().findByRole('heading', { level: 1, name: /^(Bom dia|Boa tarde|Boa noite)$/ })).toBeTruthy();
    expect(principal().queryByText(TITULO_NOVOS_TERMOS)).toBeNull();
  });
});
