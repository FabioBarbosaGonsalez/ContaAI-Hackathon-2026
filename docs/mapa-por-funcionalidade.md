# Mapa do ContaAI por funcionalidade

O projeto foi feito em etapas cronológicas (E0 a E6, C1 a C3, 3a a 3c; ver o [plano v2.1](plano-v2.1.md)). Este mapa
corta o mesmo código de outro jeito: **por funcionalidade**, em 32 etapas pequenas e agrupadas em 11 categorias (A a K).
Cada etapa diz onde mora a funcionalidade na tela, na API, nos testes e na documentação, para que uma varredura, um
conserto ou uma melhoria olhe tudo de uma vez.

- Feito em: 2026-11-29, a partir da `main` em `e7a8588` (PR #41).
- Como foi feito: pela lista de arquivos do git, pelas rotas declaradas em `backend/app/api/rotas/` e pelo comentário de
  abertura de cada arquivo. Um arquivo que serve a várias etapas aparece na principal e é citado nas outras.
- Mantido em dia: quem cria, move ou apaga um arquivo de uma funcionalidade atualiza a etapa dela aqui.

## Como cada etapa é revisada

As 32 etapas passam pelas mesmas quatro checagens, nesta ordem:

1. **Erros e inconsistências:** o código contra a ADR, o plano, os docs, os testes e o contrato; casos de borda; textos
   da tela que contradizem a documentação.
2. **Segurança e vazamento:** quem vê o quê (organização, espaço, papel), validação de entrada, segredos, dado pessoal
   em log ou resposta, nome ou e-mail do time, cabeçalhos, CSP e o que a LGPD pede.
3. **Contexto dos dados mostrados:** o que a tela exibe nos dados de demonstração faz sentido para quem lê (produto,
   classificação, preço, margem, datas, rótulo de premissa). O que não for conferido numa fonte fica **não verificado**.
4. **Refatoração e UX:** duplicação, arquivos grandes, estados de carregamento, vazio e erro, clareza do texto,
   acessibilidade e celular.

As peças que atravessam tudo (o cliente da API, a sessão, o shell e as peças comuns das telas) estão nas etapas 29 e 30.

## A checagem 4 feita (#183, 2026-12-15)

A varredura da checagem 4 (refatoração e UX) passou pelas 32 etapas em 2026-12-15 e achou 58 pontos. Eles saem em cinco
PRs por tema, e não um por categoria, porque vários atravessam categorias:

1. **Estados de carregamento e erro** (feito no PR 1): o "Tentar de novo" diz "Tentando…" enquanto o pedido novo não
   volta; a recarga que falha com os dados antigos na tela avisa (`FalhaDaRecarga`), em vez de a lista velha passar por
   nova; no Painel e no Catálogo, os blocos que dependem do cálculo dizem isso quando ele falha (`SemCalculo`), em vez de
   ficarem em "Carregando"; as sugestões do contador que não carregaram avisam também no Painel; em Notas, uma
   importação por vez, a nota sem série avisa que entrou e o recibo diz por que "Cadastrar este item" e "Desfazer" ficam
   desligados sem o catálogo; no chat, as ações dizem que o catálogo não carregou; a tela que quebra tem o botão de
   recarregar; cancelar um convite respeita a espera do 429. Peças em `frontend/src/telas/comum.tsx`.
2. **Foco e anúncios** (leitor de tela e teclado; feito no PR #252 e no #254): o foco não cai no body quando o botão
   que o tinha some (`useFocoAoSumir`), as falhas e confirmações são anunciadas sem região viva duplicada, e os botões
   repetidos dizem de qual item são (`DoItem`). O que a revisão deixou saiu na revisão completa da L4 (#263).
3. **Duplicação na tela** (feito no PR da parte 3): aplicar e desfazer o preço de um alerta numa peça só
   (`usePrecoDoAlerta`, em `precoAplicado.tsx`), usada pelo Painel e pelo recibo da nota; a falha na linha
   (`FalhaEmLinha`, em `comum.tsx`) no lugar de onze cópias; a frase do erro da API num lugar só (`fraseDoErro`, em
   `api/problema.ts`); o preço lido por `lerPreco` com uma frase só (`FRASE_DO_PRECO`, em `regrasDoCatalogo.ts`), em
   vez de três; os diálogos "Alterar o preço" e "Corrigir a classificação" com "Gravando…", a espera do 429 e o aviso
   que recebe o foco, como os formulários do catálogo; o botão que abre e fecha os formulários que pedem a senha
   (`useBotaoQueAbre`) e o aceite dos termos (`AceiteDosTermos`), em `formulario.tsx`; o clique simples
   (`cliqueSimples`, em `shell/navegacao.tsx`).
4. **Textos** (tela e API; feito no PR #256): o jargão técnico sai do que a pessoa lê, e a meta de lucro fica com um
   nome só ("margem" e "meta").
5. **Refatoração do backend**, sem mudar a API (feito no PR da parte 5): o preâmbulo das rotas que mudam o estado
   (abrir o estado, conferir quem pode e a empresa) numa função só, `abrir_estado_para_mudar`, em dez rotas, e o 401
   "Entre com a sua conta." em `exigir_sessao`, em vez de três cópias (`api/dependencias.py`), que sem cookie não abre
   mais o banco da demonstração; as frases repetidas de "não encontrado", "empresa não cadastrada" e "já é o preço
   atual" em constantes (`nfe/consultas.py`, junto de `NaoEncontrado`); o laço que apaga o banco e os arquivos do WAL
   em `apagar_arquivos` (`persistencia/banco.py`), usado pelos espaços e pelas organizações; a conferência da classificação entre as candidatas da
   NCM em `classificacao_valida` (`classificacao/candidatos.py`), em vez de três; o arredondamento de dinheiro em
   `app/dinheiro.py` (`centavos`, `quatro_casas`), sem mudar nenhum número, e os arredondamentos para cima, para baixo
   e "meio para o par" mantidos onde são de propósito; a falha da calculadora no chat (sem o botão de corrigir a
   classificação) e o arquivo de um espaço de avaliação que não pôde ser apagado agora vão para o log, e esse arquivo
   sai numa criação seguinte, em vez de ficar para sempre; as funções longas quebradas em partes com nome.
   Ficaram de fora o `restaurar` da demonstração e as rotas das sugestões, cujo preâmbulo tem um passo no meio, e a
   exportação dos dados da empresa, que é um dicionário declarativo.

## Resumo

| # | Etapa | Categoria |
|---|---|---|
| 1 | Página inicial pública | A. Entrada e conta |
| 2 | Criar conta | A. Entrada e conta |
| 3 | Entrar e sessão | A. Entrada e conta |
| 4 | Segundo fator (TOTP) | A. Entrada e conta |
| 5 | Sua conta: dados, exclusão e arquivo dos dados | A. Entrada e conta |
| 6 | Termos, privacidade e novos termos | A. Entrada e conta |
| 7 | Pessoas da organização e papéis | B. Organização |
| 8 | Convite | B. Organização |
| 9 | Cadastro da empresa | C. Empresa |
| 10 | Configurações e exclusão da empresa | C. Empresa |
| 11 | Clientes empresa (B2B) | C. Empresa |
| 12 | Modo demonstração e modo mock | D. Demonstração |
| 13 | Espaços de avaliação | D. Demonstração |
| 14 | Painel | E. Painel |
| 15 | Catálogo | F. Catálogo e itens |
| 16 | Cadastro do item | F. Catálogo e itens |
| 17 | Classificação e busca de NCM | F. Catálogo e itens |
| 18 | Sugestões do contador | F. Catálogo e itens |
| 19 | Motores e cálculo dos tributos | G. Cálculo |
| 20 | Preço-alvo, cenários e premissas | G. Cálculo |
| 21 | Carrinho e lote | G. Cálculo |
| 22 | Explicação do cálculo e dos erros | G. Cálculo |
| 23 | Comparação de regimes | H. Regime |
| 24 | Importação do XML da NF-e | I. Notas |
| 25 | Lista de notas, recibo e itens sem par | I. Notas |
| 26 | Alertas de margem e aplicar preço | I. Notas |
| 27 | Carteira do contador e seletor | J. Contador e IA |
| 28 | Chat com IA | J. Contador e IA |
| 29 | Shell, navegação, estilo e acessibilidade | K. Plataforma |
| 30 | API transversal e cliente da API | K. Plataforma |
| 31 | Banco, migrações e sementes | K. Plataforma |
| 32 | Deploy, CI e documentação | K. Plataforma |

---

## A. Entrada e conta

### 1. Página inicial pública

- **Tela:** `frontend/src/telas/Inicio.tsx`, `frontend/src/telas/publicas.css`
- **API:** `GET /saude` (modo e versões dos motores; `backend/app/api/rotas/operacao.py`)
- **Testes:** `frontend/src/telas/publicas.test.tsx`, `inicioEstatico.test.tsx`; `frontend/src/shell/llms.test.ts`,
  `robots.test.ts`, `sitemap.test.ts`, `securityTxt.test.ts`; `frontend/e2e/publicas.spec.ts`
- **Docs:** [ADR 0016](adr/0016-telas-de-entrada.md)

### 2. Criar conta

- **Tela:** `frontend/src/telas/CriarConta.tsx`, `forcaDaSenha.tsx`, `formulario.tsx`, `regrasDeEntrada.ts`,
  `PortaDaConta.tsx`, `conta.css`
- **API:** `POST /contas`, `POST /contas/ativar` (`backend/app/api/rotas/contas.py`)
- **Backend:** `backend/app/contas/servico.py` (e as partes `comum.py`, `entrada.py`, `segundo_fator.py`, `sessao.py`, `conta.py`, `exclusao.py`, `organizacao.py`), `senha.py`, `senhas_comuns.txt.gz`, `termos.py`
- **Testes:** `frontend/src/telas/criarConta.test.tsx`, `forcaDaSenha.test.tsx`, `formulario.test.tsx`,
  `regrasDeEntrada.test.ts`; `backend/tests/test_contas.py`
- **Docs:** [ADR 0015](adr/0015-contas.md), [ADR 0016](adr/0016-telas-de-entrada.md), [segurança](seguranca.md) (F4)

### 3. Entrar e sessão

- **Tela:** `frontend/src/telas/Entrar.tsx`, `PortaDaConta.tsx`; `frontend/src/sessao/conta.ts`, `abas.ts`,
  `ganchos.ts`, `instancias.ts`, `contexto.tsx`; `frontend/src/shell/MenuDaConta.tsx`, `StatusSessao.tsx`
- **API:** `POST /sessoes`, `POST /sessoes/codigo`, `GET /conta`, `DELETE /sessoes/atual`, `DELETE /sessoes`
- **Backend:** `backend/app/contas/servico.py` (tentativas), `sessao.py` (sessão), `segundo_fator.py`; CSRF em `backend/app/api/middlewares.py`
- **Testes:** `frontend/src/telas/entrar.test.tsx`, `conta.test.tsx`; `frontend/src/sessao/conta.test.ts`,
  `abas.test.ts`; `backend/tests/test_contas.py`, `test_tentativas_por_origem.py`; `frontend/e2e/conta.spec.ts`
- **Docs:** [ADR 0015](adr/0015-contas.md), [ADR 0016](adr/0016-telas-de-entrada.md)

### 4. Segundo fator (TOTP)

- **Tela:** `frontend/src/telas/SegundoFator.tsx`, `QrCode.tsx`
- **API:** parte de `POST /contas`, `POST /contas/ativar` e `POST /sessoes/codigo`
- **Backend:** `backend/app/contas/totp.py`, `cifra.py`
- **Testes:** `frontend/src/telas/QrCode.test.tsx`; `backend/tests/test_cifra_totp.py`, `test_contas.py`;
  `frontend/e2e/apoio.ts`
- **Docs:** [ADR 0015](adr/0015-contas.md), [ADR 0020](adr/0020-deploy.md) (F3, F11)

### 5. Sua conta: dados, exclusão e arquivo dos dados

- **Tela:** `frontend/src/telas/Conta.tsx`, `conta.css`
- **API:** `GET /conta`, `POST /conta/dados`, `POST /conta/excluir`
- **Backend:** `backend/app/dados_da_conta.py`, `backend/app/contas/exclusao.py`, `conta.py`
- **Testes:** `frontend/src/telas/suaConta.test.tsx`; `backend/tests/test_exclusao_e_dados.py`
- **Docs:** [ADR 0016](adr/0016-telas-de-entrada.md), [ADR 0017](adr/0017-empresa-propria.md) (LGPD, arts. 18 e 19)

### 6. Termos, privacidade e novos termos

- **Tela:** `frontend/src/telas/Termos.tsx`, `Privacidade.tsx`, `TextoLegal.tsx`, `NovosTermos.tsx`, `legal.ts`
- **API:** `POST /conta/termos`
- **Backend:** `backend/app/contas/termos.py`, `migracoes/0002_termos.sql`
- **Testes:** `frontend/src/telas/legal.test.ts`, `papelETermos.test.tsx`, `publicas.test.tsx`
- **Docs:** [ADR 0016](adr/0016-telas-de-entrada.md); pendências P6 e U5

## B. Organização

### 7. Pessoas da organização e papéis

- **Tela:** `frontend/src/telas/Organizacao.tsx`
- **API:** `POST /conta/organizacao`, `GET /organizacao/integrantes`, `POST /organizacao/integrantes/{id}/remover`,
  `POST /organizacao/posse`, `POST /organizacao/sair` (`backend/app/api/rotas/organizacao.py`)
- **Backend:** `backend/app/contas/organizacao.py`, `migracoes/0003_convites.sql`
- **Testes:** `frontend/src/telas/c3a.test.tsx`, `papelETermos.test.tsx`; `frontend/src/dados/papeis.test.ts`;
  `backend/tests/test_organizacao.py`, `test_papeis.py`
- **Docs:** [ADR 0017](adr/0017-empresa-propria.md), [ADR 0019](adr/0019-contador-seletor-e-chat.md)

### 8. Convite

- **Tela:** `frontend/src/telas/Convite.tsx`; `frontend/src/sessao/convite.ts`
- **API:** `POST /organizacao/convites`, `GET /organizacao/convites`, `POST /organizacao/convites/{id}/cancelar`,
  `POST /convites/abrir`, `POST /convites/aceitar`
- **Testes:** `frontend/src/telas/c3a.test.tsx`; `frontend/src/sessao/convite.test.ts`;
  `backend/tests/test_organizacao.py`
- **Docs:** [ADR 0019](adr/0019-contador-seletor-e-chat.md)

## C. Empresa

### 9. Cadastro da empresa

- **Tela:** `frontend/src/telas/CadastroDaEmpresa.tsx`, `camposDaEmpresa.tsx`, `empresa.css`
- **API:** `GET /referencias/ufs`, `GET /referencias/municipios`, `GET /referencias/atividades`, `POST /empresas`
  (`backend/app/api/rotas/empresa.py`)
- **Backend:** `backend/app/cadastro.py`, `cnpj.py`, `empresa.py`
- **Testes:** `frontend/src/telas/empresa.test.tsx`; `backend/tests/test_cnpj.py`, `test_empresa_propria.py`,
  `test_empresa_golden.py`
- **Docs:** [ADR 0017](adr/0017-empresa-propria.md), [ADR 0018](adr/0018-telas-da-empresa-propria.md); F9 (MEI)

### 10. Configurações e exclusão da empresa

- **Tela:** `frontend/src/telas/ConfiguracoesDaEmpresa.tsx`, `camposDaEmpresa.tsx`
- **API:** `GET /empresas/{cnpj}`, `PATCH /empresas/{cnpj}`, `POST /empresas/{cnpj}/excluir`
- **Backend:** `backend/app/cadastro.py` (`configurar_empresa`, `excluir_empresa`)
- **Testes:** `frontend/src/telas/configuracoes.test.tsx`; `backend/tests/test_empresa_propria.py`,
  `test_exclusao_e_dados.py`, `test_papeis.py`
- **Docs:** [ADR 0018](adr/0018-telas-da-empresa-propria.md)

### 11. Clientes empresa (B2B)

- **Tela:** `frontend/src/telas/Clientes.tsx`
- **API:** `POST /clientes`, `PATCH /clientes/{cnpj_cliente}`, `POST /clientes/{cnpj_cliente}/excluir`
- **Backend:** `backend/app/cadastro.py` (`criar_cliente`, `alterar_cliente`, `excluir_cliente`)
- **Dados:** `data/demo/cliente-b2b.json`
- **Testes:** `frontend/src/telas/c3b2.test.tsx`; `backend/tests/test_clientes_b2b.py`
- **Docs:** [ADR 0017](adr/0017-empresa-propria.md), [ADR 0018](adr/0018-telas-da-empresa-propria.md)

## D. Demonstração

### 12. Modo demonstração e modo mock

- **Tela:** `frontend/src/shell/demonstracao.tsx`, `StatusSessao.tsx`; `frontend/src/sessao/modo.ts` (a sessão do
  token saiu da tela no #182)
- **API:** `GET /saude`, `POST /demo/restaurar` (`backend/app/api/rotas/operacao.py`)
- **Backend:** `backend/app/mocks/*.json`, `backend/scripts/gerar_mocks.py`, `backend/app/seguranca.py` (token)
- **Testes:** `backend/tests/test_modo_mock.py`, `test_seguranca.py`;
  `frontend/e2e/demonstracao.spec.ts`
- **Docs:** [ADR 0008](adr/0008-nfe-historico-e-alertas.md), [ADR 0010](adr/0010-espacos-de-avaliacao.md); P5

### 13. Espaços de avaliação

- **Tela:** `frontend/src/sessao/espaco.ts`, `acoes.ts`; `frontend/src/shell/prazo.ts`, `StatusSessao.tsx`
- **API:** `POST /espacos`, `GET /espacos/atual` (`backend/app/api/rotas/espacos.py`)
- **Backend:** `backend/app/persistencia/espacos.py`, `sementes.py`
- **Testes:** `frontend/src/sessao/espaco.test.ts`; `backend/tests/test_espacos.py`; `frontend/e2e/espaco.spec.ts`
- **Docs:** [ADR 0010](adr/0010-espacos-de-avaliacao.md); F2

## E. Painel

### 14. Painel

- **Tela:** `frontend/src/telas/Painel.tsx` (com `AlertaDoPainel.tsx`, `MargensDoPainel.tsx`, `ResumoDoPainel.tsx` e `PrimeirosPassos.tsx`), `precoAplicado.tsx` (o preço novo e o "Desfazer"); `frontend/src/dados/empresa.ts`, `recurso.ts`,
  `formatar.ts`, `tipoDoProduto.ts` (a imagem do produto)
- **API:** `GET /catalogo`, `GET /alertas`, `POST /carrinho/calcular` (o que o Painel lê)
- **Testes:** `frontend/src/telas/telas.test.tsx`, `empresa.test.tsx`, `testeDaDemo.test.tsx`;
  `frontend/src/dados/dados.test.ts`, `recurso.test.ts`, `tipoDoProduto.test.ts`
- **Docs:** [ADR 0013](adr/0013-telas-painel-e-catalogo.md); `.taste-skill/app/critica-3a.md`

## F. Catálogo e itens

### 15. Catálogo

- **Tela:** `frontend/src/telas/Catalogo.tsx` (com `TabelaDoCatalogo.tsx`, `ComparacaoDeRegimes.tsx` e `contasDoCatalogo.ts`), `regrasDoCatalogo.ts`
- **API:** `GET /catalogo` (`backend/app/api/rotas/notas.py`)
- **Dados:** `data/demo/distribuidora.json` e `data/demo/carteira/*.json` (os 5 itens)
- **Testes:** `frontend/src/telas/telas.test.tsx`, `regrasDoCatalogo.test.ts`; `backend/tests/test_tela.py`,
  `test_dados_demo.py`
- **Docs:** [ADR 0013](adr/0013-telas-painel-e-catalogo.md), [ADR 0011](adr/0011-contrato-da-tela-e-seguranca.md)

### 16. Cadastro do item

O cadastro de um produto, como o arroz, inclusive a partir de uma linha da nota que não tem par.

- **Tela:** `frontend/src/telas/CadastroDoItem.tsx`, `Dialogos.tsx` (alterar o preço)
- **API:** `POST /catalogo/itens`, `PATCH /catalogo/{item_id}`, `POST /catalogo/{item_id}/arquivar`,
  `POST /catalogo/{item_id}/preco`
- **Backend:** `backend/app/cadastro.py` (`criar_item`, `alterar_item`, `arquivar_item`, o par da nota)
- **Testes:** `frontend/src/telas/c3b2.test.tsx`; `backend/tests/test_par_da_nota.py`, `test_empresa_propria.py`
- **Docs:** [ADR 0017](adr/0017-empresa-propria.md), [ADR 0018](adr/0018-telas-da-empresa-propria.md)

### 17. Classificação e busca de NCM

- **Tela:** `frontend/src/telas/Dialogos.tsx` (corrigir a classificação, REG-011/VSN-047), `CadastroDoItem.tsx`
- **API:** `GET /busca/ncm` (`backend/app/api/rotas/classificacao.py`), `POST /catalogo/{item_id}/classificacao`
- **Backend:** `backend/app/classificacao/indice.py`, `candidatos.py`, `indice-ncm.json.gz`;
  `backend/scripts/gerar_indice_ncm.py`
- **Testes:** `backend/tests/test_indice.py`, `test_rotas_e2.py`, `test_tela.py`
- **Docs:** [ADR 0006](adr/0006-agente.md), [ADR 0011](adr/0011-contrato-da-tela-e-seguranca.md)

### 18. Sugestões do contador

- **Tela:** `frontend/src/telas/Sugestoes.tsx`; `frontend/src/dados/sugestoes.ts`
- **API:** `POST /sugestoes`, `GET /sugestoes`, `POST /sugestoes/{id}/aceitar`, `POST /sugestoes/{id}/recusar`
- **Backend:** `backend/app/sugestoes.py`, `persistencia/migracoes/0004_sugestoes.sql`
- **Testes:** `frontend/src/telas/c3a.test.tsx`; `backend/tests/test_sugestoes.py`
- **Docs:** [ADR 0019](adr/0019-contador-seletor-e-chat.md)

## G. Cálculo

### 19. Motores e cálculo dos tributos

- **Backend:** `backend/app/motores/cliente.py`, `requisicoes.py`, `conversao.py`, `modelos.py`, `cache.py`,
  `dados_abertos.py`; `backend/app/empresa.py`; `motores/*/Dockerfile`
- **Testes:** `backend/tests/test_motores.py`, `test_conversao.py`, `test_golden.py` e os `*_golden.py`;
  `backend/tests/golden/`
- **Docs:** [ADR 0002](adr/0002-motores-em-containers.md), [ADR 0004](adr/0004-nucleo-de-calculo.md),
  [ADR 0001](adr/0001-lado-tradicional-do-simples.md)

### 20. Preço-alvo, cenários e premissas

- **Tela:** `frontend/src/dados/pedidos.ts`; o preço-alvo no Catálogo (`TabelaDoCatalogo.tsx`) e no Painel (`AlertaDoPainel.tsx`)
- **API:** `POST /item/preco-alvo`, `GET /cenarios/presets` (`backend/app/api/rotas/calculo.py`)
- **Backend:** `backend/app/precificacao/preco_alvo.py`, `backend/app/cenarios/premissas.py`, `presets.py`
- **Testes:** `backend/tests/test_preco_alvo.py`, `test_preco_alvo_golden.py`, `test_cenarios.py`
- **Docs:** [ADR 0005](adr/0005-preco-alvo-e-premissas.md)

### 21. Carrinho e lote

- **API:** `POST /carrinho/calcular`
- **Backend:** `backend/app/precificacao/carrinho.py`, `lote.py`
- **Testes:** `backend/tests/test_carrinho.py`, `test_carrinho_golden.py`, `test_tela.py`
- **Docs:** [ADR 0004](adr/0004-nucleo-de-calculo.md), [ADR 0011](adr/0011-contrato-da-tela-e-seguranca.md)

### 22. Explicação do cálculo e dos erros

- **Tela:** `frontend/src/telas/Explicacao.tsx`
- **API:** `GET /explicar/{item_id}`, `POST /explicar`, `GET /erros/{codigo}` (`backend/app/api/rotas/explicacao.py`)
- **Backend:** `backend/app/explicacao.py`
- **Testes:** `backend/tests/test_rotas_e2.py`; `frontend/src/telas/telas.test.tsx`
- **Docs:** [ADR 0006](adr/0006-agente.md), [ADR 0013](adr/0013-telas-painel-e-catalogo.md)

## H. Regime

### 23. Comparação de regimes

- **Tela:** `frontend/src/telas/Regime.tsx`
- **API:** `POST /regime/comparar`
- **Backend:** `backend/app/regime/comparar.py`
- **Testes:** `frontend/src/telas/telas3b.test.tsx`; `backend/tests/test_regime.py`, `test_regime_golden.py`,
  `apoio_regime.py`
- **Docs:** [ADR 0007](adr/0007-comparacao-de-regimes.md), [ADR 0014](adr/0014-telas-notas-e-regime.md)

## I. Notas

### 24. Importação do XML da NF-e

- **Tela:** `frontend/src/telas/EnvioDaNota.tsx` (envio, dentro da tela `Notas.tsx`); `frontend/src/api/upload.ts`
- **API:** `POST /nfe/importar` (`backend/app/api/rotas/notas.py`)
- **Backend:** `backend/app/nfe/leitor.py` (leitura segura do XML), `importacao.py`
- **Testes:** `frontend/src/api/upload.test.ts`; `backend/tests/test_nfe.py`, `test_nfe_golden.py`,
  `test_seguranca_api.py`
- **Docs:** [ADR 0008](adr/0008-nfe-historico-e-alertas.md), [segurança](seguranca.md); F8

### 25. Lista de notas, recibo e itens sem par

- **Tela:** `frontend/src/telas/EnvioDaNota.tsx` (as notas de exemplo), `NotasImportadas.tsx` (a lista) e `ReciboDaNota.tsx`, na tela `Notas.tsx`; `frontend/src/dados/notasDeExemplo.ts`
- **API:** `GET /notas`, `GET /notas/{cnpj_emitente}/{serie}/{numero}`
- **Backend:** `backend/app/nfe/consultas.py`
- **Dados:** `data/demo/notas/*.xml`, `data/demo/carteira/notas/*.xml`; `backend/scripts/gerar_notas_demo.py`
- **Testes:** `frontend/src/telas/telas3b.test.tsx`; `frontend/src/dados/notasDeExemplo.test.ts`;
  `backend/tests/test_listar_notas.py`, `test_recibo_da_nota.py`
- **Docs:** [ADR 0014](adr/0014-telas-notas-e-regime.md), [dados de demonstração](../data/demo/README.md)

### 26. Alertas de margem e aplicar preço

- **Tela:** `frontend/src/telas/AlertaDoPainel.tsx` (Painel) e `ReciboDaNota.tsx`, `achadoDaNota.ts` (Notas); o preço novo em `precoAplicado.tsx`; o aviso por e-mail em `Conta.tsx` (`AlertaPorEmail`) e `Descadastro.tsx`
- **API:** `GET /alertas`, `POST /alertas/{alerta_id}/aplicar`; por e-mail: `POST /conta/alerta-por-email`,
  `POST /conta/alerta-por-email/retirar`, `POST /email/descadastrar`
- **Backend:** `backend/app/nfe/importacao.py`, `consultas.py`; por e-mail: `backend/app/correio.py`, `backend/app/contas/avisos.py`,
  `aviso_email.py`, `migracoes/0007_alerta_por_email.sql`, `backend/app/api/rotas/correio.py`
- **Testes:** `backend/tests/test_nfe.py`, `test_alerta_por_email.py`; `frontend/src/telas/alertaPorEmail.test.tsx`; `frontend/src/telas/telas.test.tsx`; `frontend/e2e/espaco.spec.ts`
- **Docs:** [ADR 0008](adr/0008-nfe-historico-e-alertas.md), [ADR 0023](adr/0023-alerta-por-email.md)

## J. Contador e IA

### 27. Carteira do contador e seletor

- **Tela:** `frontend/src/telas/Contador.tsx`; `frontend/src/sessao/organizacao.test.ts` (o seletor)
- **API:** `GET /contador/painel`
- **Dados:** `data/demo/carteira/` (Vale Verde e Lagoa)
- **Testes:** `frontend/src/telas/c3a.test.tsx`; `backend/tests/test_nfe.py` (o painel do contador)
- **Docs:** [ADR 0008](adr/0008-nfe-historico-e-alertas.md), [ADR 0019](adr/0019-contador-seletor-e-chat.md)

### 28. Chat com IA

- **Tela:** `frontend/src/telas/Chat.tsx`, `AcoesDoChat.tsx`, `chat.css`; `frontend/src/dados/chat.ts`;
  `frontend/src/sessao/conversa.ts`, `mudancas.ts`
- **API:** `POST /chat`, `POST /conta/ia`, `POST /conta/ia/retirar`
- **Backend:** `backend/app/agente/loop.py`, `ferramentas.py`, `verificador.py`, `prompt.py`, `cota.py`, `custo.py`,
  `provedor.py`, `provedores/claude.py`, `provedores/roteiro.py`, `tipos.py`; `backend/app/seguranca.py`
  (`pessoa_do_ip`); `backend/app/contas/aviso_ia.py`, `migracoes/0004_chat_com_ia.sql`, `0005_teto_do_chat.sql`,
  `0006_gasto_do_chat.sql`
- **Testes:** `frontend/src/telas/chat.test.tsx`; `frontend/src/dados/chat.test.tsx`;
  `frontend/src/sessao/conversa.test.ts`; `backend/tests/test_agente.py`, `test_verificador.py`,
  `test_perguntas.py`, `test_provedor_claude.py`
- **Docs:** [ADR 0006](adr/0006-agente.md), [ADR 0019](adr/0019-contador-seletor-e-chat.md),
  [deploy/LEIA-ME.md](../deploy/LEIA-ME.md) ("A IA com a chave do time"); P3, P10, P11, C4, F5

## K. Plataforma

### 29. Shell, navegação, estilo e acessibilidade

- **Tela:** `frontend/src/shell/Shell.tsx`, `navegacao.tsx`, `rotas.ts`, `paginas.tsx`, `Pagina.tsx`, `Marca.tsx`,
  `Rodape.tsx`, `Icones.tsx`, `abrirChat.ts`, `canonico.ts`, `telasSobDemanda.ts`, `aviso.ts`, `BarreiraDeErro.tsx`, `shell.css`; `frontend/src/telas/comum.tsx`, `telas.css`;
  `frontend/src/estilo/tokens.css`, `base.css`, `estilo.ts`, `origem.ts`; `frontend/src/sessao/orientacao.ts`; `frontend/src/App.tsx`, `main.tsx`, `index.html`
- **Testes:** `frontend/src/shell/navegacao.test.tsx`, `canonico.test.ts`, `paginas.test.ts`, `sobDemanda.test.tsx`;
  `frontend/e2e/teclado.spec.ts`; `frontend/src/estilo/tokens.test.ts`,
  `frontend/src/App.test.tsx`, `frontend/src/telas/comum.test.tsx` (as peças de falha)
- **Docs:** [ADR 0012](adr/0012-fundacao-do-frontend.md); `.taste-skill/app/` (direção e críticas das telas); F1

### 30. API transversal e cliente da API

- **Backend:** `backend/app/main.py`, `config.py`, `contrato/` (um módulo por domínio), `seguranca.py`; `backend/app/api/registro.py`,
  `dependencias.py`, `middlewares.py`, `problemas.py`, `respostas.py`, `mensagens.py`; `GET /problemas/{nome}`
- **Tela:** `frontend/src/api/cliente.ts`, `config.ts`, `problema.ts`, `rotas.ts`, `esquema.gen.ts`;
  `frontend/src/sessao/middleware.ts`; `frontend/csp.ts`, `frontend/scripts/checar-seguranca.mjs`
- **Contrato:** `docs/contrato/openapi.json`, `backend/scripts/exportar_openapi.py`
- **Testes:** `backend/tests/test_contrato.py`, `test_problemas.py`, `test_mensagens.py`, `test_erro_interno.py`,
  `test_seguranca.py`, `test_seguranca_api.py`, `test_tela.py`; `frontend/src/api/*.test.ts`,
  `frontend/src/sessao/middleware.test.ts`, `frontend/src/seguranca/csp.test.ts`
- **Docs:** [ADR 0003](adr/0003-contrato-da-api.md), [ADR 0009](adr/0009-camada-http-e-erros.md),
  [ADR 0011](adr/0011-contrato-da-tela-e-seguranca.md), [segurança](seguranca.md); F6

### 31. Banco, migrações e sementes

- **Backend:** `backend/app/persistencia/banco.py`, `repositorio.py`, `sementes.py`, `migracoes/*.sql`;
  `backend/app/contas/migracoes/*.sql`, `backend/app/contas/__main__.py`; `backend/app/dados_demo.py`
- **Dados:** `data/demo/sementes.json`
- **Testes:** `backend/tests/test_subida.py`, `test_migracao_0003.py`, `test_banco_transacao.py`, `test_dados_demo.py`
- **Docs:** [ADR 0008](adr/0008-nfe-historico-e-alertas.md), `backend/app/contas/LEIA-ME.md`; F7

### 32. Deploy, CI e documentação

- **Deploy:** `deploy/compose.yml`, `Caddyfile`, `api.Dockerfile`, `web.Dockerfile`, `backup.sh`, `.env.example`,
  `LEIA-ME.md`; `docker-compose.yml`, `Makefile`; `frontend/scripts/cabecalhos-do-proxy.mjs` (conferido por `frontend/src/shell/proxy.test.ts`)
- **CI:** `.github/workflows/ci.yml`, `codeql.yml`, `dependabot-automerge.yml`, `e2e.yml`, `golden.yml`, `release.yml`; `.github/dependabot.yml`
- **Documentação:** `README.md`, `CONTRIBUTING.md`, `SECURITY.md`, `docs/plano-v2.1.md`,
  `docs/adr/`, `docs/pitch.md`, `docs/roteiro-do-video.md`, `docs/validacao.md`
- **Docs:** [ADR 0020](adr/0020-deploy.md); P1 a P4, U1 a U5
