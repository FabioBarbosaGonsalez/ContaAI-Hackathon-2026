# Deploy do ContaAI

Os dois motores, a API e o proxy (Caddy, com a tela) numa máquina só, com Docker Compose. A escolha da hospedagem está em [docs/plano-v2.1.md](../docs/plano-v2.1.md), seção "E6-0".

| Arquivo | O que faz |
|---|---|
| `compose.yml` | Os 4 serviços, as duas redes (a dos motores sem internet) e os volumes |
| `api.Dockerfile` | A API no modo real, sem root, com o sistema de arquivos só de leitura |
| `web.Dockerfile` | O build da tela e o Caddy, sem root |
| `Caddyfile` | HTTPS, HSTS, `/api` para a API, o HTML próprio de cada página pública, o `index.html` nas rotas da tela (com `X-Robots-Tag: noindex` nas telas do app) e 404 no resto, 301 de `/termos.html` e da barra final para o endereço da página, compressão e cache da tela, limite de corpo e sem log de acesso |
| `.env.example` | As variáveis do deploy (copiar para `deploy/.env`, que fica fora do git) |
| `backup.sh` | Cópia consistente dos bancos, sem parar a API |
| `restaurar.sh` | Põe um backup no lugar, com o estado atual guardado ao lado (seção "Backup e restauração") |

## Onde está no ar

Desde 2026-11-30, em **https://contaai-demo.westus2.cloudapp.azure.com**: uma VM **Standard_B2s** (2 vCPU, 4 GB, x86, Ubuntu 24.04) na **Microsoft Azure**, região West US 2, pela assinatura Azure for Students (crédito, sem cartão). A Oracle Cloud ficou de fora porque o cadastro pedia CNPJ. O nome é o rótulo DNS grátis do IP público (estático), no lugar do DuckDNS.

O que foi preciso na Azure, além do passo a passo abaixo:
- **Cota:** a assinatura de estudante veio sem cota para as famílias B-series v2 em East US. A `Standard_B2s` (família BS) tinha cota em West US 2, mas só aparece com a **rede acelerada desligada**.
- **Portas:** no NSG da placa de rede, 22, 80 e 443 de entrada. A imagem Ubuntu da Azure não tem firewall local bloqueando.
- **Swap de 4 GB** e o Docker instalados pelos dados personalizados (cloud-init) no primeiro boot.
- **Desligamento automático desligado.**
- **SSH:** redes que bloqueiam a porta 22 na saída (como o Wi-Fi da PUC-Campinas) não chegam na VM; use outra rede ou um `Port 2222` a mais no `sshd` e no NSG.

## Antes: o que precisa de uma pessoa

1. **A máquina.** A recomendada é a Oracle Cloud Always Free, com Ampere A1 (ARM). Ela pede cartão de crédito para verificação, e o cadastro é da pessoa dona da conta.
   - Escolher a região principal com cuidado: ela não muda depois.
   - Criar a máquina **dentro do grátis**: no máximo 2 OCPU e 12 GB no total. Sugestão: 1 OCPU e 6 GB. Com 6 GB, os cerca de 2 GB de uso deixam a memória acima dos 20% da regra de ociosidade da Oracle.
   - Liberar as portas 80 e 443 (TCP) na rede da máquina e no firewall do sistema.
   - Não fazer upgrade para conta paga.
2. **O nome.** Um subdomínio grátis no DuckDNS (por exemplo, `contaai-demo.duckdns.org`) apontando para o IP público da máquina.
3. **Os segredos,** só no `deploy/.env` do servidor: a chave que cifra o segredo do segundo fator (`CONTAAI_CHAVE_TOTP`, obrigatória; guardar uma cópia fora do servidor), o token da demonstração (`CONTAAI_TOKEN_DEMO`, também obrigatório: sem ele, o deploy não sobe) e a chave do Claude do time (`CONTAAI_LLM_PROVEDOR=claude` e `CONTAAI_LLM_CHAVE`), que é o padrão no servidor do time (seção "A IA com a chave do time").

**Não verificado:** os nomes das telas e das opções no painel da Oracle (este passo a passo não os cita), se o IP público da máquina grátis muda ao reiniciar e o build dos motores em ARM64 (`docker buildx`) até o fim numa máquina ARM.

## Subir no servidor

```sh
git clone <repositório> contaai && cd contaai
cp deploy/.env.example deploy/.env
# Editar deploy/.env:
#   CONTAAI_ENDERECO=contaai-demo.duckdns.org
#   CONTAAI_DOMINIO=contaai-demo.duckdns.org
#   CONTAAI_ORIGEM=https://contaai-demo.duckdns.org
#   CONTAAI_PORTA_HTTP=80
#   CONTAAI_PORTA_HTTPS=443
#   e os segredos (ver os comentários do arquivo)
chmod 600 deploy/.env
CONTAAI_COMMIT=$(git rev-parse --short HEAD) docker compose -f deploy/compose.yml --env-file deploy/.env up -d --build
docker compose -f deploy/compose.yml ps        # os quatro "healthy" (o túnel, se ligado, "running")
```

Depois de subir, rodar os testes de ponta a ponta contra o domínio (de qualquer máquina com o repositório):

```sh
cd frontend && npm ci && npx playwright install chromium
CONTAAI_E2E_URL=https://<domínio> npm run e2e
```

A primeira subida demora: os motores são compilados pelo Maven (no computador do time, de 5 a 10 minutos; numa máquina ARM, **não medido**). Com o domínio apontando para a máquina e as portas abertas, o Caddy pede o certificado ao Let's Encrypt sozinho.

**Conferir:** `https://<domínio>/` abre a tela; `https://<domínio>/api/saude` mostra os dois motores com `"ok": true`; `https://<domínio>/api/docs` dá 404.

## A IA com a chave do time

No servidor do time, o chat usa a chave da API do Claude do time para todo visitante, sem token e sem cadastro. A chave fica só no `deploy/.env` do servidor: nunca no git (o repositório é público), no `iniciar.ps1`/`iniciar.sh` nem numa mensagem. Quem clona o repositório e roda na própria máquina não recebe a chave do time: usa o roteiro (sem IA) ou a própria chave.

O que segura o crédito (`app/agente/cota.py`), por dia de Brasília:

| Teto | Variável | Valor |
|---|---|---|
| Cada pessoa sem conta (o IP; no IPv6, o bloco /64) | `CONTAAI_COTA_CHAT_POR_PESSOA_POR_DIA` | 3 perguntas |
| Todos os visitantes sem conta juntos | `CONTAAI_COTA_CHAT_DEMO_POR_DIA` | 10 perguntas |
| Cada conta | `CONTAAI_COTA_CHAT_POR_DIA` | 10 perguntas |
| Todo mundo junto | `CONTAAI_COTA_CHAT_TOTAL_POR_DIA` | 50 perguntas |
| Todo mundo junto, em dólares | `CONTAAI_COTA_CHAT_ORCAMENTO_DIA_USD` | US$ 0,40 |
| Cada IP, por minuto | `CONTAAI_LIMITE_CHAT_POR_MINUTO` | 10 pedidos |

O teto que segura o crédito é o em dólares. O custo de cada pergunta é medido pelos tokens que a resposta da IA informa, pelo preço da página da Anthropic (`app/agente/custo.py`), e varia muito de uma pergunta para outra: contar perguntas não basta. O log da API grava o custo de cada pergunta, sem dado pessoal (`chat: custo US$ ...`), que é a medida real do P10.

**A conta para o crédito de US$ 1,29** (2026-11-30):
- **Custo por pergunta (estimativa, não medida):** no Sonnet 5.5 (US$ 2 por milhão de tokens de entrada e US$ 10 de saída), de US$ 0,015 a 0,05 numa pergunta comum, de 2 a 3 rodadas com uns 6 mil caracteres de instruções e ferramentas (medidos no código) e os resultados dos motores. O pior caso, 6 rodadas com o teto de 4.096 tokens de saída em cada uma, passa de US$ 0,25.
- **O crédito dá** de 25 a 85 perguntas comuns no Sonnet 5.5.
- **O teto em dólares do dia** é o crédito dividido pelos dias em que a demonstração precisa da IA: 1 dia, 1.20; **3 dias, 0.40 (o padrão)**; 5 dias, 0.25. Com 0.40, cabem de 8 a 26 perguntas comuns por dia, e o crédito dura pelo menos 3 dias, mesmo com o teto cheio todo dia.
- **3 por pessoa** deixa cada avaliador testar três das quatro perguntas de exemplo, e pelo menos 3 pessoas por dia antes de chegar ao teto da demonstração (10).
- **Para esticar o crédito:** `CONTAAI_LLM_MODELO=claude-haiku-5-5` custa 20 vezes menos por token (US$ 0,10 e US$ 0,50) e daria centenas de perguntas; a qualidade das respostas com ele **não foi medida**. Decisão do time.

Quando o crédito acaba, a API da Anthropic recusa os pedidos e o chat responde pelo roteiro, sozinho, com o aviso "A IA está fora do ar agora", e tenta a IA de novo uma hora depois. Antes de pôr a chave no servidor:
- conferir no Console da Anthropic que a recarga automática de crédito está **desligada** (se a conta tiver essa opção), para que acabar o crédito não vire cobrança no cartão;
- se quiser uma trava a mais, definir um teto de gasto na organização ou no workspace da chave (a [página de erros](https://platform.claude.com/docs/en/api/errors) diz que a API responde 400 ao chegar nele; o chat responde pelo roteiro nesse caso também);
- não usar a mesma chave em outra máquina: a pilha local com a chave gasta o mesmo crédito, e as cotas de cada instalação não se somam.

## O alerta por e-mail

O ContaAI avisa por e-mail quando uma nota de compra derruba a margem, só a quem aceitar em "Sua conta" ([ADR 0023](../docs/adr/0023-alerta-por-email.md)). Vem **desligado**: com `CONTAAI_SMTP_HOST` vazio, nada é enviado.

Antes de ligar em produção:

1. **Esperar a verificação do e-mail no cadastro** (#189). Sem ela, alguém pode cadastrar o endereço de outra pessoa e aceitar por ela.
2. **Escolher o serviço de e-mail,** conferindo o preço, o limite diário e se ele pede domínio próprio. Passar do plano gratuito pode gerar custo.
3. **Dizer o nome do serviço** no aviso (`backend/app/contas/aviso_email.py`, com uma versão nova, também em `frontend/src/telas/legal.ts`) e na página de privacidade, inclusive a transferência internacional, se ele ficar fora do Brasil.

Para ligar, preencha no `deploy/.env` as variáveis `CONTAAI_SMTP_*` e `CONTAAI_ENDERECO_PUBLICO` (o mesmo valor da `CONTAAI_ORIGEM`) e suba de novo. Faltando alguma, a API não sobe e o log diz qual. As falhas de envio aparecem no log da API só com o tipo do erro, sem o endereço.

Para desligar, esvazie `CONTAAI_SMTP_HOST` e suba de novo. Os aceites continuam gravados, e quem quiser ainda pode retirar o seu.

## Testar na máquina de desenvolvimento

O mais simples é o script da raiz, que cria o `deploy/.env` com os segredos e o HTTP local e sobe tudo: `powershell -ExecutionPolicy Bypass -File .\iniciar.ps1` no Windows, `sh iniciar.sh` no Linux e no macOS ([README](../README.md#como-testar)).

À mão, com o `deploy/.env` copiado do exemplo e a `CONTAAI_CHAVE_TOTP` e o `CONTAAI_TOKEN_DEMO` preenchidos:

```sh
CONTAAI_COMMIT=$(git rev-parse --short HEAD) docker compose -f deploy/compose.yml --env-file deploy/.env up -d --build
```

A tela fica em `https://localhost:8443`, com o certificado da CA interna do Caddy (o navegador avisa). O redirecionamento de `http://localhost:8088` aponta para a porta 443, e não para a 8443; no servidor, com as portas 80 e 443, ele fica certo.

**Se o navegador não abrir o HTTPS local,** use HTTP simples, só na sua máquina: no `deploy/.env`, `CONTAAI_ENDERECO=:80` e `CONTAAI_ORIGEM=http://localhost:8088`; suba de novo com o mesmo comando e abra `http://localhost:8088` (o Chrome aceita o cookie `Secure` da sessão em `localhost`). Os testes de ponta a ponta rodam com `CONTAAI_E2E_URL=http://localhost:8088`; os que conferem o HSTS continuam passando, porque o proxy manda o cabeçalho do mesmo jeito. No servidor público, é sempre HTTPS.

**IA real (gasta crédito):** `CONTAAI_LLM_PROVEDOR=claude` e a chave em `CONTAAI_LLM_CHAVE`, só no `deploy/.env`, que fica fora do git. `/api/saude` passa a mostrar `"chatComIa": true`.

## Plano B: a máquina do time, com o Quick Tunnel da Cloudflare

Sem conta e sem cartão, para o dia da banca. O endereço muda a cada vez que o túnel sobe, não tem garantia de disponibilidade e serve para testes ([documentação](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/)). O `cloudflared` é Apache-2.0.

O túnel roda como o serviço `tunel` do `compose.yml` (perfil `tunel`), e não instalado na máquina:

1. No `deploy/.env`: `CONTAAI_ENDERECO=:80` (o Caddy só em HTTP; a Cloudflare faz o HTTPS).
2. Subir tudo com o túnel: `docker compose -f deploy/compose.yml --env-file deploy/.env --profile tunel up -d --build`.
3. Ver o endereço: `docker compose -f deploy/compose.yml --env-file deploy/.env logs tunel` mostra um
   `https://<nome>.trycloudflare.com`.
4. No `deploy/.env`: `CONTAAI_DOMINIO=<nome>.trycloudflare.com` e `CONTAAI_ORIGEM=https://<nome>.trycloudflare.com`.
5. O mesmo comando do passo 2, sem o `--build`: a API lê o endereço novo; o container do túnel não muda, e o endereço
   continua o mesmo.

O limite por IP continua por pessoa: a Cloudflare põe no fim do `X-Forwarded-For` o IP de quem se conectou a ela, e o
Caddy só aceita esse cabeçalho do IP fixo do túnel (`172.28.0.254`, `trusted_proxies` no `Caddyfile`). Rodar o
`cloudflared` direto na máquina também funciona, mas aí todos chegam com o mesmo IP e os limites viram um só para todos
(5 espaços de avaliação por minuto para a banca inteira).

## Backup e restauração

```sh
sh deploy/backup.sh                                            # grava deploy/backups/contaai-<data>.tar.gz e guarda os 7 últimos
sh deploy/restaurar.sh deploy/backups/contaai-<data>.tar.gz    # põe um backup no lugar dos dados atuais
```

Agendar o backup uma vez por dia no `crontab` do servidor (a linha está no começo do `backup.sh`). O arquivo tem dados das contas (o e-mail, o hash da senha e o segredo do segundo fator, cifrado): fica no servidor, com permissão só do dono, e nunca vai para o git.

Duas coisas precisam ficar **fora do servidor**:

- **A `CONTAAI_CHAVE_TOTP`.** Sem ela, nenhum backup serve: o segredo do segundo fator está cifrado no `contas.db`, e a restauração recusa um backup que a chave do `deploy/.env` não decifra.
- **Uma cópia dos backups.** Os 7 ficam no disco da própria máquina: eles cobrem um erro ou um banco corrompido, mas não a perda da máquina. Onde guardar a cópia (cifrada) ainda não foi decidido.

### Restaurar no mesmo servidor

Para voltar a um backup depois de um erro ou de um banco corrompido:

```sh
sh deploy/restaurar.sh deploy/backups/contaai-<data>.tar.gz
```

O script:

1. confere o gzip do arquivo, antes de parar qualquer coisa;
2. para a API;
3. num container da imagem da API (o usuário `contaai`, sem root e sem outra imagem), extrai o backup numa pasta de preparo dentro do volume, aceitando só `contaai.db`, `contas.db` e `organizacoes/<id>.db`; exige o `contas.db` (sem ele, a API criaria um vazio e apagaria os bancos das organizações como órfãos); roda o `PRAGMA integrity_check` em cada banco; e confere que a `CONTAAI_CHAVE_TOTP` decifra o segundo fator do backup;
4. põe o estado atual em `/dados/.antes-da-restauracao-<data>/` (permissão só do dono; nada é apagado, nem o WAL dos bancos antigos, que não pode ficar ao lado do banco restaurado) e o backup no lugar. O `contas.db` atual sai por último e o do backup entra primeiro: numa parada no meio, nunca ficam bancos de organização sem o `contas.db` deles, que a API apagaria como órfãos. Se uma renomeação falhar, as anteriores são desfeitas;
5. sobe a pilha e espera ficar saudável.

Uma recusa nos passos 1 e 3, ou uma troca que falhou e foi desfeita, deixa os dados como estavam e sobe a API de novo. Se o container morrer no meio da troca (ou a troca não puder ser desfeita), a API **fica parada**, com a mensagem "restauração INTERROMPIDA" ou "PAROU NO MEIO DA TROCA": conferir à mão as pastas `.antes-da-restauracao-*` e `.restauracao-*` do volume antes de subir (a próxima restauração apaga as `.restauracao-*` que sobraram). Rodar uma restauração de cada vez. Os espaços de avaliação (`espacos/`) não estão no backup e ficam como estão (vencem em 2 horas).

Conferido o resultado, apagar a pasta de antes: ela tem dados pessoais, e o backup não a leva.

```sh
docker compose -f deploy/compose.yml --env-file deploy/.env exec api rm -rf /dados/.antes-da-restauracao-<data>
```

### Restaurar numa máquina nova

Se a máquina se perdeu:

1. Preparar a máquina nova como em "Subir no servidor", até o `deploy/.env`, com a **mesma** `CONTAAI_CHAVE_TOTP` da antiga. Usar o mesmo commit da antiga ou um mais novo: as migrações dos bancos rodam na subida da API e só andam para frente.
2. Copiar o backup para `deploy/backups/` (com `chmod 600`).
3. Construir as imagens, sem subir: `CONTAAI_COMMIT=$(git rev-parse --short HEAD) docker compose -f deploy/compose.yml --env-file deploy/.env build`.
4. `sh deploy/restaurar.sh deploy/backups/contaai-<data>.tar.gz`. O volume nasce vazio, e o script sobe a pilha inteira no fim.

### O que a restauração desfaz

Tudo o que mudou depois do backup volta ao que era:

- **Contas excluídas depois do backup voltam,** inclusive as excluídas a pedido da pessoa (LGPD, art. 18 VI), e entram de novo com a senha e o segundo fator antigos. O script avisa quantas contas ativas voltaram (só o número; se o `contas.db` atual não abrir, avisa que não deu para contar). Não há comando de administração para excluir uma conta: hoje, quem tem acesso ao servidor precisa avisar a pessoa para excluir de novo. O risco está em `docs/seguranca.md`, "Em aberto".
- Senhas trocadas e segundo fator refeito voltam ao antigo, e as sessões do backup que ainda não venceram voltam a valer, mesmo as que a pessoa encerrou depois.
- Quem parou de receber o alerta por e-mail depois do backup volta a constar como quem aceitou. Se o envio estiver ligado, o aviso volta a sair, e a pessoa precisa parar de novo (o link dos e-mails antigos continua valendo).
- Contas, organizações e dados criados depois do backup somem. O banco de cada organização nova fica na pasta de antes, até ser apagado.

### O ensaio (2026-12-15, #178)

Executado numa máquina de teste (primeiro com a versão inicial do script e de novo, caso a caso, com a final, depois da revisão de segurança e de código): Windows 11 com Docker Desktop 29.7.2 (Compose 5.4.0), a partir do commit `00d37c5` com o `restaurar.sh`, em pilhas separadas da que roda na máquina (outro nome de projeto, outra sub-rede e outros nomes de imagem). As contas foram criadas pela API, com o segundo fator, e "entra" quer dizer senha e código do aplicativo conferidos. **Não foi executado na VM da Azure** (Ubuntu): falta a chave SSH dela nesta máquina.

| Caso | Resultado |
| --- | --- |
| No mesmo servidor: uma conta criada antes do backup e outra depois | 10 s. A de antes entra; a de depois não existe mais (401); o banco da organização dela ficou na pasta de antes |
| Máquina nova: volume vazio, a mesma chave e o backup copiado | 43 s (sobe também os motores). A conta entra; o volume só tem os bancos do backup, sem `-wal` nem `-shm` |
| O `contas.db` atual corrompido (o motivo de restaurar) | Restaura; avisa que não deu para contar as contas que voltaram; a conta do backup entra |
| Conta excluída pela própria pessoa depois do backup | Volta e entra; o script avisou "1 conta(s) … voltaram" |
| Arquivo truncado | Recusado antes de parar a API |
| Um `../fora.db` dentro do arquivo | Recusado; nada foi gravado fora da pasta de preparo, que saiu |
| Sem o `contas.db` | Recusado |
| `contas.db` que não é um banco | Recusado no `integrity_check` |
| Outra `CONTAAI_CHAVE_TOTP` no `deploy/.env` | Recusado antes da troca; os dados ficaram como estavam, e a API voltou depois que a chave certa foi posta de volta no `deploy/.env` |
| `CONTAAI_CHAVE_TOTP` com menos de 32 caracteres | Recusado antes da troca, com a mensagem da chave |

Não exercitados: a troca que falha no meio e é desfeita, e o container morto durante a troca (seguem pelo código, sem ensaio). O comando de apagar a pasta de antes também não foi rodado no ensaio.

Desde então, o workflow "Ponta a ponta" (`.github/workflows/e2e.yml`) faz o backup e a restauração da pilha dos testes e confere que o retrato dos bancos (as linhas de cada tabela) sai igual.

## Logs

- **A API:** `docker compose -f deploy/compose.yml logs api`. O log de acesso leva o método, a rota-modelo (sem o CNPJ), o status e o tempo, sem o IP (`backend/app/api/registro.py`).
- **O Caddy:** não grava log de acesso (sem a diretiva `log`); só os avisos dele, como a emissão do certificado, e os erros, sem o pedido (nem o IP, nem o caminho, nem a query).
- **Rotação:** o driver `local` do Docker, com até 3 arquivos de 10 MB por container (`compose.yml`).

## Atualizar

```sh
git pull
CONTAAI_COMMIT=$(git rev-parse --short HEAD) docker compose -f deploy/compose.yml --env-file deploy/.env up -d --build
```

Os volumes (`dados`, `caddy_dados` e `caddy_config`) ficam. Antes de atualizar, rodar o backup.
