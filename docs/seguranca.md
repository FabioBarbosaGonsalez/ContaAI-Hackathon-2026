# Segurança do ContaAI

Resumo do que o projeto protege, como protege e o que continua em aberto. Os detalhes e as fontes estão nos ADRs citados. Este documento não acrescenta decisões: quando um ADR muda, ele é atualizado junto.

Para relatar uma vulnerabilidade, veja o [SECURITY.md](../SECURITY.md).

## O que existe para proteger

| Ativo | Por que importa |
|---|---|
| Motores oficiais da Receita (RR e SN) | Não têm autenticação (`anyRequest().permitAll()` no código oficial). Quem alcança o motor usa a CPU dele à vontade |
| Crédito do provedor de IA | Cada mensagem do chat custa dinheiro quando uma IA real é ligada |
| Estado da demonstração (SQLite) | Notas, custos, alertas e preços aplicados das empresas fictícias, compartilhados por quem usa a demo |
| Contas (`contas.db`, [ADR 0015](adr/0015-contas.md)) | E-mail, hash da senha, segredo do segundo fator, sessões e o aceite dos termos (versão e data) de quem tem conta: o primeiro dado pessoal do projeto |
| Estado de cada organização (`organizacoes/<id>.db`) | Desde a C3-B ([ADR 0017](adr/0017-empresa-propria.md)): a empresa, o catálogo, as notas e os preços de uma empresa real. Não pode chegar a outra organização |
| Chave do provedor de IA e token da demo | Segredos do servidor |
| Confiança no número mostrado | O produto mostra tributo e margem: um número inventado ou adulterado é o pior defeito possível |

Os dados do repositório e dos testes são sintéticos (P10): empresas, CNPJs, notas e e-mails fictícios. Desde a C1, o servidor guarda o e-mail de quem cria uma conta, num banco fora do git (`*.db` no `.gitignore`). Desde a C3-B, o P10 vale para a demonstração e os espaços. A empresa da conta guarda os dados reais que a pessoa cadastra, também fora do git.

## Ameaças e proteções

### Acesso aos motores ([ADR 0002](adr/0002-motores-em-containers.md))

- As portas dos motores só abrem em `127.0.0.1` no `docker-compose.yml`. As portas de gestão não são publicadas.
- As imagens rodam com usuário sem privilégios, e o banco dos motores é aberto só para leitura.
- O build baixa o código da Receita pelo commit verificado (SHA), não pela tag, que já foi republicada uma vez.
- A JVM roda com `-XX:-UseBASE64Intrinsics`, a mitigação indicada nos CHANGELOGs oficiais.
- O backend chama os motores com `trust_env=False`, sem passar por proxy configurado no ambiente.

### Abuso da API pública ([ADR 0006](adr/0006-agente.md), [ADR 0008](adr/0008-nfe-historico-e-alertas.md))

- **Limite por IP** (janela de 60 s, em memória):
  - 10 por minuto no `/chat`;
  - 120 por minuto nas rotas que chamam os motores ou mudam o estado;
  - mais 20 por minuto na busca de NCM.

  A tabela de IPs tem no máximo 10 mil entradas.
- **Token da demo** (`CONTAAI_TOKEN_DEMO`) nas rotas que mudam o estado da demonstração compartilhada (inclusive preço e classificação pela tela, fora do espaço), comparado em tempo constante. No deploy é obrigatório: sem ele, o `deploy/compose.yml` não sobe (revisão por funcionalidade, S1). O `/chat` não o pede desde 2026-11-30: o crédito da IA fica com as cotas do dia (abaixo, em "Contador, convites e chat com IA").
- **Teto por mensagem do agente:** 6 rodadas, 16 ferramentas, 4.096 tokens de saída por rodada (o raciocínio conta aqui; ADR 0019) e 90 s. Da conversa, só as mensagens mais recentes que cabem em 16 mil caracteres vão à IA (`CONTAAI_LLM_MAX_CARACTERES_CONVERSA`): o pedido aceita até 50 de 4.000.
- **Cache das respostas dos motores:** pedidos repetidos não chegam ao motor.

### Entrada não confiável ([ADR 0008](adr/0008-nfe-historico-e-alertas.md))

- **XML da NF-e:**
  - expat ≥ 2.6.0, conferido na subida;
  - DOCTYPE, entidades e referências externas recusados antes de montar a árvore;
  - limites de profundidade, de elementos e de itens;
  - números só em notação decimal simples (NaN e infinito recusados).
- **Upload:**
  - sem `Content-Length`, 411;
  - acima do limite, 413, antes de o corpo ser lido;
  - leitura de no máximo o limite + 1 byte;
  - só tipos de XML (415).
- **Contrato:**
  - todo modelo recusa campo desconhecido;
  - CNPJ, id do alerta, id do item do catálogo e código de erro têm padrão fixo;
  - o texto do produto vindo da nota (`xProd`) é tratado como dado, nunca como instrução ao agente;
  - a assinatura digital da nota **não** é conferida (risco aceito, em "Em aberto").
- **Corpo das rotas JSON** ([ADR 0011](adr/0011-contrato-da-tela-e-seguranca.md)):
  - acima de 1 MB (`CONTAAI_TAMANHO_MAX_JSON_BYTES`), 413 antes de ser lido;
  - em pedaços, sem `Content-Length`, 411.
- **Números de entrada:**
  - valores com até 10 casas, quantidades e percentuais com até 4;
  - teto de R$ 1 bilhão por unidade e 1 bilhão de unidades;
  - NaN e infinito recusados.

  Antes, `1e999999` no valor dava erro 500, e `1e-999999` ia ao motor.
- **Preço e classificação pela tela:**
  - a classificação só é aceita se for candidata válida para a NCM nos dados abertos do motor;
  - o CST vem da fundamentação oficial, não da tela;
  - o texto da fonte é montado só com dados oficiais;
  - os dois são lançamentos de acréscimo (gatilhos bloqueiam UPDATE).
- **Espaços de avaliação** ([ADR 0010](adr/0010-espacos-de-avaliacao.md)):
  - o id é sorteado pelo servidor (128 bits) e vai num header, não na URL, e por isso não aparece no log de acesso;
  - só vira nome de arquivo depois de conferido pelo padrão de 32 hexadecimais;
  - criar tem limite próprio por IP (5 por minuto) e teto de espaços ao mesmo tempo;
  - o espaço vence num tempo fixo e é apagado na limpeza.
- **Exclusão** (revisão por funcionalidade, S4): toda conexão ao SQLite liga o `secure_delete` ("SQLite overwrites deleted content with zeros", documentação dos PRAGMA), e depois de excluir a conta, a empresa ou um cliente o WAL é copiado para o banco e zerado (`wal_checkpoint(TRUNCATE)`). O dado apagado não fica legível nos arquivos do banco; os testes conferem os bytes. Ficam fora disso: o que foi apagado antes desta mudança (fica nas páginas livres até ser reaproveitado; o deploy público ainda não subiu), os blocos do disco de um arquivo apagado (o banco da organização) e as cópias de segurança, que guardam o dado até a última cópia que o tem ser apagada (7 dias, como diz a Privacidade).
- **Estado:** a nota só entra se o destinatário for uma empresa cadastrada. Reimportar a mesma nota é idempotente (SHA-256). Os lançamentos de custo só aceitam acréscimo (gatilhos bloqueiam UPDATE). A restauração é atômica.

### Contas e sessão ([ADR 0015](adr/0015-contas.md))

- **Senha:** de 8 a 128 caracteres, sem regra de composição (NIST SP 800-63B-4, §3.1.1.2). O mínimo de 8 vale porque o segundo fator é obrigatório.
  - Recusa as 46.483 senhas comuns da lista do NCSC (SecLists, MIT), o e-mail e o nome do produto.
  - Hash Argon2id (argon2-cffi, MIT) com 19 MiB, 2 passes e paralelismo 1 (OWASP).
- **Segundo fator obrigatório:** TOTP (RFC 6238) com a biblioteca padrão, sem SMS.
  - Segredo de 160 bits, 6 dígitos, passo de 30 s, um passo de tolerância e cada código aceito uma vez.
  - 10 códigos de recuperação de 65 bits, guardados só como hash, de uso único e com aviso quando um é usado.
  - Conta pendente com o passe vencido: entrar com a senha certa troca o segredo e dá um passe novo de ativação. A senha errada responde como qualquer outra (revisão da C2b no ADR 0015).
- **Sessão:**
  - cookie `__Host-contaai_sessao`, `HttpOnly`, `Secure`, `SameSite=Strict`, sem `Domain`;
  - token de 256 bits, só o hash no banco, token novo a cada entrada;
  - 30 min sem uso e 8 h no total;
  - sair apaga a sessão no servidor.
- **Tentativas:** contador de falhas seguidas por conta, que soma senha, código e código de recuperação.
  - Espera crescente da 5ª falha em diante (30 s até 1 h).
  - De uma origem onde a pessoa já entrou (o IP; no IPv6, o bloco /64), a espera é a do par conta e origem; de qualquer outra, a da conta inteira (#180, revisão de 2026-12-15 no ADR 0015). As origens ficam só em memória, resumidas com chave aleatória.
  - Bloqueio em 100 falhas (NIST §3.2.2), com desbloqueio só pelo administrador no servidor. O 429 do bloqueio tem o tipo próprio `/problemas/conta-bloqueada`, e a tela não mostra contagem para ele; as outras esperas saem como `about:blank` (revisão da etapa 8 da C2b no ADR 0015).
  - Um e-mail sem conta tem o mesmo contador e o mesmo trabalho: a entrada não revela se a conta existe.
  - O cadastro revela, porque sem confirmação de e-mail não há como esconder (achado do ADR 0015).
- **Autorização por empresa:**
  - cada organização tem o próprio banco de estado;
  - toda rota só enxerga os CNPJs de quem chama, e um CNPJ alheio responde o mesmo 404 de um que não existe;
  - os três vazamentos do mapeamento (alertas sem `cnpj`, painel do contador e aplicar alerta) foram fechados;
  - restaurar a demonstração com a sessão de uma conta é recusado.
- **Excluir a conta** pede a senha de novo e apaga a pessoa e todas as organizações em que ela era a única integrante, com o arquivo de estado de cada uma (LGPD, art. 18 VI). Antes da etapa 7 da C3-B, só a organização da sessão saía.
- **Bancos órfãos:** na subida, a API apaga o banco de uma organização que não existe mais no `contas.db`. Um arquivo fora do padrão fica no disco e aparece no log só pelo nome.

### Empresa própria ([ADR 0017](adr/0017-empresa-propria.md))

- **CNPJ:**
  - o formato oficial com o alfanumérico (`^[0-9A-Z]{12}[0-9]{2}$`) no contrato, no leitor da NF-e e num CHECK do banco;
  - o dígito verificador é exigido na empresa da conta e no fornecedor dos itens dela.
- **Dados oficiais vêm dos motores, nunca da tela:**
  - o nome do município;
  - o anexo da atividade;
  - a descrição da NCM;
  - a classificação válida e o CST.
- **Isolamento:**
  - a empresa fica no banco da organização, e o acesso no `contas.db`;
  - outra conta recebe o mesmo 404 de uma empresa que não existe;
  - o mesmo CNPJ em duas contas são duas cópias separadas;
  - o header do espaço não cadastra empresa.
- **Papéis (etapa 8):**
  - só o dono cadastra, configura e exclui a empresa; o dono e o membro mudam o catálogo, os clientes B2B, as notas, os preços, os alertas e as classificações; todo integrante lê;
  - as listas (`PAPEIS_QUE_EDITAM`, `PAPEIS_QUE_ADMINISTRAM`) dizem quem pode: um papel fora delas, como o contador do 3c, recebe 403 até entrar de propósito;
  - o 403 do papel vem antes de olhar a empresa e a senha (não diz se o CNPJ existe nem gasta tentativa), e o papel é lido a cada pedido;
  - um teste de inventário obriga toda rota nova que muda o estado a ser classificada.
- **Métodos:**
  - o PATCH passa pelo limite de corpo, pelo limite por IP e pela defesa contra CSRF;
  - antes da C3-B, os dois limites só valiam para o POST (e o GET, no caso do limite por IP);
  - o OpenAPI passou a listar no PATCH as recusas dos middlewares (403, 411 e 413), que antes só apareciam no POST;
  - desde a etapa 8, todo método que muda o estado (o DELETE das sessões também) declara o 403 do CSRF, somado ao 403 próprio da rota em vez de escondido por ele.
- **Clientes B2B (etapa 6):** `/clientes` tem limite por IP, porque grava e consulta o motor. O dígito do CNPJ do cliente é exigido na empresa da conta, e outra conta recebe o 404 de uma empresa que não existe.
- **Migrações:**
  - chaves estrangeiras desligadas durante a migração e `foreign_key_check` antes do COMMIT, como manda a documentação do SQLite;
  - com elas ligadas, a 0003 apagaria em cascata os itens e as notas.
- **SQL:** o guarda contra SQL montado com texto passou a olhar a linha seguinte ao `execute(`, onde uma f-string escapava dele.
- **Erros:** as recusas por dado (422) têm frase fixa, sem repetir o que foi enviado.
- **Dados e exclusão (etapa 7):**
  - `POST /conta/dados` e `POST /empresas/{cnpj}/excluir` pedem a senha de novo, contam a senha errada como falha de entrada e têm o limite por IP da entrada;
  - excluir a empresa é só do dono e pede o CNPJ digitado; o CNPJ errado é recusado antes da senha;
  - o arquivo dos dados sai como anexo e sem cache, e não leva a senha, o segredo do segundo fator nem nenhum hash (testado contra os valores gravados);
  - o membro baixa as empresas da organização, sem o e-mail dos outros integrantes.
- **Proteções (etapa 9):**
  - o erro 500 sai com os cabeçalhos de segurança e com o CORS da tela, pela mesma pilha de middlewares das outras respostas; antes, o Starlette o montava por fora de todos;
  - o 500 tem frase fixa, sem a mensagem da exceção, e o uvicorn deixa de gravar a pilha: o registro é só o nosso, com o tipo e o lugar;
  - a telemetria do FastAPI fica desligada no código, e nem `FASTAPI_OTEL_AUTO_CONFIGURE` nem um SDK instalado depois a ligam;
  - o `GET /saude`, que consulta os dois motores, entrou no limite por IP; um teste de inventário obriga toda rota nova a ter limite ou um motivo escrito para não ter.
- **O item a partir da nota (revisão da C3b):** a nota é procurada pelo fornecedor do item, e uma nota de outro fornecedor ou de outra empresa responde como inexistente. A troca do recibo é conferida no próprio `UPDATE` (o recibo lido), e o item, o custo e o recibo entram na mesma transação: um cadastro concorrente a partir da mesma nota dá 409 sem gravar nada (testado direto no banco).
- **O recibo de uma nota gravada (C3b2, etapa 6a):** `GET /notas/{cnpj_emitente}/{serie}/{numero}` segue as regras do `GET /notas`: uma nota de outra empresa, de outro fornecedor, de outra série, de outro espaço ou de outra conta recebe o 404 de uma nota que não existe. Não grava nem chama os motores, por isso fica sem limite por IP, com o motivo no inventário (`test_erro_interno.py`). O log de acesso grava a rota-modelo, sem o CNPJ do fornecedor do caminho.
- **Modo mock (etapa 10):** um teste de inventário (`tests/test_modo_mock.py`) põe cada rota do contrato num de três grupos: servida pelo mock (com `X-ContaAI-Mock: 1`), fixa ou só do modo real (501). As do modo real recebem um pedido válido, para o 501 não ser um 422 da validação, e respondem sem cookie e sem o marcador; nenhum método que muda o estado responde 2xx no mock sem o marcador. No uvicorn real, o 501 sai com os cabeçalhos de segurança e o CORS, e o mock não cria banco.

### Navegador: XSS, CSRF e DNS rebinding ([ADR 0011](adr/0011-contrato-da-tela-e-seguranca.md))

- **A API nunca responde HTML.**
  - Toda resposta é JSON ou Problem Details, com `nosniff` e `Content-Security-Policy: default-src 'none'`, inclusive as de erro.
  - O texto do usuário volta como string JSON, nunca como página: o backend não o escapa nem o remove, porque é dado.
  - O teste percorre todas as rotas do contrato com payload de XSS, nos modos mock e real.
- **`/docs` é a única página HTML** e é desligável (`CONTAAI_DOCS_PUBLICA=false`). O Swagger carrega scripts de uma CDN. Na mesma origem da tela, eles alcançariam o que a tela guarda no navegador. No deploy, fica desligado.
- **CSRF** (nos métodos POST, PUT, PATCH e DELETE):
  - `Origin` fora de `CONTAAI_CORS_ORIGENS` recebe 403, inclusive com `Origin: null`;
  - `Sec-Fetch-Site: cross-site` recebe 403, e uma requisição com o cookie da sessão e sem `Origin` também ([ADR 0015](adr/0015-contas.md));
  - o cookie da sessão é `SameSite=Strict`, e o CORS não aceita credenciais: o cookie só anda na mesma origem (proxy `/api`);
  - corpo `text/plain` ou de formulário não é lido como JSON;
  - as rotas que mudam o estado também exigem um header próprio (token ou espaço), que força o preflight do CORS.
- **DNS rebinding:** só os hosts de `CONTAAI_HOSTS_PERMITIDOS` são aceitos (padrão: `127.0.0.1` e `localhost`). Os outros recebem 400.
- **CORS:** expõe só `Retry-After` e `X-ContaAI-Mock`, que a tela precisa ler.

### Regras para a interface (E5, [ADR 0012](adr/0012-fundacao-do-frontend.md))

A tela é a próxima camada exposta a XSS. A fundação do frontend (PR 2 da E5) traz estas regras, cada uma com lint, teste ou checagem no CI:

1. **Todo texto vindo da API é exibido como texto.** Isso vale para:
   - a descrição da nota (`xProd`, escrita pelo fornecedor);
   - a resposta do chat;
   - a memória de cálculo;
   - as premissas e a fonte;
   - o `detail` dos erros;
   - os nomes das empresas.

   O React escapa texto por padrão. São proibidos `dangerouslySetInnerHTML`, `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write`, `srcDoc` e `eval`/`new Function`:
   - pelo lint (`react/no-danger` e `no-restricted-syntax` em `frontend/eslint.config.js`);
   - pela busca no código do `npm run seguranca` no CI (`frontend/scripts/checar-seguranca.mjs`).

   Um corpo de erro fora do formato da RFC 9457 (HTML de um proxy, texto) nunca chega à tela, e o teste confere que um `detail` com `<img onerror>` aparece como texto.
2. **Nenhum texto da API vira `href`, `src`, `style` ou nome de atributo.**
   - Os links da tela são rotas fixas do próprio app: o `Link` só aceita o tipo `Caminho`, e o lint barra `href`/`src` montado de um valor em qualquer outro lugar.
   - Desde a C2a ([ADR 0016](adr/0016-telas-de-entrada.md)), a `Ancora`, no mesmo arquivo do `Link` (`src/shell/navegacao.tsx`), monta o `#id` do índice dos termos e da privacidade. Ela só aceita um id em minúsculas, dígitos e hífen, e a tela quebra com outro valor (testado com um esquema de script e com `//outro.site`).
   - Desde a C2c ([ADR 0016](adr/0016-telas-de-entrada.md)), a `ArquivoParaBaixar`, no mesmo arquivo, monta o link das notas de exemplo. Ela só aceita um caminho que começa com uma barra, na mesma origem, sem consulta nem fragmento e terminado no nome pedido, e um nome em minúsculas com hífen e `.xml`. Com outro valor, a tela quebra (testado com esquema de script, `data:`, `blob:`, `//outro.site`, outra origem, barra invertida e `..`).
   - O atributo `style` é proibido.
   - Os ids que vão no caminho da API só podem ter letras, dígitos e hífen. Um `..` trocaria a rota pedida.
3. **Sem script embutido na página gerada.** O `npm run seguranca` confere no `dist/` que não há `<script>` sem `src` próprio, `<style>`, atributo `style`, `on*=` ou mapa de código. A única exceção é o bloco de dados estruturados (`<script type="application/ld+json">`, no `index.html`): o navegador não o executa, e a checagem exige que seja JSON válido. A CSP da tela (`frontend/csp.ts`) é:

   ```
   default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; connect-src 'self';
   base-uri 'none'; form-action 'none'; require-trusted-types-for 'script'; trusted-types 'none'; frame-ancestors 'none'
   ```

   - **No build, ela vai num `<meta>`** logo depois do `charset`, antes de todo script e estilo. No `<meta>`, o navegador ignora `frame-ancestors`, que fica para o cabeçalho.
   - **O `vite preview`** a manda como cabeçalho, com `nosniff`, `Referrer-Policy` e `X-Frame-Options`. O Caddy do deploy repete esses cabeçalhos, gerados de `cabecalhosDeSeguranca` (`frontend/scripts/cabecalhos-do-proxy.mjs`, [ADR 0020](adr/0020-deploy.md)).
   - **`connect-src`** recebe a origem da API só se o build apontar para outra origem (`VITE_CONTAAI_API`).
   - **O servidor de desenvolvimento do Vite fica sem CSP**, porque injeta script (React Refresh) e estilo embutidos.
   - **Conferido no Chrome em 2026-11-25:**
     - Trusted Types e `style-src 'self'` funcionam com o React (nenhuma violação na carga);
     - `innerHTML`, `eval`, `<script>`, `<style>` injetados, `fetch` e imagem a terceiros e o iframe de outra origem foram bloqueados.

     A tabela completa está no ADR 0012.
4. **Segredos fora do código da tela.**
   - Toda variável de ambiente do Vite (`VITE_*`) vai para o navegador e é pública. Só `src/api/config.ts` lê o ambiente, e só o endereço da API; o lint barra o resto.
   - A tela não tem o token da demonstração: ele é um segredo do servidor, para quem integra a API. A tela o pedia num campo do chat e o guardava só na memória da aba; desde 2026-11-30 o chat não o pede, e a sessão do token saiu da tela em 2026-12-15 (#182). Nenhum pedido da tela leva o `X-ContaAI-Token`, nem às rotas que o contrato declara (testado); na demonstração, a tela grava só pelo espaço de avaliação.
5. **A conta (C2a, [ADR 0016](adr/0016-telas-de-entrada.md)):**
   - a tela só sabe da conta pelo `GET /conta`; o cookie da sessão é `HttpOnly`, e nada da conta vai ao armazenamento do navegador nem ao endereço (testado);
   - o cookie só vai às rotas da conta e, quando a tela mostra a conta, às rotas de dados. Fora disso, o pedido sai com `credentials: 'omit'`; na conta, o espaço não vai;
   - um 401 com o cookie, fora das rotas de entrada, encerra a sessão na tela;
   - o nome da organização é mostrado como texto (testado com `<img onerror>`).
   - **C2b:** o segredo do segundo fator e os códigos de recuperação voltam só a quem chamou a ação e ficam na memória do componente. Não entram no estado da sessão nem no armazenamento do navegador (testado);
   - uma resposta antiga do `GET /conta` que chega depois de entrar ou sair é descartada (testado);
   - **Criar conta (C2b, etapas 6 e 7):** cada passo leva os próprios dados embora quando acaba: a senha sai com o passo 1, e o QR e o segredo saem com o passo 2 (também quando o passe vence). O QR é desenhado na tela, sem serviço externo. O `.txt` dos códigos é um `Blob` na memória, baixado por um link `blob:` revogado logo depois, sem servidor. O envio é por `fetch`, e o `<form>` não tem `action` (a CSP tem `form-action 'none'`). Conferido no Chrome 158 com o build e a API real: nenhuma violação da CSP do começo ao fim, e o endereço e o armazenamento do navegador ficam vazios.
   - **A empresa da conta (C3a, [ADR 0018](adr/0018-telas-da-empresa-propria.md)):** as rotas `/empresas` (`ROTAS_DA_EMPRESA`) sempre levam o cookie, também com a conta vendo a demonstração, e nunca o espaço nem o token; o `POST /empresas/{cnpj}/excluir` é rota de entrada (o 401 é a senha). O CNPJ é conferido na tela (o formato e os dígitos do Serpro) e de novo no backend. As listas de UF, município e atividade vêm da API, e o que a pessoa digita e o que as listas trazem aparecem como texto. Conferido no Chrome 158 com o build e a API real: os pedidos da conta levam o cookie e os da demonstração não, nenhum pedido sai da origem, nenhuma violação da CSP e o armazenamento do navegador fica vazio.
   - **As configurações, a exclusão da empresa e o arquivo dos dados (C3b, [ADR 0018](adr/0018-telas-da-empresa-propria.md)):** o arquivo dos dados é salvo como a API o mandou, por um link `blob:` revogado logo depois, e o nome vem do `Content-Disposition` só no formato esperado (letras, dígitos, ponto, hífen e sublinhado, terminando em `.json`; fora disso, um nome fixo). A senha some do campo depois do envio, dê certo ou não. A exclusão confere o CNPJ digitado na tela e de novo no backend. Conferido no Chrome 158 com o build e a API real: um download só, sem a senha no arquivo, nenhuma violação da CSP e o armazenamento do navegador vazio.
   - **O catálogo, o item a partir da nota e os clientes (C3b2, [ADR 0018](adr/0018-telas-da-empresa-propria.md)):** o texto do fornecedor (a descrição da nota) e as frases da API aparecem como texto. Os clientes do 409 do item em uso são lidos do corpo com checagem própria de cada campo. Os links levam só a caminhos fixos da tela (`/clientes`, `/catalogo`, `/regime`). Nenhum dado vai para o endereço nem para o armazenamento do navegador. Conferido no Chrome com o build e a API real: nenhuma violação da CSP, nenhuma exceção e o armazenamento vazio.
   - **Antes da 3c-a (o papel, os termos e as abas, [ADR 0019](adr/0019-contador-seletor-e-chat.md), revisão de 2026-11-28):**
     - a tela só grava com os papéis de `PAPEIS_QUE_EDITAM` (`src/dados/empresa.ts`), a mesma lista do backend (`app/api/dependencias.py`), conferida em `dados/papeis.test.ts`. A lista diz quem pode: o contador e um papel novo ficam só de leitura. A barreira de verdade continua no backend (403);
     - com os termos numa versão antiga (`termosAtuais: false`), as páginas com os dados da conta não pedem nada à API até o aceite (testado). Sua conta (baixar os dados e excluir a conta), as páginas públicas e a demonstração ficam livres. **O backend não recusa as rotas por causa da versão:** a cobrança é só da tela;
     - o aviso entre abas (`src/sessao/abas.ts`) é um `BroadcastChannel` da mesma origem, e a mensagem é só o sinal fixo `mudou`, sem dado da conta. Quem recebe pergunta à API (`GET /conta`, pelo cookie) e ignora qualquer outra mensagem (testado). Nada vai ao armazenamento do navegador.
   - **O chat na tela (3c-b, [ADR 0019](adr/0019-contador-seletor-e-chat.md), revisão da 3c-b):**
     - a conversa e o rascunho ficam só na memória da aba (`src/sessao/conversa.ts`), presos à origem dos dados e ao CNPJ: trocar de empresa, entrar, sair ou o aviso de outra aba apagam tudo e descartam a resposta que ainda vinha (testado). Nada vai ao armazenamento do navegador, a cookie nem ao endereço (conferido no Chrome com o build e a API real);
     - a pergunta e a resposta da IA aparecem como texto, nunca como HTML nem link (testado com `<img onerror>` na resposta);
     - o aceite do envio à Anthropic só é pedido quando a IA existe na instalação (`chatComIa` do `/saude`); na conta, ele é gravado no backend; sem conta, vale só na conversa aberta;
     - as ações do chat só gravam com o clique, pelas mesmas rotas e regras da tela (o papel, o espaço); o contador só sugere;
     - o 503 do provedor de IA aparece como uma frase fixa: o `detail` desse tipo fala com quem opera o servidor (o nome da variável da chave).
   - **Medidor de força da senha (Criar conta):** a estimativa roda no navegador, com o zxcvbn-ts (`@zxcvbn-ts/core` 4.2.0 e `@zxcvbn-ts/language-common` 4.1.3, MIT, versões fixas, sem chamada de rede nem `eval` no código, `npm audit` 0). A senha não sai da página. A biblioteca é um arquivo à parte no build, baixado do próprio endereço só quando a pessoa digita a senha (conferido no Chrome: nenhum pedido a terceiros e nenhuma violação da CSP). O medidor só orienta; quem aceita ou recusa a senha é o backend.
6. **O id do espaço fica no navegador (`localStorage`), nunca no endereço da página.**
   - Só é aceito no padrão de 32 hexadecimais.
   - Vai só às rotas que declaram o header no contrato.
   - O espaço vence em 120 min, contados pela duração que o servidor informa.
   - Os dados são fictícios.
7. **Nenhuma requisição a terceiros:**
   - fontes Geist hospedadas junto do app (OFL-1.1); no Chrome, só os arquivos do alfabeto latino são baixados;
   - sem CDN, analytics ou rastreamento (LGPD);
   - o `npm run seguranca` recusa endereço absoluto no build, salvo os nomes de espaço XML e os links de erro do React, que são texto, e o `<link rel="canonical">` do `index.html`, que só pode apontar para o endereço publicado (`frontend/scripts/endereco-publico.mjs`). As tags Open Graph também levam esse endereço, como texto: o navegador não as busca.
8. **Upload (`frontend/src/api/upload.ts`):**
   - o campo oferece só XML (`.xml`, `application/xml`, `text/xml`);
   - o tipo e o tamanho (1.000.000 bytes) são conferidos antes de enviar, e o teste do backend confere que são os mesmos dele;
   - o backend continua sendo quem decide (411, 413 e 415).
   - Desde o 3b ([ADR 0014](adr/0014-telas-notas-e-regime.md)), a tela de Notas usa estas conferências. Ela mostra a recusa do backend (409, 413, 415 e 422) pelo `detail`, como texto. O arquivo fica só na memória da aba até o envio e não vai ao armazenamento do navegador. O recibo mostra o texto da nota (emitente e `xProd`) como texto.
9. **Dependências:**
   - `npm ci` com o lockfile;
   - `frontend/.npmrc`: só versões publicadas há mais de 7 dias, versões exatas e sem scripts de instalação;
   - `npm audit` e `npm audit signatures` no CI;
   - bloco npm no Dependabot, com espera de 7 dias;
   - CodeQL de JavaScript.

### Vazamento de informação ([ADR 0009](adr/0009-camada-http-e-erros.md))

- **Erros no formato da RFC 9457.**
  - Nenhum traz pilha, URL ou host dos motores, caminho do servidor ou corpo de terceiros.
  - O erro não tratado vai para o log e o cliente recebe só "Erro interno".
  - O log desse erro leva o tipo e o lugar no código, sem a mensagem, que pode repetir um valor enviado. O mesmo filtro vale para o log do uvicorn, que recebe a exceção relançada pelo Starlette (etapa 7 da C3-B, [ADR 0017](adr/0017-empresa-propria.md)).
- **Log de acesso sem dado pessoal:** o do uvicorn (com o IP e o caminho com o CNPJ) fica desligado no código. O nosso grava o método, a rota-modelo (`/empresas/{cnpj}`), o status e a duração.
  - A validação não devolve o valor enviado.
- **Cabeçalhos em toda resposta:** `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `X-Frame-Options: DENY` e `Cross-Origin-Resource-Policy: same-origin` (era `same-site` até o ADR 0011). Fora de `/docs`, também `Content-Security-Policy: default-src 'none'` e `Cache-Control: no-store`.
- **CORS** só para as origens configuradas (`CONTAAI_CORS_ORIGENS`), sem credenciais.
- **Segredos:**
  - a chave da IA e o token são `SecretStr`, ausentes de `repr` e de `model_dump_json` (testado);
  - ficam só no `backend/.env`, fora do git.

### Número inventado ([ADR 0006](adr/0006-agente.md))

- Nenhum tributo é calculado pelo backend: todos vêm dos motores oficiais (P1).
- O verificador do agente recusa a resposta que cita um número ausente do JSON das ferramentas e troca por uma resposta segura.
- O agente só propõe ações; aplicar um preço exige o clique do usuário (P3).

### Contador, convites e chat com IA ([ADR 0019](adr/0019-contador-seletor-e-chat.md))

- **Convite:** 256 bits sorteados, só o SHA-256 no banco, uso único, 7 dias e preso ao e-mail convidado. O código vai
  no corpo do pedido, nunca no caminho (não entra em log nem em histórico de proxy). Link vazado, vencido, cancelado
  ou de outra conta: o mesmo 404, sem dizer a organização.
- **Contador:** lê a empresa do cliente e só sugere; não edita nem administra. Tirar alguém apaga as sessões dele na
  organização na hora. O seletor troca a organização da sessão com um token novo (OWASP, Session Management).
- **Sugestões:** o autor fica pelo id; o e-mail do contador não vai ao banco do cliente.
- **Chat com IA real:** só com o consentimento (LGPD, art. 33, VIII), gravado com a versão e a data; revogável a
  qualquer momento. A chave da API vai só no header `x-api-key`; as frases de erro ao usuário não levam a chave, a URL
  nem o texto do provedor (testado). O crédito tem estes tetos por dia de Brasília: o da conta; sem conta, o da
  pessoa (`CONTAAI_COTA_CHAT_POR_PESSOA_POR_DIA`, 3) dentro do somado da demonstração e dos espaços; e os de todos
  juntos, em perguntas (`CONTAAI_COTA_CHAT_TOTAL_POR_DIA`, 50) e em dólares (`CONTAAI_COTA_CHAT_ORCAMENTO_DIA_USD`,
  0.40). O em dólares é o que segura o gasto: criar conta é grátis (revisão por funcionalidade, S2), e o custo de uma
  pergunta, medido pelos tokens de cada resposta (`app/agente/custo.py`), varia muito. O chat não pede o token da
  demonstração (2026-11-30): a chave do time vale para todo visitante, dentro desses tetos. A chave fica só no
  `deploy/.env` do servidor, nunca no repositório público.
- **A pessoa sem conta é o IP** (no IPv6, o bloco /64; `app.seguranca.pessoa_do_ip`), só na memória do processo e
  trocado por um resumo BLAKE2b com chave aleatória que muda a cada dia: o IP não vai ao disco nem ao log. Riscos
  aceitos: quem divide o IP (o Wi-Fi do evento) divide a cota; quem tem muitos IPs ganha mais perguntas, mas não passa
  dos tetos somados nem do gasto do dia; reiniciar a API zera a contagem por pessoa (os tetos somados ficam no banco);
  a pergunta que começa abaixo do teto em dólares vai até o fim, e o teto pode passar pelo custo de uma pergunta.
- **Na tela (3c-a):**
  - o link do convite é `/convite#código`. O fragmento não vai ao servidor nem ao Referer (RFC 9110, seção 10.1.3); a
    tela o lê ao abrir, tira-o do endereço e do histórico (`history.replaceState`) e o guarda só na memória da aba,
    nunca no armazenamento do navegador nem em cookie (`frontend/src/sessao/convite.ts`, testado). Só um código no
    formato do contrato é guardado; o link mostrado ao dono é montado com a origem da própria tela e o código conferido;
  - o link aparece ao dono uma vez, logo depois de criar; a lista dos pendentes não o traz;
  - as rotas da organização e das sugestões sempre levam o cookie e nunca o id do espaço nem o token
    (`sempreComCookie`, conferido com o contrato em `rotas.test.ts`);
  - quem administra, quem edita e quem sugere são as listas do backend (`PAPEIS_QUE_ADMINISTRAM`,
    `PAPEIS_QUE_EDITAM`, `PAPEIS_QUE_SUGEREM`), conferidas em `dados/papeis.test.ts`. As listas da organização só são
    pedidas ao dono;
  - trocar de organização monta a página de novo: nada do que ela guardava da anterior passa para a nova;
  - o nome da organização, os e-mails, o motivo e o autor das sugestões vão como texto (testado com HTML no texto).

### Alerta de margem por e-mail ([ADR 0023](adr/0023-alerta-por-email.md))

- **Desligado por padrão,** e só para quem aceitou. Pela metade no `.env`, a API não sobe, e o erro não repete os valores
  (`hide_input_in_errors`).
- **TLS com o certificado conferido** antes da senha e da mensagem; sem criptografia, só na própria máquina.
- **A mensagem não leva dado da empresa** nem texto escrito por alguém, e tem um destinatário só (um endereço com vírgula
  não vira dois; testado). O log leva só o tipo do erro, sem o endereço.
- **Log do proxy:** o Caddy não grava acesso, mas o log de erros dele levava o pedido inteiro (o IP, o caminho e a
  query) quando a API não respondia. Agora sai sem o pedido (testado em 2026-12-22 com o Caddy 2.11.9 e a API fora).
- **Encher a caixa de outra pessoa:** no máximo um e-mail por hora para cada organização. O endereço disfarçado que
  chegaria à mesma caixa (`(1)nome@...`) é recusado; os apelidos do provedor (`nome+1@...`), só a #189 resolve.
- **O código do descadastro** (256 bits) só para os avisos: não entra na conta nem mostra nada. Fica em texto no banco,
  porque vai em cada e-mail. Na tela, segue o cuidado do convite (fragmento, só na memória). O `POST /email/descadastrar`
  tem limite por IP.

## Cadeia de suprimentos e CI

| Verificação | Onde | Ferramenta (licença) |
|---|---|---|
| Dependências travadas | CI, `uv sync --locked` | uv (MIT OR Apache-2.0) |
| Vulnerabilidades conhecidas nas dependências travadas | CI, job "Dependências" | pip-audit 2.10.1 (Apache-2.0), banco do PyPI, sem conta |
| Segredos no histórico inteiro | CI, job "Segredos" | gitleaks 8.30.1 (MIT), binário conferido pelo SHA-256 da release |
| Segredos no push e no repositório | GitHub, ligado nas configurações | varredura de segredos e proteção no push (gratuitas em repositório público) |
| Análise estática | CI, CodeQL (Python e JavaScript) | CodeQL (gratuito em repositório público) |
| Boas práticas do repositório (#80) | `.github/workflows/scorecard.yml`, no push da `main` e toda semana: resultado no code scanning e nota pública em scorecard.dev, com selo no README. Usa só o `GITHUB_TOKEN`, sem token pessoal; por isso a verificação da proteção da `main` pode sair incompleta | OpenSSF Scorecard (Apache-2.0), action fixada pelo SHA, sem conta |
| Regras de segurança do bandit (`S`) | CI, no `ruff check` | ruff (MIT), já travado no `uv.lock`; sem dependência nova |
| Testes de segurança da API (XSS, CSRF, Host, corpo, números, injeção) | CI, `tests/test_seguranca_api.py` | pytest |
| Varredura dinâmica da API pelo OpenAPI | Local, antes de cada etapa (ADR 0011) | OWASP ZAP (Apache-2.0), imagem oficial `ghcr.io/zaproxy/zaproxy` |
| Tipos | CI, `mypy` com o plugin do Pydantic | mypy (MIT) |
| Cobertura mínima de 90% no `app/` | CI | coverage.py (Apache-2.0) |
| Cobertura do backend e da tela no PR e no README (#78) | CI, jobs "Cobertura no PR" (escreve só comentários) e "Cobertura nos selos do README" (só no push da `main`; grava a branch `selos`). Os dois leem apenas os totais e não instalam dependência | `@vitest/coverage-v8` (MIT) e roteiro próprio; o selo é desenhado pelo shields.io, que lê dois números públicos |
| Versão do uv do CI igual à do deploy | `.github/actions/instalar-uv`, que a lê do `deploy/api.Dockerfile` | uv (MIT OR Apache-2.0) |
| Título do PR em Conventional Commits (#75) | `.github/workflows/pr-titulo.yml`, com o token só de leitura e sem checkout | `amannn/action-semantic-pull-request` (MIT), fixada pelo SHA |
| Dependências do frontend travadas, sem scripts de instalação e com 7 dias de publicação | CI, `npm ci`; `frontend/.npmrc` | npm (Artistic-2.0) |
| Vulnerabilidades e assinaturas das dependências do frontend | CI, job "Frontend": `npm audit --audit-level=low` e `npm audit signatures` | npm, banco do registro público, sem conta |
| Dependências do Lighthouse CI (#79), num lock à parte em `frontend/lighthouse` | CI, job "Lighthouse": `npm ci`, `npm audit --audit-level=low` e `npm audit signatures` | npm, banco do registro público, sem conta |
| Regras de segurança da tela (XSS, CSP, endereços, segredos) | CI, job "Frontend": ESLint e `npm run seguranca` | ESLint (MIT) e roteiro próprio |
| Imagens base fixadas pelo digest (#176) | `deploy/*.Dockerfile`, `motores/*/Dockerfile` e o `cloudflared` do `deploy/compose.yml`: `imagem:tag@sha256:...`, com o digest do índice (vale para amd64 e arm64). Uma tag republicada não troca a imagem sem um PR | Docker; digests lidos do registro em 2026-12-15 |
| Atualizações | Dependabot semanal (Actions, uv, npm com espera de 7 dias, as imagens dos motores e as do deploy, tag e digest juntos) e alertas de segurança. As versões menores e as correções vêm num PR por grupo (#73); as maiores, uma por PR | GitHub |
| Auto-merge do Dependabot (#74) | `.github/workflows/dependabot-automerge.yml`: só npm, só correções e versões menores, e só depois de uma pessoa aprovar e dos checks exigidos passarem. O resto tem merge à mão, porque o Golden e o Ponta a ponta não são checks exigidos. O workflow não baixa nem roda código do PR | `dependabot/fetch-metadata` (MIT), fixada pelo SHA |
| Relato privado de vulnerabilidades | GitHub, ligado nas configurações (ver [SECURITY.md](../SECURITY.md)) | GitHub (recurso de repositório público) |

**Relato privado (ligado em 2026-11-25).** Segundo a documentação do GitHub ("Configuring private vulnerability reporting for a repository" e "Managing privately reported security vulnerabilities"):
- o relato não fica público;
- o GitHub avisa só os **administradores e gerentes de segurança** do repositório, e só se eles acompanham o repositório (todas as atividades ou "Security alerts") com as notificações ligadas;
- quem tem só permissão de escrita **não é avisado**: para o time acompanhar, cada pessoa precisa ser administradora ou ser adicionada ao aviso de segurança;
- aceito, o relato vira um rascunho de aviso de segurança, ainda privado.

As páginas lidas não falam de custo. O recurso é oferecido aos donos de repositórios públicos, e ligá-lo não exigiu contratar nada: o repositório não tem GitHub Advanced Security.

Não usamos a `gitleaks-action`: desde a v2 ela deixou de ser MIT e exige chave de licença para organizações.

**Varreduras.** A de 2026-12-15 (#181), no código inteiro e na borda, está em [varredura-de-seguranca-2026-12-15.md](varredura-de-seguranca-2026-12-15.md): nenhuma vulnerabilidade com confiança 8 ou mais. Ela pôs no ar o `/.well-known/security.txt` (RFC 9116), que aponta para o relato privado acima.

## Em aberto

- **Sem opção resistente a phishing.** O TOTP não é resistente a phishing, e o AAL2 completo do NIST pede oferecer uma (passkey). Fica como implementação futura ([ADR 0015](adr/0015-contas.md)).
- ~~O segredo do TOTP fica em texto no `contas.db`~~ **Resolvido na E6b:** cifrado com AES-256-GCM e a chave fora do banco (`CONTAAI_CHAVE_TOTP`, obrigatória no deploy), com o id da pessoa como dado associado; os segredos antigos são cifrados na subida ([ADR 0020](adr/0020-deploy.md)). Fica em aberto a troca da chave (não há comando para decifrar e cifrar de novo).
- **Quem sabe o e-mail consegue travar a conta** (risco aceito do bloqueio por conta, NIST SP 800-63B-4, §3.2.2). Desde a L3 (#180), a **espera** não alcança mais a dona onde ela já entrou: de uma origem conhecida, conta o par conta e origem. Ela ainda espera junto quando chega de uma rede nova, logo depois de a API reiniciar (as origens ficam só em memória) ou se divide a rede com quem ataca. O **bloqueio** em 100 falhas continua contando a conta inteira: qualquer pessoa que saiba o e-mail pode levá-la às 100 falhas e bloqueá-la. A espera crescente faz isso levar pelo menos cerca de 89 horas de tentativas (a soma das esperas da 5ª à 99ª falha, pelas constantes de `backend/app/contas/comum.py`), e o limite por IP atrasa mais. A dona da conta, então, só volta pelo administrador, que confere por outro canal que é ela e roda `python -m app.contas desbloquear <e-mail>` (no deploy, `docker compose -f deploy/compose.yml --env-file deploy/.env exec api python -m app.contas desbloquear <e-mail>`). Desde a L0 (#147), a checagem e a soma da falha ficam na mesma transação, antes de conferir a senha: uma rajada paralela não fura mais a espera.
- **O e-mail não é verificado** (decisão 2 do [ADR 0015](adr/0015-contas.md)). Quem cadastra primeiro fica com o e-mail, mesmo que não seja dele, e a dona só o recupera pelo administrador. O convite fica preso ao e-mail digitado pelo dono (`_convite_da_pessoa`, em `backend/app/contas/organizacao.py`), e esse e-mail não foi provado: quem tiver o link **e** uma conta cadastrada com o e-mail convidado aceita o convite. A proteção que sobra é o próprio link (256 bits, uso único, 7 dias). Verificar o e-mail no cadastro fica como implementação futura.
- **O alerta por e-mail não deve ser ligado antes da #189** ([ADR 0023](adr/0023-alerta-por-email.md)): com o e-mail sem verificação, quem cadastra o endereço de outra pessoa pode aceitar por ela.
- **Termos do NCSC** sobre a lista de senhas comuns não verificados (a licença MIT do SecLists foi lida).
- **A assinatura digital da NF-e não é conferida** (S3). O XML é lido como dado declarado por quem envia: sem conferir a assinatura XMLDSig nem a autorização na SEFAZ, um XML montado à mão entra como nota. O efeito fica no estado de quem importa (a própria organização, o próprio espaço ou a demonstração, que pede o token) e não alcança outra empresa. Conferir a assinatura fica como implementação futura ([ADR 0008](adr/0008-nfe-historico-e-alertas.md)).
- **Esgotar os espaços de avaliação:** criar um espaço não pede o token, para a banca testar sem combinar nada. Quem fizer muitos pedidos de IPs diferentes pode ocupar o teto (50, configurável) até eles vencerem. A demonstração compartilhada segue funcionando, e o 503 diz em quanto tempo abre vaga ([ADR 0010](adr/0010-espacos-de-avaliacao.md)).
- **Deploy (E6a, [ADR 0020](adr/0020-deploy.md)): resolvido em `deploy/`** e testado na máquina de desenvolvimento:
  - o SQLite num volume, com backup (`deploy/backup.sh`);
  - a API e o proxy sem root, com o sistema de arquivos só de leitura, `cap_drop: ALL` e `no-new-privileges`;
  - o corpo até 2 MB no proxy (413 acima disso);
  - `CONTAAI_DOCS_PUBLICA=false` na imagem da API;
  - o domínio público em `CONTAAI_HOSTS_PERMITIDOS` e em `CONTAAI_CORS_ORIGENS`, a partir do `deploy/.env`;
  - HSTS e a API em `/api` no proxy;
  - os cabeçalhos da tela gerados de `cabecalhosDeSeguranca` (`frontend/csp.ts`), com a CSP e o `frame-ancestors`;
  - o proxy sem log de acesso (sem o IP e sem o caminho com o CNPJ);
  - o `X-Forwarded-For` lido só da rede do proxy (o uvicorn com `FORWARDED_ALLOW_IPS`); o cabeçalho falso de quem chega é descartado pelo Caddy. Atrás do Quick Tunnel (plano B), o limite por IP continua por pessoa (S5): o túnel roda como um container do compose, num IP fixo que é o único em que o Caddy confia (`trusted_proxies`); a Cloudflare põe no fim do `X-Forwarded-For` o IP de quem se conectou a ela, e o uvicorn fica com o último IP que não é de proxy. Testado numa rede isolada (o Caddy e o uvicorn); o túnel aberto de verdade não foi testado;
  - o backup copia um banco por vez numa pasta temporária no volume `/dados` (no disco), e não no `/tmp` de 64 MB (S6).
  - a restauração (`deploy/restaurar.sh`, #178) roda com o usuário da API, sem root, aceita só os nomes de banco que o backup grava (um `../` ou um link recusa o arquivo inteiro), confere a integridade de cada banco e a chave do segundo fator antes de trocar, e guarda o estado atual ao lado (pasta só do dono) em vez de apagá-lo. Na troca, o `contas.db` sai por último e entra primeiro, e uma renomeação que falha desfaz as anteriores; se o container morrer no meio, a API fica parada para conferir à mão, em vez de subir e apagar bancos de organização como órfãos. Ensaiada em 2026-12-15 (`deploy/LEIA-ME.md`).
- **Restaurar um backup desfaz as exclusões feitas depois dele** (#178). A conta excluída a pedido da pessoa (LGPD, art. 18 VI) volta com a senha e o segundo fator antigos, e entra (visto no ensaio de 2026-12-15). O `restaurar.sh` avisa quantas contas voltaram, só pelo número, mas não há comando de administração para excluí-las de novo nem registro das exclusões para refazê-las. Também voltam as sessões do backup ainda não vencidas, mesmo as encerradas depois, e as senhas trocadas depois. Os backups ficam no disco da própria máquina: sem uma cópia fora dela, não cobrem a perda da máquina ([deploy/LEIA-ME.md](../deploy/LEIA-ME.md), "Backup e restauração").
- **Os artefatos do Maven dos motores não têm checksum nosso** (#176). O código da Receita é fixado pelo SHA do commit e as imagens base pelo digest, mas o build dos motores baixa do Maven Central, sem conferir contra um valor guardado aqui: o próprio Maven (3.9.5) e o `maven-wrapper.jar` (3.2.0), pelos endereços do `.mvn/wrapper/maven-wrapper.properties` da Receita, que não traz `distributionSha256Sum` nem `wrapperSha256Sum` (lido nos commits fixados `32df719` e `f90b652`), e as dependências do `pom.xml`. O checksum que o Maven confere vem do mesmo servidor que o arquivo, então não protege se o servidor ou o caminho até ele for comprometido. O que limita o risco: o `make golden` confere os motores contra as respostas gravadas, e o motor roda numa rede sem saída para a internet. Fica para depois: acrescentar no build os `*Sha256Sum` do wrapper e travar as dependências (o recurso de checksums confiáveis do Maven Resolver parece servir, mas não foi conferido).
- **ESLint 9 em fim de vida** (desde 2026-08-06, sem correção de segurança). Fica por decisão do usuário até o `eslint-plugin-jsx-a11y` aceitar a 10; só roda no desenvolvimento e no CI ([ADR 0012](adr/0012-fundacao-do-frontend.md)).
- **Telemetria do FastAPI** (OpenTelemetry, no FastAPI 0.165): desligada no código. Ligar observabilidade na E6 é decisão nova, e a documentação dela diz que grava as mensagens das exceções, as pilhas e o corpo lido; sem filtro, isso contraria "os logs não guardam dado pessoal" ([ADR 0017](adr/0017-empresa-propria.md)).
- **Custo da IA real:** os preços por token foram conferidos na página oficial ([ADR 0019](adr/0019-contador-seletor-e-chat.md)); o custo por pergunta ainda não foi medido (precisa da chave e da bateria `pytest -m llm`). Desde 2026-11-30, o log da API grava o custo de cada pergunta respondida pela IA, e o gasto do dia tem teto em dólares. O preço de ler do cache no Haiku 5.5 é a regra geral da skill claude-api, não conferida na página de preços.
- **Prazo de guarda da Anthropic** e o erro exato do crédito pré-pago esgotado: não verificados na documentação ([ADR 0019](adr/0019-contador-seletor-e-chat.md)). Desde 2026-11-30, o adaptador trata como "sem crédito" também o 400 com "credit balance is too low", relatado numa issue do SDK da Anthropic; qualquer outra falha também faz o roteiro responder.
