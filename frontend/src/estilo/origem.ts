// De onde um diálogo nasce (Apple Design, issue #153): o diálogo cresce a partir do ponto que o abriu. O ponto é o
// último toque ou clique, se caiu no próprio gatilho há menos de 1 s; senão (abriu pelo teclado), o centro do
// elemento em foco; sem nenhum dos dois, o centro do próprio diálogo.
//
// A CSP proíbe o atributo style (docs/seguranca.md, regras da interface, item 2): o ponto vai em dois atributos
// data-, em porcentagem da caixa do diálogo, e o CSS os lê com attr() (telas.css, .dialogo). O navegador que ainda
// não lê attr() tipado usa o centro, como antes.

const VALIDADE_DO_TOQUE_MS = 1000;
// Fora destes limites o ponto fica longe demais da caixa, e a escala vira um deslize.
const LIMITE_MIN = -50;
const LIMITE_MAX = 150;

let ultimoToque: { x: number; y: number; quando: number; alvo: EventTarget | null } | null = null;

if (typeof document !== 'undefined') {
  document.addEventListener(
    'pointerdown',
    (evento) => {
      ultimoToque = { x: evento.clientX, y: evento.clientY, quando: evento.timeStamp, alvo: evento.target };
    },
    { capture: true, passive: true },
  );
}

function limitar(valor: number): number {
  return Math.min(LIMITE_MAX, Math.max(LIMITE_MIN, valor));
}

function pontoDoGatilho(gatilho: Element | null): { x: number; y: number } | null {
  const temGatilho = gatilho instanceof HTMLElement && gatilho !== document.body;
  const toque = ultimoToque;
  // O toque só vale se foi no gatilho (ou se não há gatilho): um clique velho em outro lugar, seguido de Enter no
  // botão, não puxa o diálogo para o lugar errado.
  if (
    toque !== null &&
    performance.now() - toque.quando < VALIDADE_DO_TOQUE_MS &&
    (!temGatilho || (toque.alvo instanceof Node && gatilho.contains(toque.alvo)))
  ) {
    return toque;
  }
  if (temGatilho) {
    const caixa = gatilho.getBoundingClientRect();
    if (caixa.width > 0 || caixa.height > 0) {
      return { x: caixa.left + caixa.width / 2, y: caixa.top + caixa.height / 2 };
    }
  }
  return null;
}

/**
 * Marca no diálogo recém-aberto o ponto de onde ele nasce. Chamar logo depois de showModal(), antes do primeiro
 * quadro: o gatilho é o elemento que tinha o foco antes de abrir.
 */
export function marcarOrigem(dialogo: HTMLElement, gatilho: Element | null): void {
  // Sem a marca da vez anterior, a escala inicial fica no centro, e o centro da caixa medida é o centro de verdade.
  delete dialogo.dataset.origemX;
  delete dialogo.dataset.origemY;
  const caixa = dialogo.getBoundingClientRect();
  // offsetWidth e offsetHeight são a caixa sem a escala inicial, a mesma sobre a qual o transform-origin é medido.
  const largura = dialogo.offsetWidth;
  const altura = dialogo.offsetHeight;
  const ponto = pontoDoGatilho(gatilho);
  if (ponto === null || largura === 0 || altura === 0) {
    return;
  }
  const esquerda = caixa.left + caixa.width / 2 - largura / 2;
  const topo = caixa.top + caixa.height / 2 - altura / 2;
  dialogo.dataset.origemX = `${String(Math.round(limitar(((ponto.x - esquerda) / largura) * 100)))}%`;
  dialogo.dataset.origemY = `${String(Math.round(limitar(((ponto.y - topo) / altura) * 100)))}%`;
}
