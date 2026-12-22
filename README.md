# ContaAI

[![CI](https://github.com/FabioBarbosaGonsalez/ContaAI-Hackathon-2026/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/FabioBarbosaGonsalez/ContaAI-Hackathon-2026/actions/workflows/ci.yml)
[![CodeQL](https://github.com/FabioBarbosaGonsalez/ContaAI-Hackathon-2026/actions/workflows/codeql.yml/badge.svg?branch=main)](https://github.com/FabioBarbosaGonsalez/ContaAI-Hackathon-2026/actions/workflows/codeql.yml)
[![Ponta a ponta](https://github.com/FabioBarbosaGonsalez/ContaAI-Hackathon-2026/actions/workflows/e2e.yml/badge.svg)](https://github.com/FabioBarbosaGonsalez/ContaAI-Hackathon-2026/actions/workflows/e2e.yml)
[![Cobertura do backend](https://img.shields.io/endpoint?url=https%3A%2F%2Fraw.githubusercontent.com%2FFabioBarbosaGonsalez%2FContaAI-Hackathon-2026%2Fselos%2Fcobertura-backend.json)](https://github.com/FabioBarbosaGonsalez/ContaAI-Hackathon-2026/actions/workflows/ci.yml?query=branch%3Amain)
[![Cobertura da tela](https://img.shields.io/endpoint?url=https%3A%2F%2Fraw.githubusercontent.com%2FFabioBarbosaGonsalez%2FContaAI-Hackathon-2026%2Fselos%2Fcobertura-tela.json)](https://github.com/FabioBarbosaGonsalez/ContaAI-Hackathon-2026/actions/workflows/ci.yml?query=branch%3Amain)
[![OpenSSF Scorecard](https://api.scorecard.dev/projects/github.com/FabioBarbosaGonsalez/ContaAI-Hackathon-2026/badge)](https://scorecard.dev/viewer/?uri=github.com/FabioBarbosaGonsalez/ContaAI-Hackathon-2026)
[![Release](https://img.shields.io/github/v/release/FabioBarbosaGonsalez/ContaAI-Hackathon-2026?label=release)](https://github.com/FabioBarbosaGonsalez/ContaAI-Hackathon-2026/releases/latest)
[![Licença MIT](https://img.shields.io/badge/licen%C3%A7a-MIT-blue)](LICENSE)
[![Demonstração](https://img.shields.io/badge/demonstra%C3%A7%C3%A3o-no%20ar-2ea44f)](https://contaai-demo.westus2.cloudapp.azure.com)

**Copiloto de preço e margem para a pequena empresa na reforma tributária.** Hackathon 2026, Trilha 05: Pagamentos e finanças.

<!-- print do painel: entra depois do redesenho, lote 3 -->

**[Abrir a demonstração](https://contaai-demo.westus2.cloudapp.azure.com)** · [Rodar na sua máquina](#como-testar) · [Guia de desenvolvimento](docs/desenvolvimento.md)

> Estimativa baseada nas calculadoras oficiais. Não é parecer fiscal e não substitui o contador.

## Para quem

- **O dono de uma ME ou EPP do Simples Nacional**, que precisa saber se o preço de cada item ainda paga a margem com a CBS, o IBS e o IS.
- **O contador que acompanha essas empresas**: ele vê a carteira num painel e sugere preço ou classificação, e o dono aceita ou recusa.

## O problema e a solução

A reforma tributária do consumo cria a CBS, o IBS e o IS. Para a pequena empresa, isso muda o custo de cada item, o preço que mantém a margem e a escolha entre o Simples tradicional e o híbrido para quem vende a empresas.

No ContaAI, o dono conversa com o copiloto sobre o que vende e vê:

- quanto de CBS, IBS e IS incide em cada item;
- que preço mantém a margem;
- se vale ir para o Simples híbrido para vender a empresas;
- o que mudou quando chega uma nota de compra, com o alerta de margem.

**Toda conta vem das calculadoras oficiais da Receita Federal; a IA só interpreta e explica.**

## Como testar

**Demonstração pública:** https://contaai-demo.westus2.cloudapp.azure.com

**Online, sem instalar nada:** abra o endereço acima e clique em "Explorar a demonstração", sem cadastro. As empresas, os CNPJs e as notas são fictícios.

**Na sua máquina, com um comando.** Só precisa do [Docker Desktop](https://www.docker.com/products/docker-desktop/) (ou do Docker Engine com o Compose, no Linux) aberto. Na pasta do repositório:

```bash
powershell -ExecutionPolicy Bypass -File .\iniciar.ps1   # Windows
sh iniciar.sh                                            # Linux e macOS
```

Na primeira vez, o script cria o `deploy/.env` (fica só na sua máquina, fora do git) com segredos novos, pergunta se você quer usar a IA e sobe os dois motores, a API e a tela. A primeira subida leva de 5 a 10 minutos, porque os motores são compilados. No fim, ele mostra o endereço (**http://localhost:8088**), diz se o chat responde com a IA ou pelo roteiro, mostra o comando para parar e abre o endereço no navegador. O chat não pede token nem cadastro. É o mesmo deploy de [deploy/LEIA-ME.md](deploy/LEIA-ME.md), em HTTP só na sua máquina, sem nenhuma mudança no código.

**A IA no chat.** Cada pessoa usa a **própria chave da API do Claude** ([console.anthropic.com](https://console.anthropic.com/)): o script pergunta por ela, e cada pergunta gasta crédito dessa chave. A chave do time nunca vai para o repositório. Sem chave (é só apertar Enter), o chat responde pelo roteiro da demonstração, sem IA e sem custo, e todas as contas continuam saindo das calculadoras oficiais. Para pôr ou trocar a chave depois: `.\iniciar.ps1 -ConfigurarIA` no Windows, `sh iniciar.sh --configurar-ia` no Linux e no macOS.

Para parar: `docker compose -f deploy/compose.yml --env-file deploy/.env stop`. Para subir de novo, o mesmo script (ele mantém o `deploy/.env` e os dados).

## Desenvolvimento

O guia completo está em [docs/desenvolvimento.md](docs/desenvolvimento.md): os requisitos, os motores oficiais, a API (modos mock e real), o teste da recorrência (NF-e → alerta), o espaço de avaliação, as contas, a tela, os testes e o deploy à mão.

No Linux e no macOS, o [Makefile](Makefile) tem atalhos para os comandos do dia a dia: `make help` (ou só `make`) lista cada alvo com uma linha.

> O `docker compose up` na raiz sobe **só os dois motores**, sem a API e sem a tela: ele é para quem vai desenvolver, com os passos do guia.

## Arquitetura (resumo)

Os serviços de [deploy/compose.yml](deploy/compose.yml), a pilha que o `iniciar.sh` e o `iniciar.ps1` sobem (o `docker-compose.yml` da raiz sobe só os dois motores, para o desenvolvimento):

```mermaid
flowchart LR
    U(["Navegador"]) -->|"HTTPS"| W
    T["tunel · cloudflared<br/>plano B, opcional"] -.->|"http://web:80"| W
    W["web · Caddy<br/>HTTPS e a tela (Vite + React)"] -->|"/api/*"| API
    subgraph API["api · FastAPI"]
        AG["Agente<br/>só chama as ferramentas"] -->|"ferramentas"| CALC["Preço para a meta, regimes,<br/>NF-e e alertas"]
    end
    CALC --> RR
    CALC --> SN
    API --> DB[("volume dados<br/>SQLite")]
    subgraph MOT["rede motores · interna, sem internet"]
        RR["motor-rr<br/>Regime Regular 1.7.2"]
        SN["motor-sn<br/>Simples Nacional 1.0.2"]
    end
```

Só o proxy (`web`) publica portas. A API fica nas duas redes: fala com o proxy pela rede `borda` e com os motores pela rede `motores`, que não tem saída para a internet. O estado (contas, organizações, espaços de avaliação) fica em SQLite no volume `dados`. Com a IA ligada, o agente chama o provedor configurado (o Claude, da Anthropic) pela internet; sem chave, responde pelo roteiro, sem IA.

| Peça | Papel |
|---|---|
| Motor Regime Regular 1.7.2 (Receita, Java 25) | CBS e IBS por item, dados abertos e memória de cálculo. O IS sai de valor ou alíquota informados: as regras de cálculo do IS estão previstas para a Release 16 do motor |
| Motor Simples Nacional 1.0.2 (Receita, Java 25) | Lado "Simples tradicional" da decisão de regime: CBS e IBS por item a partir das alíquotas efetivas informadas ([ADR 0001](docs/adr/0001-lado-tradicional-do-simples.md)) |
| Backend (FastAPI) | Orquestra, preço para a meta, comparação de regimes, leitura de NF-e e alertas |
| Agente (tool use, provedor de IA trocável) | Só chama as ferramentas do backend; não faz conta. Toda resposta passa pelo verificador de números |
| Proxy (Caddy; E6) | HTTPS, a tela estática e a API em `/api`, com os cabeçalhos de segurança e sem log de acesso. Os motores ficam numa rede sem internet ([ADR 0020](docs/adr/0020-deploy.md)) |
| Frontend (Vite + React, páginas estáticas; E5) | Páginas estáticas no lugar do Next.js previsto no plano, para ter uma CSP estrita sem servidor Node ([ADR 0011](docs/adr/0011-contrato-da-tela-e-seguranca.md), decisão 1). Fundação: cliente tipado do contrato, espaço de avaliação, tokens do estilo, shell, CSP com Trusted Types ([ADR 0012](docs/adr/0012-fundacao-do-frontend.md)). Estilo vidro perolado com barra lateral ([ADR 0021](docs/adr/0021-redesenho-vidro-perolado.md)) |

## Princípios

- **P1.** Nenhum código nosso calcula alíquota, base ou tributo. O backend só soma e subtrai valores devolvidos pelos motores e premissas rotuladas.
- **P2.** A IA não faz aritmética tributária: chama ferramentas e explica o que voltou.
- **P3.** A IA nunca decide a classificação fiscal sozinha: propõe candidatos e o usuário confirma.
- **P4.** Para calcular, só os endpoints de observabilidade dos dois motores.
- **P5.** Versões fixadas (Regime Regular 1.7.2, Simples Nacional 1.0.2). Atualizar exige PR próprio e testes de referência verdes.
- **P6.** De 2027 em diante, as alíquotas são premissas do usuário, e a tela mostra que é simulação. 8,8% e 11,3% nunca aparecem como alíquota oficial.
- **P7.** O Imposto Seletivo é premissa informada.
- **P8.** O que o motor do Simples não entrega, como a alíquota efetiva do anexo, vira premissa rotulada e nunca é reimplementado.
- **P9.** O aviso "estimativa, não é parecer fiscal" fica visível em todas as telas e é dito no vídeo.
- **P10.** Só dados sintéticos: empresas, CNPJs e notas fictícios.
- **P11.** A interface passa pelo portão da skill design-taste-frontend: zero FAIL em 1440, 768 e 390 px.

## Documentos

- [Arquitetura](docs/arquitetura.md): os componentes, o caminho de uma pergunta ao chat e onde ficam os dados
- [Como contribuir](CONTRIBUTING.md): fluxo de branches, PRs e revisão
- [Mudanças](CHANGELOG.md): o que entrou em cada versão
- [Desenvolvimento](docs/desenvolvimento.md): rodar os motores, a API e a tela peça por peça, os testes e o deploy à mão
- [Plano v2.1](docs/plano-v2.1.md): a ordem das etapas (3b, C1, C2, C3 e 3c feitas; a E6, entrega, em partes), com as decisões do usuário
- [Deploy](deploy/LEIA-ME.md): como subir os motores, a API e o proxy numa máquina, o backup e o plano B
- [Índice das ADRs](docs/adr/README.md): número, título, status e uma linha de cada decisão
- [ADR 0001](docs/adr/0001-lado-tradicional-do-simples.md): lado "Simples tradicional" da decisão de regime
- [ADR 0002](docs/adr/0002-motores-em-containers.md): motores em containers, segurança e custos
- [ADR 0003](docs/adr/0003-contrato-da-api.md): contrato da API, fórmulas de preço, margem e regimes, e achados da investigação
- [ADR 0004](docs/adr/0004-nucleo-de-calculo.md): clientes dos motores, carrinho real, comportamento verificado dos motores e revisão da arquitetura
- [ADR 0005](docs/adr/0005-preco-alvo-e-premissas.md): preço-alvo (afim + bisseção), cache e premissas de 2027 com presets de fonte verificada
- [ADR 0006](docs/adr/0006-agente.md): agente com IA trocável, ferramentas, verificador anti-alucinação, busca de NCM e proteção da demo
- [ADR 0007](docs/adr/0007-comparacao-de-regimes.md): comparação Simples tradicional × híbrido, crédito das compras e preço de empate
- [ADR 0008](docs/adr/0008-nfe-historico-e-alertas.md): NF-e de compra, estado em SQLite com migrações, alertas de margem, painel do contador e proteções
- [ADR 0009](docs/adr/0009-camada-http-e-erros.md): camada HTTP em routers, erros no formato da RFC 9457 e ordem dos middlewares
- [ADR 0010](docs/adr/0010-espacos-de-avaliacao.md): espaço de avaliação por visitante (um SQLite por espaço, cópia do banco-modelo, validade e teto)
- [ADR 0011](docs/adr/0011-contrato-da-tela-e-seguranca.md): contrato para a tela da E5 (cenário, clientes B2B, lote, preço e classificação pela tela), proteções do navegador (XSS, CSRF, DNS rebinding) e testes de segurança
- [ADR 0012](docs/adr/0012-fundacao-do-frontend.md): fundação do frontend (Vite + React, cliente tipado, o espaço de avaliação e o token da demonstração na memória da aba (o chat deixou de pedi-lo em 2026-11-30, ADR 0019, e a sessão do token saiu da tela em 2026-12-15, #182), tokens do estilo, shell, CSP com Trusted Types e testes de ataque no navegador)
- [ADR 0013](docs/adr/0013-telas-painel-e-catalogo.md): telas do Painel e do Catálogo e explicação lateral (PR 3a), com correção da classificação e troca de preço pela tela
- [ADR 0014](docs/adr/0014-telas-notas-e-regime.md): telas de Notas (envio do XML, recibo e notas importadas) e de Regime (régua do crédito, caixa, empate e premissas), PR 3b
- [ADR 0015](docs/adr/0015-contas.md): contas com segundo fator (TOTP), sessão em cookie, tentativas, CSRF, um banco de estado por organização e o CNPJ como permissão, C1
- [ADR 0016](docs/adr/0016-telas-de-entrada.md): telas de entrada, a conta na tela, o cookie só onde precisa, a demonstração para quem tem conta, termos e privacidade, C2
- [ADR 0017](docs/adr/0017-empresa-propria.md): a empresa própria no backend, o CNPJ alfanumérico, as referências dos motores, o catálogo e os clientes B2B editáveis, C3-B
- [ADR 0018](docs/adr/0018-telas-da-empresa-propria.md): as telas da empresa própria, a primeira vez, o cadastro da empresa e a empresa da conta nas telas, C3a; as configurações, a exclusão da empresa e o arquivo dos dados, C3b; o catálogo, o item a partir da nota e os clientes pela tela, C3b2
- [ADR 0019](docs/adr/0019-contador-seletor-e-chat.md): o contador, os convites, o seletor de organização, as sugestões e o chat com a IA real (cota, consentimento e troca para o roteiro), 3c-B, 3c-a e 3c-b
- [ADR 0020](docs/adr/0020-deploy.md): o deploy (Caddy, redes, IP real, sem log de acesso, backup), o segredo do TOTP cifrado e os testes de ponta a ponta, E6
- [ADR 0021](docs/adr/0021-redesenho-vidro-perolado.md): o redesenho da interface (vidro perolado, títulos em serifa e, nas próximas etapas, a barra lateral)
- [ADR 0022](docs/adr/0022-apple-design-l1.md): o redesenho Apple Design da L1 (conteúdo em cartão sólido, vidro só no que flutua)
- [ADR 0023](docs/adr/0023-alerta-por-email.md): o alerta de margem por e-mail (SMTP, consentimento e descadastro), desligado por padrão
- [LGPD](docs/lgpd.md): os dados tratados, a base legal, com quem são compartilhados, a retenção e os direitos do titular
- [Segurança](docs/seguranca.md): o que o projeto protege, como, e o que está em aberto; para relatar uma vulnerabilidade, [SECURITY.md](SECURITY.md)
- [Contrato OpenAPI](docs/contrato/openapi.json): o que frontend e agente consomem
- [Dados de demonstração](data/demo/README.md): distribuidora, carteira do contador, cliente B2B, notas de compra fictícias e sementes do estado
- [Direção visual](.taste-skill/app/inventario.md): inventário, a pergunta de cada tela e o estilo sorteado pela skill design-taste-frontend
- [Respostas de referência](backend/tests/golden/README.md): o que está gravado e quando regravar
- [Validação com contadores](docs/validacao.md)
- [Roteiro do vídeo](docs/roteiro-do-video.md) e [roteiro do pitch](docs/pitch.md): a demonstração de 3 minutos, com os números lidos da tela, e o pitch com a prova de cada afirmação

## Status

As etapas E0 a E5 e as contas (C1 a C3) estão feitas: os motores oficiais em containers, o núcleo de cálculo, o agente (com o Claude e a troca para o roteiro), a decisão de regime, a NF-e com os alertas, as contas com segundo fator, a empresa própria, o contador, o seletor e o chat na tela. O detalhe de cada etapa está no [plano v2.1](docs/plano-v2.1.md) e nos ADRs.

A **E6 (entrega)** está em andamento: o deploy está empacotado e testado na máquina de desenvolvimento ([deploy/](deploy/LEIA-ME.md), [ADR 0020](docs/adr/0020-deploy.md)), com o segredo do segundo fator cifrado e 26 testes de ponta a ponta. Está no ar em https://contaai-demo.westus2.cloudapp.azure.com, numa VM da Microsoft Azure (West US 2).

## Time

O ContaAI foi feito por um time dividido em cinco frentes. A seção descreve o que cada frente entregou; os nomes não entram no repositório ([AGENTS.md](AGENTS.md)).

| Frente | Escopo | O que entregou |
|---|---|---|
| **F1 · Motores e infra** | Motores, Docker e deploy | Os dois motores oficiais da Receita em containers, com a versão fixada e conferida pelo SHA ([ADR 0002](docs/adr/0002-motores-em-containers.md)); o deploy com Caddy, redes isoladas e backup, no ar na Azure ([ADR 0020](docs/adr/0020-deploy.md)); o CI com testes, auditoria de dependências, varredura de segredos e CodeQL |
| **F2 · Backend** | FastAPI, preço para a meta, regimes e NF-e | O núcleo de cálculo e o preço para a meta ([ADR 0004](docs/adr/0004-nucleo-de-calculo.md), [ADR 0005](docs/adr/0005-preco-alvo-e-premissas.md)), a comparação Simples tradicional × híbrido ([ADR 0007](docs/adr/0007-comparacao-de-regimes.md)), a NF-e com os alertas de margem ([ADR 0008](docs/adr/0008-nfe-historico-e-alertas.md)), as contas com segundo fator e a empresa própria ([ADR 0015](docs/adr/0015-contas.md), [ADR 0017](docs/adr/0017-empresa-propria.md)) |
| **F3 · Agente** | IA com ferramentas | O agente que só chama as ferramentas do backend, com o verificador de números e a busca de NCM ([ADR 0006](docs/adr/0006-agente.md)); o chat com o Claude, o aviso de envio dos dados, as cotas do dia e a troca para o roteiro sem IA ([ADR 0019](docs/adr/0019-contador-seletor-e-chat.md)) |
| **F4 · Interface** | Telas | A tela em Vite + React com CSP estrita e Trusted Types ([ADR 0012](docs/adr/0012-fundacao-do-frontend.md)); Painel, Catálogo, Notas, Regime, contas, empresa e contador; o redesenho em vidro perolado ([ADR 0021](docs/adr/0021-redesenho-vidro-perolado.md)) |
| **F5 · Pitch e dados** | Demonstração, vídeo e validação | Os dados fictícios da demonstração ([data/demo](data/demo/README.md)), o [roteiro do vídeo](docs/roteiro-do-video.md), o [roteiro do pitch](docs/pitch.md) e a [validação com contadores](docs/validacao.md) |

## Créditos e licenças

As calculadoras da Reforma Tributária do Consumo são da Receita Federal do Brasil e estão no GitHub sob licença MIT ([regime regular](https://github.com/ReceitaFederal/calculadora-rtc-regime-regular), [Simples Nacional](https://github.com/ReceitaFederal/calculadora-rtc-simples-nacional)). A publicação foi autorizada pela Portaria Cotec nº 342, de 12 de novembro de 2026 ([notícia da Receita Federal](https://www.gov.br/receitafederal/pt-br/assuntos/noticias/2026/novembro/receita-federal-publica-primeiro-codigo-fonte-aberto-no-github-e-amplia-transparencia-da-reforma-tributaria)). O ContaAI não altera os motores: o build baixa o commit oficial da versão fixada, conferido pelo SHA (a tag 1.7.2 do regime regular foi republicada em 2026-11-25; [ADR 0002](docs/adr/0002-motores-em-containers.md)).

O código do ContaAI está sob a [licença MIT](LICENSE). As licenças das bibliotecas que vão no navegador saem com o build da tela, no arquivo `licencas.md`, montado pelo Vite com o que entra no build.
