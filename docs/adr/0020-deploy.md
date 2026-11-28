# ADR 0020: o deploy (E6)

- Status: aceito (E6a; a E6b e as próximas partes entram como revisões)
- Data: 2026-11-28
- Etapa: E6 do [plano v2.1](../plano-v2.1.md)
- Código: `deploy/` (`compose.yml`, `api.Dockerfile`, `web.Dockerfile`, `Caddyfile`, `.env.example`, `backup.sh` e
  `LEIA-ME.md`), `frontend/scripts/cabecalhos-do-proxy.mjs`, `.dockerignore` e o job `compose` do CI.

## Contexto

O plano v2.0 previa uma VM paga com Docker Compose. A pesquisa da E6-0 (plano v2.1) mediu os motores (cerca de
1,5 GB juntos) e recomendou a Oracle Cloud Always Free (Ampere A1, ARM), com um subdomínio grátis do DuckDNS. A conta
na Oracle e o subdomínio dependem de uma pessoa do time. Tudo o mais foi preparado e testado na máquina de
desenvolvimento.

As pendências do deploy estavam em [segurança](../seguranca.md): volume para o banco, containers sem root e só de
leitura, limite de corpo, `/docs` desligado, o domínio nos hosts e no CORS, HSTS, `/api` no proxy, os cabeçalhos da
tela, o `X-Forwarded-For` só do nosso proxy e o log do proxy sem dado pessoal.

## Decisões

1. **Uma máquina, quatro serviços** (`deploy/compose.yml`): os dois motores, a API e o proxy. É o desenho do plano
   v2.0, sem custo.
2. **O proxy é o Caddy 2.11.9** (Apache-2.0, imagem oficial `caddy:2.11.9-alpine`). Ele pede e renova o certificado do
   Let's Encrypt sozinho. Também serve a tela (o build estático), manda `/api` para a API sem o prefixo (como o proxy
   do Vite) e devolve o `index.html` nas rotas da tela.
3. **Os cabeçalhos da tela têm uma fonte só:** o build da imagem roda `frontend/scripts/cabecalhos-do-proxy.mjs`, que
   lê `cabecalhosDeSeguranca` de `frontend/csp.ts` (a mesma do `vite preview`) e grava o trecho que o `Caddyfile`
   importa. O HSTS (um ano, sem `includeSubDomains`) e a retirada do cabeçalho `Server` ficam no `Caddyfile`.
4. **Duas redes.** Os motores (sem autenticação) ficam na rede `motores`, interna, sem saída para a internet e sem
   porta publicada. A API está nela e na `borda`, junto com o proxy. A API precisa da `borda` para sair para a API do
   Claude.
5. **O IP de quem chega.** Pela documentação do `reverse_proxy`, o Caddy ignora os `X-Forwarded-*` de clientes fora de
   `trusted_proxies` (aqui não há nenhum) e define o próprio. O uvicorn roda com `--proxy-headers` e só aceita o
   cabeçalho da sub-rede da `borda` (`FORWARDED_ALLOW_IPS=172.28.0.0/24`). Testado: 12 pedidos de entrada com
   `X-Forwarded-For` diferentes levaram 429 a partir do 11º (o limite é 10 por minuto).
6. **Sem log de acesso no proxy.** O `Caddyfile` não tem a diretiva `log`. O log de acesso é o da API, sem o IP e com
   a rota-modelo no lugar do CNPJ (ADR 0017, etapa 7). Os logs do Docker giram em 3 arquivos de 10 MB.
7. **Sem root e só leitura.** A API roda como `contaai` (uid 999) e o Caddy como `caddy` (uid 100). Os dois têm
   `read_only`, `/tmp` em tmpfs, `cap_drop: ALL` e `no-new-privileges`; o Caddy ganha só o `NET_BIND_SERVICE`. O
   estado fica nos volumes `dados` (os SQLite) e `caddy_dados` (os certificados).
8. **Limites.** O corpo vai até 2 MB no proxy (a NF-e é de até 1 MB). A memória fica em 1 GB por motor (com 768 MB o
   golden passa), 768 MB para a API e 256 MB para o Caddy.
9. **O banco continua no SQLite** (decisão B da E6). O backup (`deploy/backup.sh`) copia cada banco com a API de backup
   do SQLite, sem parar a API, num `.tar.gz` em `deploy/backups/` (fora do git) e guarda os 7 últimos. A restauração
   do `LEIA-ME` foi testada.
10. **O plano B** é a máquina do time atrás do Quick Tunnel da Cloudflare (`cloudflared`, Apache-2.0), com o Caddy em
    HTTP (`CONTAAI_ENDERECO=:80`). O endereço muda a cada vez e serve para testes; o ContaAI não usa SSE, que o Quick
    Tunnel não aceita.
11. **O CI** valida o `deploy/compose.yml` e constrói as imagens da API e do proxy em todo PR.

## Verificação (2026-11-28, na máquina de desenvolvimento)

- A pilha subiu com o `.env` de exemplo; os quatro serviços com saúde ok.
- Em `https://localhost:8443`: a tela com a CSP, o `frame-ancestors`, o HSTS e o `X-Frame-Options`; `/api/saude` com os
  dois motores coerentes; `/api/docs` com 404; o HTTP com 308 para o HTTPS; 3 MB no corpo com 413.
- **ARM64:** as imagens dos dois motores foram construídas com `docker buildx --platform linux/arm64` (emulado), e o
  golden passou inteiro contra elas (54 testes, em 5 min 18 s, com a emulação).
  As imagens da API e do proxy também foram construídas em `linux/arm64`, e o app importa nelas.
- **Logs no container:** `LANG=C.UTF-8` e a saída em UTF-8 (a pendência do ADR 0017 sobre a codificação). O log de
  acesso sai sem o IP; uma rota desconhecida aparece como `-`.

## Não verificado

- A subida numa máquina ARM de verdade e o tempo do build lá.
- Os nomes das telas e das opções no painel da Oracle; se o IP público da máquina grátis muda ao reiniciar.
- A emissão do certificado do Let's Encrypt para o subdomínio do DuckDNS (precisa do domínio apontando para a máquina).
