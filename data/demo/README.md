# Dados de demonstração (E0-06)

Tudo aqui é **fictício** (princípio P10). Empresas, CNPJs, preços, custos, margens e quantidades não representam empresas nem preços reais. Os CNPJs têm **dígito verificador propositalmente inválido**, então não podem coincidir com o de nenhuma empresa (um teste confere isso).

**Fora desta pasta, nos testes.** A empresa da conta exige o dígito certo (ADR 0017), e por isso os testes e as fixtures da tela dessa parte usam CNPJs com dígito válido: o exemplo do manual do Serpro para o CNPJ alfanumérico (`12ABC34501DE35`), dois CNPJs numéricos de exemplo muito usados em documentação e testes de validação (`11222333000181` e `11444777000161`) e um alfanumérico montado para teste (`AB12CD34EF5602`). Não foram conferidos no cadastro da Receita, então podem coincidir com uma empresa real. Ficam só nos testes (`backend/tests`, `frontend/src/**/*.test.*` e `frontend/src/teste/fixtures`), sempre com razão social e e-mail fictícios, e nunca entram em `data/demo`, nos mocks da API ou nas telas.

| Arquivo | O que é |
|---|---|
| `distribuidora.json` | Distribuidora Serra Azul EPP (fictícia): Simples, anexo I, atividade 01 (revenda), em Porto Alegre (código IBGE 4314902). Traz as premissas do cenário de março de 2027 e o catálogo de 5 itens. É EPP, e não ME: só as três notas de março somam R$ 48.724,00 de compras em 18 dias. Com compras desse tamanho todo mês (R$ 584.688,00 por ano), a receita, que fica acima do custo, passa do teto da ME, de R$ 360 mil de receita bruta por ano (LC 123/2006, art. 3º, I), e cabe no da EPP, de R$ 4,8 milhões (art. 3º, II, na redação da LC 155/2016; os dois incisos lidos no Planalto em 2026-11-29). Até a revisão por funcionalidade (D2), o nome dizia ME. |
| `cliente-b2b.json` | Mercado Bom Preço Ltda (fictício), regime regular: cesta mensal de R$ 19.898,65 (biscoito, cerveja e chocolate) aos preços do catálogo (o plano fala em R$ 20 mil por mês). Ligado à Serra Azul em `sementes.json`, sai no `GET /catalogo` dela (`clientesB2B`), de onde a tela de decisão monta a venda. Só itens com tributação integral, para que a comparação de regimes não dependa da premissa da redução dentro do DAS (ADR 0007). |
| `notas/nfe-compra-1.xml` | Compra de 02/03/2027 do Atacado Exemplo Ltda (fictício). **Sem** grupo IBSCBS: o crédito das compras sai do motor RR sobre o custo. |
| `notas/nfe-compra-2.xml` | Compra de 16/03/2027 do mesmo fornecedor: a cerveja sobe de R$ 2,60 para R$ 3,05. **Com** grupos IS e IBSCBS gerados pelo motor RR e validados no XSD oficial. Fica fora das sementes: é a nota que a demonstração (e a banca) importa para ver o alerta. |
| `notas/nfe-item-sem-par.xml` | Compra de 16/03/2027 à tarde (no dia do cenário e depois da 1002), sem grupo IBSCBS: o chocolate casa; o refrigerante (NCM 22021000) não tem cadastro; o biscoito vem com a NCM 19059090, diferente da do cadastro. Testa os itens sem par (plano, seção 16). As duas NCMs existem no índice oficial do motor RR 1.7.2. |
| `carteira/vale-verde.json`, `carteira/lagoa.json` | As outras duas empresas da carteira do contador (D1, ADR 0008): Mercearia Vale Verde ME (Simples tradicional) e Empório Lagoa EPP (Simples híbrido), ambas fictícias. Só reaproveitam itens já verificados do catálogo da Serra Azul, com a mesma classificação e a mesma fonte (um teste confere); preço e margem-alvo são fictícios. |
| `carteira/notas/*.xml` | Notas das duas empresas, com grupos validados no XSD. Na Vale Verde, a nota 2002 sobe o biscoito (R$ 3,10 → R$ 3,70) e o chocolate (R$ 4,10 → R$ 4,90) e gera dois alertas. |
| `sementes.json` | Manifesto do estado inicial do modo real: as três empresas, os clientes B2B de cada uma (`clientesB2B`, ligados pelo CNPJ da empresa que vende) e as notas iniciais (nota 1001 da Serra Azul e as notas da carteira). A restauração carrega isso pelo mesmo código do `POST /nfe/importar` e recusa um cliente de empresa fora das sementes ou com item fora do catálogo dela (ADR 0011). |

A tela de Notas oferece os três arquivos de `notas/` para baixar, lidos desta pasta pelo build da tela, sem cópia ([ADR 0016](../../docs/adr/0016-telas-de-entrada.md), C2c). As frases de lá resumem esta tabela: mudar um arquivo aqui pede rever a frase em `frontend/src/dados/notasDeExemplo.ts` (um teste acusa arquivo sem frase).

Cada item do catálogo traz `cnpjFornecedor` e `codigoFornecedor`: o código do produto (cProd) só é único dentro de um fornecedor, então a nota casa pelo par (ADR 0008).

## Catálogo

| Item | NCM | cClassTrib | Papel na demo |
|---|---|---|---|
| Arroz polido, pacote 5 kg | 10063021 | 200003 (Anexo I, redução de 100%) | Item com redução |
| Cerveja de malte, lata 350 ml | 22030000 | 000001 + IS 200007 | Alerta de margem pela nota 2 |
| Chocolate não recheado, barra 90 g | 18063210 | 000001 | Referência de alíquota cheia |
| Biscoito doce, pacote 140 g | 19053100 | 000001 | Venda ao cliente B2B sem redução (no lugar do arroz) |
| Carne bovina desossada, resfriada (kg) | 02013000 | 200035 (errada de propósito) | Correção da classificação (REG-011 e VSN-047) |

As classificações e descrições de NCM vêm dos dados abertos do motor RR 1.7.2 e do exemplo oficial (`docs/exemplos.md` do repositório da [calculadora do regime regular](https://github.com/ReceitaFederal/calculadora-rtc-regime-regular)). A fonte de cada uma está no próprio JSON.

- **Item comum:** o chocolate foi escolhido porque, nos dados abertos, não tem nenhuma classificação com redução específica do produto (ADR 0003).
- **Biscoito:** mesmo critério do chocolate. Conferido também no motor RR 1.7.2: 200003 (Anexo I) e 200034 (Anexo VII) são recusadas com REG-011, e a NCM não é tributada pelo IS. Entrou na venda ao cliente B2B no lugar do arroz (ADR 0007). Preço e custo são fictícios.
- **Cerveja:** usa o IS `200007` (revenda), porque o IS incide uma única vez sobre o bem, conforme a CF, art. 153, §6º, II, e a LC 214/2025, art. 410. O contribuinte do IS é o fabricante, no primeiro fornecimento (LC 214, arts. 412, I, e 424, I), e o IS não gera crédito (art. 410).

## Premissas (rotuladas, nunca alíquota oficial)

- **CBS 8,8%, IBS estadual 0,05% e IBS municipal 0,05%:** entradas do exemplo oficial. Não são alíquotas oficiais (P6).
- **IS ad valorem 10%:** entrada do exemplo oficial. O motor exige essa alíquota para a NCM da cerveja mesmo na revenda, em que o IS sai zero.
- **pCBSSN 1,1612% e pIBSSN 0,0129%:** valores de exemplo do esquema OpenAPI do motor SN. Não são alíquotas de nenhum contribuinte (P8).
- **Carga atual (%):** vazia de propósito, porque é o usuário quem informa.

## Simplificações

- **As notas não são documentos fiscais válidos.** Não têm assinatura digital nem todos os campos obrigatórios, são de ambiente de homologação (`tpAmb 2`) e trazem "SEM VALOR FISCAL" em `infCpl`. Os elementos incluídos seguem a ordem do leiaute oficial da NF-e 4.00.
- **ICMS fora das contas.** Em 2027 ele ainda existe e é deduzido da base do IBS/CBS (`docs/exemplos.md` da calculadora RR).

## Como regerar

Com os motores de pé (`docker compose up -d`):

```bash
cd backend
uv run python scripts/gerar_notas_demo.py   # notas (só ao mudar o catálogo ou as premissas)
uv run python scripts/gerar_mocks.py        # mocks da API, a partir destes dados
uv run python -m app.persistencia.sementes  # estado do modo real de volta às sementes
```
