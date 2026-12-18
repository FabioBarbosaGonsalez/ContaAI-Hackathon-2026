// Os dados de uma empresa na tela: catálogo, cálculo por regime e alertas, e se a tela pode gravar.
//
// De quem são os dados (C3a, ADR 0018):
// - na demonstração (compartilhada, num espaço, ou quem tem conta e escolheu vê-la): a Distribuidora Serra Azul EPP
//   (fictícia, data/demo);
// - na conta: a empresa que a organização da sessão cadastrou, a primeira do GET /conta (em ordem de CNPJ). O seletor
//   (3c-a) troca a organização, não a empresa: a tela mostra uma empresa por organização (decisão B). Sem empresa,
//   nenhuma tela pede dados: a primeira vez leva ao cadastro.
//
// Quem grava na conta (ADR 0017, etapa 8; ADR 0019): só os papéis de PAPEIS_QUE_EDITAM, a mesma lista do backend
// (app/api/dependencias.py), conferida em dados.test.ts. A lista diz quem pode, nunca quem não pode: um papel novo
// fica só de leitura até ser posto nela de propósito. O contador (3c-B) só sugere.

import { useEffect } from 'react';
import { chamar, type ClienteApi, type Resposta } from '../api/cliente.ts';
import type { Conta, Papel } from '../sessao/conta.ts';
import { useSessao } from '../sessao/contexto.tsx';
import { useConta, useEspaco, useModo } from '../sessao/ganchos.ts';
import {
  pedidoDeRegime,
  pedidoDoCatalogo,
  type Alerta,
  type Carrinho,
  type Catalogo,
  type ClienteB2B,
  type Comparacao,
  type Notas,
  type ReciboDaNota,
  type ReciboNota,
  type Regime,
} from './pedidos.ts';
import { useRecurso, type EstadoRecurso } from './recurso.ts';

/** Os papéis que mudam os dados da empresa: o catálogo, os clientes, as notas, os preços, os alertas e as classificações. */
export const PAPEIS_QUE_EDITAM: ReadonlySet<Papel> = new Set<Papel>(['dono', 'membro']);

/**
 * Os papéis que administram a organização: convidar, ver e tirar integrantes e passar a posse (3c-B). A mesma lista
 * do backend (PAPEIS_QUE_ADMINISTRAM), conferida em papeis.test.ts.
 */
export const PAPEIS_QUE_ADMINISTRAM: ReadonlySet<Papel> = new Set<Papel>(['dono']);

/** O nome de cada papel na tela. O tipo vem do contrato: um papel novo lá obriga a escrever o nome aqui. */
export const NOME_DO_PAPEL: Record<Papel, string> = {
  dono: 'Dono',
  membro: 'Membro',
  contador: 'Contador (só sugere)',
};

/** Por que o contador não grava (decisão D3 da 3c-B: ele só sugere). O botão diz isso no clique (C6). */
export const MOTIVO_DO_CONTADOR = 'O contador só sugere: quem muda os dados da empresa é o dono ou um membro.';

/** Para um papel fora da lista: a frase do backend (RECUSA_EDICAO, app/api/dependencias.py). */
export const MOTIVO_DO_PAPEL = 'O seu papel na organização não permite mudar os dados da empresa.';

/** CNPJ fictício da distribuidora da demonstração (data/demo/distribuidora.json). */
export const CNPJ_DEMONSTRACAO = '36817420000113';

export type EmpresaDaTela =
  /** A API ainda não respondeu ao /saude ou, no modo real, a tela ainda não sabe se há conta. */
  | { tipo: 'esperando' }
  /**
   * A API não disse quem entrou (o GET /conta falhou). Quem tem conta veria dados fictícios no lugar dos seus: nenhum
   * dado é pedido até a pessoa tentar de novo ou escolher a demonstração (revisão da L4, R3-15).
   */
  | { tipo: 'conta-nao-conferida' }
  | { tipo: 'demonstracao'; cnpj: string }
  | { tipo: 'conta'; cnpj: string; organizacao: string; papel: Papel }
  /** A conta ainda não cadastrou a empresa. Só o dono cadastra (ADR 0017, etapa 8). */
  | { tipo: 'sem-empresa'; papel: Conta['organizacao']['papel'] };

/** A empresa cujos dados a tela mostra: a fonte única do CNPJ de todo pedido de dados. */
export function useEmpresaDaTela(): EmpresaDaTela {
  const modo = useModo();
  const conta = useConta();
  if (modo.tipo !== 'pronto' || conta.tipo === 'carregando') {
    return { tipo: 'esperando' };
  }
  if (conta.tipo === 'conectada' && !conta.naDemo) {
    const [cnpj] = conta.conta.empresas;
    const { organizacao } = conta.conta;
    return cnpj === undefined
      ? { tipo: 'sem-empresa', papel: organizacao.papel }
      : { tipo: 'conta', cnpj, organizacao: organizacao.id, papel: organizacao.papel };
  }
  if (conta.tipo === 'erro' && !conta.naDemo) {
    return { tipo: 'conta-nao-conferida' };
  }
  return { tipo: 'demonstracao', cnpj: CNPJ_DEMONSTRACAO };
}

/** O CNPJ da empresa da tela, ou null quando nenhum dado deve ser pedido. */
export function useCnpjDaTela(): string | null {
  const empresa = useEmpresaDaTela();
  return empresa.tipo === 'demonstracao' || empresa.tipo === 'conta' ? empresa.cnpj : null;
}

/**
 * De onde vêm os dados: o espaço próprio, a demonstração compartilhada ou a organização da conta. Entra na chave
 * de todo dado, junto do CNPJ: trocar de espaço, de conta ou de empresa nunca mostra o dado da anterior.
 *
 * Devolve null (nenhum pedido sai) enquanto a API não responde, enquanto a tela não sabe se há conta (também quando não
 * deu para conferir) e na conta sem empresa (ADR 0016 e ADR 0018).
 */
export function useOrigemDosDados(): string | null {
  const modo = useModo();
  const espaco = useEspaco();
  const empresa = useEmpresaDaTela();
  if (modo.tipo !== 'pronto' || (empresa.tipo !== 'demonstracao' && empresa.tipo !== 'conta')) {
    return null;
  }
  if (empresa.tipo === 'conta') {
    return `conta:${empresa.organizacao}`;
  }
  return espaco.tipo === 'ativo' ? `espaco:${espaco.espaco.id}` : `compartilhada:${modo.saude.modo}`;
}

/** A chave de um dado da empresa da tela (a rota, o CNPJ e a origem), ou null quando ele não deve ser pedido. */
function useChaveDaEmpresa(rota: string): { chave: string | null; cnpj: string } {
  const cnpj = useCnpjDaTela();
  const origem = useOrigemDosDados();
  return { chave: cnpj !== null && origem !== null ? `${rota}:${cnpj}:${origem}` : null, cnpj: cnpj ?? '' };
}

/**
 * O dado é pedido de novo quando o chat grava algo na empresa (sessao/mudancas.ts, 3c-b): a página embaixo do painel
 * acompanha. O que já está na tela fica até o novo chegar.
 */
export function useNasMudancas<T>(recurso: EstadoRecurso<T>): EstadoRecurso<T> {
  const { mudancas } = useSessao();
  const { recarregar } = recurso;
  useEffect(() => mudancas.assinar(recarregar), [mudancas, recarregar]);
  return recurso;
}

export function useCatalogo(): EstadoRecurso<Catalogo> {
  const { api } = useSessao();
  const { chave, cnpj } = useChaveDaEmpresa('catalogo');
  return useNasMudancas(
    useRecurso(chave, (sinal) => chamar(api.GET('/catalogo', { params: { query: { cnpj } }, signal: sinal }))),
  );
}

/** O catálogo não tem item: não há o que calcular (o carrinho pede pelo menos um, `minItems` do contrato). */
export function catalogoVazio(catalogo: Catalogo | undefined): boolean {
  return catalogo !== undefined && catalogo.itens.length === 0;
}

/** O catálogo inteiro calculado num regime, um lote de referência por item. Sem item, não chama a API. */
export function useCalculo(catalogo: Catalogo | undefined, regime: Regime | null): EstadoRecurso<Carrinho> {
  const { api } = useSessao();
  // O catálogo muda depois de uma gravação (preço, classificação): a chave leva o que entra no pedido.
  const chave =
    catalogo && regime && !catalogoVazio(catalogo)
      ? `calculo:${regime}:${JSON.stringify(pedidoDoCatalogo(catalogo, regime))}`
      : null;
  return useRecurso(chave, (sinal) => {
    if (!catalogo || !regime) {
      return Promise.reject(new Error('sem catálogo'));
    }
    return chamar(api.POST('/carrinho/calcular', { body: pedidoDoCatalogo(catalogo, regime), signal: sinal }));
  });
}

export function useAlertasAbertos(): EstadoRecurso<{ alertas: Alerta[] }> {
  const { api } = useSessao();
  const { chave, cnpj } = useChaveDaEmpresa('alertas');
  return useNasMudancas(
    useRecurso(chave, (sinal) =>
      chamar(api.GET('/alertas', { params: { query: { cnpj, abertos: true } }, signal: sinal })),
    ),
  );
}

/**
 * As NF-e de compra já importadas, da emissão mais recente para a mais antiga (GET /notas). Com `pedir` falso,
 * nenhum pedido sai (o Painel só precisa da lista quando o catálogo não diz qual foi a última nota).
 */
export function useNotas(pedir = true): EstadoRecurso<Notas> {
  const { api } = useSessao();
  const { chave: daEmpresa, cnpj } = useChaveDaEmpresa('notas');
  const chave = pedir ? daEmpresa : null;
  return useNasMudancas(
    useRecurso(chave, (sinal) => chamar(api.GET('/notas', { params: { query: { cnpj } }, signal: sinal }))),
  );
}

/** Uma nota gravada, pelo que a identifica para a empresa: o fornecedor, a série e o número. */
export interface ChaveDaNota {
  cnpjEmitente: string;
  serie: string;
  numero: string;
}

/**
 * O recibo gravado de uma nota já importada (GET /notas/{cnpj_emitente}/{serie}/{numero}, C3b), sem enviar o XML de
 * novo. Com a chave null, nenhum pedido sai.
 */
export function useReciboDaNota(nota: ChaveDaNota | null): EstadoRecurso<ReciboDaNota> {
  const { api } = useSessao();
  const { chave: daEmpresa, cnpj } = useChaveDaEmpresa('recibo');
  const chave = nota && daEmpresa ? `${daEmpresa}:${nota.cnpjEmitente}:${nota.serie}:${nota.numero}` : null;
  return useRecurso(chave, (sinal) =>
    chamar(
      api.GET('/notas/{cnpj_emitente}/{serie}/{numero}', {
        params: {
          path: { cnpj_emitente: nota?.cnpjEmitente ?? '', serie: nota?.serie ?? '', numero: nota?.numero ?? '' },
          query: { cnpj },
        },
        signal: sinal,
      }),
    ),
  );
}

/**
 * A venda mensal ao cliente comparada nos dois regimes (POST /regime/comparar). Sem pedido (antes de 2027,
 * ou com um item da venda fora do catálogo), não chama a API.
 */
export function useComparacao(catalogo: Catalogo | undefined, cliente: ClienteB2B | undefined): EstadoRecurso<Comparacao> {
  const { api } = useSessao();
  const pedido = catalogo && cliente ? pedidoDeRegime(catalogo, cliente) : null;
  // A chave leva o pedido inteiro: um preço aplicado ou uma nota nova muda a venda ou o crédito.
  const chave = pedido ? `regime:${JSON.stringify(pedido)}` : null;
  return useRecurso(chave, (sinal) => {
    if (!pedido) {
      return Promise.reject(new Error('sem pedido'));
    }
    return chamar(api.POST('/regime/comparar', { body: pedido, signal: sinal }));
  });
}

/**
 * Envia o XML da nota (POST /nfe/importar, multipart com o campo `arquivo`). O arquivo já passou por
 * conferirArquivoDaNota; quem decide é o backend (411, 413, 415, 409 e 422).
 */
export function importarNota(api: ClienteApi, arquivo: File): Promise<Resposta<ReciboNota>> {
  const corpo = new FormData();
  corpo.append('arquivo', arquivo, arquivo.name);
  return chamar(
    api.POST('/nfe/importar', {
      // O tipo gerado descreve o campo como texto; o corpo real é o FormData, que o openapi-fetch envia
      // como está, sem Content-Type, para o navegador pôr o boundary do multipart.
      body: corpo as unknown as { arquivo: string },
      bodySerializer: (b) => b as unknown as FormData,
    }),
  );
}

/**
 * Lança o preço de venda de um item (POST /catalogo/{item_id}/preco): "Mudar preço" no Catálogo, o cartão do chat e o
 * "Desfazer" de um alerta. `valorUnitario` já vem conferido, no formato "3.99" (lerPreco).
 */
export async function gravarPreco(api: ClienteApi, cnpj: string, itemId: string, valorUnitario: string): Promise<void> {
  await chamar(
    api.POST('/catalogo/{item_id}/preco', { params: { path: { item_id: itemId } }, body: { cnpj, valorUnitario } }),
  );
}

/** Na demonstração compartilhada: ela é de todos, e gravar pede o espaço próprio (ADR 0010). */
export const MOTIVO_DA_DEMONSTRACAO =
  'Na demonstração compartilhada só dá para ver. Para gravar, crie o seu espaço de teste.';

/** `espaco`: o motivo é estar na demonstração compartilhada, e criar o espaço próprio libera a gravação. */
export type Gravacao = { pode: true } | { pode: false; motivo: string; espaco?: true };

/**
 * A tela grava (preço, classificação, alerta aplicado, nota importada) só no modo real:
 * - na conta, na empresa dela: só os papéis de PAPEIS_QUE_EDITAM (o dono e o membro; o contador só sugere);
 * - na demonstração, só no espaço próprio (ADR 0010).
 * Fora disso, o botão continua ativo e, no clique, diz por quê em destaque (C6; BotaoGravar e AvisoDeGravar).
 */
export function useGravacao(): Gravacao {
  const modo = useModo();
  const espaco = useEspaco();
  const empresa = useEmpresaDaTela();
  if (modo.tipo !== 'pronto' || empresa.tipo === 'esperando') {
    return { pode: false, motivo: 'O ContaAI ainda está carregando. Espere um instante e tente de novo.' };
  }
  if (empresa.tipo === 'conta-nao-conferida') {
    return { pode: false, motivo: 'Não foi possível conferir a sua conta. Tente de novo em instantes.' };
  }
  if (empresa.tipo === 'sem-empresa') {
    return { pode: false, motivo: 'Cadastre a empresa para gravar.' };
  }
  if (empresa.tipo === 'conta') {
    if (PAPEIS_QUE_EDITAM.has(empresa.papel)) {
      return { pode: true };
    }
    return { pode: false, motivo: empresa.papel === 'contador' ? MOTIVO_DO_CONTADOR : MOTIVO_DO_PAPEL };
  }
  if (modo.saude.modo === 'mock') {
    return { pode: false, motivo: 'Os dados de demonstração são só leitura: nada é gravado neste modo.' };
  }
  if (espaco.tipo === 'ativo') {
    return { pode: true };
  }
  return { pode: false, motivo: MOTIVO_DA_DEMONSTRACAO, espaco: true };
}
