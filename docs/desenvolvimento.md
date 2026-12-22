# Desenvolvimento

O guia para rodar o ContaAI peça por peça: os motores, a API, a tela, os testes e o deploy. Para só experimentar, use o comando único do [README](../README.md#como-testar).

## Para desenvolver: requisitos

- Docker com Compose (Docker Desktop no Windows e no macOS, Docker Engine no Linux). Não é preciso instalar Java nem Maven: os motores são compilados dentro dos containers.
- [uv](https://docs.astral.sh/uv/) para o backend; ele baixa o Python 3.12 se faltar. Também funciona com `pip`.
- [Node.js](https://nodejs.org/) 24 (a partir da 24.15) para a tela.

## Motores oficiais

```bash
docker compose up -d --build   # primeira vez: alguns minutos (dependências Maven e banco do Flyway)
docker compose ps              # esperar motor-rr e motor-sn com status "healthy"
```

| Motor | Versão fixada | API | Swagger |
|---|---|---|---|
| Regime Regular | 1.7.2 | `http://127.0.0.1:8080/api/calculadora` | `http://127.0.0.1:8080/api/swagger-ui.html` |
| Simples Nacional | 1.0.2 | `http://127.0.0.1:8082/api/calculadora` | `http://127.0.0.1:8082/api/swagger-ui.html` |

As portas só abrem em `127.0.0.1`, porque os motores não têm autenticação ([ADR 0002](adr/0002-motores-em-containers.md)). Para parar: `docker compose down`.

## API

```bash
cd backend
uv sync --extra dev
uv run uvicorn app.main:app --reload   # documentação interativa em http://127.0.0.1:8000/docs
```

As rotas seguem o contrato ([docs/contrato/openapi.json](contrato/openapi.json), [ADR 0003](adr/0003-contrato-da-api.md)). Há dois modos:

- **mock** (padrão): as rotas de cálculo e de leitura da demonstração respondem com mocks gerados a partir dos motores oficiais, com o header `X-ContaAI-Mock: 1`. As que gravam, as das contas, as da empresa própria e as que dependem dos motores sem mock respondem 501, e o mock nunca cria banco. `tests/test_modo_mock.py` classifica cada rota do contrato.
- **real** (`CONTAAI_MODO=real`, motores de pé): `POST /carrinho/calcular` e `POST /item/preco-alvo` calculam pelos motores ([ADR 0004](adr/0004-nucleo-de-calculo.md), [ADR 0005](adr/0005-preco-alvo-e-premissas.md)); `GET /busca/ncm`, `GET`/`POST /explicar`, `GET /erros/{codigo}` e `POST /chat` também ([ADR 0006](adr/0006-agente.md)), `POST /regime/comparar` ([ADR 0007](adr/0007-comparacao-de-regimes.md)), e NF-e, alertas, catálogo e painel do contador ([ADR 0008](adr/0008-nfe-historico-e-alertas.md)). Para a tela, o catálogo traz o cenário da empresa, os clientes B2B e o lote de referência, e a tela grava preço e classificação (`POST /catalogo/{itemId}/preco` e `/classificacao`, [ADR 0011](adr/0011-contrato-da-tela-e-seguranca.md)). Todo erro sai no formato Problem Details da RFC 9457 (`application/problem+json`, com `type`, `title`, `status` e `detail`); `GET /problemas/{nome}` descreve cada tipo próprio ([ADR 0009](adr/0009-camada-http-e-erros.md)). Falhas dos motores voltam como 422 (operação recusada, com os erros do motor), 502 ou 503, sem expor endereço interno.

## Testar a recorrência (NF-e → alerta)

No modo real o estado fica num SQLite local (`backend/.dados/contaai.db`, fora do git). Na primeira subida, com o banco vazio, o backend carrega as sementes de `data/demo/` sozinho: três empresas fictícias e as notas iniciais.

```bash
cd backend
CONTAAI_MODO=real uv run uvicorn app.main:app          # motores de pé (docker compose up -d)
curl -F "arquivo=@../data/demo/notas/nfe-compra-2.xml;type=text/xml" http://127.0.0.1:8000/nfe/importar
```

A nota 2 gera o alerta da cerveja: margem de 24,12% para 11,19%, alvo de 15%, preço sugerido R$ 3,97 (simulação de 2027 com premissas impressas). Também dá para testar:

- `data/demo/notas/nfe-item-sem-par.xml`: um código sem cadastro e um com NCM diferente da do cadastro;
- a mesma nota de novo: volta o recibo da primeira importação (`jaImportada`), sem gravar nada;
- `GET /catalogo?cnpj=36817420000113`, `GET /notas?cnpj=36817420000113`, o recibo de uma nota já importada (`GET /notas/71604258000156/1/1001?cnpj=36817420000113`), `GET /alertas`, `POST /alertas/{id}/aplicar` e `GET /contador/painel`;
- `POST /demo/restaurar`: volta tudo às sementes (pela documentação em `/docs` também).

**Espaço de avaliação (para a banca testar tudo sem afetar ninguém).** `POST /espacos` cria uma cópia própria dos dados fictícios e devolve um `id`. Enviado no header `X-ContaAI-Espaco`, ele faz as rotas de notas, alertas, catálogo, painel, restauração e chat usarem só aquele espaço. Dentro do espaço, importar, aplicar e restaurar não pedem o token da demo. O espaço vale 2 horas desde a criação (`CONTAAI_ESPACO_VALIDADE_MIN`), e o servidor guarda no máximo 50 ao mesmo tempo (`CONTAAI_ESPACOS_MAX`) ([ADR 0010](adr/0010-espacos-de-avaliacao.md)).

```bash
ID=$(curl -s -X POST http://127.0.0.1:8000/espacos | python -c "import json,sys; print(json.load(sys.stdin)['id'])")
curl -H "X-ContaAI-Espaco: $ID" -F "arquivo=@../data/demo/notas/nfe-compra-2.xml;type=text/xml" http://127.0.0.1:8000/nfe/importar
```

Com `CONTAAI_TOKEN_DEMO` definido, as rotas que mudam a demonstração compartilhada (importar, aplicar e restaurar sem o header do espaço) pedem o header `X-ContaAI-Token`. O `/chat` não o pede (desde 2026-11-30): as cotas do dia protegem o crédito da IA. Uma nota cujo destinatário não é uma das empresas fictícias é recusada antes de gravar qualquer coisa: dado real não entra no banco.

**Contas (C1, [ADR 0015](adr/0015-contas.md)), só no modo real.** `POST /contas` cria a conta, com o aceite da versão atual dos termos de uso (`termosAceitos`), e devolve o segredo do segundo fator (TOTP, para qualquer aplicativo autenticador). `POST /contas/ativar` confirma o primeiro código e devolve 10 códigos de recuperação. Para entrar, use `POST /sessoes` (e-mail e senha) e depois `POST /sessoes/codigo`. A sessão anda num cookie `HttpOnly` de mesma origem, por isso a tela fala com a API em `/api`, pelo proxy do Vite. Com a sessão, as rotas de estado leem o banco da organização da pessoa, e a demonstração segue aberta para quem não entrou. Uma conta bloqueada depois de 100 tentativas erradas só volta pelo servidor: `uv run python -m app.contas desbloquear <e-mail>`.

**Empresa própria (C3-B, [ADR 0017](adr/0017-empresa-propria.md)), só no modo real.** Com a sessão, `POST /empresas` cadastra a empresa da conta. O CNPJ pode ser numérico ou alfanumérico, sempre com o dígito verificador certo. A UF, o município e a atividade do Simples vêm de `GET /referencias/ufs`, `/municipios?uf=` e `/atividades`, que leem os motores. `PATCH /empresas/{cnpj}` muda as configurações, inclusive as alíquotas efetivas do Simples da empresa. O catálogo ganhou `POST /catalogo/itens`, `PATCH /catalogo/{item_id}` e `POST /catalogo/{item_id}/arquivar`. Os clientes B2B (a venda que a comparação de regimes usa) ganharam `POST /clientes`, `PATCH /clientes/{cnpj_cliente}` e `POST /clientes/{cnpj_cliente}/excluir`; um item na compra de um cliente não é arquivado (409). Com `daNota` (série, número e nItem), o item nasce de uma linha sem par de uma nota já importada, com o custo dessa nota (C3b). Só o dono cadastra, configura e exclui a empresa; o dono e o membro editam o catálogo e os clientes. Com a senha de novo, `POST /conta/dados` devolve o arquivo JSON com os dados da conta e das empresas (LGPD, art. 18 V), e `POST /empresas/{cnpj}/excluir` (também com o CNPJ digitado) exclui a empresa sem excluir a conta. Ao subir, a API apaga os bancos de organizações que não existem mais, e o log de acesso grava a rota-modelo, sem o IP nem o CNPJ. Na demonstração e nos espaços, os CNPJs fictícios continuam valendo.

**Contador, seletor e sugestões (3c-B, [ADR 0019](adr/0019-contador-seletor-e-chat.md)), só no modo real.** O dono convida pessoas para a organização como membro ou contador (`POST /organizacao/convites`): o link vale uma vez, por 7 dias, e só para a conta com o e-mail convidado, e quem convida o manda por conta própria. A pessoa aceita com `POST /convites/aceitar`. `POST /conta/organizacao` troca a organização da sessão (o seletor), e o `GET /contador/painel` junta as empresas de todas as organizações da pessoa. O contador só sugere preço ou classificação (`POST /sugestoes`); o dono ou o membro aceita ou recusa (`POST /sugestoes/{id}/aceitar` e `/recusar`). Os termos de uso estão na versão 2026-11-28: quem aceitou a anterior aceita a nova com `POST /conta/termos`.

`GET /cenarios/presets` (valores de 2027 com fonte) e `GET /saude` (estado e versões dos motores) são reais nos dois modos. O CORS libera só `http://localhost:3000` e `http://127.0.0.1:3000`; para outra origem, use `CONTAAI_CORS_ORIGENS='["http://..."]'`.

## Tela

```bash
cd frontend
npm ci        # dependências travadas no package-lock.json, sem scripts de instalação
npm run dev   # http://127.0.0.1:3000; a tela chama /api, e o Vite repassa para http://127.0.0.1:8000
```

Com a API em outro endereço: `CONTAAI_API_ALVO=http://127.0.0.1:8010 npm run dev` (vale também para o `vite preview`). Essa variável fica no servidor do Vite. Toda variável `VITE_*` vai para o navegador; nunca ponha segredo nela. `VITE_CONTAAI_API` aponta a tela direto para outra origem, mas aí a conta não funciona, porque o cookie da sessão só anda na mesma origem.

A barra mostra o modo da API. No modo real, "Criar meu espaço de teste" cria um espaço de avaliação, e o id fica só no navegador. O rodapé traz o aviso legal e as versões dos motores.

A fundação está pronta: cliente tipado do contrato, sessão, tokens do estilo, shell e segurança ([ADR 0012](adr/0012-fundacao-do-frontend.md)). Painel, Catálogo e a explicação lateral estão prontos ([ADR 0013](adr/0013-telas-painel-e-catalogo.md)), e Notas e Regime também ([ADR 0014](adr/0014-telas-notas-e-regime.md)). Desde a C2a ([ADR 0016](adr/0016-telas-de-entrada.md)), `/` é a página inicial, com "Explorar a demonstração" sem cadastro; o Painel fica em `/painel`, e os termos de uso e a privacidade (rascunhos sem revisão jurídica) em `/termos` e `/privacidade`. Desde a C2b, no modo real, `/criar-conta` cria a conta em três passos (dados, aplicativo autenticador pelo QR code e os 10 códigos de recuperação), `/entrar` pede e-mail, senha e o código, e o menu com o e-mail, na barra, leva a `/conta` (dados, sessão, baixar os dados e excluir a conta). Quem entrou com uma conta vê a própria organização e pode ver a demonstração como todo mundo. Desde a C3a ([ADR 0018](adr/0018-telas-da-empresa-propria.md)), a conta sem empresa é levada a `/empresa/nova`, que cadastra a empresa com o CNPJ (numérico ou alfanumérico), o regime no Simples, a UF, o município e a atividade, nas listas dos motores; depois, o Painel, o Catálogo, o Regime e as Notas mostram a empresa da conta. Desde a C3b (etapas 1 a 5), `/empresa` muda os dados e as alíquotas do DAS da empresa e a exclui (pelo menu da conta ou pelo Painel), e Sua conta baixa o arquivo com os seus dados. Desde a C3b2, o Catálogo cadastra, altera e arquiva itens (a NCM pela busca nos dados abertos e a classificação escolhida entre as válidas), a tela de Notas cadastra um item sem par a partir da nota, com o custo dela, e reabre o recibo de uma nota já importada, e `/clientes` cadastra, altera e exclui os clientes empresa que o Regime compara. Para importar uma nota pela tela, crie seu espaço e use um XML fictício de [data/demo/notas](../data/demo/notas). Desde a C2c, a tela de Notas oferece esses arquivos para baixar. Antes da 3c-a ([revisão no ADR 0019](adr/0019-contador-seletor-e-chat.md)), o contador passou a ver os botões de gravar desligados (ele só sugere), quem aceitou uma versão antiga dos termos aceita a nova antes de ver os dados da empresa (Sua conta e a demonstração ficam livres), e as outras abas do navegador acompanham a conta quando uma delas entra, sai, cadastra ou exclui a empresa. Desde a 3c-a (mesma revisão), o menu da conta troca de organização e leva a `/organizacao`, onde o dono convida um membro ou um contador (o ContaAI não envia e-mail: o link `/convite#código` aparece uma vez para copiar), cancela convites, tira pessoas e passa a posse, e cada um sai da organização; `/convite` abre e aceita o convite (sem sessão, entrar ou criar a conta volta a ele); `/contador` mostra a carteira de todas as organizações da pessoa (na demonstração, a de exemplo); e, no Catálogo, o contador sugere um preço ou uma classificação, que o dono ou um membro aceita ou recusa na linha do item, com a contagem das pendentes no Painel. Desde a 3c-b (mesmo ADR), o botão "Chat" da barra abre o painel lateral nas páginas com os dados da empresa: a pergunta vai com o catálogo como contexto, a resposta diz quem respondeu (a IA ou o roteiro), e os cartões aplicam o preço, gravam a classificação ou abrem o cadastro do item, só com o clique (o contador sugere ao dono). Com a IA ligada (`chatComIa` no `/saude`), o aviso do envio à Anthropic aparece antes; na conta, o aceite fica gravado e se retira em Sua conta. A conversa fica só na aba. O catálogo aceita até 200 itens, o mesmo teto do cálculo. Desde o redesenho da interface ([ADR 0021](adr/0021-redesenho-vidro-perolado.md)), a tela usa o estilo vidro perolado: a barra lateral com os destinos em blocos, a faixa de números no topo do Painel e do Contador, as listas em linhas separadas por um fio (ADR 0022, decisão 11), o impacto de cada item em palavras antes dos números e a cópia sem termos internos (a "calculadora oficial" no lugar do "motor"). Desde a L1 ([ADR 0022](adr/0022-apple-design-l1.md)), o vidro fica só no que flutua (a lateral, o cabeçalho, os diálogos e os menus), o conteúdo vai em cartões sólidos, e os diálogos nascem do botão que os abriu. Para ver o build com a CSP e os cabeçalhos de segurança: `npx vite build && npx vite preview`.

**Agente.** O padrão é o provedor `roteiro`: responde às frases do roteiro da demo sem IA, sem chave e sem custo. O Claude está pronto ([ADR 0019](adr/0019-contador-seletor-e-chat.md)): no `backend/.env` (fora do git), `CONTAAI_LLM_PROVEDOR=claude` e `CONTAAI_LLM_CHAVE` (o modelo padrão é o Claude Sonnet 5.5; gasta crédito). A IA só é chamada com o aceite do aviso do envio dos dados à Anthropic (LGPD, art. 33, VIII) e dentro da cota do dia (`CONTAAI_COTA_CHAT_POR_DIA`, 10 por conta; sem conta, `CONTAAI_COTA_CHAT_POR_PESSOA_POR_DIA`, 3 por pessoa, pelo IP, dentro de `CONTAAI_COTA_CHAT_DEMO_POR_DIA`, somada na demonstração; `CONTAAI_COTA_CHAT_TOTAL_POR_DIA`, 50 perguntas, e `CONTAAI_COTA_CHAT_ORCAMENTO_DIA_USD`, US$ 0,40, de todos juntos, com o custo medido pelos tokens de cada resposta); sem aceite, sem cota ou sem crédito, o roteiro responde. No servidor do time, a chave do time é o padrão: todo visitante usa a IA com ela, sem token ([deploy/LEIA-ME.md](../deploy/LEIA-ME.md)). Para outro provedor, escreva o adaptador em `backend/app/agente/provedores/` ([ADR 0006](adr/0006-agente.md)). Na demo pública, defina `CONTAAI_TOKEN_DEMO` (o `deploy/compose.yml` não sobe sem ele): as rotas que mudam o estado da demonstração passam a exigir o header `X-ContaAI-Token`. Há limite de requisições por IP (`CONTAAI_LIMITE_CHAT_POR_MINUTO`, `CONTAAI_LIMITE_GERAL_POR_MINUTO`, `CONTAAI_LIMITE_BUSCA_POR_MINUTO`).

## Testes

```bash
cd backend
uv sync --locked --extra dev   # dependências travadas no uv.lock (as mesmas do CI)
uv run pytest              # testes que não precisam dos motores (os mesmos do CI)
uv run mypy                # tipos
uv run coverage run -m pytest && uv run coverage report   # cobertura (o CI exige 90% no app/)
uv run pytest -m golden    # testes de referência contra os motores em execução
uv run pytest -m llm       # as 20 perguntas com o provedor de IA do .env (GASTA crédito)

cd frontend
npm run lint && npm run typecheck && npm test   # lint, tipos e testes da tela
npm run cobertura                               # os mesmos testes, com a cobertura de src/ (como no CI)
npx vite build && npm run seguranca             # build e checagem de segurança (CSP, script embutido, terceiros)
npx playwright install chromium && npm run e2e  # ponta a ponta, com a pilha do deploy de pé (deploy/LEIA-ME.md)
(cd lighthouse && npm ci && npm run medir)       # Lighthouse das páginas públicas do dist/ (precisa do Chrome)
node scripts/resumo-lighthouse.mjs              # as notas da última medição numa tabela
```

No GitHub, o workflow **Golden** sobe os motores e roda os testes de referência: à mão (Actions → Golden → Run workflow) e sozinho nos PRs que mexem nos motores, no cliente, nos geradores ou nos dados de demonstração.

No Linux e no macOS, o [Makefile](../Makefile) tem atalhos para os mesmos comandos: `make motores`, `make parar`, `make api`, `make real`, `make sementes`, `make test`, `make lint`, `make tipos`, `make cobertura`, `make auditoria`, `make golden`, `make llm`, `make gravar-golden`, `make notas`, `make mocks`, `make indice`, `make openapi`, `make tela-instalar`, `make tela`, `make tela-checar` e `make tela-contrato`. `make help` (ou só `make`) lista todos, com uma linha de descrição cada.

## Deploy

Os motores, a API e o proxy (Caddy, com HTTPS e a tela) numa máquina só, com Docker Compose: [deploy/LEIA-ME.md](../deploy/LEIA-ME.md). Para testar na sua máquina, o mais simples é o script do começo ([iniciar.ps1](../iniciar.ps1) ou [iniciar.sh](../iniciar.sh)). À mão:

```bash
cp deploy/.env.example deploy/.env     # e preencher CONTAAI_CHAVE_TOTP e CONTAAI_TOKEN_DEMO (os comandos estão no arquivo)
docker compose -f deploy/compose.yml --env-file deploy/.env up -d --build   # a tela em https://localhost:8443
```
