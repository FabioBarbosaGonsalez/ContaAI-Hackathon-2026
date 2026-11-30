# O que falta fazer no ContaAI

Esta é a **lista única e completa** do que falta. Quem clonar o repositório e perguntar "o que falta?", a uma pessoa ou a uma IA, deve receber exatamente esta lista. Ela é mantida em dia: **todo PR que resolve um item o tira daqui (ou o marca como feito) no mesmo PR**, e todo PR que deixa algo para depois o acrescenta aqui.

- Atualizado em: 2026-11-30
- Onde está o detalhe: [plano v2.1](docs/plano-v2.1.md) (a ordem e as decisões), [ADRs](docs/adr/) (o porquê), [segurança](docs/seguranca.md) (riscos aceitos), [deploy/LEIA-ME.md](deploy/LEIA-ME.md) (como subir).
- Etapas: E0 a E5 e as contas (C1 a C3) estão feitas. Falta a **E6 (entrega)**, em partes: E6-0, E6a, E6b, E6d, E6e e E6f feitas; falta o que depende do time (seção 1). A URL pública está no ar desde 2026-11-30: https://contaai-demo.westus2.cloudapp.azure.com.

## 1. Depende de uma pessoa do time

Nada aqui pode ser feito por uma IA: pede conta, cartão, decisão ou a voz de alguém.

| # | O que | Por que depende de uma pessoa | Onde está o detalhe |
|---|---|---|---|
| P1 | ~~**Criar a conta e a máquina**~~ **feito** (2026-11-30): a Oracle Cloud pedia CNPJ no cadastro e ficou de fora; a máquina é uma VM **Standard_B2s** (2 vCPU, 4 GB, x86) na **Microsoft Azure**, região West US 2, pela assinatura Azure for Students (crédito, sem cartão). Swap de 4 GB, IP público estático, portas 22, 80 e 443 no NSG, sem desligamento automático. | Pedia uma conta na nuvem. | [deploy/LEIA-ME.md](deploy/LEIA-ME.md) |
| P2 | ~~**Criar o subdomínio grátis no DuckDNS**~~ **feito de outro jeito** (2026-11-30): o nome é o rótulo DNS grátis do IP público da Azure, `contaai-demo.westus2.cloudapp.azure.com`. O DuckDNS não foi preciso. | Acesso à conta na Azure. | [deploy/LEIA-ME.md](deploy/LEIA-ME.md) |
| P3 | **Preencher os segredos em `deploy/.env` no servidor.** Parte feita em 2026-11-30: `CONTAAI_CHAVE_TOTP` e `CONTAAI_TOKEN_DEMO` gerados no servidor da Azure, com cópia fora dele; o chat está com `CONTAAI_LLM_PROVEDOR=roteiro`. **Falta a chave do time.** O pedido completo: `CONTAAI_CHAVE_TOTP` (obrigatória; guardar uma cópia fora do servidor, porque sem ela ninguém entra com o código do aplicativo), `CONTAAI_TOKEN_DEMO` (também obrigatório: sem ele, o deploy não sobe) e a chave do Claude do time, que é o padrão no servidor: `CONTAAI_LLM_PROVEDOR=claude` e `CONTAAI_LLM_CHAVE` (crédito de US$ 1,29 em 2026-11-30). Antes, conferir no Console da Anthropic que a recarga automática de crédito está desligada (se a conta tiver essa opção). Guardar uma cópia fora do servidor. | Segredos nunca entram no git nem passam por uma IA. | [deploy/.env.example](deploy/.env.example), [deploy/LEIA-ME.md](deploy/LEIA-ME.md) ("A IA com a chave do time") |
| P4 | ~~**Subir no servidor e agendar o backup**~~ **feito** (2026-11-30): os quatro containers de pé (a primeira build levou cerca de 4 minutos na B2s) e o `deploy/backup.sh` no `crontab`, às 3h. | Acesso à máquina. | [deploy/LEIA-ME.md](deploy/LEIA-ME.md) |
| P5 | ~~**Decidir se a banca recebe o token da demonstração.**~~ **Decidido** (2026-11-30): o chat não pede o token a ninguém; a chave do time vale para todo visitante, com 3 perguntas por pessoa por dia e o teto do dia em dólares. | Decisão do usuário. | [ADR 0019](docs/adr/0019-contador-seletor-e-chat.md), revisão de 2026-11-30 |
| P6 | **O contato do controlador e do encarregado na Privacidade.** A LGPD (art. 9º, III e IV, e art. 41, § 1º) pede esse contato; a página mostra só "Equipe ContaAI", por decisão do usuário. Nome e e-mail dos integrantes nunca entram no repositório: é preciso um contato que não seja pessoal. | Decisão do usuário. | [ADR 0016](docs/adr/0016-telas-de-entrada.md) |
| P7 | **Mandar a mensagem aos contadores** e registrar as respostas, literais, em `docs/validacao.md` (citação no pitch só com autorização). | Contato pessoal do time. | [docs/validacao.md](docs/validacao.md) |
| P8 | **Gravar o vídeo de 3 minutos,** com o aviso de simulação dito em voz, e ensaiar o pitch duas vezes. | A voz e a tela de uma pessoa. | [Roteiro do vídeo](docs/roteiro-do-video.md) e [roteiro do pitch](docs/pitch.md) |
| P10 | **Medir o custo por pergunta do chat com a IA real** (`cd backend && uv run pytest -m llm`, as 20 perguntas). Desde 2026-11-30, o log da API grava o custo de cada pergunta respondida pela IA (`chat: custo US$ ...`): com a demonstração no ar, basta ler o log, sem gastar a mais. | Gasta crédito da Anthropic e precisa da chave. | [ADR 0019](docs/adr/0019-contador-seletor-e-chat.md) |
| P11 | **Decidir quantos dias a demonstração precisa da IA e o modelo.** O teto do dia em dólares é o crédito dividido pelos dias (`CONTAAI_COTA_CHAT_ORCAMENTO_DIA_USD`; o padrão, US$ 0,40, é para 3 dias). O Haiku 5.5 (`CONTAAI_LLM_MODELO=claude-haiku-5-5`) custa 20 vezes menos por token que o Sonnet 5.5 e daria centenas de perguntas; a qualidade com ele não foi medida. | Decisão do usuário (as datas da avaliação e a troca de modelo). | [deploy/LEIA-ME.md](deploy/LEIA-ME.md) ("A IA com a chave do time") |

## 2. Depois da URL pública (com acesso à máquina ou à URL)

| # | O que | Onde |
|---|---|---|
| U1 | ~~Teste rápido na URL pública~~ **feito** (2026-11-30): `/api/saude` com o modo `real`, os dois motores `ok` nas versões fixadas (RR 1.7.2 e SN 1.0.2, `coerente: true`), `chatComIa: false`; `/api/docs` com 404. | [deploy/LEIA-ME.md](deploy/LEIA-ME.md) |
| U2 | ~~Rodar os testes de ponta a ponta contra a URL pública~~ **feito** (2026-11-30, antes do #48): os 12 testes do Playwright passaram em https://contaai-demo.westus2.cloudapp.azure.com (1,4 min), inclusive a conta com o segundo fator, a nota que gera o alerta no espaço, o chat e os cabeçalhos de segurança (CSP e HSTS). | [ADR 0020](docs/adr/0020-deploy.md) |
| U3 | ~~Pôr a URL pública no README e marcar o checklist~~ **feito** (2026-11-30): https://contaai-demo.westus2.cloudapp.azure.com. | [README.md](README.md) |
| U4 | ~~Conferir se o IP público muda ao reiniciar~~ **resolvido** (2026-11-30): o IP público da Azure é estático (SKU Standard), não muda ao reiniciar nem ao desligar a VM. | [deploy/LEIA-ME.md](deploy/LEIA-ME.md) |
| U5 | ~~Dizer na Privacidade qual é o provedor de hospedagem~~ **feito** (2026-11-30): Microsoft Azure, região West US 2 (Estados Unidos). | [Privacidade](frontend/src/telas/Privacidade.tsx) |

## 3. Código e documentação ainda por fazer (uma IA pode fazer)

O código e a documentação da entrega estão feitos (E6-0 a E6f). Depois dela começou uma revisão por funcionalidade, nas 32 etapas do [mapa por funcionalidade](docs/mapa-por-funcionalidade.md) (a Fase 0, o mapa, está feita):

| # | O que | Onde |
|---|---|---|
| C1 | ~~**Fase 1, a varredura**~~ **feita** (2026-11-29): 14 achados, relatório só no chat (S1 a S6, E1 a E3, D1 a D4, R1). | [Mapa](docs/mapa-por-funcionalidade.md) |
| C2 | ~~**Fase 2, os consertos**~~ **feita** (2026-11-29): 13 dos 14 achados, na ordem validada. S1 (o token da demonstração obrigatório no deploy), S2 (o teto do dia de todos juntos e a conversa recortada), E1 (arquivar o item fecha as sugestões pendentes dele), E2 (o crédito do motor não vai como lido da nota), D1 (a premissa da margem sem o restante do DAS), D2 (a Serra Azul como EPP), D3 (a nota 1003 no dia do cenário), E3 (a recusa diz "fora das candidatas", e não "não válida para a NCM"), S3 (a assinatura da NF-e não conferida, registrada como risco aceito; a conferência ficou no F12), S4 (`secure_delete` e o WAL zerado depois de cada exclusão), S5 (o túnel do plano B como container, e o limite por IP continua por pessoa), S6 (o backup um banco por vez, no disco) e R1 (o CST 200 pela constante). O D4 (o arroz sem redução dentro do DAS) ficou fora dos consertos: é a premissa rotulada no ADR 0003, que só a resposta dos contadores (P7) resolve. | [Mapa](docs/mapa-por-funcionalidade.md) |
| C3 | **Fase 3, refatoração e UX** (a checagem 4 do mapa), em um PR por categoria. | [Mapa](docs/mapa-por-funcionalidade.md) |
| C4 | **Tirar da tela a sessão do token da demonstração** (`frontend/src/sessao/token.ts`, `useTemToken`, o token nos pedidos do middleware e a liberação de gravar com ele em `useGravacao`). Desde 2026-11-30 o chat não pede o token, e era o único lugar da tela que o pedia: a sessão ficou sem entrada. São 18 arquivos, a maioria testes de gravar na demonstração, que passam a usar o espaço. | [ADR 0019](docs/adr/0019-contador-seletor-e-chat.md), revisão de 2026-11-30 |
| C5 | **O que sobrou do redesenho da interface** (as etapas 0 a 8 estão feitas, uma branch por etapa). (a) ~~Textos que a API manda prontos com termos internos~~ **feito no C7** (2026-11-30). (b) A pergunta "onde o dono se perde hoje" não foi respondida: as etapas 3 a 5 assumiram "o que fazer primeiro" e "entender o número". (c) Sem gráficos pequenos (sparklines): a API não tem histórico das margens, e nenhuma série foi inventada. | [Plano](docs/redesenho-da-interface.md), [ADR 0021](docs/adr/0021-redesenho-vidro-perolado.md) |

Os itens C6 a C8 e UX-P2 a UX-P10 vêm de uma revisão de usabilidade feita por outra IA na demonstração e conferida na tela e no código em 2026-11-30. Os já feitos ficaram como C6 (achado 4), C7 (achado 3) e C8 (achado 1). Os que faltam levam o número do achado na revisão, com o prefixo UX para não confundir com os P1 a P11 da seção 1, e estão na ordem em que serão feitos.

| # | O que | Onde |
|---|---|---|
| C6 | ~~**Botões de gravar desligados sem dizer o motivo**~~ **feito** (2026-11-30, achado 4). Os botões de gravar ficam ativos; o motivo continua numa linha discreta e, no clique, nada vai à API e aparece um aviso em destaque (`role="alert"`), com "Criar meu espaço" na demonstração compartilhada. O campo do arquivo da nota também ficou ativo, para chegar ao clique. Revisão no [ADR 0013](docs/adr/0013-telas-painel-e-catalogo.md). | `useGravacao` em `frontend/src/dados/empresa.ts`, `BotaoGravar` em `frontend/src/telas/comum.tsx` |
| C7 | ~~**Jargão e códigos internos na tela**~~ **feito** (2026-11-30, achado 3). A recusa da classificação diz "A calculadora oficial não aceita a classificação ... para este produto", com o código do erro em "Detalhes técnicos", recolhido (diálogo de corrigir e chat); "específica deste produto" virou "própria para este tipo de produto"; na explicação, a memória de cálculo da calculadora (com "Receita bruta - interna" e "pendente/suspenso") e os códigos de erro ficam recolhidos. No backend, as premissas, os avisos e os alertas saem sem P3, P6, P7, P8, P10, ADR, "motor RR/SN", "cClassTrib", "grupo IBSCBS" e "tpAmb 2"; os mocks foram gerados de novo. As fixtures dos testes do frontend continuam com as respostas gravadas antes. | `frontend/src/telas/comum.tsx` (`DetalhesTecnicos`), `backend/app/cenarios/premissas.py` |
| C8 | ~~**O arroz "paga mais" e a lei diz zero**~~ **feito** (2026-11-30, achado 1). No Simples tradicional, a linha do item contado sem a redução da classificação (CST diferente de 000, a mesma regra com que o backend imprime a premissa) leva o selo "Premissa a validar" e uma frase curta; o achado do topo diz "contado sem a redução da classificação (premissa a validar)" quando é esse o item que mais carrega; no Explicar, a premissa abre a lateral, antes de "Por que paga isso", e sai da lista do fim. A premissa em si continua aberta: é o D4 (C2), que só a resposta dos contadores (P7) resolve. | `semReducaoNoDas` em `frontend/src/dados/pedidos.ts`, `Catalogo.tsx`, `Explicacao.tsx` |
| UX-P2 | ~~**Trocar para o híbrido no Catálogo muda tudo sem comparação**~~ **feito** (2026-11-30). Os dois regimes são calculados juntos, e o bloco "Tradicional × híbrido", acima da tabela, diz em frase quanto o cliente paga a mais no híbrido e quanto de crédito leva se for empresa (o consumidor final não leva), com preço ao cliente, crédito e itens abaixo do alvo lado a lado. Só entram os itens calculados nos dois regimes; os de fora são nomeados. O crédito segue a regra do contrato da tela Regime (o imposto no DAS, no tradicional; o destacado, no híbrido). O preço ao cliente de cada linha diz se traz o CBS e o IBS da nota. Antes de 2027 o bloco não aparece, e a tabela continua escolhida pelo seletor. | `Catalogo.tsx` (`comparacaoDoCatalogo`, `fraseDaComparacao`) |
| UX-P5 | **Os exemplos do chat só preenchem a caixa**. O pedido de token já saiu (PR #48); falta o clique no exemplo enviar a pergunta. | `Chat.tsx` |
| UX-P6 | **Ações da linha ambíguas**. "Explicar", "Preço" e "Alterar" lado a lado; o formulário de Alterar diz "Muda pelo botão Preço"; o "Corrigir" é um botão secundário dentro da célula Situação. Renomear ("Por que esse valor?", "Mudar preço", "Editar cadastro") e fazer do Corrigir a ação principal da linha com erro. | `Catalogo.tsx`, `CadastroDoItem.tsx` |
| UX-P7 | **Cabeçalhos sem explicação**. CBS, IBS, Redução, Preço ao cliente e Margem sem dica; "4 de 5 itens" não diz qual ficou fora; o imposto só "a cada 100 unidades", enquanto o preço é por unidade. Dicas curtas nos cabeçalhos, link do total para o item fora das contas e o valor por unidade. | `Catalogo.tsx` |
| UX-P8 | **Premissas ocupando metade da tela**. 8 premissas abertas no Catálogo e no Painel e 9 no Regime (só a fonte de cada uma fica recolhida). Recolher em "Como calculamos", fechado, com um resumo de uma linha e destaque para as que mudam o resultado. | `ListaDePremissas` em `comum.tsx` |
| UX-P9 | **Orientação e entrada**. Sem checklist de primeiros passos no Painel; a faixa de demonstração não pode ser fechada (44 px no desktop; no celular não foi medida); "Criar meu espaço" (barra) e "Criar conta" (faixa) são dois chamados parecidos. | `Painel.tsx`, `shell/demonstracao.tsx`, `shell/StatusSessao.tsx` |
| UX-P10 | **Acessibilidade e carregamento**. O carregamento tem `aria-busy`, mas não é anunciado (`aria-live`); o contraste dos textos secundários e dos botões desligados **não foi medido**. | `Carregando` em `comum.tsx`, `frontend/src/estilo/` |

O resto está nas seções 1 e 2 (depende do time) e na seção 4 (fora da entrega).

## 4. Em aberto, fora da entrega (riscos aceitos e implementação futura)

Não bloqueiam a entrega. Cada um está registrado com o motivo.

| # | O que | Onde |
|---|---|---|
| F1 | ESLint 10, quando o `eslint-plugin-jsx-a11y` aceitar a versão (o ESLint 9 está em fim de vida e só roda no desenvolvimento e no CI). | [ADR 0012](docs/adr/0012-fundacao-do-frontend.md) |
| F2 | Esgotar os espaços de avaliação na demo pública: criar um espaço não pede token. | [ADR 0010](docs/adr/0010-espacos-de-avaliacao.md) |
| F3 | Uma opção de entrada resistente a phishing (passkey). | [ADR 0015](docs/adr/0015-contas.md) |
| F4 | Os termos do NCSC sobre a lista de senhas comuns (a licença MIT do SecLists foi lida). | [segurança](docs/seguranca.md) |
| F5 | O prazo de guarda da Anthropic e o erro exato do crédito pré-pago esgotado (a documentação não o cita; desde 2026-11-30, o 400 "credit balance is too low", relatado numa issue do SDK, também é tratado como sem crédito). | [ADR 0019](docs/adr/0019-contador-seletor-e-chat.md) |
| F6 | Telemetria do FastAPI: desligada; ligar pede filtro para não gravar dado pessoal. | [ADR 0017](docs/adr/0017-empresa-propria.md) |
| F7 | A troca do SQLite pelo PostgreSQL (decisão B da E6: fica para depois; o custo não foi verificado). | [plano v2.1](docs/plano-v2.1.md) |
| F8 | A nota pela foto do DANFE (estudo feito, sem código). | [plano v2.1](docs/plano-v2.1.md) |
| F9 | O MEI no cadastro (regras do SIMEI na reforma não lidas). | [plano v2.1](docs/plano-v2.1.md) |
| F10 | Fora do escopo por decisão: a linha do tempo 2026 × 2027 e a exportação (D3 da E5). | [plano v2.1](docs/plano-v2.1.md) |
| F11 | Trocar a chave que cifra o segredo do segundo fator (não há comando para decifrar e cifrar de novo). | [ADR 0020](docs/adr/0020-deploy.md) |
| F12 | Conferir a assinatura digital da NF-e importada (XMLDSig) e, se for o caso, a autorização na SEFAZ. Hoje o XML é lido como dado declarado por quem envia, e o efeito fica no estado de quem importa (risco aceito, S3). | [ADR 0008](docs/adr/0008-nfe-historico-e-alertas.md), [segurança](docs/seguranca.md) |
