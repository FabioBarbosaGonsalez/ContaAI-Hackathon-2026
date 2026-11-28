import { describe, expect, it } from 'vitest';
import { json, sessaoDeTeste } from '../teste/sessaoDeTeste.ts';
import {
  MAX_CARACTERES,
  MAX_MENSAGENS,
  SessaoConversa,
  caracteres,
  mensagensDoPedido,
  type ChatResposta,
  type ContextoChat,
  type EntradaDaConversa,
} from './conversa.ts';

const CHAVE = 'conta:org:36817420000113';
const OUTRA = 'conta:outra:36817420000113';

function resposta(texto: string): ChatResposta {
  return {
    resposta: texto,
    acoesPropostas: [],
    ferramentasChamadas: [],
    provedor: 'roteiro',
    verificacao: 'aprovada',
    simulado: false,
    avisoSimulacao: null,
    premissas: [],
    aviso: 'Aviso legal de teste.',
    avisoIa: null,
    perguntasRestantes: null,
  };
}

const CONTEXTO: ContextoChat = {
  data: '2027-03-15',
  uf: 'SP',
  municipio: 3550308,
  regime: 'simples_hibrido',
  itens: [],
  cnpj: '36817420000113',
};

async function corpoDe(pedido: Request): Promise<Record<string, unknown>> {
  return (await pedido.clone().json()) as Record<string, unknown>;
}

function conversaNa(chave: string): SessaoConversa {
  const conversa = new SessaoConversa();
  conversa.acompanhar(chave);
  return conversa;
}

describe('mensagens do pedido', () => {
  it('conta caracteres como o Python (um emoji é um)', () => {
    expect(caracteres('a😀b')).toBe(3); // taste-skill-ignore: o emoji testa a contagem por ponto de código
    expect('a😀b'.length).toBe(4); // taste-skill-ignore: o emoji testa a contagem por ponto de código
  });

  it('mandam as entradas de antes e a pergunta nova, alternando, a última do usuário', () => {
    const entradas: EntradaDaConversa[] = [
      { papel: 'usuario', texto: 'p1' },
      { papel: 'assistente', texto: 'r1', resposta: resposta('r1') },
    ];
    expect(mensagensDoPedido(entradas, 'p2')).toEqual([
      { papel: 'usuario', texto: 'p1' },
      { papel: 'assistente', texto: 'r1' },
      { papel: 'usuario', texto: 'p2' },
    ]);
  });

  it('ficam nas últimas 50 e começam por uma do usuário', () => {
    const entradas: EntradaDaConversa[] = [];
    for (let i = 0; i < 30; i++) {
      entradas.push({ papel: 'usuario', texto: `p${String(i)}` }, { papel: 'assistente', texto: `r${String(i)}`, resposta: resposta('') });
    }
    const mensagens = mensagensDoPedido(entradas, 'nova');
    expect(mensagens.length).toBeLessThanOrEqual(MAX_MENSAGENS);
    expect(mensagens.length).toBe(MAX_MENSAGENS - 1);
    expect(mensagens[0]?.papel).toBe('usuario');
    expect(mensagens.at(-1)).toEqual({ papel: 'usuario', texto: 'nova' });
    expect(mensagens.at(-2)).toEqual({ papel: 'assistente', texto: 'r29' });
  });

  it('cortam a resposta longa do assistente no limite do contrato, sem partir um emoji', () => {
    const longa = '😀'.repeat(MAX_CARACTERES + 10); // taste-skill-ignore: o emoji testa a contagem por ponto de código
    const [, assistente] = mensagensDoPedido(
      [
        { papel: 'usuario', texto: 'p' },
        { papel: 'assistente', texto: longa, resposta: resposta(longa) },
      ],
      'q',
    );
    expect(caracteres(assistente?.texto ?? '')).toBe(MAX_CARACTERES);
    expect(assistente?.texto).toBe('😀'.repeat(MAX_CARACTERES)); // taste-skill-ignore: o emoji testa a contagem por ponto de código
  });
});

describe('a conversa', () => {
  it('pergunta e guarda a pergunta e a resposta, com o contexto e sem aceite quando não há', async () => {
    const sessao = sessaoDeTeste(() => json(resposta('Olá.')));
    const conversa = conversaNa(CHAVE);
    const resultado = await conversa.perguntar(sessao.api, { chave: CHAVE, texto: '  Oi  ', contexto: CONTEXTO, aceiteIa: null });
    expect(resultado).toEqual({ tipo: 'respondida', resposta: resposta('Olá.') });
    const [pedido] = sessao.pedidos;
    expect(pedido?.method).toBe('POST');
    expect(new URL(pedido?.url ?? '').pathname).toBe('/chat');
    expect(await corpoDe(pedido as Request)).toEqual({ mensagens: [{ papel: 'usuario', texto: 'Oi' }], contexto: CONTEXTO });
    expect(conversa.obter()).toMatchObject({
      chave: CHAVE,
      pendente: null,
      entradas: [
        { papel: 'usuario', texto: 'Oi' },
        { papel: 'assistente', texto: 'Olá.' },
      ],
    });
  });

  it('sem conta, manda o aceite desta conversa; sem contexto, não manda o campo', async () => {
    const sessao = sessaoDeTeste(() => json(resposta('ok')));
    const conversa = conversaNa(CHAVE);
    conversa.marcarAceite(CHAVE, '2026-11-28');
    expect(conversa.obter().aceiteIa).toBe('2026-11-28');
    await conversa.perguntar(sessao.api, { chave: CHAVE, texto: 'Oi', contexto: null, aceiteIa: '2026-11-28' });
    expect(await corpoDe(sessao.pedidos[0] as Request)).toEqual({
      mensagens: [{ papel: 'usuario', texto: 'Oi' }],
      aceiteIa: '2026-11-28',
    });
  });

  it('a segunda pergunta leva a conversa de antes', async () => {
    let n = 0;
    const sessao = sessaoDeTeste(() => json(resposta(`r${String(++n)}`)));
    const conversa = conversaNa(CHAVE);
    await conversa.perguntar(sessao.api, { chave: CHAVE, texto: 'p1', contexto: null, aceiteIa: null });
    await conversa.perguntar(sessao.api, { chave: CHAVE, texto: 'p2', contexto: null, aceiteIa: null });
    expect((await corpoDe(sessao.pedidos[1] as Request)).mensagens).toEqual([
      { papel: 'usuario', texto: 'p1' },
      { papel: 'assistente', texto: 'r1' },
      { papel: 'usuario', texto: 'p2' },
    ]);
  });

  it('recusa sem mandar nada: outra chave, texto vazio, texto longo e outra pergunta em andamento', async () => {
    let liberar: (r: Response) => void = () => undefined;
    const sessao = sessaoDeTeste(
      () =>
        new Promise<Response>((resolver) => {
          liberar = resolver;
        }),
    );
    const conversa = conversaNa(CHAVE);
    const base = { contexto: null, aceiteIa: null };
    expect(await conversa.perguntar(sessao.api, { ...base, chave: OUTRA, texto: 'p' })).toEqual({ tipo: 'recusada', motivo: 'chave' });
    expect(await conversa.perguntar(sessao.api, { ...base, chave: CHAVE, texto: '   ' })).toEqual({ tipo: 'recusada', motivo: 'vazia' });
    const longa = 'a'.repeat(MAX_CARACTERES + 1);
    expect(await conversa.perguntar(sessao.api, { ...base, chave: CHAVE, texto: longa })).toEqual({ tipo: 'recusada', motivo: 'longa' });
    expect(sessao.pedidos).toHaveLength(0);

    // 4.000 emojis cabem: são 4.000 caracteres para o backend, embora sejam 8.000 unidades no JavaScript.
    const primeira = conversa.perguntar(sessao.api, { ...base, chave: CHAVE, texto: '😀'.repeat(MAX_CARACTERES) }); // taste-skill-ignore: o emoji testa a contagem por ponto de código
    await Promise.resolve();
    expect(conversa.obter().pendente).toBe('😀'.repeat(MAX_CARACTERES)); // taste-skill-ignore: o emoji testa a contagem por ponto de código
    expect(await conversa.perguntar(sessao.api, { ...base, chave: CHAVE, texto: 'outra' })).toEqual({ tipo: 'recusada', motivo: 'ocupada' });
    await esperarPedidos(sessao.pedidos, 1);
    liberar(json(resposta('ok')));
    expect((await primeira).tipo).toBe('respondida');
    expect(sessao.pedidos).toHaveLength(1);
  });

  it('se o pedido falha, a pergunta volta para o campo e a conversa continua como estava', async () => {
    const sessao = sessaoDeTeste(() =>
      json({ type: '/problemas/ia-indisponivel', title: 'IA indisponível', status: 503, detail: 'Fora do ar.' }, 503),
    );
    const conversa = conversaNa(CHAVE);
    const resultado = await conversa.perguntar(sessao.api, { chave: CHAVE, texto: 'Oi', contexto: null, aceiteIa: null });
    expect(resultado.tipo).toBe('falhou');
    if (resultado.tipo === 'falhou') {
      expect(resultado.pergunta).toBe('Oi');
      expect(resultado.erro.status).toBe(503);
    }
    expect(conversa.obter()).toMatchObject({ chave: CHAVE, entradas: [], pendente: null });
  });

  it('trocar de chave com a pergunta no ar cancela o pedido e descarta a resposta', async () => {
    let sinal: AbortSignal | null = null;
    const sessao = sessaoDeTeste(
      (pedido) =>
        new Promise<Response>((resolver) => {
          sinal = pedido.signal;
          setTimeout(() => {
            resolver(json(resposta('da empresa anterior')));
          }, 10);
        }),
    );
    const conversa = conversaNa(CHAVE);
    const pergunta = conversa.perguntar(sessao.api, { chave: CHAVE, texto: 'Oi', contexto: null, aceiteIa: null });
    await esperarPedidos(sessao.pedidos, 1);
    conversa.acompanhar(OUTRA);
    expect(await pergunta).toEqual({ tipo: 'descartada' });
    expect((sinal as AbortSignal | null)?.aborted).toBe(true);
    expect(conversa.obter()).toEqual({ chave: OUTRA, entradas: [], pendente: null, aceiteIa: null });
  });

  it('a resposta que chega depois da troca de chave é descartada mesmo se o cliente não respeitar o cancelamento', async () => {
    // Um cliente que responde sempre, cancelado ou não: a conversa não pode depender só do sinal.
    const teimoso = {
      POST: () => Promise.resolve({ data: resposta('da empresa anterior'), response: new Response(null) }),
    } as unknown as Parameters<SessaoConversa['perguntar']>[0];
    const conversa = conversaNa(CHAVE);
    const pergunta = conversa.perguntar(teimoso, { chave: CHAVE, texto: 'Oi', contexto: null, aceiteIa: null });
    conversa.acompanhar(OUTRA);
    expect(await pergunta).toEqual({ tipo: 'descartada' });
    expect(conversa.obter()).toEqual({ chave: OUTRA, entradas: [], pendente: null, aceiteIa: null });
  });

  it('a mesma chave mantém a conversa; outra chave a apaga, com o aceite desta conversa', async () => {
    const sessao = sessaoDeTeste(() => json(resposta('ok')));
    const conversa = conversaNa(CHAVE);
    conversa.marcarAceite(CHAVE, '2026-11-28');
    await conversa.perguntar(sessao.api, { chave: CHAVE, texto: 'Oi', contexto: null, aceiteIa: '2026-11-28' });
    conversa.acompanhar(CHAVE);
    expect(conversa.obter().entradas).toHaveLength(2);
    expect(conversa.daChave(OUTRA)).toEqual({ chave: OUTRA, entradas: [], pendente: null, aceiteIa: null });
    conversa.acompanhar(OUTRA);
    expect(conversa.obter()).toEqual({ chave: OUTRA, entradas: [], pendente: null, aceiteIa: null });
    conversa.marcarAceite(CHAVE, '2026-11-28');
    expect(conversa.obter().aceiteIa).toBeNull();
    conversa.acompanhar(null);
    expect(conversa.obter().chave).toBeNull();
  });

  it('"Nova conversa" apaga as mensagens e o aceite na mesma chave', async () => {
    const sessao = sessaoDeTeste(() => json(resposta('ok')));
    const conversa = conversaNa(CHAVE);
    conversa.marcarAceite(CHAVE, '2026-11-28');
    await conversa.perguntar(sessao.api, { chave: CHAVE, texto: 'Oi', contexto: null, aceiteIa: '2026-11-28' });
    conversa.esquecer();
    expect(conversa.obter()).toEqual({ chave: CHAVE, entradas: [], pendente: null, aceiteIa: null });
  });

  it('avisa quem acompanha a cada mudança', async () => {
    const sessao = sessaoDeTeste(() => json(resposta('ok')));
    const conversa = conversaNa(CHAVE);
    let avisos = 0;
    const largar = conversa.assinar(() => {
      avisos++;
    });
    await conversa.perguntar(sessao.api, { chave: CHAVE, texto: 'Oi', contexto: null, aceiteIa: null });
    expect(avisos).toBe(2); // a pergunta pendente e a resposta
    largar();
    conversa.esquecer();
    expect(avisos).toBe(2);
  });

  it('nada vai ao armazenamento do navegador', async () => {
    localStorage.clear();
    sessionStorage.clear();
    const sessao = sessaoDeTeste(() => json(resposta('ok')));
    const conversa = conversaNa(CHAVE);
    await conversa.perguntar(sessao.api, { chave: CHAVE, texto: 'Preço do arroz', contexto: CONTEXTO, aceiteIa: null });
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
  });
});

/** Espera o pedido sair (o middleware da sessão roda antes do fetch). */
async function esperarPedidos(pedidos: Request[], n: number): Promise<void> {
  for (let i = 0; i < 50 && pedidos.length < n; i++) {
    await new Promise((r) => setTimeout(r, 1));
  }
  expect(pedidos).toHaveLength(n);
}
