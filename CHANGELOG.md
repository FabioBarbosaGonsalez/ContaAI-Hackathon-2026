# Changelog

Todas as mudanças relevantes do ContaAI ficam registradas aqui.

O formato segue o [Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/) e o projeto usa
[Versionamento Semântico](https://semver.org/lang/pt-BR/). As notas detalhadas de cada versão, geradas
a partir dos PRs, estão em [Releases](https://github.com/FabioBarbosaGonsalez/ContaAI-Hackathon-2026/releases).

## [Não lançado]

### Adicionado

- **O ContaAI sugere o preço, e quem digita o preço novo é a pessoa:** a tela mostra a sugestão sem aplicar (#143).
- **Alerta de margem por e-mail, pronto e desligado:** envio por SMTP com fila e novas tentativas, só para quem aceitar em
  "Sua conta", e com link para parar de receber sem entrar (#116). Falta escolher o serviço de e-mail e verificar o
  e-mail no cadastro (#189) para ligar.
- **Encontrável nos buscadores:** descrição, endereço canônico e Open Graph na página (#119), dados estruturados
  (#120), página inicial legível sem JavaScript (#121), `robots.txt` (#122), `sitemap.xml` (#123) e `llms.txt` (#124).
- **Lighthouse em todo PR:** SEO e acessibilidade das páginas públicas medidos no CI, com check vermelho se caírem
  (#79); `lastmod` no `sitemap.xml` e `llms.txt` com o que o produto faz hoje (#175).
- **Nota pública de segurança do repositório:** o OpenSSF Scorecard roda na `main` e o selo fica no README (#80).

### Alterado

- **Redesenho em andamento:** a base visual nova (#135), a lateral em linguagem simples com ícones (#136), o
  cabeçalho do Painel com saudação, data e caixa de pergunta (#138) e, na L1, a fundação Apple Design, com o conteúdo
  em cartões sólidos e o vidro só no que flutua (#209).
- Dependências atualizadas de uma vez: os PRs #58 a #67 do Dependabot, juntos (#66).
- **Título e cobertura conferidos no PR:** o título precisa seguir o Conventional Commits (#75), e a cobertura de testes do
  backend e da tela aparece no PR e no README (#78).
- **Dependabot com menos PRs:** as versões menores e as correções vêm agrupadas (#73) e, no npm, o PR entra sozinho
  depois da aprovação e do CI verde (#74).

### Corrigido

- **Revisão da L2 (site no ar):** um título só para a inicial; as telas do app fora dos buscadores (`noindex`); a barra
  final e o `/404.html` com a resposta certa; o "Carregando…" anunciado ao leitor de tela; o aviso de tela que não
  carregou com título e foco; os cartões da inicial em listas com títulos; preload das fontes; a tela baixada quando
  a pessoa aponta para o link; cache de um dia para as imagens; e testes que falhavam às vezes desde o #171.
- **Gravação sem resposta:** quando a conexão cai ou o tempo acaba ao gravar, a tela manda conferir antes de repetir,
  em vez de só "tente de novo" (#202).

### Documentação

- README reorganizado, com badges, diagrama da arquitetura e o time por frentes (#137, #139, #140, #141); o guia de
  desenvolvimento passou para `docs/desenvolvimento.md` (#137).
- `make help` lista os alvos do Makefile (#142).

## [1.0.0] - 2026-12-12

Versão apresentada na final do Hack Brasil 2026 (Trilha 05: Pagamentos e finanças).

### Adicionado

- **Fundação:** repositório, contrato da API e dados de demonstração, com os motores oficiais da Receita
  Federal (Regime Regular e Simples Nacional) em Docker (#1, #2).
- **Núcleo de cálculo:** CBS, IBS e IS por item e o preço que mantém a margem, sempre a partir das
  calculadoras oficiais (#3).
- **Agente:** copiloto com busca de NCM, verificador das respostas e proteção da demonstração (#4).
- **Diferencial B2B:** comparação entre o Simples tradicional e o híbrido para quem vende a empresas (#5).
- **Recorrência:** importação de NF-e de compra, histórico de custo, alertas de margem e painel do
  contador (#6, #19).
- **Interface:** cliente tipado, sessão e CSP com Trusted Types (#11); telas do Painel, do Catálogo, de
  Notas e de Regime (#18, #20).
- **Contas:** segundo fator (TOTP), sessão em cookie e o CNPJ como permissão (#21); aceite dos termos,
  página inicial, criar conta, entrar e Sua conta (#22, #23, #24, #25).
- **Empresa e catálogo:** empresa própria, CNPJ alfanumérico, catálogo editável, clientes B2B e o item
  criado a partir da nota (#26, #27, #28, #29, #30).
- **Organização:** contador, convites, seletor de empresa, sugestões e o chat com o Claude na tela
  (#32, #34, #35).
- **Chat aberto ao visitante:** a chave do time com cota por pessoa e teto diário em dólares (#48).
- **Redesenho da interface:** vidro perolado, barra lateral, Painel e páginas públicas (#49, #50).
- **Entrega:** empacotamento para deploy, testes ponta a ponta com Playwright, checklist e roteiros (#41);
  demonstração pública na Azure (#54).
- **Execução local com um comando:** `iniciar.sh` e `iniciar.ps1` (#47).
- Espaço de avaliação isolado por visitante (#9).
- Mensagens de validação em português (#17).

### Alterado

- Rotas organizadas em routers, com erros no formato da RFC 9457 (#7).

### Corrigido

- Revisão de usabilidade: botões que gravam, termos técnicos fora da tela principal, selo de
  "Premissa a validar" e tradicional × híbrido lado a lado no Catálogo (#51, #52, #53, #55).
- Margem calculada sem o restante do DAS e a empresa de exemplo classificada como EPP (#45).
- Sugestão de item arquivado e crédito do motor no Painel (#44).
- Papel na gravação, novo aceite dos termos e a conta entre abas (#33).
- Aviso da troca de anexo em `/empresa` (#31).
- Achados do fim da Fase 2 (#46) e do teste da demonstração (#56).

### Segurança

- Proteções do navegador contra XSS, CSRF e DNS rebinding (#10).
- Dependências travadas, verificação de tipos, `pip-audit`, `gitleaks` e cobertura no CI (#8).
- Segredo do TOTP cifrado em repouso e falha da IA com mensagem fixa (#41).
- Token da demonstração obrigatório no deploy e teto diário de gasto da IA (#43).
- Exclusão e exportação dos dados da empresa, em linha com a LGPD (#27, #29).
- Vulnerabilidades do `npm audit` corrigidas (`minimatch` e `cross-spawn`) (#118).

### Documentação

- Mapa do projeto por funcionalidade (#42), pesquisa de hospedagem (#36) e ADRs de 0001 a 0021.

[Não lançado]: https://github.com/FabioBarbosaGonsalez/ContaAI-Hackathon-2026/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/FabioBarbosaGonsalez/ContaAI-Hackathon-2026/releases/tag/v1.0.0
