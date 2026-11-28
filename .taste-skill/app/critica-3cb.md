# Crítica da 3c-b: o chat na tela (app-screens §2.7)

O painel lateral do chat, aberto pelo botão "Chat" da barra no Catálogo, julgado pelas capturas em 1440, 768 e 390 px. Dados: modo real, motores RR 1.7.2 e SN 1.0.2, build no `vite preview` com a CSP, a demonstração compartilhada, e a IA configurada como "claude" **sem chave** (a caixa do aviso aparece, o roteiro responde, e aceitar a caixa dá o 503 do provedor não configurado: nada sai da máquina) (2026-11-28).

- **Inspetor:** `inspect.mjs --app` em `/catalogo` com 0 FAIL e 0 WARN. O painel é um `<dialog>` e o inspetor não clica: ele foi julgado pelas capturas do roteiro do DevTools Protocol (painel vazio com a caixa, a resposta da margem, o cartão do preço, a correção da carne, o cadastro dos três produtos e a IA fora do ar). Sem violação da CSP, sem exceção, sem rolagem lateral (na página e dentro do painel), nada no armazenamento do navegador.
- **`lint.mjs --app frontend/src`:** 0 FAIL e 7 WARN. Os 6 de antes, mais o de travessões, que são o traço de valor ausente (§11) e já estavam no código. O emoji do `conversa.test.ts` testa a contagem por ponto de código e leva `taste-skill-ignore`.

## O que mudou na tela

- **A barra:** "Chat" ao lado do Menu, na pílula clara, nas páginas com os dados da empresa (Painel, Catálogo, Regime, Notas e Clientes empresa). No celular, ele fica antes do Menu.
- **O painel:** o lateral da Explicação, mais largo (520 px), com o título, "Nova conversa" e "Fechar". A caixa do aviso da IA em destaque (borda de campo, o texto inteiro do aviso), só quando a IA existe na instalação. A conversa: a pergunta da pessoa num fundo de seleção, a resposta em texto corrido, quem respondeu em cima, o `avisoIa` no selo neutro, a simulação com as premissas compactas, os cartões das ações e o aviso pequeno no fim.
- **Os cartões:** um título (o que e de qual item), os números da proposta numa grade de dois (hoje e proposto, margem-alvo e obtida), e um botão só. Desligado, ele diz por quê embaixo, como os outros botões que gravam.
- **O campo:** no pé do painel, colado na borda, enquanto a conversa rola por cima.

## Perguntas

1. **A pessoa acha o que fazer?** O painel vazio mostra exemplos clicáveis (perguntas do roteiro da demonstração) e o campo com "Perguntar", o único botão preenchido. Com uma resposta, cada cartão tem o seu botão.
2. **Os números conferem?** Os do cartão são os da ação que o backend montou (R$ 5,99 → R$ 5,67, margem 20,08%), e os mesmos do texto da resposta. A tela não calcula nada.
3. **Cor:** nenhuma cor nova. O erro do envio no vermelho dos formulários; o resto em tinta e cinza.
4. **Celular:** o painel ocupa a tela; o campo fica no pé; os rótulos das classificações quebram sem rolagem lateral.

## Corrigido nas rodadas

- **Colisão de nome:** a classe `.acoes` já existia (o Painel, com `align-items: center`), e os cartões ficavam centrados e estreitos dentro da resposta. As classes do chat passaram a `chat__acoes` e `chat__acao`.
- **Um vão de ~40 px** entre o título do cartão e os números: a margem padrão do navegador no `h4`.
- **No celular, o campo e "Perguntar" ficavam fora da tela** e iam embora com a rolagem da conversa. Agora ficam no pé do painel.
- **Rolagem lateral em 768 px no Catálogo (anterior à 3c-b):** o rótulo só para leitor de tela da coluna "Ações" (posição absoluta) escapava da moldura rolável da tabela. A moldura ganhou `position: relative` (só textos ocultos usam posição absoluta dentro das tabelas).

## O que ainda fica aquém

- **A resposta da margem repete a frase da simulação:** o roteiro a escreve no fim do texto, e a tela a mostra de novo como `avisoSimulacao` (P6 pede o selo de simulação junto do resultado). Com a IA, o texto muda; o selo fica.
- **O cartão de um produto novo é longo** quando as três NCMs candidatas têm várias classificações (a cerveja: sete opções). Ele rola dentro do painel, com o botão no pé.
- **O painel cobre a página inteira** (é modal, como a Explicação): para olhar a tabela enquanto conversa, fecha-se o painel; a conversa e o rascunho continuam.
