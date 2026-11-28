# O que falta fazer no ContaAI

Esta é a **lista única e completa** do que falta. Quem clonar o repositório e perguntar "o que falta?", a uma pessoa ou a uma IA, deve receber exatamente esta lista. Ela é mantida em dia: **todo PR que resolve um item o tira daqui (ou o marca como feito) no mesmo PR**, e todo PR que deixa algo para depois o acrescenta aqui.

- Atualizado em: 2026-11-28
- Onde está o detalhe: [plano v2.1](docs/plano-v2.1.md) (a ordem e as decisões), [ADRs](docs/adr/) (o porquê), [segurança](docs/seguranca.md) (riscos aceitos), [deploy/LEIA-ME.md](deploy/LEIA-ME.md) (como subir).
- Etapas: E0 a E5 e as contas (C1 a C3) estão feitas. Falta a **E6 (entrega)**, em partes: E6-0 e E6a feitas; E6b a E6f abaixo.

## 1. Depende de uma pessoa do time

Nada aqui pode ser feito por uma IA: pede conta, cartão, decisão ou a voz de alguém.

| # | O que | Por que depende de uma pessoa | Onde está o detalhe |
|---|---|---|---|
| P1 | **Criar a conta na Oracle Cloud (Always Free) e a máquina** Ampere A1, dentro do grátis (no máximo 2 OCPU e 12 GB; sugestão: 1 OCPU e 6 GB), na região certa (não muda depois), e abrir as portas 80 e 443. Não fazer upgrade para conta paga. | O cadastro pede cartão de crédito (virtual, pré-pago e débito com senha são recusados, pela FAQ da Oracle, lida só pelo resumo da busca) e o CPF da pessoa dona da conta. | [deploy/LEIA-ME.md](deploy/LEIA-ME.md), [plano v2.1, E6-0](docs/plano-v2.1.md) |
| P2 | **Criar o subdomínio grátis no DuckDNS** (ex.: `contaai-demo.duckdns.org`) apontando para o IP da máquina. | Pede uma conta no DuckDNS (a forma de cadastro **não foi verificada**). | [deploy/LEIA-ME.md](deploy/LEIA-ME.md) |
| P3 | **Preencher os segredos em `deploy/.env` no servidor:** `CONTAAI_TOKEN_DEMO` e, se o chat for usar a IA real, `CONTAAI_LLM_PROVEDOR=claude` e `CONTAAI_LLM_CHAVE` (com crédito na conta da Anthropic). Guardar uma cópia fora do servidor. | Segredos nunca entram no git nem passam por uma IA. | [deploy/.env.example](deploy/.env.example) |
| P4 | **Subir no servidor** (`docker compose -f deploy/compose.yml --env-file deploy/.env up -d --build`) e agendar o backup diário no `crontab`. | Acesso à máquina. | [deploy/LEIA-ME.md](deploy/LEIA-ME.md) |
| P5 | **Decidir se a banca recebe o token da demonstração.** Sem conta, o chat na demonstração e nos espaços pede o token; com uma conta, não pede (a cota protege o crédito). | Decisão do usuário. | [ADR 0010](docs/adr/0010-espacos-de-avaliacao.md), [ADR 0019](docs/adr/0019-contador-seletor-e-chat.md) |
| P6 | **O contato do controlador e do encarregado na Privacidade.** A LGPD (art. 9º, III e IV, e art. 41, § 1º) pede esse contato; a página mostra só "Equipe ContaAI", por decisão do usuário. Nome e e-mail dos integrantes nunca entram no repositório: é preciso um contato que não seja pessoal. | Decisão do usuário. | [ADR 0016](docs/adr/0016-telas-de-entrada.md) |
| P7 | **Mandar a mensagem aos contadores** e registrar as respostas, literais, em `docs/validacao.md` (citação no pitch só com autorização). | Contato pessoal do time. | [docs/validacao.md](docs/validacao.md) |
| P8 | **Gravar o vídeo de 3 minutos,** com o aviso de simulação dito em voz, e ensaiar o pitch duas vezes. | A voz e a tela de uma pessoa. | Roteiro: a fazer na E6f (item C5) |
| P9 | **Aprovar e mergear os PRs abertos da E6** (#36 e os seguintes). A `main` exige o CI verde e a aprovação de outra pessoa do time. | Regra do repositório. | [CONTRIBUTING.md](CONTRIBUTING.md) |
| P10 | **Medir o custo por pergunta do chat com a IA real** (`cd backend && uv run pytest -m llm`, as 20 perguntas). | Gasta crédito da Anthropic e precisa da chave. | [ADR 0019](docs/adr/0019-contador-seletor-e-chat.md) |

## 2. Depois da URL pública (com acesso à máquina ou à URL)

| # | O que | Onde |
|---|---|---|
| U1 | Teste rápido na URL pública: a tela abre, `/api/saude` com os dois motores `ok`, `/api/docs` com 404, o certificado do Let's Encrypt válido. | [deploy/LEIA-ME.md](deploy/LEIA-ME.md) |
| U2 | Rodar os testes de ponta a ponta contra a URL pública. | A fazer na E6d (item C3) |
| U3 | Pôr a URL pública no README e marcar o item "URL pública" do checklist da seção 21. | [README.md](README.md) |
| U4 | Conferir se o IP público da máquina grátis muda ao reiniciar (se mudar, o DuckDNS precisa ser atualizado). | **Não verificado** |
| U5 | Dizer na Privacidade qual é o provedor de hospedagem (operador, LGPD art. 5º, VII), quando ele for escolhido de vez. | [ADR 0016](docs/adr/0016-telas-de-entrada.md) |

## 3. Código e documentação ainda por fazer (uma IA pode fazer)

| # | O que | Parte |
|---|---|---|
| C1 | Cifrar o segredo do TOTP no `contas.db` (chave em `CONTAAI_CHAVE_TOTP`), com a migração dos segredos que já existem. | E6b |
| C2 | O 503 do provedor de IA sem chave com frase fixa (hoje cita `CONTAAI_LLM_CHAVE` e o `backend/.env`); o OWASP ZAP e o `npm run seguranca` de novo. | E6b |
| C3 | Testes de ponta a ponta com o Playwright (Apache-2.0) sobre a pilha do deploy: a demonstração sem cadastro, o Painel, o Catálogo, o Regime, a NF-e e o alerta, o painel do contador e o chat. | E6d |
| C4 | O checklist da seção 21 do plano v2.0, o README em dia (a seção "Status" ainda diz que a próxima etapa é o 3c), a Privacidade com os backups e o prazo de guarda do log (ADR 0016), e a varredura final entre o plano, o código e a documentação. | E6e |
| C5 | O roteiro do vídeo (seção 19 do plano v2.0) e o roteiro do pitch. | E6f |

## 4. Em aberto, fora da entrega (riscos aceitos e implementação futura)

Não bloqueiam a entrega. Cada um está registrado com o motivo.

| # | O que | Onde |
|---|---|---|
| F1 | ESLint 10, quando o `eslint-plugin-jsx-a11y` aceitar a versão (o ESLint 9 está em fim de vida e só roda no desenvolvimento e no CI). | [ADR 0012](docs/adr/0012-fundacao-do-frontend.md) |
| F2 | Esgotar os espaços de avaliação na demo pública: criar um espaço não pede token. | [ADR 0010](docs/adr/0010-espacos-de-avaliacao.md) |
| F3 | Uma opção de entrada resistente a phishing (passkey). | [ADR 0015](docs/adr/0015-contas.md) |
| F4 | Os termos do NCSC sobre a lista de senhas comuns (a licença MIT do SecLists foi lida). | [segurança](docs/seguranca.md) |
| F5 | O prazo de guarda da Anthropic e o erro exato do crédito pré-pago esgotado. | [ADR 0019](docs/adr/0019-contador-seletor-e-chat.md) |
| F6 | Telemetria do FastAPI: desligada; ligar pede filtro para não gravar dado pessoal. | [ADR 0017](docs/adr/0017-empresa-propria.md) |
| F7 | A troca do SQLite pelo PostgreSQL (decisão B da E6: fica para depois; o custo não foi verificado). | [plano v2.1](docs/plano-v2.1.md) |
| F8 | A nota pela foto do DANFE (estudo feito, sem código). | [plano v2.1](docs/plano-v2.1.md) |
| F9 | O MEI no cadastro (regras do SIMEI na reforma não lidas). | [plano v2.1](docs/plano-v2.1.md) |
| F10 | Fora do escopo por decisão: a linha do tempo 2026 × 2027 e a exportação (D3 da E5). | [plano v2.1](docs/plano-v2.1.md) |
