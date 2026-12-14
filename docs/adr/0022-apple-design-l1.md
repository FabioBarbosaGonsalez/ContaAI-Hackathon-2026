# ADR 0022: o redesenho Apple Design (etapa L1)

- Status: em andamento (fundação, shell e componentes comuns; as telas seguem nas issues da etapa)
- Data: 2026-12-12
- Etapa: L1, issue #125 (fundação #153, shell #154, componentes comuns #155)
- Atualiza: o [ADR 0021](0021-redesenho-vidro-perolado.md) (o vidro perolado continua; muda onde o vidro aparece)
- Código: `frontend/src/estilo/` (`tokens.css`, `base.css`, `origem.ts`, `tokens.test.ts`), `shell/shell.css`, as
  regras dos componentes comuns em `telas/telas.css`, `telas/conta.css`, `telas/empresa.css` e `telas/chat.css`

## Contexto

Depois da final do hackathon, o usuário pediu o redesenho do site inteiro com a skill Apple Design, **sem mudar
funcionalidade nem conteúdo**: só o visual. Os critérios comuns estão num comentário da #125. A L1 começa pela base que
todas as telas usam, para o resto ser só aplicar.

## Decisões

1. **Vidro só no que flutua.** A lateral, o cabeçalho, os diálogos, os menus, as dicas e a folha do celular levam
   vidro. O conteúdo (os blocos, a faixa de números, a caixa de pergunta, a faixa da demonstração) vira cartão sólido
   (`--cartao`, branco), separado do fundo pérola por um contorno fino e uma sombra curta. Nunca há vidro sobre vidro:
   o que fica dentro da lateral (os blocos dos destinos, o "Dúvida?") e o campo do chat são sólidos.
2. **Dois pesos de material.** `--material-estrutura` (a lateral: mais fosco, desfoque maior) e `--material-interacao`
   (menus, dicas, diálogos: mais opaco, para o texto ler sobre qualquer coisa). Os dois têm a borda de cima clara
   (`--brilho-topo`) e passam pelo teste de contraste composto sobre o ponto mais escuro do fundo. O cabeçalho usa o
   desfoque da estrutura com um fundo mais opaco (`--material-cabecalho`, 86%), porque o conteúdo rola por baixo dele:
   o teste mede o texto suave sobre esse material em cima de um botão em tinta, o pior caso. `--vidro` e
   `--vidro-forte` continuam como nomes antigos, para as telas ainda não redesenhadas.
3. **Sombras por tamanho:** pequena (chip), cartão, menu, estrutura e diálogo, da mais rasa à mais funda.
4. **O cabeçalho sem linha.** No lugar da borda de 1px, a máscara de rolagem: o vidro do cabeçalho se desfaz numa faixa
   embaixo (`--borda-rolagem`), onde o conteúdo some desfocado. No computador, o vidro só aparece quando a página rola
   (`animation-timeline: scroll()`); onde o navegador não liga a animação à rolagem, e no celular, fica sempre à vista.
5. **Tipografia em rem**, com o espaço entre as letras e a entrelinha por tamanho: a saudação a -0,025em, o h1 a
   -0,02em, o h2 a -0,01em, o corpo em 0 e o texto pequeno a +0,01em. Os vãos e as alturas também em rem; os raios
   continuam em px. O `tokens.test.ts` converte rem para px (raiz de 16px) ao comparar com o `direction.json`.
6. **Movimento.** Tokens de duração e curva; o toque responde no `:active` em 100 ms, sem espera; só `transform` e
   `opacity` animam; nada quica (nenhum movimento vem de um gesto com impulso). A entrada desacelera até parar
   (`@starting-style`). Os menus, as dicas e a folha do celular saem pelo mesmo caminho, mais rápido (`display` e
   `overlay` com `allow-discrete`), sem receber clique enquanto saem. Os diálogos e a folha lateral saem na hora: o
   conteúdo deles sai da tela no mesmo instante em que fecham (`Dialogos.tsx`, `Chat.tsx`, `Explicacao.tsx`), e animar
   a saída mostraria a caixa vazia encolhendo; segurar o conteúdo até o fim da transição muda a lógica, o que a L1 não
   faz.
7. **O diálogo nasce do ponto que o abriu.** `estilo/origem.ts` guarda o último toque (ou, pelo teclado, o centro do
   elemento em foco) e o marca no diálogo em dois atributos `data-`, em porcentagem; o CSS os lê com `attr()` tipado.
   A CSP proíbe o atributo `style` (docs/seguranca.md, regras da interface, item 2), por isso não há estilo embutido.
   O navegador que ainda não lê `attr()` tipado usa o centro. Os menus e as dicas nascem do canto do botão, e a folha
   lateral entra pela direita.
8. **Profundidade.** O diálogo que bloqueia leva o véu, que escurece e desfoca a página (ela recua para trás dele).
   O chat é um painel paralelo: sem véu, separado pelo vidro e pela sombra. No computador ele também deixou de ser
   modal (decisão 12).
9. **Acessibilidade num lugar só.** Os três modos ficam no fim do `tokens.css`: com menos movimento, a escala e o
   deslizar viram 1 e 0 e sobra o esmaecer (a regra global do `base.css` só para as animações em laço); com menos
   transparência e com mais contraste, os materiais viram a superfície sólida, e com mais contraste o contorno vira
   borda de 3:1. No celular, os botões e a marca do cabeçalho têm alvo de 44 px, e o "?" das dicas também, em tela de
   toque. O `scroll-padding-top` da página deixa o que recebe o foco abaixo do cabeçalho preso (WCAG 2.2, 2.4.11).
10. **A imagem do produto (#133) ainda não aparece.** A primeira tentativa, o Microsoft Fluent Emoji 3D (MIT, 102
    imagens servidas pelo próprio site), foi feita no PR #224 e **recusada pelo usuário em 2026-12-13** por falta de
    qualidade: as imagens saíram do site, e o Painel continua com o ícone neutro. Encontrar fotos de qualidade é uma
    pendência. Do PR ficou só o que vale para qualquer fonte de fotos: `frontend/src/dados/tipoDoProduto.ts`, que dá o
    tipo do produto (cerveja, arroz, carne...) pela NCM (o prefixo mais longo da tabela; só posições em que todo produto
    é do mesmo tipo) e, sem NCM que case, pela primeira palavra conhecida da descrição; sem nada que case, nenhum tipo,
    e o produto fica sem foto, nunca com a de outro. Fica registrado para as fotos novas: servir do próprio site (a CSP
    é `img-src 'self'`), e a regra de lint do item 2 de docs/seguranca.md e o teste de XSS que procura `<img>` no
    conteúdo pedem a imagem como fundo por classe, e não um `<img>` com endereço montado de um valor.

11. **As linhas das listas são linhas do cartão, separadas por um fio** (#156 e #157). No Catálogo, nas Notas (a lista e
    o recibo), em Clientes e no Contador, cada item era uma faixa de vidro com contorno dentro do bloco (as "linhas de
    vidro" do ADR 0021): uma caixa dentro da caixa, e vidro sobre o cartão sólido. Agora é uma linha do cartão,
    separada da próxima por um fio, como "Meus produtos" no Painel; no celular, o quadro de rótulos de cada item também
    é separado pelo fio. Clientes e Contador herdam a regra comum (`.tabela--linhas`) antes das issues deles (#160 a
    #164). Nas mesmas telas: o botão do seletor de arquivo é a pílula secundária do app (`::file-selector-button`), e
    não o botão do navegador; a comparação tradicional × híbrido, na tela larga, põe o veredito e a tabela à esquerda e
    as notas à direita (CSS `:has`, sem mudar o documento nem a ordem de leitura); e no celular os valores quebram a
    linha dentro da meia coluna, em vez de passar por cima da coluna ao lado.
12. **O chat não é modal no computador, e é no celular** (#159; decisão do usuário em 2026-12-13; **revista na decisão
    16**: hoje ele é modal até 1899 px). Acima de 640 px o
    painel abre com `show()`: fica solto das bordas, como a lateral do app (os quatro cantos arredondados, preso à
    janela), sem véu, e a página ao lado continua respondendo ao clique e ao teclado; o Esc de dentro dele o fecha, e o
    foco volta ao botão que o abriu. Até 640 px ele ocupa a tela e continua com `showModal()`, como antes. A escolha é
    feita a cada abertura (`chatModal` em `Chat.tsx`, `useDialogo` em `Dialogos.tsx`). Na mesma issue: a pergunta da
    pessoa vira um balão à direita; o aviso da IA e os cartões das ações são cartões sólidos (`--cartao`, contorno e
    sombra curta), e não a superfície cinza com borda. No Regime (#158), os dois lados da régua deixam o vidro forte
    com contorno (vidro sobre o cartão) e viram placas da superfície agrupada, sem contorno; o seletor de cliente tem
    alvo de 44 px no celular; os tamanhos passam a rem, com o espaço entre as letras por tamanho.
13. **As seções das telas da conta e da empresa são cartões sólidos** (#160, #161 e #162). Em Sua conta, Configurações
    da empresa, Pessoas da organização, Convite, Novos termos e no formulário do Cadastro da empresa, as seções eram
    texto solto sobre o fundo pérola, e só o painel do lado tinha caixa, de vidro (vidro sobre o conteúdo). Agora cada
    seção é um cartão (`--cartao`, contorno e sombra curta), como os blocos do Painel, separado do próximo pelo vão dos
    blocos (`--espaco`), e o painel do lado também; a zona de perigo perde a régua de cima, porque o cartão já a separa.
    O cartão só vale para a seção solta na página ou na coluna: dentro de um diálogo (arquivar um item) e dentro do
    formulário de vidro de Criar conta ela continua sem caixa. Em Entrar e Criar conta o lado continua de vidro, ao lado
    do formulário de vidro, até a issue dessas telas (#163). Nas mesmas telas: o texto corrido dos cartões tem a largura
    de leitura (45rem); os links do texto ficam na cor do texto, com sublinhado (eram o azul do navegador); os códigos
    de recuperação e o link do convite são placas da superfície agrupada, sem contorno, e o link em fonte mono; o campo
    da compra mensal, no diálogo de Clientes, é branco como os outros campos; os vãos e as medidas passam a rem. O
    Contador (#161) já tinha a faixa de números e as linhas do desenho novo (decisões 11 e anteriores): não mudou.
    Com mais contraste, as placas ganham o contorno; nas cores forçadas, os cartões e as placas ganham uma borda na cor
    do texto, porque o navegador apaga a sombra e o fundo deles. Os blocos das outras telas (`.bloco`) têm a mesma
    falta nas cores forçadas; fica para a issue de acessibilidade (#166).
14. **A porta de entrada e as páginas públicas também são cartões sólidos** (#163 e #164). Em Entrar e Criar conta, o
    formulário inteiro (os passos e o passo da vez) e o lado de ajuda eram dois painéis de vidro; agora são dois
    cartões (`.cadastro__principal--cartao`, que trocou o nome de `--vidro`; o lado é o `.cadastro__lado` comum),
    separados pelo vão dos blocos. Dentro do cartão, o passo continua sem caixa, e os códigos de recuperação perdem o
    contorno, como em Sua conta. O medidor de força da senha animava a largura da barra; agora a barra tem a largura do
    trilho e desliza dentro dele (`transform`), com a ponta arredondada à vista, e a cor troca na hora: só `transform`
    e `opacity` animam. No Início, os quatro cartões das telas e, em Termos e Privacidade, o cartão do texto deixam o
    vidro; o h1 do Início tem o espaço entre as letras da saudação e entrelinha curta; os tamanhos passam a rem, e o
    texto corrido fica na largura de leitura (45rem). O HTML estático do `index.html` (para quem está sem JavaScript e
    para os buscadores) acompanha a tipografia do Início pelo `base.css`, sem mudar uma palavra do HTML. Nas cores
    forçadas, os cartões novos ganham a borda na cor do texto, como na decisão 13; com mais contraste, o trilho do
    medidor e a imagem do Painel no Início ganham contorno. No celular, os links do índice dos termos têm alvo de 44 px.
    A barra das páginas públicas (#154) não mudou; ela não fica presa ao rolar, por isso o índice preso dos termos
    continua a 1,5rem do topo.
15. **A revisão final: celular, acessibilidade e piores casos de dados** (#165, #166 e #167). Medido em 360, 390, 430
    e 700 px, em todas as telas: nenhuma rola para o lado, nem com os piores dados. Os alvos de 44 px valem agora
    onde vale o menu do celular (até 899 px) e em toda tela de toque (`pointer: coarse`), e não só até 640 px. Eles
    crescem pelos tokens (`--altura-controle`, `--altura-segmentado` e `--altura-segmentado-pequeno` passam a
    `--alvo-toque`), e não por regra de componente: antes, `.campo input` e `.botao-principal`, carregados depois,
    desfaziam os 44 px do celular e voltavam a 40. O botão de texto, a marca, os links soltos (fora de uma frase), os
    `summary`, o rótulo das opções e das caixas de marcar e o "?" das dicas (que agora fica por cima das células
    vizinhas) seguem a mesma consulta. Ficam de fora, de propósito, os botões de texto dentro de uma frase ("Fora das
    contas: [item], [item]"), pela exceção do alvo em frase da WCAG 2.2 (2.5.8): com 44 px, cada nome virava um bloco.
    O trilho do segmentado, com a folga em volta da opção, fica com 52 px (48 px o pequeno). O vidro no celular **não pesa na rolagem**: com a CPU 4× mais lenta, a 390 px,
    a rolagem fica em 60 quadros por segundo, com ou sem o vidro (medido no Chromium sem janela; não medido num
    aparelho de verdade). Por isso o celular continua com o vidro. Nas cores forçadas, os cartões, os avisos, as
    superfícies que flutuam e os botões ganham contorno ou borda do sistema. A opção marcada do segmentado fica em
    negrito e sublinhada, e o passo atual de Criar conta fica na cor de destaque. Isso foi conferido só com a
    simulação da consulta (o Playwright liga `forced-colors` sem trocar as cores), **não** num tema de contraste do
    Windows. Com mais contraste, o botão secundário, o segmentado, o seletor de arquivo e o "?" ganham a borda do
    campo. Nos piores dados (razão social de 150 caracteres, descrição de 200, e-mail de 85 sem espaço, valores de
    R$ 1.234.567,00, empresa sem itens), o nome do produto, a nota da faixa do Painel e a organização no menu da conta
    deixam de cortar com reticências; o nome do item no Regime quebra a linha em vez de alargar a tabela; e o bloco
    da última nota, no Painel da empresa sem itens, passa a ter meia largura (ele ficava numa das 12 colunas, com 32 px
    no celular: a classe `.painel__lado` nunca teve regra na grade; desde quando isso aparece não foi verificado). O
    amarelo da força da senha passa a `#9c6c00` (o `#a07000` dava 2,93:1 no trilho), e o
    `tokens.test.ts` mede também os componentes sobre o trilho em que ficam. As imagens da página inicial e da prévia
    social (#167) são o bloco "O que fazer agora" novo, da demonstração; o texto alternativo e a legenda da imagem
    deixam de dizer que um clique aplica o preço, porque desde a #129 quem digita o preço é a pessoa. Os testes de
    ponta a ponta do teclado ficam em `frontend/e2e/teclado.spec.ts`.

16. **O chat é modal até 1899 px e fica ao lado, com a página abrindo espaço, a partir de 1900 px** (P14; decisão do
    usuário em 2026-12-14, a opção que juntava as duas saídas). A revisão de acessibilidade (#166) viu que o chat não
    modal cobria a parte direita da página e que o foco de quem tabula podia cair inteiro atrás dele (WCAG 2.2, 2.4.11,
    nível AA). Agora, ao lado, a página abre espaço para ele (`margin-right` no `.app__corpo` enquanto o chat está aberto
    fora da camada de cima, por `:has()`), e nada dela fica atrás do chat. O ponto de 1900 px foi medido em
    2026-12-14, com a página encolhida: as consultas de largura olham a janela, então a página encolhida continua com o
    layout largo, e a tabela "CBS e IBS por item" do Catálogo pede uns 1050 px. Com a janela de 1600 px ela rolava
    285 px de lado; com 1880 px, 5 px; com 1920 px, nada. Abaixo de 1900 px o chat é o painel lateral modal, com o véu
    e a página recuada, como a explicação (o diálogo que bloqueia leva véu); no celular continua a tela inteira, sem
    véu à vista. `CHAT_DO_CELULAR` virou `CHAT_MODAL` (`'(max-width: 1899px)'`). Os testes de teclado conferem os dois
    modos: a 1440 px o chat prende o foco e o devolve ao fechar; a 1920 px nenhum botão, link ou campo da página fica
    atrás dele.

## Consequências

- Com a decisão 14, nenhuma tela usa mais vidro no conteúdo: `--vidro` e `--vidro-forte` sobram só como nomes antigos
  dos materiais (decisão 2).
- O "recuo" do fundo é o véu com desfoque, e não uma escala da página: escalar a página inteira, numa página rolada,
  deslocaria o que está à vista.
- Sem dependência nova: tudo é CSS e um módulo de 70 linhas.
- O chat ao lado só existe a partir de 1900 px (decisão 16). Num notebook (1280 a 1536 px), quem conversa com o chat
  não vê a página ao mesmo tempo: fecha o chat para voltar a ela. Os pontos de quebra olham a janela, e não o espaço ao
  lado do chat; com consultas de contêiner, as telas se arrumariam no espaço que sobra, e o chat poderia ficar ao lado
  em janelas menores. Fica como ideia para depois.
- Os tamanhos estão em rem, mas os pontos de quebra (900 px, 640 px) continuam em px: com a letra do navegador muito
  aumentada, a lateral ocupa mais da janela antes de virar o layout do celular. A revisão do celular (#165) não mudou
  isso: passar as consultas a em mexe em todas as folhas de estilo; fica no C13.
