# Deploy do ContaAI

Os dois motores, a API e o proxy (Caddy, com a tela) numa máquina só, com Docker Compose. A escolha da hospedagem está em [docs/plano-v2.1.md](../docs/plano-v2.1.md), seção "E6-0".

| Arquivo | O que faz |
|---|---|
| `compose.yml` | Os 4 serviços, as duas redes (a dos motores sem internet) e os volumes |
| `api.Dockerfile` | A API no modo real, sem root, com o sistema de arquivos só de leitura |
| `web.Dockerfile` | O build da tela e o Caddy, sem root |
| `Caddyfile` | HTTPS, HSTS, `/api` para a API, o `index.html` nas rotas da tela, limite de corpo e sem log de acesso |
| `.env.example` | As variáveis do deploy (copiar para `deploy/.env`, que fica fora do git) |
| `backup.sh` | Cópia consistente dos bancos, sem parar a API |

## Antes: o que precisa de uma pessoa

1. **A máquina.** A recomendada é a Oracle Cloud Always Free, com Ampere A1 (ARM). Ela pede cartão de crédito para verificação, e o cadastro é da pessoa dona da conta.
   - Escolher a região principal com cuidado: ela não muda depois.
   - Criar a máquina **dentro do grátis**: no máximo 2 OCPU e 12 GB no total. Sugestão: 1 OCPU e 6 GB. Com 6 GB, os cerca de 2 GB de uso deixam a memória acima dos 20% da regra de ociosidade da Oracle.
   - Liberar as portas 80 e 443 (TCP) na rede da máquina e no firewall do sistema.
   - Não fazer upgrade para conta paga.
2. **O nome.** Um subdomínio grátis no DuckDNS (por exemplo, `contaai-demo.duckdns.org`) apontando para o IP público da máquina.
3. **Os segredos,** só no `deploy/.env` do servidor: a chave que cifra o segredo do segundo fator (`CONTAAI_CHAVE_TOTP`, obrigatória; guardar uma cópia fora do servidor), o token da demonstração (`CONTAAI_TOKEN_DEMO`, também obrigatório: sem ele, o deploy não sobe) e, se o chat for usar a IA real, a chave do Claude.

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
docker compose -f deploy/compose.yml --env-file deploy/.env up -d --build
docker compose -f deploy/compose.yml ps        # os quatro "healthy" ou "running"
```

Depois de subir, rodar os testes de ponta a ponta contra o domínio (de qualquer máquina com o repositório):

```sh
cd frontend && npm ci && npx playwright install chromium
CONTAAI_E2E_URL=https://<domínio> CONTAAI_E2E_TOKEN=<token da demonstração> npm run e2e
```

A primeira subida demora: os motores são compilados pelo Maven (no computador do time, de 5 a 10 minutos; numa máquina ARM, **não medido**). Com o domínio apontando para a máquina e as portas abertas, o Caddy pede o certificado ao Let's Encrypt sozinho.

**Conferir:** `https://<domínio>/` abre a tela; `https://<domínio>/api/saude` mostra os dois motores com `"ok": true`; `https://<domínio>/api/docs` dá 404.

## Testar na máquina de desenvolvimento

O mais simples é o script da raiz, que cria o `deploy/.env` com os segredos e o HTTP local e sobe tudo: `powershell -ExecutionPolicy Bypass -File .\iniciar.ps1` no Windows, `sh iniciar.sh` no Linux e no macOS ([README](../README.md#o-jeito-mais-fácil-um-comando)).

À mão, com o `deploy/.env` copiado do exemplo e a `CONTAAI_CHAVE_TOTP` e o `CONTAAI_TOKEN_DEMO` preenchidos:

```sh
docker compose -f deploy/compose.yml --env-file deploy/.env up -d --build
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
docker compose -f deploy/compose.yml --env-file deploy/.env up -d --build
```

Os volumes (`dados`, `caddy_dados` e `caddy_config`) ficam. Antes de atualizar, rodar o backup.
