// O efeito do preço aplicado a partir de um alerta (teste da demo, B5 e melhoria 4): a margem de antes, a de agora e o
// alvo, no recibo da nota e no Painel. Nenhum número é refeito: a margem de agora é a do cálculo do catálogo.

import { useCalculo } from '../dados/empresa.ts';
import { porcentagem } from '../dados/formatar.ts';
import type { Alerta, Catalogo } from '../dados/pedidos.ts';

/**
 * O efeito do preço aplicado na margem (teste da demo, B5 e melhoria 4): a margem de antes, a de agora e o alvo. A
 * margem de agora é a do cálculo do catálogo no regime do alerta (POST /carrinho/calcular), a mesma do Catálogo; só
 * aparece quando o cálculo já usa o preço que está no catálogo.
 */
export function fraseDoEfeito(
  descricao: string,
  margemAntesPct: string,
  margemAgoraPct: string,
  alvoPct: string,
): { frase: string; abaixo: boolean } {
  const agora = Number(margemAgoraPct);
  const alvo = Number(alvoPct);
  const situacao = agora < alvo ? 'ainda abaixo do alvo' : agora > alvo ? 'acima do alvo' : 'no alvo';
  return {
    frase: `${descricao}: margem ${porcentagem(margemAntesPct)} → ${porcentagem(margemAgoraPct)}, ${situacao} de ${porcentagem(alvoPct)}.`,
    abaixo: agora < alvo,
  };
}

export function EfeitoDoPreco({ alerta, catalogo }: { alerta: Alerta; catalogo: Catalogo | undefined }) {
  const calculo = useCalculo(catalogo, alerta.regime);
  const item = catalogo?.itens.find((i) => i.id === alerta.itemId);
  const linha = calculo.dados?.itens.find((i) => i.id === alerta.itemId);
  if (item === undefined || linha === undefined || Number(linha.valorUnitario) !== Number(item.precoVenda)) {
    return calculo.erro === undefined ? <span className="texto-suave">Recalculando a margem…</span> : null;
  }
  if (linha.margemPct === null || linha.margemPct === undefined) {
    return null;
  }
  const { frase, abaixo } = fraseDoEfeito(alerta.descricaoItem, alerta.margemDepoisPct, linha.margemPct, alerta.margemAlvoPct);
  return <strong className={abaixo ? 'negativo' : 'positivo'}>{frase}</strong>;
}

