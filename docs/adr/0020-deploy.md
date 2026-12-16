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
   do Vite) e devolve o `index.html` nas rotas da tela. Desde a L2 (#168–#170), comprime a tela (zstd e gzip; a API
   não, por causa do BREACH), devolve 404 de verdade (com `frontend/public/404.html`) para o caminho que a tela não
   tem e põe o cache imutável só nos arquivos de `/assets` que existem; a lista das rotas no `Caddyfile` é conferida
   contra `frontend/src/shell/rotas.ts` pelo teste `proxy.test.ts`.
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
   do SQLite, sem parar a API, um por vez e no volume `/dados` (não no `/tmp` de 64 MB; S6), num `.tar.gz` em `deploy/backups/` (fora do git) e guarda os 7 últimos. A restauração
   é o `deploy/restaurar.sh` (L3, #178): confere o arquivo, os nomes, a integridade de cada banco e a chave do segundo
   fator antes de trocar, e guarda o estado atual ao lado em vez de apagá-lo. Ensaiada em 2026-12-15 (no mesmo
   servidor, numa máquina nova e nos casos de recusa, no `LEIA-ME`) e repetida pelo workflow "Ponta a ponta".
10. **O plano B** é a máquina do time atrás do Quick Tunnel da Cloudflare (`cloudflared`, Apache-2.0), com o Caddy em
    HTTP (`CONTAAI_ENDERECO=:80`). O endereço muda a cada vez e serve para testes; o ContaAI não usa SSE, que o Quick
    Tunnel não aceita. **Revisão por funcionalidade, S5 (2026-11-29):** o `cloudflared` roda como o serviço `tunel` do
    compose (perfil `tunel`, imagem `cloudflare/cloudflared:2026.11.0`), no IP fixo `172.28.0.254`, o único em que o
    Caddy confia para ler o `X-Forwarded-For`; assim o limite por IP continua por pessoa atrás do túnel. Antes, com o
    `cloudflared` na máquina, todos chegavam com o mesmo IP e os limites viravam um só para todos (5 espaços por
    minuto para a banca inteira).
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

## Revisão da E6b: o endurecimento (2026-11-28)

### Decisões

1. **O segredo do segundo fator cifrado** (`backend/app/contas/cifra.py`). O ADR 0015 deixou o segredo do TOTP em texto
   no `contas.db`, protegido só pelo acesso ao arquivo, e a cifra para o deploy. Com o backup diário, o arquivo sai do
   container, e quem o copiasse geraria os códigos de todo mundo.
   - AES-256-GCM da `cryptography` 50.0.2 (Apache-2.0 ou BSD-3-Clause; a `cffi` que ela usa é MIT-0), publicada em
     2026-09-30, sem vulnerabilidade registrada no PyPI.
   - A chave vem de `CONTAAI_CHAVE_TOTP` (pelo menos 32 caracteres), derivada pelo HKDF-SHA256 com um rótulo deste
     uso. O nonce é aleatório, de 96 bits, por segredo. O id da pessoa vai como dado associado: o segredo de uma linha
     copiado para outra não decifra.
   - O formato leva o prefixo `v1:`. Na subida, com a chave, os segredos em texto são cifrados. Sem a chave e com
     algum segredo cifrado, ou com a chave errada, a API não sobe (em vez de falhar na entrada de cada pessoa).
   - No deploy, a chave é obrigatória (`deploy/compose.yml`). No desenvolvimento e nos testes, sem ela, o segredo
     fica em texto, como antes.
   - **Fica em aberto:** trocar a chave (não há comando para decifrar e cifrar de novo).
2. **O 503 do provedor de IA sem configuração com frase fixa.** O ADR 0019 registrou que o `detail` citava
   `CONTAAI_LLM_CHAVE` e o `backend/.env`. Agora quem usa recebe "O chat com IA não está configurado neste servidor.",
   e o motivo vai para o log (`contaai`, nível ERROR). A tela já mostrava uma frase própria; a fixture
   `c3b-erro-chat-ia-503.json` foi atualizada.

### Verificação

- `tests/test_cifra_totp.py` (9 testes): cifrado com a chave e a entrada funcionando, em texto sem ela, a migração na
  subida, a recusa sem a chave e com a chave errada (sem citar a chave), o segredo trocado de pessoa, o nonce próprio,
  a chave curta e a leitura da configuração. Duas mutações à mão (sem o dado associado; sem a migração) foram pegas.
- Na pilha do deploy, uma conta criada e ativada pela API gravou o segredo como `v1:...` no `contas.db`.
- **OWASP ZAP 2.17.0** (`zap-api-scan.py`, varredura ativa pelo `openapi.json`) contra a API da pilha do deploy, pela
  rede do proxy, com o Host trocado para `127.0.0.1`: 0 FAIL, 0 WARN e 119 PASS.
- `pip-audit` 2.10.1 nas dependências travadas: nenhuma vulnerabilidade conhecida. Backend com 811 testes, ruff, format
  e mypy; tela com 745 testes, lint, tipos, build e `npm run seguranca`. O contrato (`openapi.json`) não mudou.
- Efeito colateral conferido: o teste do provedor desconhecido esperava as opções no `detail`; agora confere a frase
  fixa na resposta e as opções no log.

## Revisão da E6d: os testes de ponta a ponta (2026-11-28)

### Decisões

1. **O Playwright 1.65.1** (`@playwright/test`, Apache-2.0, de 2026-11-13), só no Chromium, contra a pilha do deploy
   (`deploy/compose.yml`): o navegador passa pelo Caddy, pela API e pelos dois motores de verdade, sem dublê.
   `npm run e2e` usa `https://localhost:8443`, e `CONTAAI_E2E_URL` aponta para a URL pública. O certificado só é
   ignorado em `localhost` (o da CA interna do Caddy); na URL pública, precisa valer.
2. **Um teste por vez:** os limites por IP da API (espaços, entrada e chat) valem para quem roda os testes.
3. **Os testes não deixam dados:** a conta criada pelo teste é excluída no fim, pela tela.
4. **Os erros do console fazem o teste falhar,** menos os 401 esperados, conferidos pelo endereço (`/api/conta` sem
   sessão e, no teste da conta, `/api/sessoes` depois da exclusão).
5. **O workflow "Ponta a ponta"** (`.github/workflows/e2e.yml`) sobe a pilha e roda os testes: à mão e nos PRs que
   mexem no deploy ou nos testes. Não é exigido pela proteção da main (o build dos motores leva minutos), como o
   Golden.

### O que os testes cobrem (`frontend/e2e/`, 12 testes)

- `publicas.spec.ts`: a página inicial leva à demonstração sem cadastro, com o aviso (P9) e as versões dos motores no
  rodapé; as rotas da tela abrem direto pelo endereço; a CSP, o HSTS e os cabeçalhos; `/api/saude` com os dois
  motores coerentes; `/api/docs` e `/api/openapi.json` com 404.
- `demonstracao.spec.ts`: o Painel (a margem por item e o VSN-047), o Catálogo com a explicação (a memória de cálculo
  do motor e a lei), o Regime, as Notas, o painel do contador e o chat (o roteiro responde com os números do motor, sem
  pedir o token: desde 2026-11-30 o chat não o pede, e `CONTAAI_E2E_TOKEN` saiu).
- `espaco.spec.ts`: no espaço, a nota 2 gera o alerta (11,19% contra o alvo de 15,00%) com o preço sugerido de R$ 3,97;
  aplicar o preço tira o alerta.
- `conta.spec.ts`: criar a conta (o TOTP calculado pelo teste a partir do segredo em texto), os 10 códigos de
  recuperação, o cookie da sessão `HttpOnly`, `Secure` e `SameSite=Strict`, sair, entrar de novo em duas etapas,
  excluir a conta e conferir que a senha certa já não entra.

### Verificação

- 12 de 12 testes passaram, em três rodadas seguidas, contra a pilha local do deploy. Lint, `tsc -b` (os testes entram
  no `tsconfig.node.json`) e a imagem do proxy construída de novo.
- O workflow "Ponta a ponta" passou no GitHub, nos PRs #39 e #40 (depois reunidos no #41).
- **Não verificado:** a rodada contra a URL pública (depende do deploy).

## Revisão da E6e: o checklist, a Privacidade e a varredura (2026-11-28)

1. **A Privacidade** resolve as três pendências que o [ADR 0016](0016-telas-de-entrada.md) deixou para a E6:
   - **os logs do servidor:** o proxy não grava log de acesso, e os logs técnicos giram por tamanho (até 3 arquivos de
     10 MB por serviço);
   - **as cópias de segurança:** uma por dia, ficam as 7 mais recentes; o que a pessoa exclui sai na hora dos dados em
     uso e, das cópias, em até 7 dias. "Sua conta" e "Configurações da empresa" diziam "na hora" e "de vez" e passaram
     a citar o prazo das cópias;
   - **o provedor de hospedagem** como operador (LGPD, art. 5º, VII). O nome entra quando o endereço público estiver no
     ar (lista interna de pendências, U5).
   Os números vêm de `REGRAS_DO_DEPLOY` (`frontend/src/telas/legal.ts`), e um teste os confere com
   `deploy/backup.sh` (`MANTER`) e `deploy/compose.yml` (`max-size` e `max-file`).
2. **O checklist da seção 21** do plano v2.0 está no [plano v2.1](../plano-v2.1.md), com a prova de cada item: quatro
   feitos e três que dependem do time (a URL pública, o vídeo e as respostas dos contadores).
3. **A varredura** acertou o README (o Status, a lista de documentos sem o ADR 0019, a linha do proxy na arquitetura),
   o `deploy/LEIA-ME.md` (faltava a `CONTAAI_CHAVE_TOTP`, que entrou na E6b), a tabela "Onde estamos" do plano e o
   inventário da tela.

**Verificação:** tela com 746 testes, lint e `tsc -b`; o inspetor da skill com 0 FAIL e 0 WARN na Privacidade (1440,
768 e 390 px), e a captura olhada.

## Revisão 2026-12-16: as imagens do Docker Hub pelo espelho no CI

**Contexto:** depois do merge do #252, o job "Docker Compose (validação)" falhou na main três vezes seguidas sem nada
ter mudado no deploy: o Docker Hub respondeu `429 Too Many Requests: too many failed login attempts for username or IP
address` ao pedir as imagens base (python, node, caddy). O Docker Hub limita os pedidos anônimos por IP, e os runners
do GitHub dividem IPs; o mesmo build tinha passado meia hora antes, no PR.

**Decisão:** os jobs que constroem imagens (o `compose` do `ci.yml`, o `e2e.yml` e o `golden.yml`) chamam antes a ação
`.github/actions/espelho-do-docker-hub`, que põe o `mirror.gcr.io` (o cache público do Google, gratuito) como
`registry-mirrors` no `/etc/docker/daemon.json` do runner. Os Dockerfiles e o `deploy/compose.yml` não mudam: as
imagens continuam fixadas pelo digest, e o digest garante que a imagem do espelho é a mesma do Docker Hub. Se o espelho
falhar, o Docker busca no Docker Hub, como antes. A VM não muda.

**Descartado:** entrar no Docker Hub com um token nos segredos do repositório (depende de uma conta do time e de um
segredo a mais para guardar e girar); trocar o `FROM` dos Dockerfiles pelo endereço do espelho (o deploy da VM passaria
a depender do Google).

**Verificação:** as seis imagens fixadas por digest (python, node, caddy, eclipse-temurin JDK e JRE, cloudflared)
respondem 200 no `mirror.gcr.io` com o digest exato (2026-12-16); o CI deste PR roda o build com o espelho.

