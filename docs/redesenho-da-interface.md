# Plano: redesenho da interface do ContaAI

Data: 2026-11-30. Estado: **executado** (as etapas 0 a 8 foram feitas em 2026-11-30, uma branch por etapa). A seção
"Situação de hoje" descreve a tela de antes do redesenho. As decisões e o andamento estão no
[ADR 0021](adr/0021-redesenho-vidro-perolado.md) e no [PENDENCIAS.md](../PENDENCIAS.md) (item C5).

## Objetivo

1. Tornar a tela clara para o dono de ME/EPP do Simples (não é contador): ele abre o app e vê o que mudou e o que fazer.
2. Trocar o visual pelo do print de referência: vidro fosco claro e perolado, cantos grandes, barra lateral com blocos,
   títulos em serifa, faixa de números no topo. Só o estilo; marca e textos do print não entram.

## Não objetivos

- Mexer em regra de cálculo, backend, contrato da API ou segurança.
- Modo escuro.
- Inventar dado que a API não entrega (ver "Riscos").

## Situação de hoje (lida no código)

- Vite + React, CSS puro. Tokens em `frontend/src/estilo/tokens.css`; layout em `shell/shell.css` (622 linhas) e
  `telas/telas.css` (1595 linhas); mais `conta.css`, `chat.css`, `empresa.css`, `publicas.css`.
- Sem barra lateral: barra preta de 48 px no topo e coluna central de 1152 px (ADR 0013).
- A barra só mostra 5 destinos (`shell/rotas.ts`); conta, empresa, clientes e organização ficam em menus e links soltos.
- Texto interno vaza para a tela ("motor", "classificação recusada", "margem a cada 100 unidades").
- `tokens.test.ts` cobra contraste WCAG 2.2. Há testes de navegação (`navegacao.test.tsx`, `App.test.tsx`) e e2e em
  `frontend/e2e/`.
- O estilo atual (`achromatic-ledger`) vem da skill local do projeto, em `.taste-skill/app/` (`direction.json`,
  `inventario.md`). Se ficar como está, ela puxa o design de volta para o estilo antigo.

## Abordagens consideradas

| | Como | Prós | Contras |
|---|---|---|---|
| A | Refazer tudo de uma vez, num PR | Resultado coerente de uma vez | PR enorme, difícil de revisar, quebra testes juntos, vai contra o CONTRIBUTING |
| **B** | **Tokens e shell primeiro, depois uma tela por PR** | **Cada PR é revisável e o app nunca fica quebrado** | O app fica "meio velho, meio novo" durante o caminho |
| C | Biblioteca nova de componentes | Visual pronto | Dependência pesada, foge de "só ferramentas gratuitas e sem custo escondido", reescreve o que funciona |

**Escolha: B.** As etapas 0 e 1 foram num PR só, porque o `tokens.test.ts` amarra os tokens ao `direction.json`.

## Decisões (assumidas na execução; o usuário pode mudar qualquer uma)

1. **Fonte serifada dos títulos:** uma fonte gratuita (licença aberta) via `@fontsource`, como já se faz com a Geist.
   Candidata: Newsreader ou Fraunces. **Escolhida a Newsreader**, com a licença SIL OFL 1.1 conferida no arquivo do
   pacote (ADR 0021, decisão 5).
2. **Vidro com fallback:** `backdrop-filter` só onde o navegador suporta e fora de `prefers-reduced-transparency`; sem
   isso, superfície sólida clara. O texto nunca depende do blur para ter contraste.
3. **Barra lateral:** todos os destinos do dono ficam visíveis (Painel, Catálogo, Regime, Notas, Clientes, Empresa),
   com Contador e Conta agrupados à parte. No celular vira gaveta (hoje já existe a `folha`).
4. **Linguagem:** sem termos internos na tela. A lista de trocas vai para o PR de cada tela, para você ler.
5. **Onde você se perde hoje:** ainda não respondido (**não verificado**). As Etapas 3 a 5 assumem que é "o que fazer primeiro" e "entender
   o número". Se a resposta for outra, reordeno.

## Etapas (um PR por etapa)

As etapas 4 a 8 foram juntadas num PR só, com um commit por etapa, a pedido do usuário (2026-11-30): as branches
estavam empilhadas, e a etapa 8 conserta coisas das anteriores.

Toda etapa termina com: `npm run lint`, `npm run typecheck`, `npm test`, `npm run seguranca` e
`npm run contrato:checar` verdes; telas conferidas no navegador (skill `ecc:browser-qa`) em 1440 px e 390 px; PENDENCIAS.md
atualizado no mesmo PR.

### Etapa 0: fundação e alinhamento
- Registrar a decisão num ADR novo (0021), que substitui a parte visual do ADR 0013 (barra preta) e do estilo
  `achromatic-ledger`.
- Atualizar `.taste-skill/app/direction.json` e a seção 3 do `inventario.md` para o novo estilo.
- Escolher e conferir a licença da fonte serifada.
- Tirar capturas de todas as telas como referência do "antes".
- Acrescentar o redesenho ao `PENDENCIAS.md`.

### Etapa 1: tokens do novo estilo
- Levantar cores e medidas fixas fora dos tokens (`grep` por `#`, `px` de raio e sombra nos CSS) e levá-las para tokens.
- Novos tokens: fundo em gradiente cinza-pérola, superfície de vidro (cor, blur, borda, sombra), raios de 20 a 28 px,
  serifa nos títulos, tamanhos de título maiores.
- Atualizar `tokens.test.ts`: contraste do texto medido contra o **pior** ponto do fundo e do vidro.
- Só tokens e `base.css`: as telas mudam de cara sem mudar de estrutura.

### Etapa 2: shell com barra lateral
- `Shell.tsx` e `shell.css`: barra lateral com blocos de navegação, cabeçalho com saudação e ações, status da sessão e
  aviso da demonstração movidos para o lugar certo.
- `rotas.ts`: decidir quais destinos entram na lateral; ajustar `navegacao.test.tsx` e `App.test.tsx`.
- Celular: gaveta, foco e tecla Esc mantidos; `pular` ("pular para o conteúdo") continua o primeiro item.

### Etapa 3: Painel
- Ordem nova: (1) faixa de números principais, (2) "o que fazer agora" (o alerta de margem com o botão), (3) última nota
  e cadastro a corrigir.
- Cópia nova, sem termos internos. Gráficos pequenos só onde a API entrega série (ver "Riscos").
- Visual de gráfico pela skill `dataviz`, em SVG próprio, sem biblioteca.

### Etapa 4: Catálogo e Notas
- Lista legível em linhas de vidro, impacto de cada item em palavras antes do número, estados vazios com o próximo
  passo ("importe sua primeira nota").
- Importar nota em passos mais claros.

### Etapa 5: Regime e Contador
- Regime: tradicional × híbrido lado a lado; a régua do crédito vira o elemento-assinatura do novo estilo.
- Contador: caixa de entrada dos clientes no mesmo estilo.

### Etapa 6: Chat, Conta, Empresa, Clientes, Organização
- Chat lateral e diálogos no vidro; formulários com rótulo, ajuda e erro consistentes (`formulario.tsx`, `Dialogos.tsx`).

### Etapa 7: páginas públicas
- Início, Entrar, Criar conta, Termos e Privacidade. A página inicial explica o produto em uma frase e leva à
  demonstração.

### Etapa 8: fechamento
- Varredura de inconsistências no plano, no código e na documentação (regra do projeto); rodar os testes e2e.
- Acessibilidade: navegação por teclado, foco visível, contraste, `prefers-reduced-motion` e
  `prefers-reduced-transparency`.
- README e documentos que citam a barra preta ou o estilo antigo; ADR final.

## Riscos

- **Sparklines do print:** a referência mostra séries no tempo. Só entram onde a API tiver histórico. O que não existir
  fica como número simples, e a falta vai para o PENDENCIAS.md, sem dado inventado.
- **Contraste do vidro:** é a causa mais provável de teste vermelho. Por isso a Etapa 1 mexe nos testes primeiro.
- **Tamanho dos CSS:** `telas.css` com 1595 linhas pode esconder valores fixos; por isso o levantamento da Etapa 1.
- **Conflito com decisão anterior:** a barra preta foi pedida pelo usuário em 2026-11-26 (ADR 0013). Este plano a
  troca; o ADR 0021 registra isso.
