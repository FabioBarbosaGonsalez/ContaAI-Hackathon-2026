// O achado do recibo da nota de compra: a frase do custo que mudou e da margem que caiu abaixo da meta, montada só
// com os números que o recibo já traz. Funções puras, sem tela, usadas pelo recibo (ReciboDaNota.tsx) e pelos
// testes.

import { inteiro, noMeioDaFrase, porcentagem, reais } from '../dados/formatar.ts';
import type { Alerta, Catalogo, ReciboNota } from '../dados/pedidos.ts';

export type ItemCasado = ReciboNota['itensCasados'][number];

/** Quantos itens com o custo mudado o achado cita pelo nome; os outros entram na contagem. */
const CITADOS_NO_ACHADO = 3;

/** O nome do item no catálogo da empresa; sem ele, o texto da nota (do fornecedor). */
export function nomeDoItem(catalogo: Catalogo | undefined, itemId: string, descricaoNota: string): string {
  return catalogo?.itens.find((i) => i.id === itemId)?.descricao ?? descricaoNota;
}

function fraseDaMargem(a: Alerta): string {
  return `caiu para ${porcentagem(a.margemDepoisPct)}, abaixo da meta de ${porcentagem(a.margemAlvoPct)}`;
}

/** O custo que mudou e, se a nota gerou alerta para o mesmo item, a margem na mesma frase. */
function fraseDoCusto(item: ItemCasado, nome: string, alerta: Alerta | undefined): string {
  const variacao = Number(item.variacaoPct);
  const sentido = variacao > 0 ? 'subiu' : 'caiu';
  const custo = `O custo de ${noMeioDaFrase(nome)} ${sentido} ${porcentagem(Math.abs(variacao))} (de ${reais(
    item.custoAnterior,
  )} para ${reais(item.custoNovo)})`;
  return alerta ? `${custo}, e a margem ${fraseDaMargem(alerta)}.` : `${custo}.`;
}

/** O achado do recibo: o custo que mudou, a margem que caiu abaixo do alvo e o que ficou igual. */
export function achadoDoRecibo(recibo: ReciboNota, catalogo: Catalogo | undefined): string {
  const { itensCasados, alertas, nota } = recibo;
  // Itens cadastrados depois, a partir desta nota (C3b2): o custo dela entrou com eles.
  const cadastrados = recibo.itensSemPar.filter((i) => i.itemCadastrado).length;
  const depois =
    cadastrados === 0
      ? null
      : cadastrados === 1
        ? 'Depois, um item foi cadastrado a partir desta nota, com o custo dela.'
        : `Depois, ${inteiro(cadastrados)} itens foram cadastrados a partir desta nota, com o custo dela.`;
  if (itensCasados.length === 0) {
    const frase = `Nenhum item da nota ${nota.numero} casou com o catálogo: nenhum custo mudou.`;
    return depois === null ? frase : `${frase} ${depois}`;
  }
  const mudaram = itensCasados.filter((i) => i.atualizaCusto && i.variacaoPct !== null && Number(i.variacaoPct) !== 0);
  const historico = itensCasados.filter((i) => !i.atualizaCusto);
  const citados = mudaram.slice(0, CITADOS_NO_ACHADO);
  const frases: string[] = citados.map((i) =>
    fraseDoCusto(
      i,
      nomeDoItem(catalogo, i.itemId, i.descricaoNota),
      alertas.find((a) => a.itemId === i.itemId),
    ),
  );
  if (mudaram.length > CITADOS_NO_ACHADO) {
    frases.push(`Mais ${inteiro(mudaram.length - CITADOS_NO_ACHADO)} itens mudaram de custo.`);
  }
  // Os alertas de itens que não foram citados acima ganham a própria frase.
  for (const a of alertas.filter((x) => !citados.some((i) => i.itemId === x.itemId))) {
    frases.push(`A margem de ${noMeioDaFrase(a.descricaoItem)} ${fraseDaMargem(a)}.`);
  }
  const iguais = itensCasados.length - mudaram.length - historico.length;
  if (mudaram.length === 0 && historico.length === 0) {
    frases.push(`Nenhum custo mudou com a nota ${nota.numero}.`);
  } else if (iguais > 0) {
    frases.push(iguais === 1 ? 'O outro item ficou com o mesmo custo.' : `Os outros ${inteiro(iguais)} itens ficaram com o mesmo custo.`);
  }
  if (depois !== null) {
    frases.push(depois);
  }
  if (historico.length > 0) {
    frases.push(
      historico.length === 1
        ? 'Um item entrou só no histórico: a nota é mais antiga que o custo atual dele, que foi mantido.'
        : `${inteiro(historico.length)} itens entraram só no histórico: a nota é mais antiga que o custo atual deles, que foi mantido.`,
    );
  }
  return frases.join(' ');
}
