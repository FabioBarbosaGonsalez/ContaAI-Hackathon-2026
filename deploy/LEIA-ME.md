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
sh deploy/backup.sh       # grava deploy/backups/contaai-<data>.tar.gz e guarda os 7 últimos
```

Agendar uma vez por dia no `crontab` do servidor (a linha está no começo do roteiro). O arquivo tem dados das contas: fica só no servidor (ou numa cópia cifrada fora dele) e nunca vai para o git.

Para restaurar:

```sh
docker compose -f deploy/compose.yml --env-file deploy/.env stop api
docker run --rm -v contaai-deploy_dados:/dados -v "$PWD/deploy/backups:/b:ro" python:3.12.16-slim \
  sh -c 'tar -xzf /b/contaai-<data>.tar.gz -C /dados && rm -f /dados/*.db-wal /dados/*.db-shm \
         /dados/organizacoes/*.db-wal /dados/organizacoes/*.db-shm && chown -R 999:999 /dados'
docker compose -f deploy/compose.yml --env-file deploy/.env start api
```

O `999:999` é o usuário `contaai` da imagem da API (`docker compose -f deploy/compose.yml exec api id` confirma).

## Logs

- **A API:** `docker compose -f deploy/compose.yml logs api`. O log de acesso leva o método, a rota-modelo (sem o CNPJ), o status e o tempo, sem o IP (`backend/app/api/registro.py`).
- **O Caddy:** não grava log de acesso (sem a diretiva `log`); só os avisos dele, como a emissão do certificado.
- **Rotação:** o driver `local` do Docker, com até 3 arquivos de 10 MB por container (`compose.yml`).

## Atualizar

```sh
git pull
CONTAAI_COMMIT=$(git rev-parse --short HEAD) docker compose -f deploy/compose.yml --env-file deploy/.env up -d --build
```

Os volumes (`dados`, `caddy_dados` e `caddy_config`) ficam. Antes de atualizar, rodar o backup.
