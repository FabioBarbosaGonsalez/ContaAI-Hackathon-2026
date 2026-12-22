# Como contribuir

## Fluxo

1. Pegue uma issue do backlog (ou crie uma com o modelo **Tarefa do backlog**).
2. Crie uma branch a partir da `main` com o tipo, o número da issue e uma descrição curta: `<tipo>/<issue>-<descricao>`.
3. Commits pequenos, no padrão [Conventional Commits](https://www.conventionalcommits.org/pt-br/): `<tipo>(<escopo opcional>): <o que muda>`.
4. Abra um Pull Request para a `main` preenchendo o modelo, com `Closes #N` para cada issue que ele resolve, o label e o milestone.
5. O PR só entra com os checks **CI** e **Título do PR** verdes, **1 aprovação de outra pessoa** e todos os comentários resolvidos.

### Exemplos

**Branch**, `<tipo>/<issue>-<descricao>`, com o mesmo tipo do commit:

```text
feat/125-l1-fundacao
fix/147-falha-de-senha-na-mesma-transacao
docs/98-arquitetura
```

Um PR que fecha várias issues de uma etapa usa o número da etapa (`fix/199-l0-consertos`).

**Commit**, em português, no imperativo ou descrevendo o resultado, com o número da issue no fim:

```text
feat(ui): cabeçalho do Painel com saudação, data e caixa de pergunta (#128)
fix(contas): checar e somar a falha de senha na mesma transação (#147)
docs(readme): diagrama da arquitetura em Mermaid, conforme o compose (#94)
ci(release): categorias de quebra de compatibilidade e segurança (#82)
```

Os tipos: `feat` (funcionalidade), `fix` (correção), `docs`, `test`, `refactor`, `ci`, `chore` e `perf`. Uma mudança que quebra a compatibilidade leva `!` depois do tipo (`feat!:`) e o label `breaking-change`.

**Pull Request**:

- Título no mesmo padrão do commit: no squash, ele vira o commit da `main`. O check **Título do PR** confere o tipo; se ficar vermelho, edite o título e ele roda de novo sozinho.
- No corpo, uma linha `Closes #N` por issue resolvida; o GitHub fecha cada uma quando o PR entra.
- Um label `tipo:*` (ele decide a seção da nota de release; ver [Releases](#releases)) e, quando houver, o `etapa:*` e o `frente:*`.
- O milestone da etapa, quando ela tiver um.

O CI comenta no PR a cobertura de testes do backend e da tela, num comentário só, atualizado a cada push. Num PR de fork, a tabela fica no resumo do job "Cobertura no PR".

## Regras da `main`

- Ninguém faz push direto: tudo entra por PR.
- Quem abriu o PR não aprova o próprio PR, e um novo push depois da aprovação invalida a aprovação.
- Force push e exclusão da `main` são bloqueados.

## PRs do Dependabot

Toda semana o Dependabot abre um PR por grupo com as versões menores e as correções, e um PR para cada versão maior.

- **npm, versões menores e correções:** o auto-merge já vem ligado. Leia o PR e aprove; ele entra sozinho quando o CI passar. Se o branch ficar para trás da `main`, comente `@dependabot rebase` e aprove depois: um push novo invalida a aprovação, e quem fez o último push não conta como aprovador.
- **Todo o resto** (versões maiores, backend, motores, imagens do deploy e GitHub Actions): merge à mão, depois de conferir o **Golden** e o **Ponta a ponta** quando eles rodarem no PR.

## Antes de abrir o PR

```bash
uv run --project backend ruff check . && uv run --project backend ruff format --check .   # lint (na raiz)
cd backend && uv run mypy                                     # tipos
cd backend && uv run coverage run -m pytest && uv run coverage report   # testes do CI + cobertura (mínimo 90%)
cd frontend && npm ci && npm run lint && npm run typecheck && npm run cobertura && npm run build && npm run seguranca   # frontend
```

O frontend usa Node 24 (`^24.15.0`). O `frontend/.npmrc` faz o npm:
- instalar só versões publicadas há mais de 7 dias;
- gravar a versão exata;
- não rodar scripts de instalação de terceiros.

Para adicionar um pacote, rode `npm install <pacote>` dentro de `frontend/` e versione o `package-lock.json` junto. A tela de desenvolvimento roda em http://127.0.0.1:3000 (`npm run dev`), a origem liberada no CORS do backend.

Se mudou o texto ou o HTML de uma página pública (a inicial, Entrar, Criar conta, Termos ou Privacidade: o `index.html`, o `frontend/paginas.ts` ou a tela dela), ponha a data do dia no `<lastmod>` dela em `frontend/public/sitemap.xml`. O teste só confere que a data é válida e não está no futuro; que ela acompanhe a mudança depende de quem muda.

Se mexeu na integração com os motores, rode também os testes de referência com os motores de pé:

```bash
docker compose up -d
cd backend && uv run pytest -m golden
```

No Linux e no macOS, `make lint`, `make tipos`, `make test`, `make cobertura`, `make auditoria`, `make tela-checar` e `make golden` fazem o mesmo. O CI também roda o pip-audit (dependências) e o gitleaks (segredos no histórico); ver [docs/seguranca.md](docs/seguranca.md). No Windows sem `make`, use os comandos acima.

No GitHub, o workflow **Golden** roda os mesmos testes de referência: sozinho nos PRs que mexem nos motores, no backend que calcula ou no contrato, nas respostas gravadas, em `backend/scripts/` ou em `data/demo/` (a lista completa está em `paths`, no [golden.yml](.github/workflows/golden.yml)), e à mão em Actions → Golden → Run workflow. Ele não é exigido pela proteção da `main`, porque o build dos motores leva alguns minutos; confira o resultado antes de aprovar.

## Mudou o contrato ou os dados de demonstração?

- **Contrato** (`backend/app/contrato/`, um módulo por domínio, tudo reexportado por `app.contrato`): reexporte com `cd backend && uv run python scripts/exportar_openapi.py`. O teste `test_openapi_exportado_esta_atualizado` falha se o arquivo `docs/contrato/openapi.json` ficar para trás. Depois, regere os tipos da tela com `cd frontend && npm run contrato`; o CI roda `npm run contrato:checar` e falha se `frontend/src/api/esquema.gen.ts` ficar para trás. Registre a mudança no [ADR 0003](docs/adr/0003-contrato-da-api.md).
- **Dados de demonstração** (`data/demo/`): com os motores de pé, regere as notas (`backend/scripts/gerar_notas_demo.py`) e os mocks (`backend/scripts/gerar_mocks.py`), e revise a diferença. Os testes `golden` exigem que notas e mocks sejam reproduzíveis a partir dos motores: nenhum número dos mocks é digitado à mão.

## Trocar a versão de um motor

1. Atualize `*_TAG` e `*_SHA` no Dockerfile do motor (o SHA é o commit para onde a tag aponta; o build falha se não bater).
2. Suba com `docker compose up -d --build` e regrave as respostas: `cd backend && uv run python scripts/gravar_golden.py`.
3. Revise a diferença dos arquivos em `backend/tests/golden/` e abra um PR só com essa troca (P5).

## Princípios que a revisão cobra

- Nenhum código nosso calcula alíquota, base ou tributo: os valores vêm dos motores oficiais (P1).
- A IA não faz aritmética e não decide classificação fiscal sozinha (P2, P3).
- Resultados de 2027 em diante mostram as premissas e o aviso de simulação (P6).
- Versões dos motores só mudam em PR próprio, com os testes de referência verdes (P5).
- Nada de segredos no repositório, que é público: chaves de API (inclusive a do LLM) ficam só no `.env`, que está no `.gitignore`, e nunca vão para código, issue, PR ou captura de tela. Só dados fictícios (P10).

## Labels

`frente:*` diz a frente, `tipo:*` diz o tipo do trabalho, `prioridade:alta` e `bloqueado` ajudam a triagem. Os milestones são as etapas E0 a E6 do plano.

## Releases

Uma tag `vX.Y.Z` na `main` cria a release com notas geradas a partir dos PRs, agrupadas pelos labels `tipo:*`.
