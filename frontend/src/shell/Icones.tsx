// Os ícones da lateral (etapa 8, issue #127) e da caixa de pergunta do Painel (#128): traço de 1,6 px na cor do texto,
// 24 × 24. São decorativos (aria-hidden): o nome ao lado diz para onde o link leva ou o que o botão faz. Desenhados
// aqui, sem biblioteca, e sem `style` (a CSP não aceita).

import type { ReactNode } from 'react';

export type NomeDoIcone =
  | 'inicio'
  | 'produtos'
  | 'notas'
  | 'mudar'
  | 'empresa'
  | 'contador'
  | 'duvida'
  | 'seta'
  | 'buscar';

const TRACOS: Record<NomeDoIcone, ReactNode> = {
  inicio: <path d="M4 10.5 12 4l8 6.5V19a1 1 0 0 1-1 1h-4.5v-5.5h-5V20H5a1 1 0 0 1-1-1z" />,
  produtos: (
    <>
      <path d="M12 3.5 19.5 7.5v9L12 20.5 4.5 16.5v-9z" />
      <path d="M4.5 7.5 12 11.5l7.5-4M12 11.5v9" />
    </>
  ),
  notas: (
    <>
      <path d="M6.5 3.5h11v17l-2.75-1.5L12 20.5 9.25 19 6.5 20.5z" />
      <path d="M9.5 8h5M9.5 11.5h5M9.5 15h3" />
    </>
  ),
  mudar: (
    <>
      <path d="m3.5 17 6-6 4 4 7-7.5" />
      <path d="M15 7.5h5.5V13" />
    </>
  ),
  empresa: (
    <>
      <rect x="3.5" y="7.5" width="17" height="12" rx="2" />
      <path d="M9 7.5V6a1.5 1.5 0 0 1 1.5-1.5h3A1.5 1.5 0 0 1 15 6v1.5M3.5 12.5h17" />
    </>
  ),
  contador: (
    <>
      <circle cx="12" cy="8.5" r="4" />
      <path d="M4.5 20c.8-3.6 3.8-5.5 7.5-5.5s6.7 1.9 7.5 5.5" />
    </>
  ),
  duvida: (
    <path d="M12 4.5c4.7 0 8.5 3.1 8.5 7s-3.8 7-8.5 7c-1 0-2-.1-2.9-.4L5 19.5l1.2-3.4c-1.7-1.3-2.7-3-2.7-4.6 0-3.9 3.8-7 8.5-7z" />
  ),
  seta: <path d="m10 6.5 5.5 5.5-5.5 5.5" />,
  buscar: (
    <>
      <circle cx="11" cy="11" r="6.5" />
      <path d="m16 16 4 4" />
    </>
  ),
};

export function Icone({ nome, className }: { nome: NomeDoIcone; className?: string }) {
  return (
    <svg
      className={className}
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {TRACOS[nome]}
    </svg>
  );
}
