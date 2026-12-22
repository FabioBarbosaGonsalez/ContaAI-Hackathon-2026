# Registros de decisão de arquitetura (ADRs)

Cada ADR registra uma decisão: o contexto, o que foi decidido, as alternativas e o que ficou em aberto. O número segue a ordem em que foram escritos. O título e o status abaixo vêm do cabeçalho de cada arquivo; quando uma ADR recebe uma revisão depois de aceita, a revisão entra numa seção do fim dela, e o status diz isso.

| ADR | Título | Status | Em uma linha |
|---|---|---|---|
| [0001](0001-lado-tradicional-do-simples.md) | Lado "Simples tradicional" da decisão de regime | aceito | De onde sai o lado tradicional da comparação Simples tradicional × híbrido |
| [0002](0002-motores-em-containers.md) | Motores oficiais em containers próprios | aceito | Os dois motores da Receita em containers, com a versão fixada, segurança e custos |
| [0003](0003-contrato-da-api.md) | Contrato da API do backend | aceito | O contrato da API, as fórmulas de preço, margem e regimes, e os achados da investigação |
| [0004](0004-nucleo-de-calculo.md) | Núcleo de cálculo: clientes dos motores e carrinho real | aceito | Os clientes tipados dos motores, o carrinho real e o comportamento verificado dos motores |
| [0005](0005-preco-alvo-e-premissas.md) | Preço-alvo, cache e premissas de 2027 | aceito | O preço-alvo (afim + bisseção), o cache e as premissas de 2027 com presets de fonte verificada |
| [0006](0006-agente.md) | Agente: IA independente do provedor, ferramentas, verificador e busca de NCM | aceito (a IA real entrou depois, no ADR 0019) | O agente que só chama ferramentas, o verificador de números e a busca de NCM |
| [0007](0007-comparacao-de-regimes.md) | Comparação Simples tradicional × híbrido para uma venda B2B | aceito | A comparação de regimes, o crédito das compras e o preço de empate |
| [0008](0008-nfe-historico-e-alertas.md) | NF-e de compra, histórico de custo, alertas de margem e painel do contador | aceito | A NF-e de compra, o estado em SQLite com migrações, os alertas de margem e o painel do contador |
| [0009](0009-camada-http-e-erros.md) | Camada HTTP em routers e erros no formato da RFC 9457 | aceito | As rotas em routers, os erros no formato da RFC 9457 e a ordem dos middlewares |
| [0010](0010-espacos-de-avaliacao.md) | Espaço de avaliação por visitante | aceito | Um SQLite por visitante, copiado do banco-modelo, com validade e teto |
| [0011](0011-contrato-da-tela-e-seguranca.md) | Contrato para a tela da E5 e proteções do navegador | aceito | O que a tela precisa da API, a troca do Next.js por páginas estáticas e as proteções contra XSS, CSRF e DNS rebinding |
| [0012](0012-fundacao-do-frontend.md) | Fundação do frontend | aceito | Vite + React, o cliente tipado do contrato, a sessão, o shell e a CSP com Trusted Types |
| [0013](0013-telas-painel-e-catalogo.md) | Telas do Painel e do Catálogo (PR 3a) | aceito | O Painel, o Catálogo e a explicação lateral, com a correção da classificação e a troca de preço |
| [0014](0014-telas-notas-e-regime.md) | Telas de Notas e de Regime (PR 3b) | aceito | O envio do XML, o recibo e as notas importadas; a régua do crédito, o caixa, o empate e as premissas |
| [0015](0015-contas.md) | Contas, segundo fator, sessão e autorização por empresa (C1) | aceito | Contas com TOTP, sessão em cookie, CSRF, um banco por organização e o CNPJ como permissão |
| [0016](0016-telas-de-entrada.md) | Telas de entrada, a conta na tela e a demonstração para quem tem conta (C2) | aceito (C2a; C2b e C2c nas seções do fim) | As telas de entrada, a conta, os termos e a privacidade, a exclusão da conta e o arquivo dos dados |
| [0017](0017-empresa-propria.md) | A empresa própria no backend, o CNPJ alfanumérico, o catálogo e os clientes editáveis (C3-B) | aceito (etapas 1 a 10 da C3-B, com as revisões da C3b e da C3b2 no fim) | A empresa da conta, o CNPJ alfanumérico, as listas dos motores, o catálogo e os clientes B2B |
| [0018](0018-telas-da-empresa-propria.md) | As telas da empresa própria, a primeira vez e o cadastro da empresa (C3a) | aceito (C3a; a C3b entra em seções do fim) | O cadastro da empresa, as configurações, a exclusão da empresa, o catálogo e os clientes pela tela |
| [0019](0019-contador-seletor-e-chat.md) | O contador, o seletor de organização, as sugestões e o chat com a IA real (3c-B) | aceito (3c-B; as telas entram na 3c-a e na 3c-b) | Convites, o seletor de organização, as sugestões do contador e o chat com o Claude (cota, consentimento e roteiro) |
| [0020](0020-deploy.md) | O deploy (E6) | aceito (E6a; a E6b e as próximas partes entram como revisões) | Caddy, redes isoladas, IP real, sem log de acesso, backup, o segredo do TOTP cifrado e os testes de ponta a ponta |
| [0021](0021-redesenho-vidro-perolado.md) | O redesenho da interface (vidro perolado e barra lateral) | aceito e concluído (etapas 0 a 8); atualizado pelo ADR 0022 | O estilo vidro perolado com a barra lateral, que substitui a parte visual dos ADRs 0012 e 0013 |
| [0022](0022-apple-design-l1.md) | O redesenho Apple Design (etapa L1) | aceito e aplicado em todas as telas (etapa L1); faltam só as fotos dos produtos (#133) | A fundação visual da L1: conteúdo em cartão sólido, vidro só no que flutua, e o que muda em relação ao ADR 0021 |
| [0023](0023-alerta-por-email.md) | O alerta de margem por e-mail (L6) | aceito, com o envio desligado; faltam o serviço de e-mail e a verificação do e-mail (#189) | SMTP, o consentimento, a fila com novas tentativas e o descadastro sem entrar |

A visão de conjunto, com o caminho de um pedido, está em [docs/arquitetura.md](../arquitetura.md).
