# Arquitetura do ContaAI

Uma visão de conjunto, para quem chega ao código. Cada parte aponta o arquivo e a ADR com o detalhe e o porquê; o
índice das ADRs está em [docs/adr/README.md](adr/README.md). O que cada parte faz para proteger os dados está em
[docs/seguranca.md](seguranca.md), e o que é tratado de dado pessoal, em [docs/lgpd.md](lgpd.md).

## Componentes

```mermaid
flowchart LR
    U(["Navegador"]) -->|"HTTPS"| W
    W["web · Caddy<br/>HTTPS e a tela (Vite + React)"] -->|"/api/*"| API
    subgraph API["api · FastAPI"]
        AG["Agente"] -->|"ferramentas"| CALC["Preço-alvo, regimes,<br/>NF-e e alertas"]
    end
    CALC --> RR["motor-rr<br/>Regime Regular"]
    CALC --> SN["motor-sn<br/>Simples Nacional"]
    API --> DB[("volume dados<br/>SQLite")]
    AG -.->|"só com o aceite"| IA["Anthropic (Claude)"]
```

| Parte | O que é | Onde | ADR |
|---|---|---|---|
| **Motores oficiais** | As calculadoras da Receita Federal (Regime Regular 1.7.2 e Simples Nacional 1.0.2), cada uma no seu container, com a versão fixada por tag e SHA. Numa rede interna, sem internet | `motores/`, `deploy/compose.yml` (rede `motores`, `internal: true`) | [0002](adr/0002-motores-em-containers.md) |
| **API** | FastAPI. Monta os pedidos aos motores, lê as respostas e guarda o estado. **Nenhum código nosso calcula alíquota, base ou tributo** (P1): os valores vêm sempre dos motores | `backend/app/` (`main.py` monta a aplicação; as rotas estão em `api/rotas/`) | [0003](adr/0003-contrato-da-api.md), [0009](adr/0009-camada-http-e-erros.md) |
| **Cálculo** | O carrinho e o preço-alvo (ajuste afim com bisseção de reserva), a comparação Simples tradicional × híbrido, as premissas de 2027 | `backend/app/precificacao/`, `regime/`, `cenarios/`, `motores/` (o cliente tipado dos motores) | [0004](adr/0004-nucleo-de-calculo.md), [0005](adr/0005-preco-alvo-e-premissas.md), [0007](adr/0007-comparacao-de-regimes.md) |
| **Recorrência** | A NF-e de compra, o histórico de custo e os alertas de margem | `backend/app/nfe/`, `persistencia/` | [0008](adr/0008-nfe-historico-e-alertas.md) |
| **Agente** | O chat. A IA só escolhe e chama ferramentas; não faz conta nem decide a classificação fiscal sozinha (P2, P3) | `backend/app/agente/` | [0006](adr/0006-agente.md), [0019](adr/0019-contador-seletor-e-chat.md) |
| **Contas** | Cadastro com segundo fator (TOTP), sessão em cookie, organizações, convites e o contador | `backend/app/contas/`, `api/rotas/contas.py`, `api/rotas/organizacao.py` | [0015](adr/0015-contas.md), [0019](adr/0019-contador-seletor-e-chat.md) |
| **E-mail** | O alerta de margem por e-mail: uma fila no `contas.db` e um laço na própria API, que envia por SMTP. Desligado por padrão | `backend/app/correio.py`, `contas/avisos.py` | [0023](adr/0023-alerta-por-email.md) |
| **Tela** | Páginas estáticas em Vite + React, com um cliente tipado gerado do contrato (`openapi-fetch`), CSP estrita e Trusted Types | `frontend/src/` (`api/` é o cliente; `esquema.gen.ts` sai de `docs/contrato/openapi.json`) | [0011](adr/0011-contrato-da-tela-e-seguranca.md), [0012](adr/0012-fundacao-do-frontend.md), [0021](adr/0021-redesenho-vidro-perolado.md), [0022](adr/0022-apple-design-l1.md) |
| **Proxy** | Caddy: faz o HTTPS, serve a tela e passa `/api/*` para a API, na mesma origem (o cookie da sessão não cruza origens) | `deploy/Caddyfile`, `deploy/web.Dockerfile` | [0020](adr/0020-deploy.md) |

## O caminho de uma pergunta ao chat

1. A tela manda `POST /api/chat` com a conversa e o contexto da tela. O Caddy passa o pedido à API.
2. Os middlewares rodam de fora para dentro: o log de acesso (sem IP e sem os dados da rota), os cabeçalhos de
   segurança, o `Host`, o CORS, o `Origin`, o limite por IP, o tamanho do corpo e, por último, o 500 do erro não tratado
   (`backend/app/main.py`, [ADR 0009](adr/0009-camada-http-e-erros.md)).
3. A rota (`backend/app/api/rotas/agente.py`) abre o estado de quem chama: a demonstração, o espaço de avaliação ou o
   banco da organização da sessão. No modo `mock`, responde com os dados fixos de `backend/app/mocks/`.
4. Ela decide quem responde. Com o provedor `roteiro`, sem o aceite do aviso (LGPD, art. 33, VIII), sem crédito ou sem
   cota, quem responde é o roteiro, sem IA e sem custo. Se nenhum desses casos se aplica, a pergunta reserva uma vaga
   na cota do dia (`backend/app/agente/cota.py`) e vai ao Claude (`backend/app/agente/provedores/claude.py`).
5. O laço do agente (`backend/app/agente/loop.py`) manda ao provedor as instruções, a conversa e as ferramentas, executa
   as chamadas pedidas e repete até vir um texto sem chamadas. As ferramentas (`backend/app/agente/ferramentas.py`)
   buscam NCM, listam classificações e itens, calculam o carrinho, o preço-alvo e a comparação de regimes, explicam um
   item ou um erro e listam os alertas, sempre pelos motores.
6. O verificador (`backend/app/agente/verificador.py`) confere que todo número do texto está nos resultados das
   ferramentas. Se não estiver, pede uma reescrita uma vez e, se falhar de novo, troca por uma resposta segura.
7. As ações (aplicar um preço, corrigir uma classificação) voltam como propostas montadas a partir dos resultados das
   ferramentas, nunca do texto: nada é aplicado sem o clique da pessoa.
8. O custo da resposta, medido pelos tokens (`backend/app/agente/custo.py`), entra no gasto do dia. A conversa não é
   guardada no servidor.

## Onde ficam os dados

Tudo em SQLite, num volume do container da API (`dados`, montado em `/dados` no deploy; no desenvolvimento,
`backend/.dados/`). O caminho base é `CONTAAI_BANCO_CAMINHO` (`backend/app/config.py`):

| Arquivo | O quê | ADR |
|---|---|---|
| `contaai.db` | A demonstração compartilhada, semeada com `data/demo/` | [0008](adr/0008-nfe-historico-e-alertas.md) |
| `contas.db` | As contas, as sessões, as organizações, os convites e a fila dos alertas por e-mail (fora do banco da demonstração: restaurar a demonstração não toca nas contas) | [0015](adr/0015-contas.md) |
| `organizacoes/<id>.db` | Um banco de estado por organização: a empresa, o catálogo, as notas, os clientes e as sugestões | [0015](adr/0015-contas.md), [0017](adr/0017-empresa-propria.md) |
| `espacos/<id>.db` | Um banco por visitante da avaliação, copiado do banco-modelo, com validade e teto | [0010](adr/0010-espacos-de-avaliacao.md) |

As migrações são arquivos SQL versionados, com o SHA-256 gravado (`backend/app/persistencia/banco.py`). As cópias de
segurança saem do `deploy/backup.sh`, uma por dia, e ficam as 7 mais recentes ([ADR 0020](adr/0020-deploy.md)).

## Modos de execução

- **mock** (padrão): a API responde com os dados fixos de `backend/app/mocks/`, gerados a partir dos motores (nenhum
  número é digitado à mão), e as rotas que mudam o estado respondem 501. Não precisa dos motores.
- **real**: a API calcula pelos motores e guarda o estado no SQLite.

Como rodar cada parte está em [docs/desenvolvimento.md](desenvolvimento.md); o deploy, em
[deploy/LEIA-ME.md](../deploy/LEIA-ME.md).
