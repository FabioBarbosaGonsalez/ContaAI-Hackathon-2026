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
   O chat é um painel paralelo: sem véu, separado pelo vidro e pela sombra. No comportamento, o chat continua modal
   (`showModal`): a página ao lado fica à vista, mas não responde ao clique enquanto ele está aberto.
9. **Acessibilidade num lugar só.** Os três modos ficam no fim do `tokens.css`: com menos movimento, a escala e o
   deslizar viram 1 e 0 e sobra o esmaecer (a regra global do `base.css` só para as animações em laço); com menos
   transparência e com mais contraste, os materiais viram a superfície sólida, e com mais contraste o contorno vira
   borda de 3:1. No celular, os botões e a marca do cabeçalho têm alvo de 44 px, e o "?" das dicas também, em tela de
   toque. O `scroll-padding-top` da página deixa o que recebe o foco abaixo do cabeçalho preso (WCAG 2.2, 2.4.11).
10. **A imagem do produto (#133) é do Microsoft Fluent Emoji 3D** (licença MIT, `microsoft/fluentui-emoji`, versão
    fixada no commit `1ffb34c`, licença lida em 2026-12-12). Um subconjunto de 102 imagens de comida, bebida, higiene e
    limpeza foi baixado **uma vez** por `frontend/scripts/baixar-imagens-dos-produtos.py` (rodado com `uv run`; o
    Pillow fica no cabeçalho do script e não entra no projeto), convertido para WebP de 144 px (até 7 KB cada) e
    guardado em `frontend/public/produtos/`, com a licença ao lado. A tela nunca chama serviço externo: a CSP continua
    `img-src 'self'`. A escolha fica no frontend, em `src/dados/imagemDoProduto.ts`, porque é só visual e a API não
    muda: primeiro a NCM (o prefixo mais longo da tabela; só entram posições em que todo produto cabe na imagem), depois
    a primeira palavra conhecida da descrição. Sem correspondência, o quadro fica com o ícone neutro de produto, nunca
    a imagem de outro produto; a geração por IA dos tipos que faltam é a #208, bloqueada. A imagem é o **fundo do
    quadro**, por uma classe gerada pelo mesmo script (`src/telas/produtos.css`), e não um `<img>`: nenhum endereço é
    montado de um valor (docs/seguranca.md, regras da interface, item 2), o teste de XSS que procura `<img>` no
    conteúdo continua valendo, e o navegador só baixa a imagem do produto que aparece. Decorativa (`aria-hidden`), com
    o nome do produto sempre ao lado. A licença entra no `licencas.md` do build por um plugin do `vite.config.ts`.

## Consequências

- As telas ainda não redesenhadas (início, termos, cadastro da empresa) continuam com o vidro antigo no conteúdo; as
  issues de cada tela (#156 a #164) passam para os cartões sólidos.
- O "recuo" do fundo é o véu com desfoque, e não uma escala da página: escalar a página inteira, numa página rolada,
  deslocaria o que está à vista.
- Sem dependência nova: tudo é CSS e um módulo de 70 linhas.
- Os tamanhos estão em rem, mas os pontos de quebra (900 px, 640 px) continuam em px: com a letra do navegador muito
  aumentada, a lateral ocupa mais da janela antes de virar o layout do celular. Fica para a issue do celular (#165).
