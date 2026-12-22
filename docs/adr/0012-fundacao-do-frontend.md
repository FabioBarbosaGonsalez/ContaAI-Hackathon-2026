# ADR 0012: fundação do frontend

- Status: aceito
- Data: 2026-11-25
- Etapa: E5 (PR 2 dos três aprovados no ADR 0011: a fundação do frontend)
- Código: `frontend/` (projeto, `csp.ts`, `scripts/checar-seguranca.mjs`, `src/api/`, `src/sessao/`, `src/estilo/` e `src/shell/`), `.github/workflows/ci.yml`, `.github/dependabot.yml`, `Makefile` e `backend/tests/test_contrato.py`

## Contexto

O ADR 0011 dividiu a E5 em três PRs: o contrato do backend (feito), esta fundação e as telas com o portão da skill. A fundação foi feita em sete segmentos: projeto e CI, contrato tipado e cliente, espaço e modo, tokens e fontes, shell, segurança da tela e esta documentação.

Ela entrega tudo de que as telas precisam, menos as telas: as páginas mostram só o título e a frase "Esta tela entra na próxima etapa da interface".

### Decisões do usuário (2026-11-25)

1. **O ESLint fica na 9, por enquanto.**
   - A 9 está em fim de vida desde 2026-08-06 e não recebe mais correção de segurança (eslint.org/version-support).
   - Na 10, o `eslint-plugin-react` 7.37.5 e o `eslint-plugin-jsx-a11y` 6.10.2 não funcionam: os dois declaram aceitar o ESLint só até a 9.
   - O substituto das regras de React, `@eslint-react/eslint-plugin`, aceita a 10 e tem as regras de XSS.
   - A única cópia do jsx-a11y que aceita a 10 (`eslint-plugin-jsx-a11y-x` 0.2.0) traz uma dependência com vulnerabilidade moderada (GHSA-g3hv-75wg-m249) e reprovaria o `npm audit` do CI.
   - O ESLint só roda no desenvolvimento e no CI, nunca no navegador, e o `npm audit` acusa se aparecer vulnerabilidade nele. Migrar quando o jsx-a11y aceitar a 10.
2. **As mensagens de validação do backend vão ser traduzidas no backend, num PR separado, depois deste.** Hoje o `detail` do 422 vem em inglês, do Pydantic (ex.: "String should have at least 2 characters"). A tela mostra o `detail` como texto e destaca o campo pela lista `campos`, então não depende da tradução.
3. **Os sete segmentos vão num commit só.**

## Decisão

### S1: projeto e CI

- **Vite 8.3.8, React 19.3.1, TypeScript 5.9.3** (L8 do ADR 0011), Vitest 5.1.1, jsdom 31.0.1 e Testing Library, com TypeScript estrito (`noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`).
- **A tela roda em `127.0.0.1:3000`**, com `strictPort`, a origem liberada no CORS do backend.
- **`frontend/.npmrc`:**
  - `min-release-age=7`: só instala versões publicadas há mais de 7 dias, inclusive as transitivas. A opção foi conferida no código do npm 11 (`@npmcli/config`).
  - `save-exact`, `ignore-scripts` e `engine-strict`. Nenhum pacote do lock tem script de instalação.
  - Node `^24.15.0`, pelo jsdom.
- **O job `frontend` do CI roda:**
  - `npm ci` e `npm audit --audit-level=low`;
  - `npm audit signatures`, que confere a assinatura do registro de cada pacote;
  - a checagem dos tipos do contrato, lint, `tsc`, Vitest, build e a checagem de segurança (S6).

  O CodeQL de JavaScript, que já existia, passou a rodar.
- **O Dependabot ganhou o bloco do npm com `cooldown` de 7 dias.** O suporte do npm a `cooldown.default-days` foi conferido na tabela da documentação do GitHub ("NPM and Yarn").

### S2: contrato tipado e cliente

- **`src/api/esquema.gen.ts` é gerado de `docs/contrato/openapi.json`** pelo `openapi-typescript` 7.13.0 (`npm run contrato`).
  - O CI roda `npm run contrato:checar` (`--check`) e falha se os tipos ficarem atrás do contrato.
  - O gerador rodou com toda a rede do Node bloqueada e não tentou nenhuma conexão.
- **O cliente é o `openapi-fetch` 0.17.0**, embrulhado em `src/api/cliente.ts`. Toda requisição:
  - sai sem credenciais (`credentials: 'omit'`), sem Referer e sem cache. **Revisto na C1** ([ADR 0015](0015-contas.md)): `credentials: 'same-origin'`, com a API em `/api` pelo proxy do Vite;
  - recusa redirecionamento (`redirect: 'error'`);
  - tem tempo limite de 30 s.
- **`chamar()` devolve `{ dados, mock }` ou lança `ErroApi`**, com o tipo: resposta, rede, tempo, cancelado, entrada ou formato.
  - O corpo de erro só é aproveitado se tiver o formato da RFC 9457 (`src/api/problema.ts`).
  - Um corpo fora do formato (HTML de proxy, texto) nunca chega à tela; em seu lugar vai uma frase em português pelo status.
- **O endereço da API (`src/api/config.ts`)** é `127.0.0.1:8000` no desenvolvimento e `/api` no build (L11 do ADR 0011), ou `VITE_CONTAAI_API`. **Revisto na C1** ([ADR 0015](0015-contas.md)): `/api` também no desenvolvimento, pelo proxy do Vite.
  - Recusa `//host`, usuário e senha embutidos, consulta, fragmento, `javascript:` e http fora da máquina local.

**Achados, todos corrigidos com teste:**
- **`..` como id trocava a rota:** `/api/explicar/..` virava `/api/`. Agora o cliente só aceita parâmetros de caminho com letras, dígitos e hífen, o mesmo padrão de todos os parâmetros do contrato.
- **Referer na cópia da requisição:** pelo padrão Fetch, copiar uma `Request` com opções zera o referrer e a política de referrer. A cópia feita para o tempo limite repõe os dois.
- **`Retry-After`:** o `Date.parse` aceitava `"-5"` e `"1.5"` como datas. Agora só valem segundos ou a data IMF-fixdate (RFC 9110).

### S3: espaço e modo

- **O modo vem de `GET /saude`.** O espaço de avaliação só é oferecido no modo real (no mock, `POST /espacos` dá 501).
- **O id do espaço fica no `localStorage`**, para que uma segunda aba aberta pela banca use o mesmo espaço; o evento `storage` mantém as abas iguais.
  - Ele nunca vai ao endereço da página (docs/seguranca.md, item 5).
  - Só é aceito no padrão `^[0-9a-f]{32}$`.
  - A validade usa a duração que o servidor dá (`expiraEm − criadoEm`), contada no relógio do navegador, porque a resposta não traz a hora do servidor e o CORS não expõe o header `Date`. Um relógio local errado não muda a conta.
  - Um espaço vencido deixa de ser enviado mesmo se a aba ficou suspensa.
- **O token da demo fica só na memória da aba.** Recusa quebra de linha (injeção de header), caractere fora do ASCII visível e mais de 512 caracteres. Um 401 com token o apaga, para a tela pedir de novo.
- **O id do espaço e o token só vão às rotas que os declaram no contrato** (`src/api/rotas.ts`; um teste compara as listas com o `openapi.json`).
- **No 404 `/problemas/espaco-inexistente`, o espaço é marcado como vencido**, só se o id enviado ainda for o atual. A resposta atrasada de um espaço antigo não apaga o novo: há teste de corrida, e o teste de mutação confirmou que sem a checagem ele falha.
- **Verificado contra a API no modo real**, com os motores e um token de teste:
  - criar, conferir e usar o espaço;
  - restaurar dentro dele sem token;
  - 401 fora dele;
  - chat exigindo o token mesmo no espaço (até 2026-11-30, quando o chat deixou de pedir o token: ADR 0019);
  - espaço inexistente voltando à demonstração compartilhada.

### S4: tokens e fontes

- **`src/estilo/tokens.css` traz os valores do estilo `achromatic-ledger`** (`.taste-skill/app/direction.json`), com nomes em português. O `app.css` da skill não é copiado (L9 do ADR 0011).
- **Fundo `#f2f4f7` no lugar do `#f8f8f8` da folha:** é a troca que a própria folha sugere para um livro-caixa ("a blue-grey (#f2f4f7) for a ledger").
- **`--borda-campo: #8a8a8a`**, porque o `#d4d4d4` da folha dá cerca de 1,5:1 e a WCAG 2.2 (1.4.11) pede 3:1 na borda que identifica um campo.
- **O contraste é conferido em teste** pela fórmula da WCAG 2.2: texto 4,5:1; gráfico, foco e borda de campo 3:1. O par mais apertado é o texto suave no fundo elevado, com 4,59:1. Outro teste compara 33 tokens com o `direction.json`.
- **Geist e Geist Mono** (`@fontsource-variable` 5.3.0, SIL Open Font License 1.1, sem dependências) entram no build. Nada vem do Google Fonts ou de CDN.
  - Lidos com o fontTools: a Geist tem `tnum` (algarismos proporcionais por padrão), e a Geist Mono tem largura fixa de 600.
  - No Chrome, só os arquivos do alfabeto latino são baixados, e `tabular-nums` iguala "1111" e "0000" (33,61 px).
- **Desde o redesenho ([ADR 0021](0021-redesenho-vidro-perolado.md), #49), a Newsreader** (`@fontsource-variable/newsreader` 5.3.0, SIL Open Font License 1.1) entra no build para os títulos, com o eixo de tamanho óptico (`opsz`); o import está em `frontend/src/estilo/estilo.ts`. Também não vem de CDN.
- **Os números vão em Geist Mono** (L10 do ADR 0011). O lint da skill dá 4 WARN `mono`, a decisão do estilo, e 0 FAIL.

### S5: shell

- **Shell sem barra lateral:**
  - barra de 48 px no fundo da página;
  - coluna centrada de 1152 px, com a marca na borda esquerda da coluna;
  - os destinos Painel, Catálogo, Regime, Notas e Contador;
  - à direita, o modo e o espaço.
- **Abaixo de 900 px**, os destinos e o estado da sessão vão para um `<dialog>` modal de tela cheia, com links de 44 px.
- **A navegação é própria, com a History API**, sem biblioteca de rotas. O tipo `Caminho` só aceita as cinco rotas fixas (docs/seguranca.md, item 2).
  - A cada navegação, o foco vai para o h1 e o título da aba muda (não na primeira página).
  - O voltar do navegador funciona, e Ctrl+clique abre nova aba.
- **"Pular para o conteúdo"** é o primeiro Tab, e o foco tem contorno visível em tinta.
- **O rodapé traz o aviso legal (P9) e as versões dos motores em execução**, avisando motor fora do ar ou versão diferente da fixada.
  - O aviso é o mesmo texto de `AVISO_LEGAL` do backend; `backend/tests/test_contrato.py` confere a igualdade.
  - O Vite não deixa o teste da tela ler arquivos fora de `frontend/` com `?raw`, e abrir essa permissão valeria também para o servidor de desenvolvimento.
- **A sessão chega aos componentes por contexto** (`src/sessao/contexto.tsx`), e os testes passam instâncias próprias com um fetch falso.

**Achados, corrigidos:**
- **O aviso de `POST /espacos` é escrito para quem integra a API** (fala do header e do token) e esticava a barra. A tela mostra no lugar uma frase do ADR 0010: "Uma cópia própria dos dados fictícios. O que você mudar nela não afeta a demonstração compartilhada." Ela fica só para leitor de tela na barra (ligada ao botão) e visível na folha do celular.
- **O rodapé preso ao fim da janela** (`min-height: 100vh`) criava um vão vazio que o inspetor da skill reprovava (FAIL `blank-gap`). Foi retirado.
- **O `display` da `.botao-secundario` deixava o botão Menu visível no desktop.** Foi corrigido por especificidade.

### S6: segurança da tela

- **`frontend/csp.ts` é a fonte única da CSP.** Ela é a de docs/seguranca.md, mais `trusted-types 'none'`: nenhuma política do Trusted Types pode ser criada, e o React não precisa de nenhuma.
  - **No build**, um plugin do `vite.config.ts` põe a CSP num `<meta>` logo depois do `charset`, antes de todo script e estilo, porque uma CSP em `<meta>` só vale para o que vem depois dela. Sem o charset no lugar, o build falha.
  - **`frame-ancestors`** só vale no cabeçalho, porque o navegador o ignora no `<meta>`.
  - **O `vite preview`** manda `Content-Security-Policy`, `X-Content-Type-Options`, `Referrer-Policy` e `X-Frame-Options`, os cabeçalhos que o proxy da E6 deve repetir (`cabecalhosDeSeguranca`).
  - **`connect-src`** é `'self'`, mais a origem de `VITE_CONTAAI_API` se ela for absoluta.
- **O servidor de desenvolvimento do Vite fica sem CSP**, porque injeta script (React Refresh) e estilo embutidos.
- **O lint (`no-restricted-syntax`) barra:**
  - `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write` e `srcDoc`;
  - `href`/`src` montados de um valor (só o `Link` monta `href`);
  - o atributo `style`;
  - `import.meta.env` fora de `src/api/config.ts`.
- **`scripts/checar-seguranca.mjs` (`npm run seguranca`, no CI depois do build) busca os mesmos padrões no código e confere o `dist/`:**
  - a CSP do `<meta>` igual à de `csp.ts` e antes de todo recurso;
  - nenhum `<script>` sem `src` próprio, `<style>`, atributo `style` ou `on*=`;
  - nenhum mapa de código;
  - nenhum endereço absoluto além dos nomes de espaço XML e dos links de erro do React (texto, não requisição);
  - nenhum `127.0.0.1` ou `localhost` no build publicado.

  Pegou os 9 defeitos plantados para testá-lo.
- **Upload (item 7, `src/api/upload.ts`):** a tela confere antes de enviar.
  - Só `.xml`, com os tipos que `POST /nfe/importar` aceita, nem vazio nem acima de 1.000.000 bytes.
  - O backend continua decidindo (411, 413 e 415). O teste do backend confere que o limite e os tipos são os mesmos dele.

## Testes de segurança no navegador (2026-11-25)

O build foi servido pelo `vite preview` com os cabeçalhos e aberto no Chrome pelo protocolo DevTools. Na carga: nenhuma violação de CSP e nenhum erro no console, com as fontes e o CSS aplicados.

| Ataque | Resultado |
|---|---|
| `innerHTML` com `<img onerror>` | Bloqueado (Trusted Types, `TypeError`) |
| `insertAdjacentHTML`, `document.write` | Bloqueados |
| `<script>` com texto; `<script src>` de terceiro | Bloqueados |
| `eval`, `new Function`, `setTimeout` com texto | Bloqueados (`EvalError`/`TypeError`) |
| Criar uma política do Trusted Types | Bloqueado |
| Link `javascript:` | Não executou |
| `fetch` e imagem a um terceiro | Cancelados pela CSP antes de sair (`blockedReason: csp`) |
| `<style>` injetado | Não aplicado |
| Outra origem embutindo a tela num iframe | Recusado (`frame-ancestors 'none'`) |
| A API permitida (`connect-src`) | 200 |

O `eval` foi testado por um módulo da própria página, e não pelo console do DevTools, que o Chrome isenta da CSP. O iframe foi servido de outra origem de verdade (outra porta), e não de um `data:`.

## Consequências

- **No navegador vão** só React, React DOM, scheduler e openapi-fetch (MIT) e as fontes Geist (OFL-1.1), mais a Newsreader (OFL-1.1) desde o redesenho; desde a C2b, também a `uqr` e o zxcvbn-ts (revisão da C2b, no fim). As outras dependências são de desenvolvimento, todas com licença livre (MIT, Apache-2.0, ISC, BSD, MPL-2.0, BlueOak e CC-BY-4.0, esta só para os dados do caniuse-lite).
- **Testes:**
  - frontend: 191 (Vitest);
  - backend: 391, com cobertura de 96%; os dois novos conferem o aviso legal, o limite de upload e os tipos da tela contra os do backend.
- **O inspetor da skill (`inspect.mjs --app`)** dá 0 FAIL e 1 WARN (`hero-void`), a área vazia das páginas provisórias.
- **No Chrome, em 1440, 768 e 390 px:**
  - a página não rola para o lado, e a marca e o conteúdo dividem a borda esquerda;
  - nenhuma requisição vai a terceiros;
  - um espaço criado pela tela não põe o id no endereço, no texto nem no título.

### Em aberto

- **E6 (deploy):**
  - o proxy repete os cabeçalhos de `cabecalhosDeSeguranca` e serve `index.html` para as rotas da tela;
  - a API fica em `/api`;
  - entra HSTS.
- **PR 3 da E5:** as telas, com o portão da skill (P11, zero FAIL nas três larguras) e as regras de exibição de texto em cada uma. Dividido em 3a, 3b e 3c; o 3a está no [ADR 0013](0013-telas-painel-e-catalogo.md), e o 3b no [ADR 0014](0014-telas-notas-e-regime.md).
- **ESLint 10:** quando o `eslint-plugin-jsx-a11y` aceitar a 10.
- **Tradução das mensagens de validação no backend:** PR separado (decisão 2). **Resolvido:** revisão da E5 no [ADR 0009](0009-camada-http-e-erros.md).
- **O aviso de `POST /espacos`** segue escrito para quem integra a API. A tela não o mostra.

## Revisão de 2026-11-27: o que entrou no navegador com a C2b

A C2b ([ADR 0016](0016-telas-de-entrada.md)) pôs três bibliotecas no build, todas MIT, com o arquivo de licença no pacote e versões de pelo menos duas semanas:

| Biblioteca | Para quê | Como entra |
|---|---|---|
| `uqr` 0.1.3 (Project Nayuki e Anthony Fu) | A matriz do QR code do segundo fator, desenhada como SVG pela tela (`telas/QrCode.tsx`) | No arquivo principal |
| `@zxcvbn-ts/core` 4.2.0 e `@zxcvbn-ts/language-common` 4.1.3 | O medidor de força da senha (`telas/forcaDaSenha.tsx`) | Import dinâmico: só é baixado quando a pessoa digita a senha |

O build também leva duas dependências do zxcvbn-ts, achadas na verificação da C2b (`npm ls`) e até então fora dos docs: `fastest-levenshtein` 1.0.16 (do núcleo) e `@zxcvbn-ts/dictionary-compression` 3.0.1 (do dicionário). As duas são MIT, têm o arquivo de licença e não têm dependências próprias. O `@zxcvbn-ts/language-pt-br` ficou fora por causa da licença do dicionário (ODC-BY e uma lista da Wikipédia sem licença declarada; plano v2.1, C2b).

Desde a revisão da etapa 5 da C2b, o `build.license` do Vite gera `dist/licencas.md` com o aviso de cada biblioteca do build, como a MIT pede, e o `npm run seguranca` falha sem ele. A lista desse arquivo é a fonte: React, React DOM, scheduler, openapi-fetch, as fontes Geist (e, desde o redesenho, a Newsreader) e as cinco acima. O código das cinco não tem `fetch`, `XMLHttpRequest`, `WebSocket`, `eval` nem `new Function` (busca no `node_modules`, 2026-11-27); no build, só o arquivo principal tem `fetch`, o do cliente da API. A CSP não mudou.

## Revisão da L2 (#171): as telas internas sob demanda (2026-12-14)

Até aqui, todas as telas entravam num arquivo JS só. Desde a L2, as telas internas chegam sob demanda (`React.lazy`, `frontend/src/shell/telasSobDemanda.ts`): o Painel, o Catálogo, o Regime, as Notas, o Contador, Sua conta, os novos termos, a organização, o convite, o cadastro e as configurações da empresa e os clientes. Ficam no arquivo principal as páginas públicas (Início, Entrar, Criar conta, Termos e Privacidade), por onde quem chega entra, o Shell e o chat, que a barra mostra em várias páginas.

1. **O lugar da espera:** o `Suspense` fica dentro da barreira de erro de cada página (`Conteudo`, no `Shell.tsx`) e mostra o `Carregando` das telas (barras cinza; o leitor de tela ouve "Carregando…" depois de 500 ms). A barra, a lateral e o chat não esperam.
2. **O arquivo que não chega** (a conexão caiu, ou o site foi atualizado com a página aberta e o arquivo antigo saiu): a falha vira `FalhaAoCarregarTela`, e a barreira diz "Não foi possível carregar esta tela", com um botão para recarregar. O React guarda a falha, então só uma página nova tenta de novo.
3. **O foco depois de navegar:** a `Pagina` põe o foco no título a cada navegação, menos na primeira página aberta. Com a tela sob demanda, um clique antes de a primeira tela chegar já é uma navegação (`houveNavegacao`, em `navegacao.tsx`; a troca com `substituir` não conta).
4. **O CSS não mudou:** os estilos das telas (`conta.css`, `empresa.css`, `publicas.css`, `telas.css`) são importados pelo `Shell.tsx` no ponto em que as telas internas os traziam, e o CSS do build sai byte a byte igual ao de antes (o mesmo hash). A ordem dos arquivos no CSS é a ordem dos imports, e a cascata depende dela.
5. **O `fetch` fora do cliente da API:** o download da nota de exemplo (`Notas.tsx`, mesma origem) agora está no arquivo das Notas, e não no principal. Fora isso, a busca da revisão de 2026-11-27 vale: nenhum arquivo do build tem `XMLHttpRequest`, `WebSocket`, `eval` nem `new Function`.

| JS que a página baixa ao abrir | Antes | Depois |
|---|---|---|
| Sem compressão | 528,3 KB | 393,3 KB (−26%) |
| gzip | 150,7 KB | 118,3 KB (−21%) |
| brotli | 125,1 KB | 101,2 KB (−19%) |

Medido no `dist/` do `npm run build`, com os arquivos que o `index.html` carrega (o `<script>` e os `modulepreload`; o zxcvbn já era sob demanda e fica fora nos dois). Cada tela interna tem de 2,7 KB a 21,3 KB sem compressão.

**Verificação:** `tsc -b`, lint, 1028 testes do Vitest (5 novos, em `src/shell/sobDemanda.test.tsx`), `npm run seguranca` e a imagem do proxy construída e aberta no Chrome com a CSP do deploy: sem violação de CSP nem de Trusted Types; em Slow 3G, a espera aparece e o foco vai ao título quando a tela chega; sem rede, o aviso do item 2.

## Revisão da L2 (#172, #173, #174): conteúdo e SEO (2026-12-14)

1. **Um HTML por página pública** (#174). O `index.html` serve todas as rotas, e sem JavaScript (um buscador que não roda o código, a prévia de um link no WhatsApp) toda página dizia que era a inicial. O build gera `entrar.html`, `criar-conta.html`, `termos.html` e `privacidade.html` (`frontend/paginas.ts`, plugin `paginasPublicas` no `vite.config.ts`): cópias do `index.html` final, já com a CSP, em que mudam o título, a descrição, o canônico, as tags Open Graph e do Twitter e o corpo estático (o nome da página, a descrição e os links; o texto dos termos e da privacidade fica só na tela, para não ter duas fontes). Os dados estruturados (`SoftwareApplication`) ficam só na inicial, cujo endereço eles descrevem; a imagem da prévia é a mesma. Se o `index.html` perder uma das tags esperadas, o build falha em vez de sair com o cabeçalho da inicial.
2. **O proxy serve cada página na sua rota** (`deploy/Caddyfile`): um `handle` por página antes de `@rotas`, com e sem a barra final e sem diferenciar maiúsculas (o matcher `path` do Caddy). Pelo nome do arquivo (`/termos.html`, `/index.html`), um 301 leva à rota, para a mesma página não ter dois endereços. Descartado: um `map` com expressão regular, mais frágil, e `termos/index.html`, que faria o `file_server` redirecionar `/termos` para `/termos/`, contra o canônico e o sitemap.
3. **O canônico normalizado** (#173): minúsculas e sem a barra final, como a tela aceita o endereço; `/Termos/` dá `/termos`.
4. **"Como funciona" e "Por que confiar" na tela** (#172), com o mesmo texto do estático; `inicioEstatico.test.tsx` confere as duas cópias. Em "Por que confiar", só o que dá para conferir: as calculadoras oficiais, o código aberto, os testes de cada mudança (`.github/workflows`: CI e CodeQL em todo PR; referência e ponta a ponta nos que mexem nos motores ou no deploy) e os dados fictícios. O repositório é citado pelo nome, sem link: a checagem de segurança não aceita endereço de fora no HTML nem no código.

**Verificação:** `tsc -b`, lint, os testes do Vitest (`paginas.test.ts`, `proxy.test.ts`, `canonico.test.ts`, `inicioEstatico.test.tsx`), `npm run seguranca` (a CSP conferida nos cinco HTML), o Caddy 2.11.9 com o `Caddyfile` do deploy servindo o `dist/` (as quatro rotas, com barra e maiúsculas, os 301 e o 404) e o e2e novo de `publicas.spec.ts` contra ele. O JS inicial cresce 1,5 KB (0,4 KB em gzip) com o texto novo da inicial.

## Revisão da L2 (#79, #175): medição e SEO final (2026-12-14)

1. **Lighthouse CI em todo PR** (#79). Um job novo do CI ("Lighthouse") faz o build e mede as cinco páginas públicas do `dist/` com o `@lhci/cli` (Apache-2.0), no Chrome do runner e com o servidor estático do próprio lhci. SEO e acessibilidade abaixo de 100 deixam o check vermelho: as duas notas são determinísticas (não dependem do tempo de rede) e hoje são 100 nas cinco páginas, então qualquer queda é uma regressão de verdade. Boas práticas (96: sem a API, o `/api/saude` dá 404 no console) e desempenho (97 a 100, simulado no celular) só avisam, porque o tempo no runner varia. O job entra no agregador `CI`, o único check exigido. As notas vão para o resumo do job (`scripts/resumo-lighthouse.mjs`) e os relatórios para o artefato `lighthouse`, guardado por 14 dias; nada sai para o armazenamento temporário público do Lighthouse nem para outro serviço. O Chrome roda com `--no-sandbox` (no Ubuntu 24.04 do runner, o AppArmor pode impedir a caixa de areia), o que é seguro aqui porque ele só abre o próprio build em localhost. A medição é a do servidor do lhci, que serve `/entrar.html` sem a compressão e os cabeçalhos do Caddy: SEO e acessibilidade valem para o site no ar (dependem só do HTML), desempenho e boas práticas são indicativos. Medir o site no ar (HTTPS, compressão) é um passo à mão: `npx @lhci/cli collect --url=<endereço publicado> --numberOfRuns=3`.
2. **Um lock à parte para o Lighthouse** (`frontend/lighthouse`, com o mesmo `.npmrc` da tela e entrada própria no Dependabot). Instalado com a tela, o `@lhci/cli` 0.16.1 derruba o `npm audit --audit-level=low` do job "Frontend" com um alerta moderado do `glob` antigo (GHSA-c6wh-w8c3-cv3g, padrão `ignore` absoluto num caminho com chaves, que o lhci não usa). A 0.17.0 tira o alerta, mas só passa na espera de 7 dias do `.npmrc` em 2026-12-16. À parte, as dependências da tela continuam com o audit em "low", e o lock do Lighthouse é auditado de "high" para cima, com a assinatura do registro conferida. **Atualização de 2026-12-21:** com o `@lhci/cli` 0.17.0, sem o alerta, esse lock também é auditado em "low"; ele continua à parte, para o Lighthouse não entrar nas dependências da tela.
3. **`lastmod` no sitemap e `llms.txt` revisado** (#175). Cada URL do `sitemap.xml` tem `<lastmod>`: 2026-12-14, o dia em que cada página ganhou HTML próprio (#174). O `sitemap.test.ts` confere que a data existe, está no formato AAAA-MM-DD e não está no futuro. O `llms.txt` ganhou o que existe e faltava nele, conferido no código: a conta com segundo fator, a empresa própria (só o dono cadastra e convida), os papéis de membro e de contador, as sugestões do contador que só valem com o aceite do dono ou de um membro, e a cota diária da IA no chat, com o roteiro quando ela acaba (sem números, que são configuráveis).

**Verificação:** o Lighthouse rodado na máquina de desenvolvimento sobre o build (SEO e acessibilidade 100 nas cinco páginas); com o `lang` tirado de `termos.html` no `dist/`, a acessibilidade dela cai para 95 e o lhci sai com código 1; os testes do Vitest (`sitemap.test.ts`, `llms.test.ts`).

## Revisão completa da L2 (2026-12-15)

Os PRs #232 a #235 passaram por cinco revisores (código, segurança, SEO, desempenho e acessibilidade). Nenhum achou falha crítica ou alta; cada achado foi conferido no código antes de entrar aqui. O que mudou:

1. **Um título só para a inicial.** O `<title>`, o `og:title` e o `twitter:title` do `index.html` diziam "ContaAI: preço e margem…", e a tela trocava a aba para "Preço e margem… · ContaAI". Agora o HTML segue o padrão das outras páginas (`titulo · ContaAI`), e o `inicioEstatico.test.tsx` confere que a aba da tela é o `<title>` do HTML. `Pagina.tsx` exporta `tituloDoDocumento`, que o aviso de erro e o `paginas.test.ts` também usam (o teste deixou de conferir o código-fonte como texto).
2. **As telas do app fora dos buscadores.** O `Disallow` do `robots.txt` só impede o rastreio: um endereço achado num link de fora ainda podia entrar no índice, e o robots diferencia maiúsculas, o proxy não (`/PAINEL` passava). O proxy põe `X-Robots-Tag: noindex` em toda rota do `@rotas` que não é a inicial (as públicas têm `handle` próprio antes), e o `robots.txt` passou a barrar só `/api/`: o buscador precisa rastrear a tela para ver o `noindex`.
3. **Respostas certas no proxy.** A barra final leva ao caminho sem ela (301, `@barra-final`), para a página não ter dois endereços, mas só num caminho de letras, números e hífen, como os da tela: a primeira versão aceitava qualquer caminho, e `/%5Cevil.example/` saía com `Location: /\evil.example`, que o navegador abre como `//evil.example` (redirecionamento aberto, achado na revisão do próprio PR, conferido e corrigido no Caddy real; o e2e cobre). A consulta (`?x=1`) não vai junto no 301: nenhuma rota usa consulta (o código do convite vem depois do `#`); o `/404.html` pedido pelo nome sai com o status 404; as imagens de `public/` têm um dia de cache (elas guardam o nome entre builds, não podem ser imutáveis; antes eram revalidadas a cada visita). Os três matchers de cache continuam disjuntos. Tudo conferido com o Caddyfile do repositório rodando no Caddy 2.11.9 (Docker) sobre o `dist/`. Maiúsculas não levam a 301: o canônico já aponta o endereço em minúsculas, e um redirecionamento pediria uma lista de rotas a mais no Caddyfile.
4. **O "Carregando…" sem `aria-busy`.** Numa região viva, `aria-busy="true"` pede ao leitor de tela que segure os anúncios dela; desde o #171, esse é o aviso de espera de toda tela sob demanda.
5. **O aviso de tela que não carregou** troca o título da aba e, se a pessoa chegou navegando, leva o foco ao título do aviso, como a `Pagina` faz (`AvisoDeErro`, em `BarreiraDeErro.tsx`).
6. **Os cartões da inicial em listas com títulos.** "Como funciona" é uma lista numerada (os passos têm ordem); as outras seções, listas simples; o nome de cada cartão é um `h3`, que entra na navegação por títulos. O visual é o mesmo, medido pixel a pixel contra a `main` em 1440 px: só muda a quebra de linha de um parágrafo, porque a regra de `text-wrap` do `p` não valia no `dd`. O HTML estático acompanha, e o rodapé dele virou um `<nav>` com Entrar e Criar conta, com o ponto entre os links feito no CSS (não é lido). Não verificado: o VoiceOver no Safari pode deixar de anunciar como lista uma lista com `list-style: none`.
7. **Preload das fontes da primeira tela** (Geist e Newsreader, só o alfabeto latino), logo depois do `<meta>` da CSP, gerado no build (`comFontesPrecarregadas`, em `paginas.ts`), porque o nome leva o hash; o build falha se a fonte sumir.
8. **A tela baixada pela intenção.** O `Link` pede o arquivo da tela quando o ponteiro entra no link ou o foco chega nele (`precarregarTela`). A primeira tentativa baixava as quatro telas da lateral com o navegador ocioso, logo depois de a página abrir; o Lighthouse (celular simulado) mediu a página travada por 0,5 a 1,9 s (TBT), porque o `import()` também executa o módulo, e a nota de desempenho caiu de 97–100 para 73–87. Com a intenção, a medição de três execuções ficou igual à da `main` (TBT de 129 a 246 ms, contra 152 a 406).
9. **Orçamentos no Lighthouse**, só de aviso: LCP até 2,5 s, CLS até 0,1, TBT até 400 ms e 450 KB por página. O resumo do job mostra o LCP e o TBT de cada página.
10. **A página 404 na checagem de segurança:** sem `<script>` e só com referências a `/`, `/404.css` e `/favicon.svg`, porque ela não tem a CSP no `<meta>`.
11. **Testes que falhavam às vezes desde o #171** (`conta.test.tsx` e `App.test.tsx`; o primeiro falhou também na `main`): procuravam o texto ou o título antes de a tela sob demanda chegar. Esperam agora. O `c3b2.test.tsx` falhou uma vez em dez execuções do conjunto, sem o erro registrado; não foi reproduzido.
12. `caminhoCanonico` usa o `normalizar` das rotas, para as duas regras não divergirem.

**Fora desta revisão (decisões ou riscos, no `PENDENCIAS.md`):** dividir o CSS por tela (desfaz a decisão do #233 de manter o CSS idêntico e mexe na cascata de todas as telas); o texto dos termos e da privacidade no HTML estático (pediria gerá-lo no build a partir das telas ou manter duas cópias); trocar a Newsreader com eixo óptico (132 KB) pela sem ele (58 KB), que muda o visual; títulos mais longos para Entrar e Criar conta; o `lastmod` automático (por ora, uma regra no `CONTRIBUTING.md`).

**Verificação:** lint, tipos, os 1052 testes do Vitest (quatro execuções seguidas sem falha depois dos consertos), `vite build`, `npm run seguranca` (com uma página 404 estragada de propósito, a checagem acusa), o Caddyfile no Caddy 2.11.9 sobre o `dist/` (cada rota com o status, o cache e o `X-Robots-Tag` esperados), o Lighthouse nas cinco páginas (SEO e acessibilidade 100) e o navegador (Playwright sobre o `vite preview`: o arquivo do Painel só é pedido quando o ponteiro chega em "Explorar a demonstração"). O e2e de `publicas.spec.ts` foi atualizado, mas precisa da pilha do deploy e roda no CI.

## Revisão de 2026-12-15: a sessão do token sai da tela (#182, pendência C4)

Desde 2026-11-30 nenhuma tela pedia o token da demonstração (o campo do chat era o único, ADR 0019), e a sessão do token ficou sem entrada. Saíram `src/sessao/token.ts` (e o teste), o `useTemToken`, o campo `token` da sessão, a lista `ROTAS_COM_TOKEN` e o `CABECALHO_TOKEN` do cliente, o token no middleware (pôr o header e apagá-lo no 401) e a liberação de gravar com ele no `useGravacao`.

- **Na demonstração, a tela grava só no espaço de avaliação**, como já fazia na prática: sem o token, o `useGravacao` só olha o espaço. Os testes que gravavam "com o token" passaram a gravar no espaço próprio.
- **Nenhum pedido da tela leva o `X-ContaAI-Token`**, nem às rotas que o contrato declara: o teste do middleware confere. O contrato e a API não mudaram; o token continua valendo para quem integra a API (ADR 0006 e ADR 0008), e o `rotas.test.ts` tira a lista do token do próprio contrato para conferir que as rotas da organização, das sugestões e da empresa não o aceitam.
- **O 401** só tem agora o efeito da conta (fora das rotas de entrada, com o cookie, encerra a sessão); o ramo "token errado, apagar" saiu com o token.
- As decisões de 2026-11-25 sobre o token (memória da aba, formato, 401 apaga) ficam acima como registro.

## Revisão de 2026-12-17: as telas grandes divididas (#186, L4)

Painel (960 linhas), Catálogo (1047) e Notas (1084) foram divididas em módulos por assunto, sem mudar comportamento nem visual: cada linha de código saiu igual do arquivo original (só mudaram imports, `export` e cabeçalhos), o CSS do build saiu idêntico (mesmo hash) e os 1107 testes seguem verdes.

- **Painel:** `Painel.tsx` (a tela), `AlertaDoPainel.tsx` ("O que fazer agora"), `MargensDoPainel.tsx` (a margem contra a meta e o cadastro fiscal a corrigir), `ResumoDoPainel.tsx` (a faixa de situação, "Meus produtos", a última nota de compra e o Painel sem itens) e `PrimeirosPassos.tsx`.
- **Catálogo:** `Catalogo.tsx` (a tela e o seletor de regime), `TabelaDoCatalogo.tsx` (a tabela e as linhas), `ComparacaoDeRegimes.tsx` e `contasDoCatalogo.ts` (as contas puras, sem JSX, como o `regrasDoCatalogo.ts`).
- **Notas:** `Notas.tsx` (a tela e o recibo aberto), `EnvioDaNota.tsx` (envio do XML e notas de exemplo; a reserva da vez de importar continua no `Envio`), `ReciboDaNota.tsx`, `achadoDaNota.ts` (a frase do achado, sem JSX) e `NotasImportadas.tsx`.
- **Telas sob demanda:** cada módulo novo só é importado pela sua tela, então cada tela continua num pedaço só do build e o pedaço inicial não mudou. Um teste que contava com a tela já carregada pelo import do `PRIMEIROS_PASSOS` passou a esperar com `findByText`.

## Cobertura da tela no CI (#78, 2026-12-21)

1. **O Vitest mede a cobertura com o `@vitest/coverage-v8`** (MIT, na mesma versão do `vitest`), por `npm run cobertura`. Conta todo arquivo de `src/`, inclusive o que nenhum teste importa, menos os testes e os tipos gerados. A tela não tem mínimo: a primeira medida, 94,7% das linhas, é a referência.
2. **Sem serviço de fora para medir.** O CI guarda os totais, `frontend/scripts/cobertura.mjs` monta a tabela, e o job comenta no PR com o token do próprio GitHub. Codecov e Coveralls ficaram de fora: pedem uma conta, e o relatório sairia do repositório.
3. **Os selos do README** vêm de dois JSON na branch `selos`, refeita a cada push na `main`, que o shields.io lê (o README já usa selos dele). Um merge feito pelo auto-merge do Dependabot pode não rodar o CI na `main`; nesse caso, o selo muda no push seguinte.

**Verificação:** `scripts/cobertura.test.mjs` (relatório ausente, relatório estragado e arredondamento sempre para baixo) e o push da branch ensaiado duas vezes num repositório local.
