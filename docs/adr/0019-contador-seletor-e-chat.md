# ADR 0019: o contador, o seletor de organização, as sugestões e o chat com a IA real (3c-B)

- Status: aceito (3c-B; as telas entram na 3c-a e na 3c-b)
- Data: 2026-11-28
- Etapa: 3c-B do [plano v2.1](../plano-v2.1.md), o backend antes das telas
- Código:
  - `backend/app/contas/migracoes/0003_convites.sql` e `0004_chat_com_ia.sql`; `backend/app/contas/servico.py` (convites,
    integrantes, posse, saída, seletor, termos novos e o aceite do chat com IA); `backend/app/contas/aviso_ia.py`;
  - `backend/app/api/rotas/organizacao.py`, `sugestoes.py`, `contas.py` (`/conta/termos`, `/conta/ia`,
    `/conta/ia/retirar`), `notas.py` (o painel da carteira) e `agente.py` (o consentimento, a cota e a troca para o
    roteiro);
  - `backend/app/persistencia/migracoes/0004_sugestoes.sql`, `backend/app/sugestoes.py` e `repositorio.py`;
  - `backend/app/agente/provedores/claude.py`, `cota.py`, `tipos.py` (`Mensagem.extras`) e `loop.py`;
  - `frontend/src/telas/Termos.tsx`, `Privacidade.tsx`, `legal.ts` e `Conta.tsx` (o nome do papel);
  - testes: `tests/test_organizacao.py`, `test_sugestoes.py` e `test_provedor_claude.py`.

## Contexto

O 3c pede um contador que convida empresas, troca entre elas e sugere um preço, e um chat com IA real dentro de uma
cota (plano v2.1). O mapa achou:

1. **O painel do contador lia um banco só**, o da organização da sessão. Os dados de cada empresa ficam no banco da
   organização dela, então o contador do escritório não via a empresa do cliente.
2. **A sessão guarda uma organização só** (`sessoes.organizacao_id`).
3. **O papel `contador` não existia:** o `CHECK` de `membros` só aceitava `dono` e `membro`.
4. **A tela não tem chat:** o `POST /chat` existia só com o provedor `roteiro`.

## Decisões (validadas pelo usuário em 2026-11-28)

| # | Decisão |
|---|---|
| D1 | O contador entra como integrante da organização do cliente, com o papel `contador`, por convite. |
| D2 | O convite é um link de uso único, que vale 7 dias e só para a conta com o e-mail convidado. O ContaAI não envia e-mail. |
| D3 | O contador só sugere: preço e classificação. Quem edita (dono ou membro) aceita ou recusa. |
| D4 | Convites de membro e transferência de posse entram na 3c-B (o mesmo mecanismo). |
| D5 | O seletor troca a organização da sessão, no servidor, com um token novo. |
| D6 | Cota de 10 perguntas por dia por conta; a demonstração com um teto diário somado (10, até medir o custo). |
| D7 | Termos novos (versão 2026-11-28), com novo aceite de quem tem conta. |
| 1 | O chat com IA real pede o consentimento específico (LGPD, art. 33, VIII). |
| 2 | O Gemini sai da reserva: a reserva é o roteiro. |
| 3 | O modelo padrão é o Claude Sonnet 5.5. |
| 4 | Os fallbacks do servidor ficam desligados por padrão; o cache do prompt fica ligado. |
| 6 | Com a conta, o chat não pede o token da demonstração (a sessão e a cota protegem). |

## Conferido antes do código (2026-11-28)

- **Anthropic, erros** (platform.claude.com/docs/en/api/errors e /api/handle-errors): 402 `billing_error`; 429
  `rate_limit_error` com `error.details.error_code = "enforced_spend_limit_reached"` no teto de gasto; 529
  `overloaded_error`. **Não verificado:** o erro exato do crédito pré-pago esgotado. O ContaAI trata o 402 e o 429 com
  esse código como "sem crédito".
- **Anthropic, preços** (about-claude/pricing), por milhão de tokens: Opus 5.5 US$ 4 e US$ 20; Sonnet 5.5 US$ 2 e
  US$ 10; Haiku 5.5 US$ 0,10 e US$ 0,50. Ler do cache custa 5% da entrada no Sonnet 5.5 e no Opus 5.5.
- **Anthropic, dados** (manage-claude/api-and-data-retention): "Retained data is never used for model training
  without your express permission". **Não verificado:** o prazo de guarda padrão da API de Mensagens.
- **Gemini** (ai.google.dev/gemini-api/terms): no nível gratuito, o conteúdo serve para "provide, improve, and
  develop Google products", com revisores humanos, e o texto pede "Do not submit sensitive, confidential, or personal
  information to the Unpaid Services".
- **LGPD** (Planalto): art. 33, VIII (consentimento específico e em destaque para a transferência internacional); art.
  8º, § 2º (o ônus da prova é do controlador), § 4º (finalidade determinada) e § 5º (revogação a qualquer momento).
- **Decreto 9.772/2019** (Planalto), art. 1º: a hora de verão foi encerrada; a página não tinha nota de revogação.
- **Raciocínio preservado** (skill claude-api, migração para os modelos 5.5): os blocos de raciocínio voltam como
  vieram, e `system`, `tools` e as mensagens anteriores não podem mudar dentro da conversa; mudar dá 400 nas contas
  novas.
- **Custo por pergunta: não medido.** Medição local, sem custo, pelo roteiro nas 20 perguntas: cerca de 18 mil
  caracteres enviados por pergunta. Estimativa (não medida) com US$ 2: Opus 5.5 de 20 a 65 perguntas, Sonnet 5.5 de 40
  a 130, Haiku 5.5 de 800 a 2.600. A medida real é a bateria `pytest -m llm` quando a chave chegar.

## Como ficou

**Organização (contas.db, migração 0003).** `membros` aceita o papel `contador`. `convites` guarda só o SHA-256 do
código, o e-mail, o papel e o vencimento; um convite novo para o mesmo e-mail substitui o anterior. Rotas:
`POST /conta/organizacao` (o seletor), `GET|POST /organizacao/convites`, `POST /organizacao/convites/{id}/cancelar`,
`POST /convites/abrir` e `POST /convites/aceitar` (o código vai no corpo, nunca no caminho),
`GET /organizacao/integrantes`, `POST /organizacao/integrantes/{id}/remover`, `POST /organizacao/posse` e
`POST /organizacao/sair`. O `GET /conta` ganhou `organizacoes`, `termosAtuais`, `aceiteIa` e `avisoIa`.

- Só o dono convida, vê os integrantes, tira alguém e passa a posse. O contador não recebe a posse.
- Tirar alguém apaga as sessões dela na organização na hora (antes, a sessão só caía com um 401 no pedido seguinte).
- Sair passa a sessão para a organização mais antiga que sobra. Não se sai da última organização da conta.
- A organização tem até 20 pessoas, contando os convites pendentes (número nosso).
- Link vazado, vencido, cancelado ou de outra conta: o mesmo 404, sem dizer a organização.

**A exclusão com o contador.** A organização sai junto com a pessoa quando ninguém mais a mantém (um dono ou um
membro): os contadores não seguram a empresa do cliente e perdem o acesso. A dona com só contador ao lado exclui a
conta sem passar a posse. Excluir a última empresa tira os contadores da organização.

**O painel do contador.** Com a conta, o `GET /contador/painel` junta as empresas de todas as organizações da pessoa,
cada uma lida no banco dela, com `organizacao` e `papel` em cada linha.

**Sugestões (banco da organização, migração 0004).** `POST /sugestoes` (só o contador), `GET /sugestoes` (todo
integrante), `POST /sugestoes/{id}/aceitar` e `/recusar` (quem edita, PAPEIS_QUE_EDITAM). A classificação sugerida é
conferida nos dados abertos do motor RR ao criar e de novo ao aceitar. Aceitar lança o preço ou a classificação (origem
`tela`) e marca a sugestão numa transação só: o 409 de um preço igual ao atual desfaz a marca. O autor fica pelo id; o
e-mail é lido do contas.db na hora ("Contador que saiu do ContaAI" se a conta não existe mais). Teto de 50 pendentes
por empresa (número nosso). O arquivo dos dados do cliente leva as sugestões sem o autor; o do contador não leva as
empresas do cliente.

**O chat com a IA real.**
- **Adaptador do Claude** (`provedores/claude.py`, httpx, sem SDK, ADR 0006): `anthropic-version: 2026-10-21`; sem
  `temperature`, `top_p`, `top_k` nem `thinking` desligado; `output_config.effort` = `CONTAAI_LLM_ESFORCO` (`medium`).
  A resposta inteira fica em `Mensagem.extras` e volta sem mudança; as ferramentas são as da primeira rodada, e a última
  rodada usa `tool_choice: none`. Um `tool_use` cortado pelo limite por mensagem recebe um resultado de erro (a API
  exige um para cada).
- **Cache do prompt** (`CONTAAI_LLM_CACHE`): um marcador no fim das ferramentas (iguais para todos) e o cache automático
  no topo. A economia não foi medida.
- **Fallbacks** (`CONTAAI_LLM_FALLBACKS`, desligado): só entram numa recusa do modelo e podem cobrar a tarifa de outro
  modelo.
- **Consentimento** (`/conta/ia`, `/conta/ia/retirar`; na demonstração, `aceiteIa` no pedido): sem ele, o roteiro
  responde e nada sai do ContaAI.
- **Cota** (`app/agente/cota.py`, contas.db): por conta e por dia de Brasília (UTC−3), e um teto somado para a
  demonstração e os espaços. A pergunta é reservada antes de chamar a IA e devolvida se a IA falhar.
- **Troca para o roteiro**, com `avisoIa` na resposta: sem cota, sem crédito (a IA sai do ar no processo por 1 h) ou
  com a IA fora do ar. O provedor mal configurado continua 503.
- **Token da demonstração:** só sem conta (demonstração e espaço).
- **`CONTAAI_LLM_MAX_TOKENS`** passou de 1024 para 4096: nos modelos 5.5 o raciocínio conta nesse teto.

**Termos e privacidade.** Termos na versão 2026-11-28: cadastrar só a empresa que se representa, membros, contador e
convites, o chat (a IA não decide; até 10 perguntas por dia; só com o aceite do aviso). `POST /conta/termos` grava o
novo aceite. A Privacidade cita o que se guarda dos convites, da cota, do aceite e das sugestões; quem mais vê os dados
da empresa; o envio à Anthropic com o consentimento; e como retirar o aceite.

## Consequências

- O contador vê os dados da empresa do cliente: os termos e a Privacidade dizem isso.
- Sem a chave, nada muda para quem usa: o provedor padrão continua `roteiro`.
- **A tela ainda não tem** o aviso do chat nem o chat (3c-b). O seletor, os convites, o painel do contador e as
  sugestões entraram na 3c-a (revisão abaixo); o novo aceite dos termos, antes dela. A Privacidade cita "Sua conta"
  para retirar o aceite, que a 3c-b liga.

## Pendências

- **Medir o custo por pergunta** com a chave: as 20 perguntas no Sonnet 5.5 e no Haiku 5.5.
- **O erro do crédito pré-pago esgotado** e o prazo de guarda da Anthropic: conferir quando houver a chave.
- **O roteiro "à beira da perfeição"** (pedido do usuário, 2026-11-28): mapear o que ele não entende, numa etapa
  própria depois da 3c-b (decisão E da 3c-a).
- **O texto do aviso do chat na demonstração:** a tela sem conta precisa ler o texto (hoje só o `GET /conta` o traz).
  Resolver na 3c-b.

## Revisão de 2026-11-28 (os achados do mapa da 3c-a, consertados antes dela)

O mapa da 3c-a achou três defeitos que já valiam na `main`, sem esperar as telas novas. Foram consertados num PR
próprio, antes da 3c-a:

1. **O contador via os botões de gravar ligados.** `useGravacao` liberava a gravação a todo papel na conta, e o
   backend recusava com 403. Agora a tela usa `PAPEIS_QUE_EDITAM` (`frontend/src/dados/empresa.ts`), a mesma lista
   do backend (`app/api/dependencias.py`), conferida no teste (`dados/papeis.test.ts`). O motivo do botão desligado
   diz que o contador só sugere (D3). Os botões que só abrem um diálogo (o preço, o item) continuam ligados, como na
   demonstração sem espaço: o envio dentro dele é que fica desligado.
2. **Os termos novos não eram cobrados.** A tela não lia o `termosAtuais`, e os termos (seção "Mudanças nestes
   termos") já diziam que o ContaAI pede o aceite de novo. Agora, com `termosAtuais: false`, as páginas com os dados
   da conta dão lugar ao novo aceite (`frontend/src/telas/NovosTermos.tsx`, `POST /conta/termos`), sem pedir nenhum
   dado antes dele. Ficam livres: Sua conta (baixar os dados e excluir a conta, LGPD, art. 18 II, V e VI), as
   páginas públicas e a demonstração. O backend continua sem recusar as rotas pela versão (decisão C da 3c-a).
3. **A conta não acompanhava as outras abas.** O cookie é um só no navegador, mas só o espaço era acompanhado entre
   abas. Uma aba aberta continuava com a conta de antes de outra aba sair, entrar com outra conta, cadastrar ou
   excluir a empresa. Agora as ações que mudam a conta avisam as outras abas por um `BroadcastChannel`
   (`frontend/src/sessao/abas.ts`; MDN: Baseline desde março de 2022, só a mesma origem, sem voltar a quem mandou).
   A mensagem é um sinal fixo, sem dado: quem recebe lê o `GET /conta` de novo. O seletor da 3c-a vai usar o mesmo
   aviso.

Os outros achados do mapa (o `/contador` vazio, o link do convite, as rotas de organização e de sugestões em
`rotas.ts` e uma empresa por organização) são o escopo da própria 3c-a.

## Revisão de 2026-11-28 (a 3c-a: as telas do contador, do seletor, dos convites e das sugestões)

Decisões A a F do mapa, validadas pelo usuário. O backend não mudou.

- **Rotas:** `ROTAS_DA_ORGANIZACAO` e `ROTAS_DAS_SUGESTOES` em `frontend/src/api/rotas.ts`, conferidas com as tags do
  contrato. Elas sempre levam o cookie (`sempreComCookie`), também com a pessoa vendo a demonstração, e nunca o espaço
  nem o token. O 401 delas é a sessão que acabou.
- **A sessão:** `SessaoConta` ganhou `trocarOrganizacao`, `aceitarConvite`, `sairDaOrganizacao` e `transferirPosse`.
  As três primeiras mostram a conta da resposta (token novo no cookie); a posse lê o `GET /conta` de novo. Todas avisam
  as outras abas (o aviso da revisão anterior). O 404 da troca lê a conta de novo (a pessoa foi tirada).
- **O seletor (decisão B):** no menu da conta, as outras organizações com o papel e quantas empresas têm. A tela
  continua com uma empresa por organização, a primeira em ordem de CNPJ. A chave do conteúdo da página leva a última
  organização da conta vista na aba: trocar monta a página de novo; sair não conta como troca (senão "A conta foi
  excluída" sumiria, achado pelo teste de Sua conta). O padrão é o de react.dev, "Storing information from previous
  renders".
- **As pessoas da organização (decisão D):** `/organizacao`, pelo menu. O dono vê os integrantes e os convites,
  convida (e-mail e papel), copia o link mostrado uma vez, cancela, tira alguém e passa a posse a um membro, com a
  confirmação na linha. Os outros veem o papel e só podem sair. Com uma organização só, a página diz para excluir a
  conta em vez de sair (a API responde 409).
- **O convite (decisão A):** `/convite#código` (`frontend/src/sessao/convite.ts`). Sem sessão, a página pede para
  entrar ou criar a conta com o e-mail convidado; Entrar, Criar conta e a porta das páginas voltam ao convite
  (`destinoDepoisDeEntrar`). Com termos antigos, o novo aceite vem antes, e o código continua na aba. Aceito, a tela vai
  ao Contador (papel contador) ou ao Painel; o 404 diz a frase da API e esquece o código.
- **O painel do contador:** `/contador` com `GET /contador/painel`. Na conta, as empresas de todas as organizações;
  "Abrir o Painel" troca a organização se for outra. Não dá lugar à primeira vez: o contador na própria organização,
  sem empresa, vê as dos clientes. Na demonstração, a carteira de exemplo, e só a Distribuidora Serra Azul abre o
  Painel.
- **As sugestões (decisão F):** o contador sugere no Catálogo ("Sugerir preço", "Sugerir classificação" e "Sugerir a
  correção" no lugar de "Preço" e de "Corrigir"), com o motivo; a classificação é uma das candidatas da NCM (as mesmas
  da correção). As pendentes aparecem abaixo da linha do item; o dono e o membro aceitam ou recusam ali. O Painel conta
  as pendentes. Fora da conta, nenhuma sugestão é pedida.
- **Privacidade:** diz onde o código do convite fica na tela (o fragmento, a memória da aba). Os termos não mudaram.

**Verificação:** a tela com 687 testes (62 novos: a sessão, o convite, as rotas, os papéis e a tela da 3c-a, com
respostas gravadas da API real, modo real, motores RR 1.7.2 e SN 1.0.2, contas fictícias `.test`). Cada peça foi
desfeita de propósito, e os testes falharam (14 de 14). Lint, `tsc -b`, build, `npm run seguranca`, `contrato:checar`,
`npm audit` e `npm audit signatures` ok.

**Fica para depois:** mais de uma empresa por organização na tela (o backend aceita 10); o aviso e o chat (3c-b).
