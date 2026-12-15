# Varredura de segurança de 2026-12-15 (#181)

Repetição da revisão de 2026-12-12 (seus consertos são as issues #144 a #151, já na `main`), antes do lançamento. Código lido: a `main` em `00d37c5`. Resultado: **nenhuma vulnerabilidade com confiança 8 ou mais**. Uma correção entrou junto (o `security.txt`, que faltava no site). O resto são observações de endurecimento, listadas no fim, que não chegam a ser vulnerabilidade.

## Como foi feita

| Parte | Ferramenta | Alvo |
|---|---|---|
| API e motores (`backend/`, `motores/`) | agente `ecc:security-reviewer`, com o método e as exclusões do `/security-review` | o código inteiro, não um diff |
| Tela (`frontend/`) | agente `ecc:security-reviewer` | o código, a configuração do Vite e as páginas estáticas |
| Borda, contêineres e CI | agente `ecc:network-config-reviewer` | `deploy/`, `docker-compose.yml`, `iniciar.*`, `.github/` |
| Filtro de falsos positivos | um agente por achado, com as regras do `/security-review`; fica só o que tem confiança 8 ou mais | os achados das três partes |
| Perímetro (OWASP Top 10:2025) | skill `ecc:web-perimeter-owasp-2025-audit`, roteiro com `curl` só de GETs limitados | a pilha do deploy construída da `main`, numa rede e com nomes separados da pilha local, em `https://localhost:8543` |

**Contra a URL pública não rodou.** Em 2026-12-15 o endereço `contaai-demo.westus2.cloudapp.azure.com` resolvia, mas a conexão não respondia (tempo esgotado). Além disso, a máquina roda a versão `e8fefb9` e não a `main` (P12). A varredura do perímetro foi feita na mesma pilha (`deploy/compose.yml`, mesmo Caddyfile, mesmas imagens), na máquina de desenvolvimento. Repetir o roteiro contra a URL depois do P12 fica no `PENDENCIAS.md`.

**O plugin Claude Security não rodou.** O plugin Security Guidance já estava instalado e avisou durante o trabalho (um `curl -k` do roteiro, trocado pela CA da pilha). O Claude Security não estava instalado. Ele roda uma equipe de agentes que gasta tokens do plano, e instalá-lo pede um comando do usuário. Não houve custo em dinheiro.

## Resultado por área

**API e motores: nenhum achado.** Conferidos, entre outros:
- autenticação, sessão e segundo fator (`contas/servico.py`, `totp.py`, `cifra.py`, `senha.py`);
- o isolamento entre organizações, empresas, contadores e convites: toda rota passa por `exigir_empresa`, todas as consultas levam o CNPJ, e o banco é um por organização, com o id vindo da sessão;
- origem, Host e CORS (`api/middlewares.py`);
- SQL só com parâmetros, nomes de arquivo conferidos por expressão regular, nenhum `eval`, `pickle` nem `subprocess`;
- o leitor de NF-e (`nfe/leitor.py`) recusa DTD e entidades;
- os logs sem dado pessoal;
- `secrets` em todos os tokens.

**Tela: nenhum achado.** Conferidos:
- nenhum HTML montado com dados (o ESLint proíbe);
- links só de rotas fixas e download só da mesma origem;
- a CSP com Trusted Types;
- sem source maps no build, sem segredo no bundle;
- só um id sem dado pessoal no `localStorage`;
- o código do convite no fragmento, apagado depois de lido;
- `credentials: 'same-origin'` e `redirect: 'error'`.

**Borda, contêineres e CI: nenhum achado depois do filtro.** Conferidos:
- `admin off` e `trusted_proxies` no Caddy;
- a rede dos motores `internal`;
- `cap_drop: ALL`, `no-new-privileges` e usuário sem root;
- imagens fixadas por digest;
- workflows sem `pull_request_target`, com permissão mínima e Actions fixadas por SHA;
- o gitleaks conferido por SHA-256.

O único achado (a porta HTTP local em todas as interfaces) foi descartado pelo filtro e está nas observações.

**Perímetro, na pilha local:**

| Verificação (categoria OWASP 2025) | Resultado |
|---|---|
| `/.git/HEAD`, `/.git/config`, `/.env`, `/deploy/.env`, `/deploy/compose.yml`, lockfiles, `/.npmrc`, `/Caddyfile` (A01/A02) | 404 em todos |
| CORS com `Origin` de fora (A01) | sem `Access-Control-Allow-Origin`; a pré-checagem dá 400 |
| Sonda de `X-Forwarded-Host` e `X-Forwarded-Scheme` (A02) | nada refletido; o redirecionamento de `.html` é relativo; o proxy não tem cache compartilhado |
| Source maps e scripts de fora (A03/A08) | `.map` dá 404, nenhum `sourceMappingURL`, nenhum script externo |
| HSTS, CSP e cabeçalhos (A04/A05) | HSTS de um ano; CSP sem `unsafe-inline` nem `unsafe-eval`, com `object-src` coberto por `default-src 'none'`, `base-uri 'none'` e `frame-ancestors 'none'`; `nosniff`, `DENY`, `no-referrer`; HTTP leva a HTTPS (308) |
| `robots.txt`, `llms.txt`, `sitemap.xml` (A06) | no ar; a API fora dos buscadores |
| `/.well-known/security.txt` (A09/A10) | **faltava (404)**: corrigido neste PR |
| Erros (A10) | o 404 da API tem 55 bytes, sem pilha nem caminho; `/api/docs`, `/api/openapi.json` e `/api/redoc` dão 404; `TRACE` dá 405 |
| `Content-Length` com dígito Unicode (dúvida da revisão da API) | o Caddy recusa com 400 antes da API; nenhum erro no log |

Não verificáveis pelo perímetro, e cobertos só pela leitura do código acima: controle de acesso por objeto, ciclo da sessão, injeção e lógica de negócio. O que não foi visto de jeito nenhum: as configurações do GitHub (proteção de branch e de tag) e da VM da Azure (NSG, `sshd`).

## Correção feita

- `frontend/public/.well-known/security.txt` (RFC 9116): contato pelo relato privado do GitHub, política no `SECURITY.md`, `Expires` em 2027-12-01. O teste `src/shell/securityTxt.test.ts` falha quando ele vence. O e2e `publicas.spec.ts` confere que o arquivo está no ar e que os arquivos do repositório dão 404.

## Observações (não são vulnerabilidade)

1. **A porta HTTP do modo "só na sua máquina" abre em todas as interfaces** (`deploy/compose.yml:96-98`, com os `iniciar.*`). Outra máquina da rede alcança a instalação local e o chat. Se a pessoa ligou a própria chave da IA, ela gasta o crédito até a cota (3 por pessoa por dia, US$ 0,40 por dia). O filtro descartou o achado: é gasto com teto e não dá acesso a mais nada. O conserto seria um IP de publicação configurável, com os scripts gravando `127.0.0.1`. Isso só vale para instalação nova e tira o acesso pelo celular na mesma rede.
2. **Um `Host` que não é o do site recebe 200 vazio com `Server: Caddy`** (o padrão do Caddy quando nenhum site casa). Nada chega à API. Responder 421 ou fechar a conexão esconderia o servidor.
3. **`Via: 1.1 Caddy` nas respostas da API.** Diz qual é o proxy.
4. **Sem `Permissions-Policy`.** A tela não usa câmera, microfone nem localização. Negar os três seria uma trava a mais.
5. **O cabeçalho `X-ContaAI-Espaco` com sessão de conta** faz o chat contar na cota da demonstração, por IP, e não na da conta (`backend/app/api/rotas/agente.py:77`). É limite de uso, e o teto em dólares segura o gasto.

As cinco ficam no `PENDENCIAS.md` (C19).
