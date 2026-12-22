# ADR 0019: o contador, o seletor de organização, as sugestões e o chat com a IA real (3c-B)

- Status: aceito (3c-B; as telas entram na 3c-a e na 3c-b)
- Data: 2026-11-28
- Etapa: 3c-B do [plano v2.1](../plano-v2.1.md), o backend antes das telas
- Código:
  - `backend/app/contas/migracoes/0003_convites.sql` e `0004_chat_com_ia.sql`; `backend/app/contas/organizacao.py` (convites,
    integrantes, posse, saída e seletor) e `conta.py` (termos novos e o aceite do chat com IA); `backend/app/contas/aviso_ia.py`;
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
| D2 | O convite é um link de uso único, que vale 7 dias e só para a conta com o e-mail convidado. O ContaAI não envia e-mail (o do alerta de margem, da L6, é outro: [ADR 0023](0023-alerta-por-email.md)). |
| D3 | O contador só sugere: preço e classificação. Quem edita (dono ou membro) aceita ou recusa. |
| D4 | Convites de membro e transferência de posse entram na 3c-B (o mesmo mecanismo). |
| D5 | O seletor troca a organização da sessão, no servidor, com um token novo. |
| D6 | Cota de 10 perguntas por dia por conta; a demonstração com um teto diário somado (10, até medir o custo). |
| D7 | Termos novos (versão 2026-11-28), com novo aceite de quem tem conta. |
| 1 | O chat com IA real pede o consentimento específico (LGPD, art. 33, VIII). |
| 2 | O Gemini sai da reserva: a reserva é o roteiro. |
| 3 | O modelo padrão é o Claude Sonnet 5.5. |
| 4 | Os fallbacks do servidor ficam desligados por padrão; o cache do prompt fica ligado. |
| 6 | Com a conta, o chat não pede o token da demonstração (a sessão e a cota protegem). Desde 2026-11-30, nem sem conta (revisão no fim). |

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
- **Arquivar o item fecha as sugestões pendentes dele** como recusadas, na mesma transação (revisão por funcionalidade,
  E1; migração 0005 do banco da organização, que fecha as que já estavam assim, com a data do arquivamento). Antes,
  sem o item no catálogo, ninguém tinha como decidi-las na tela, e elas seguiam contando no Painel e no teto de 50. A
  confirmação de arquivar diz isso.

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
  - **O teto de todos juntos** (revisão por funcionalidade, S2; migração 0005 do contas.db): criar conta é grátis, e
    cada conta nova ganhava a cota inteira, então a cota por conta sozinha não tinha teto. Agora toda pergunta à IA
    real conta também em `CONTAAI_COTA_CHAT_TOTAL_POR_DIA` (50, número nosso até medir o custo, P10). A recusa de um
    grupo sem cota não gasta o teto de todos.
  - **A conversa recortada:** só as mensagens mais recentes que cabem em `CONTAAI_LLM_MAX_CARACTERES_CONVERSA` (16 mil
    caracteres) vão à IA, começando numa do usuário; antes, até 50 mensagens de 4.000 iam inteiras a cada rodada.
- **Troca para o roteiro**, com `avisoIa` na resposta: sem cota, sem crédito (a IA sai do ar no processo por 1 h) ou
  com a IA fora do ar. O provedor mal configurado continua 503.
- **Token da demonstração:** só sem conta (demonstração e espaço). No deploy é obrigatório (S1). **Revisto em
  2026-11-30:** o chat não pede mais o token (revisão no fim deste ADR).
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

## Revisão de 2026-11-28 (a 3c-b: o chat na tela)

Decisões do mapa (A a E, validadas pelo usuário) e as duas das etapas (F e G):

- **A. O aviso na demonstração:** a tela guarda uma cópia do texto (`TEXTO_AVISO_IA`, `telas/legal.ts`), e o
  `legal.test.ts` a compara com `app/contas/aviso_ia.py`.
- **B. Onde fica o chat:** o botão "Chat" na barra, nas páginas com os dados da empresa (Painel, Catálogo, Regime,
  Notas e Clientes empresa; `temChat`, `shell/rotas.ts`), abre o painel lateral (`telas/Chat.tsx`), um `<dialog>`
  sobre a página. No celular ele ocupa a tela, e fechar volta à página no mesmo lugar (o endereço não muda). O painel
  fica fora da chave do conteúdo: navegar não apaga o rascunho.
- **C. O contador nas ações:** "Aplicar" e "Gravar a classificação" viram "Sugerir ao dono" (`POST /sugestoes`), com o
  valor da proposta e um motivo escrito só com os números dela (`motivoDoPreco`, `motivoDaClassificacao`), que ele
  confere antes de enviar. Num produto novo, o contador vê as opções e não cadastra.
- **D. O item confirmado pelo chat:** "Cadastrar no catálogo" abre o formulário do item (C3b) com a descrição, a NCM e
  a classificação. Revisão no [ADR 0011](0011-contrato-da-tela-e-seguranca.md). A NCM com Imposto Seletivo fica fora
  da escolha, como no formulário.
- **E. A base:** a main depois do #34.
- **F. Como a tela sabe se a IA existe:** o `GET /saude` ganhou `chatComIa` (modo real e um provedor no lugar do
  roteiro). A caixa do aviso só aparece com ele: com o roteiro ou no mock, a tela não fala de um envio que não acontece.
  Não revela nada novo (a resposta do chat já diz o provedor).
- **G. O catálogo até 200 itens:** revisão no [ADR 0017](0017-empresa-propria.md).

**Como ficou na tela:**
- **A conversa** (`sessao/conversa.ts`, `dados/chat.ts`): só na memória da aba, presa à origem dos dados e ao CNPJ;
  trocar de empresa, entrar, sair ou o aviso de outra aba apagam a conversa e o rascunho, cancelam a pergunta no ar e
  descartam a resposta dela. O contexto é o pedido do cálculo no regime atual mais o CNPJ. O tempo limite do
  `POST /chat` é de 150 s (o backend dá 90 s à IA e então o roteiro responde). A resposta antiga vai cortada em 4.000
  pontos de código no pedido seguinte.
- **A resposta:** texto sempre como texto (o teste põe HTML na resposta e confere que nada vira elemento), quem
  respondeu (o roteiro, sem IA, ou a IA pelo provedor), o `avisoIa`, as perguntas que restam, a simulação com as
  premissas e o aviso no fim. A resposta segura do verificador vem com uma nota neutra.
- **O aceite (LGPD, art. 33, VIII):** na conta, "Aceitar e responder com a IA" grava o aceite (`POST /conta/ia`) e o
  chat não manda `aceiteIa`; sem conta, a caixa marcada vai em cada pergunta e vale só na conversa (uma nova a
  desmarca). Em Sua conta, a seção "Chat com IA" mostra a versão e a data do aceite e retira (`POST /conta/ia/retirar`).
- **Os erros:** o 401 na demonstração e nos espaços pede o token num campo (ele fica só na memória da aba) e manda a
  pergunta de novo; o token recusado é apagado, e a tela diz que não foi aceito. Na conta, o 401 é a sessão que acabou.
  O 429 desliga o envio pelo Retry-After. O 503 de um motor mostra o `detail`; o do provedor de IA mostra uma frase fixa
  (ver o achado abaixo). A pergunta que falhou fica no campo, e "Tentar de novo" não apaga um rascunho novo.
- **Depois de gravar** (preço, classificação, item, sugestão), a página embaixo do painel pede o catálogo, os alertas,
  as notas e as sugestões de novo (`sessao/mudancas.ts`, sem dado no aviso).

**Achados:**
- **O 503 do provedor sem chave fala com quem opera:** o `detail` diz "precisa de CONTAAI_LLM_CHAVE no backend/.env"
  (nome da variável e caminho do arquivo), e o contrato diz que o `detail` não traz caminho do servidor. Não é segredo
  e tem teste no backend (`test_sem_chave_continua_503`), então o backend não mudou: a tela mostra uma frase fixa para
  `/problemas/ia-indisponivel`. **Fica para decidir:** trocar a frase do backend por uma sem o caminho.
- **A classe `.acoes` já existia** (o Painel, com `align-items: center`), e os cartões do chat ficavam centrados. As
  classes do chat ganharam o prefixo `chat__`.
- **Rolagem lateral em 768 px no Catálogo (anterior):** o rótulo só para leitor de tela da coluna "Ações" escapava da
  moldura rolável da tabela; a moldura ganhou `position: relative`.
- **"Tentar de novo" apagava um rascunho novo** (achado por uma mutação que escapou): o campo só é limpo se ainda tem
  a pergunta respondida.

**Custo:** nada novo. As fixtures foram gravadas só por caminhos sem chamada paga: o roteiro, e a IA "claude"
configurada sem chave (o backend para antes da Anthropic: sem aceite, sem cota, ou o 503). Sem `backend/.env`.

**Verificação:** tela com 745 testes (33 do chat, com respostas gravadas da API real, modo real, motores RR 1.7.2 e SN
1.0.2, contas fictícias `.test`; quando um teste muda uma resposta gravada, a mudança está escrita nele). 19 de 19
mutações pegas. Backend com 856 testes (os golden com os motores). Lint, `tsc -b`, build, `npm run seguranca`,
`contrato:checar`, `npm audit`, ruff, format e mypy ok. Portão da skill: `inspect.mjs --app` 0 FAIL e 0 WARN,
`lint.mjs --app` 0 FAIL; a crítica em `.taste-skill/app/critica-3cb.md`.


## Revisão de 2026-11-30 (a chave do time para todo visitante, a cota por pessoa e o gasto em dólares)

**O pedido do usuário:** a chave da API do time é o padrão para todo mundo que abre o site do time, com um limite de
perguntas por pessoa e por dia na demonstração; o visitante não digita token; acabou o crédito (US$ 1,29), o chat
responde só pelo roteiro; e os limites saem de uma conta feita com esse crédito.

**Decisões do usuário (2026-11-30):**
- "Todo mundo" é quem abre o site do time: a chave fica só no `deploy/.env` do servidor. O repositório é público, e
  pôr a chave nele, no `iniciar.ps1`/`iniciar.sh` ou mandá-la a quem clona daria a chave a qualquer um, sem limite
  (a cota só vale dentro do servidor). Quem clona usa o roteiro ou a própria chave, como antes.
- O chat não pede mais o token da demonstração, nem sem conta, nem no espaço. Isso decide a pendência P5. O token
  continua nas rotas que mudam a demonstração compartilhada (S1).

**Como ficou:**
- **A cota por pessoa** (`CONTAAI_COTA_CHAT_POR_PESSOA_POR_DIA`, 3): sem conta, cada pessoa tem a sua cota do dia,
  dentro da cota somada da demonstração e dos espaços. A pessoa é o IP da conexão (no deploy, o uvicorn já o trocou pelo
  do `X-Forwarded-For` do nosso proxy); no IPv6, o bloco /64, porque um provedor costuma dar um bloco inteiro a cada
  cliente e o aparelho troca de endereço dentro dele (`app.seguranca.pessoa_do_ip`). A contagem fica só na memória do
  processo, com o IP trocado por um resumo BLAKE2b com chave aleatória que muda a cada dia: nada vai ao disco. Criar um
  espaço não dá cota nova (o espaço é da mesma pessoa). A recusa de qualquer teto devolve a pergunta aos outros.
- **O gasto do dia em dólares** (`CONTAAI_COTA_CHAT_ORCAMENTO_DIA_USD`, 0.40; migração 0006 do contas.db, coluna
  `microdolares` na linha do dia): o custo de cada pergunta são os tokens que a resposta da IA informa (entrada, cache
  gravado, cache lido e saída), pelo preço do modelo (`app/agente/custo.py`). Conta também as rodadas de uma pergunta
  que falhou no meio e a resposta recusada ou cortada (vão junto da falha, em `ProvedorFalhou.gasto`): os tokens foram
  cobrados. A pergunta que começa abaixo do teto vai até o fim, e o teto pode passar pelo custo de uma pergunta.
- **O crédito pré-pago esgotado:** a página de erros não o cita. Numa issue do SDK da Anthropic, quem chama por HTTP
  relatou um 400 `invalid_request_error` com "Your credit balance is too low" (2026-09-17), e um colaborador do
  repositório disse que a API passou a responder com um erro de cobrança próprio (o 402, já tratado). O adaptador
  trata os dois como "sem crédito" (o roteiro responde, e a IA sai do ar no processo por uma hora). A página de erros
  diz ainda que o teto de gasto que a própria conta define devolve um 400, sem dizer a mensagem: esse cai na falha
  comum, e o roteiro responde do mesmo jeito.
- **O log** grava o custo de cada pergunta (`chat: custo US$ 0.0312 em 2 respostas da IA`), sem o IP e sem a conversa:
  é a medida do custo por pergunta que faltava (P10), sem gastar a mais.
- **A tela:** o campo do token do chat saiu (era o único lugar da tela que pedia o token). Com isso, a sessão do token
  da tela ficou sem entrada; tirá-la (18 arquivos, a maioria testes) ficou na pendência C4. Na demonstração, a tela
  grava pelo espaço de avaliação, como já indicava. **Feito em 2026-12-15 (#182):** a sessão do token, o
  `useTemToken`, o token no middleware e a liberação de gravar com ele saíram da tela; ver a revisão no ADR 0012.
- **A Privacidade** diz que, sem conta, a cota do dia é contada pelo IP, só na memória, com o resumo que muda a cada
  dia.

**A conta dos limites para US$ 1,29** (detalhe em `deploy/LEIA-ME.md`, "A IA com a chave do time"): uma pergunta comum
no Sonnet 5.5 custa de US$ 0,015 a 0,05 (estimativa, não medida: 2 a 3 rodadas, uns 6 mil caracteres de instruções e
ferramentas medidos no código, e os resultados dos motores); o crédito dá de 25 a 85 delas. O teto do dia é o crédito
dividido pelos dias em que a demonstração precisa da IA: com 3 dias, US$ 0,40 (de 8 a 26 perguntas por dia). 3 por
pessoa deixa cada avaliador testar três das quatro perguntas de exemplo. O Haiku 5.5 custaria 20 vezes menos por token;
a qualidade com ele não foi medida, e a troca é decisão do time.

**Riscos aceitos** (também em `docs/seguranca.md`):
- quem divide o IP (o Wi-Fi do evento, uma empresa) divide a cota da pessoa; quem cria uma conta ganha a cota dela;
- quem tem muitos IPs ganha mais perguntas, mas não passa da cota somada, do teto do dia nem do gasto do dia;
- reiniciar a API zera a contagem por pessoa (os tetos somados e o gasto ficam no banco);
- o preço de ler do cache no Haiku 5.5 (10% da entrada) é a regra geral da skill claude-api, não conferida na página de
  preços; um modelo fora da tabela conta pelo maior preço da tabela, acima do real.

**Custo:** nenhuma chamada paga. Os testes usam o Claude falso (`httpx.MockTransport`); as medidas de tamanho foram
feitas no código, sem a API.
