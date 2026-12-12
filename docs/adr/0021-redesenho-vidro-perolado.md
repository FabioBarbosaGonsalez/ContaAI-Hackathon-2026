# ADR 0021: o redesenho da interface (vidro perolado e barra lateral)

- Status: aceito e concluído (etapas 0 a 8); atualizado pelo [ADR 0022](0022-apple-design-l1.md), que deixa o vidro
  só no que flutua e põe o conteúdo em cartões sólidos
- Data: 2026-11-30
- Plano: [redesenho da interface](../redesenho-da-interface.md)
- Substitui: a parte visual do [ADR 0013](0013-telas-painel-e-catalogo.md) (a barra preta do topo) e o estilo
  `achromatic-ledger` do [ADR 0012](0012-fundacao-do-frontend.md) e do inventário (`.taste-skill/app/inventario.md`, §3)
- Código: `frontend/src/estilo/` (`tokens.css`, `base.css`, `estilo.ts`, `tokens.test.ts`),
  `.taste-skill/app/direction.json` e as regras de superfície de `telas.css` e `shell.css`

## Contexto

O usuário pediu, em 2026-11-30, duas coisas para a tela:

1. que o dono de ME/EPP do Simples, que não é contador, abra o app e entenda o que mudou e o que fazer;
2. o visual de um print de referência: vidro fosco claro e perolado, cantos grandes, barra lateral com blocos, títulos
   em serifa e uma faixa de números no topo. Só o estilo: a marca e os textos do print não entram.

A tela de antes seguia o `achromatic-ledger` (sorteado pela skill em 2026-11-24), com a barra preta pedida em
2026-11-26 (ADR 0013). Este ADR troca as duas coisas, com o aval do usuário.

## Decisões

1. **Em etapas, um PR por etapa** (abordagem B do plano): tokens e shell primeiro, depois uma tela por PR. O app
   nunca fica quebrado; durante o caminho, fica "meio velho, meio novo". As etapas 0 (fundação) e 1 (tokens) vão no
   mesmo PR porque o `tokens.test.ts` confere os tokens contra o `direction.json`: trocar um sem o outro deixaria o
   teste vermelho.
2. **O estilo `vidro-perolado`**, registrado à mão no `direction.json` (não foi sorteado pela skill: o campo `origin`
   diz de onde veio). Sem isso, a skill do projeto puxaria o design de volta para o estilo antigo.
   - Fundo: um gradiente cinza-pérola (`--fundo-gradiente`), num elemento fixo atrás da página (`body::before`).
   - Superfície: vidro (`rgb(255 255 255 / 58%)`, desfoque de 22 px), com um fio claro por dentro e um contorno fino
     por fora. O que flutua (diálogo, explicação lateral, menu da conta) usa o vidro forte (82%) e uma sombra maior.
   - Cantos: 24 px nos blocos, 12 px nos campos, pílula nos botões.
   - O botão principal continua em tinta; o cromo continua sem cor de marca; o único matiz de gráfico (`#1d5fbf`)
     continua no dado principal da tela.
3. **Vidro com fallback.** Os tokens `--vidro`, `--vidro-forte` e `--vidro-filtro` valem a superfície sólida por
   padrão; o bloco `@supports (backdrop-filter)` liga o vidro; `prefers-reduced-transparency: reduce` volta ao sólido.
   O texto nunca depende do desfoque para ter contraste.
4. **Contraste medido no pior ponto.** O `tokens.test.ts` mede cada texto (4,5:1) e cada gráfico, foco e borda de
   campo (3:1) contra as superfícies sólidas, contra o ponto mais escuro do gradiente (`--fundo-escuro`) e contra os
   dois vidros compostos sobre esse ponto. Para passar, as cores de sinal ficaram mais escuras (`--positivo` `#23692a`,
   `--negativo` `#b91c1c`, o amarelo da força da senha `#a07000`), e o cinza suave foi a `#545a66`.
5. **Títulos em serifa: Newsreader** (`@fontsource-variable/newsreader` 5.3.0, com o eixo de tamanho óptico). Licença
   SIL OFL 1.1, conferida no arquivo `LICENSE` do pacote (The Newsreader Project Authors, Production Type) e no
   `package.json` dele. Entra no build como a Geist: sem Google Fonts nem CDN. A Fraunces (também OFL 1.1) era a outra
   candidata; a Newsreader foi escolhida por ser mais sóbria num app de dinheiro.
6. **Números em Geist com algarismos tabulares**, no lugar da Geist Mono. A Geist Mono era a "cara" do estilo antigo
   (o livro-caixa); a faixa de números do print pede números de texto. A Geist Mono fica só onde cada caractere precisa
   ser lido sozinho: o segredo do aplicativo autenticador e os trechos de código dos textos legais (`--fonte-codigo`).
7. **Valores fixos levados para tokens:** o hover do botão principal (`--acao-hover`), o texto de botão desligado
   (`--desligado-texto`), a borda âmbar do aviso de rascunho (`--selo-atencao-borda`), o véu atrás do diálogo (`--veu`)
   e as sombras (`--sombra-vidro`, `--sombra-flutuante`).

## Etapa 2: o shell com a barra lateral

- **A lateral de vidro** (248 px), solta 16 px da borda e presa na janela ao rolar, com a marca e os destinos em
  blocos (`gruposDaLateral`, em `rotas.ts`): "Seu negócio" (Painel, Catálogo, Regime, Notas), "Cadastros" (Clientes e,
  só com a empresa da conta, Empresa), "Para o contador" (Contador) e, com alguém conectado, "Conta" (Sua conta e
  Pessoas). Os clientes, a empresa, a conta e as pessoas passam a ter o destino marcado (`aria-current`) quando abertos.
- **O cabeçalho continua sendo o banner** da página, agora no topo da coluna de conteúdo: onde a pessoa está, o chat e
  o menu da conta. Os testes e o e2e que procuram o status e a conta no `banner`, e os destinos na `navigation`
  "Principal", seguem valendo.
- **A faixa da demonstração** vira uma pílula de vidro no topo do conteúdo.
- **No celular** (abaixo de 900 px), a lateral some; o cabeçalho fica preso no topo, em vidro forte, com a marca, o
  chat e o Menu, que abre a folha com os destinos e a sessão. Na folha, o bloco "Conta" não aparece: o menu da conta já
  está aberto lá, com os mesmos links.
- **As páginas públicas** ganham uma barra de vidro em pílula. Abaixo de 480 px, o nome da marca sai da vista (fica
  como nome do link para o leitor de tela), para a marca, a demonstração e Entrar caberem numa linha.
- Os tokens `--barra-*` (a barra preta) saem; entram `--largura-lateral` e a coluna de 1180 px.

## Etapa 3: o Painel

- **A faixa de números no topo** (região "Resumo"): quantos itens estão abaixo do alvo, a menor margem (com o item),
  quantos itens têm o cadastro a corrigir e a data da última nota de compra. Só contagens e valores que a API já
  entrega, tirados do mesmo cálculo da tabela das margens e do mesmo catálogo do bloco da nota. Sem gráfico pequeno
  (sparkline): a API não tem histórico, e nenhuma série foi inventada.
- **"O que fazer agora"** substitui "Margem abaixo do alvo" e vem sempre: com alerta, a frase, os números e "Aplicar";
  sem alerta, a frase "Nenhum item com a margem abaixo do alvo" e o caminho para importar a próxima nota. Ao lado, a
  última nota e o cadastro a corrigir, empilhados. Depois, as margens e as premissas, na linha inteira.
- **A cópia sem termos internos:** "Margem a cada 100 unidades" saiu do alerta e das margens (a margem em % não depende
  do lote); "classificação recusada pelo motor" virou "Nenhum item com o cadastro fiscal a corrigir"; o código do erro
  (VSN-047) saiu da linha do Painel (continua no diálogo de correção). Os estados em `pedidos.ts` (`estadoEmPalavras`),
  usados em todas as telas, trocam "o motor" por "a calculadora oficial" e dizem "A NCM não combina com a classificação
  tributária".
- **Ainda com termo interno:** as premissas vêm prontas da API ("calculado no motor RR sobre o custo"). Mudar esse
  texto é mudar o backend, fora deste plano; fica anotado no C5. **Resolvido em 2026-11-30 (C7 de
  lista interna de pendências):** as premissas dizem "calculadora oficial do regime regular" e "do Simples",
  sem P6, P8, ADR, "cClassTrib" nem "grupo IBSCBS".

## Etapa 4: o Catálogo e as Notas

- **Linhas de vidro** (`.tabela--linhas`): no Catálogo e nas duas tabelas das Notas, cada item é uma faixa clara e
  arredondada (o vidro forte) dentro do bloco, separada da próxima por um vão no lugar da régua. No celular, cada item
  vira um cartão. Sem desfoque, a faixa e o bloco têm a mesma cor sólida, e o fio de cima e de baixo separa as linhas.
  O contraste é o já medido no `tokens.test.ts` (o vidro forte sobre o ponto mais escuro do fundo).
- **O impacto em palavras antes dos números:** a coluna "Estado" do Catálogo vira "Situação" (`impactoDaLinha`):
  "Margem abaixo do alvo" (na cor negativa), "Margem no alvo" ou "Margem acima do alvo", e embaixo a redução
  ("Alíquota reduzida em 60,00%", "Alíquota zerada (redução de 100%)"). O item que não foi calculado continua com o
  motivo em palavras e o "Corrigir". A palavra "Calculado", repetida em toda linha, saiu. A classificação ganhou o nome
  ao lado do código ("classificação 000001"). No recibo da nota, o alerta diz "Com o custo novo, a margem fica em …
  (o alvo é …). Preço de hoje: …; o que volta ao alvo: …" (o preço sugerido é o preço-alvo com o custo novo, pelo
  contrato).
- **Estados vazios com o próximo passo:** o Catálogo vazio explica o que a tabela vai mostrar e oferece os dois
  caminhos ("Cadastrar o primeiro item" e "Importar uma nota"); a lista de notas vazia diz onde importar a primeira e o
  que acontece.
- **Importar a nota em três passos:** escolher a nota (o XML que o fornecedor envia ou deixa baixar), importar e
  conferir o recibo, com uma frase do que a nota faz. As classes são `importar__*` (o `.passos` já existe em
  `conta.css`, que é carregado junto).
- **A cópia sem termos internos:** "grupo IBSCBS" virou "a CBS e o IBS destacados" no recibo; o aviso para o leitor de
  tela ao importar não fala mais em "motores"; a explicação lateral diz "Memória de cálculo oficial" e "A calculadora
  oficial não devolveu a memória"; a correção da classificação diz "A calculadora oficial recusou".
- **Ainda com termo interno:** o chat (`AcoesDoChat.tsx`) diz "O motor recusou a classificação" (etapa 6), e as
  premissas e o motivo das linhas sem par vêm prontos da API ("motor RR", "grupo IBSCBS", "tpAmb 2"), fora deste
  plano. "Casar" e "sem par" ficaram: são palavras comuns e o Painel (etapa 3) usa as mesmas. **Resolvido em
  2026-11-30 (C7):** a recusa diz "A calculadora oficial não aceita a classificação ... para este produto", e o código
  do erro fica em "Detalhes técnicos", recolhido; "tpAmb 2" virou "nota de teste, sem valor fiscal".

## Etapa 5: o Regime e o Contador

- **Os dois regimes lado a lado na régua**, que vira o elemento-assinatura do estilo: cada regime num cartão de vidro
  forte, com o preço ao cliente, a barra em pílula (40 px, cantos redondos, a mesma escala nos dois), o custo líquido
  do cliente, o crédito que ele leva e, embaixo de um fio, o imposto da empresa no mês ("no DAS" no tradicional,
  "líquido" no híbrido). No celular, um cartão embaixo do outro. O grupo tem o nome "Tradicional e híbrido lado a
  lado" para o leitor de tela.
- **A venda por item continua compacta** (sem as linhas de vidro): com o respiro das faixas, a última coluna saía da
  largura do cartão em 1440 px.
- **O Contador como caixa de entrada:** uma faixa de três números no topo (empresas, as que precisam do contador e os
  alertas abertos, somados da mesma resposta do `GET /contador/painel`), as linhas de vidro e a coluna "Situação" em
  palavras ("Em dia", "1 alerta aberto", "2 alertas abertos"), com os aplicados embaixo.
- **A cópia sem termos internos:** "o motor do Simples não calcula a NF-e (VSN-015)" virou "a calculadora oficial do
  Simples não calcula a nota de venda"; "não fechou no motor do Simples" virou "A calculadora oficial do Simples não
  fechou o preço de empate".
- **Ainda com termo interno:** o aviso da carteira vem pronto da API com "(P10)", fora deste plano.

## Etapa 6: o chat, a Conta, a Empresa, os Clientes e a Organização

- **O erro tem uma cara só:** o erro de um campo fica no campo (`.campo__erro`, com `aria-invalid` e o
  `aria-describedby` apontando para a frase), e a falha de um envio fica num quadro com a borda negativa
  (`.dialogo__falha`, igual ao `.formulario__falha` da conta). O diálogo "Alterar o preço de venda" passou a usar o
  `Campo` de `formulario.tsx`: o preço inválido acusa o campo, e não mais a falha do diálogo. Todo campo inválido
  (`input` e `select` dentro de `.campo`) ganha a borda negativa.
- **O chat no vidro:** o campo da pergunta é o rodapé do painel, de borda a borda, no vidro forte com desfoque, e
  fica no pé do painel mesmo com a conversa curta. Os cartões das ações e o aviso da IA são sólidos sobre o vidro,
  com o fio das linhas de vidro e o canto de 12 px.
- **O lado do cadastro** (Criar conta e cadastro da empresa) é um painel de vidro, como o bloco. A tabela de Clientes
  ganha as linhas de vidro.
- **A cópia sem termos internos:** "os motores" virou "as calculadoras oficiais" no chat, no cadastro e nas
  configurações da empresa (o aviso ao salvar e a lista do que cada serviço recebe); "O motor recusou a classificação"
  virou "A calculadora oficial recusou a classificação" nas ações do chat.
- **Não conferido no navegador:** Conta, Empresa e Organização só abrem com uma conta conectada; ficam cobertas pelos
  testes de unidade e conferidas na etapa 8.

## Etapa 7: as páginas públicas

- **O Início explica o produto numa frase e leva à demonstração:** o título em serifa uma vez e meia maior que o das
  telas (o maior do app), a frase do produto em 24 px, o apoio (as calculadoras oficiais e a simulação de 2027) em
  texto suave e, logo abaixo, "Explorar a demonstração" como o botão principal. "O que a demonstração mostra" sai do
  painel lateral e vira uma fileira de quatro cartões de vidro (Painel, Catálogo, Regime e Notas), com o nome da tela
  em serifa; duas colunas no tablet e uma no celular. A frase de cada tela não mudou.
- **Entrar e Criar conta:** o formulário passa a ficar num painel de vidro (`.cadastro__principal--vidro`), ao lado
  do painel de ajuda que já era de vidro. O modificador não vale para as telas do app que também usam
  `.cadastro__principal`.
- **Termos e Privacidade:** o texto fica num painel de vidro, a superfície de leitura; o índice continua solto à
  esquerda.

## Etapa 8: o fechamento

- **O e2e contra a pilha local** (`CONTAAI_E2E_URL=http://localhost:8088`, com o contêiner `web` refeito a partir da
  branch): 11 de 12 passam. O que falha procura "Distribuidora Serra Azul EPP (fictícia)", e o banco da pilha local
  foi criado antes da correção D2 (ainda diz "ME"): é o estado da máquina, não o código. Numa cópia temporária do
  teste com o nome "ME", os seis testes da demonstração passam. A linha que procurava "NCM não combina com a
  classificação (VSN-047)" estava desatualizada desde a etapa 3 e passou a procurar o texto atual.
- **Acessibilidade:** o axe (WCAG 2.0 A e AA, 2.1 AA e 2.2 AA) não acusa nada no Início, em Entrar, Criar conta,
  Termos, Privacidade, Painel, Catálogo, Notas, Clientes e Contador. No Regime, acusava a moldura da venda por item,
  que rolava de lado sem receber foco: com a barra lateral e a coluna de 1180 px, a tabela não cabia em 8 colunas
  (753 px de conteúdo para 707 em 1440 px). A venda por item e o empate passam a ocupar a linha inteira, um embaixo
  do outro, e o texto do empate fica em 720 px. Com `prefers-reduced-transparency: reduce`, o bloco perde o desfoque
  e fica sólido (`#f8f9fb`); com `prefers-reduced-motion: reduce`, a transição cai a 0,01 ms. Pelo teclado, todo alvo
  do Catálogo recebe o contorno de 2 px. O contraste segue medido no `tokens.test.ts`.
- **Documentos:** o README cita o redesenho; os comentários de `publicas.css` e `conta.css` deixam a coluna de
  1152 px e o `achromatic-ledger`; o plano passa a "executado". As críticas antigas da skill (`.taste-skill/app/critica-*.md`)
  são registros do estilo de antes e ficam como estão.

## Fora deste ADR (próximas etapas do plano)

- Os textos que a API manda prontos com termos internos ("motor RR", "grupo IBSCBS", "tpAmb 2", "(P10)"): mudar é
  mudar o backend.
- As séries no tempo (sparklines) do print: só onde a API tiver histórico, sem dado inventado.

## Verificação

- Etapa 7: `npm test` (828), `lint`, `typecheck`, `seguranca` e `contrato:checar` verdes; Início, Entrar, Criar conta,
  Termos e Privacidade conferidos em 1440 e 390 px, sem rolagem horizontal.

- Etapa 6: `npm test` (828), `lint`, `typecheck`, `seguranca` e `contrato:checar` verdes; o chat, o diálogo do preço e
  Clientes conferidos em 1440 e 390 px na demonstração, sem rolagem horizontal.

- Etapa 5: `npm test` (827), `lint`, `typecheck`, `seguranca` e `contrato:checar` verdes; Regime e Contador conferidos em
  1440 e 390 px na demonstração, sem rolagem horizontal e sem erro no console além do `GET /conta` 401.

- Etapa 4: `npm test` (825), `lint`, `typecheck`, `seguranca` e `contrato:checar` verdes; Catálogo e Notas (com o
  recibo aberto) conferidos em 1440 e 390 px na demonstração, sem rolagem horizontal e sem erro no console além do
  `GET /conta` 401 de quem não entrou.

- Etapa 3: `npm test` (822), `lint` e `typecheck` verdes; as seis telas do app conferidas em 1440 e 390 px, sem
  rolagem horizontal.

- Etapa 2: `npm test` (821), `lint` e `typecheck` verdes; Painel, Clientes, Início, Entrar e Termos conferidos em
  1440 e 390 px, sem rolagem horizontal.

- `npm test` (819 testes, com os 141 de contraste), `npm run lint` e `npm run typecheck` verdes.
- Painel, Catálogo, Regime e Entrar conferidos no navegador em 1440 e 390 px, sem rolagem horizontal e sem erro no
  console além do `GET /conta` 401 de quem não entrou. As capturas do "antes" ficam fora do git
  (`.taste-skill/inspect/redesenho-antes/`).

## Revisão de 2026-11-30: o carregamento anunciado e o contraste medido (UX-P10 de lista interna de pendências)

- **O carregamento é anunciado.** O `Carregando` (`frontend/src/telas/comum.tsx`) tinha `aria-busy` e um `aria-label` num `div` sem papel, que o leitor de tela não lê. Agora é uma região `role="status"` que nasce vazia e ganha o texto "Carregando…" depois de 500 ms (`ESPERA_DO_ANUNCIO_MS`): uma região viva que já nasce com o texto nem sempre é lida, e o dado que chega antes da espera não vira anúncio. As barras são `aria-hidden`. Numa página com vários blocos carregando ao mesmo tempo (o Painel), o anúncio pode se repetir uma vez por bloco.
- **O contraste do texto secundário e do desligado foi medido.** O `tokens.test.ts` já media `--texto-suave` nos fundos e `--desligado-texto` sobre o botão secundário. Agora mede também os dois sobre os fundos coloridos em que aparecem (o trilho do seletor, o botão secundário sob o ponteiro e os fundos dos selos e avisos), e `--desligado-texto` sobre todo fundo, inclusive os vidros compostos sobre o ponto mais escuro do gradiente. Tudo passa de 4,5:1; o menor valor é 4,59:1 (`--desligado-texto` sobre `--controle`), e nenhuma cor mudou. A WCAG não exige contraste de controle desligado (1.4.3), mas a tela o mantém legível.
