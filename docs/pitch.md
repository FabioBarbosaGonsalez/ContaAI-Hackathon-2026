# Roteiro do pitch

Para quem vai apresentar à banca. Ensaiar duas vezes (plano v2.0, E6-02). Cada afirmação aponta para onde está a prova no repositório. O que não foi verificado está marcado assim e não deve ser dito como fato.

## 1. O problema (30 s)

- Em 2027 começa a CBS (LC 214/2025). A pequena empresa do Simples que vende a outras empresas passa a disputar o cliente com quem gera crédito de imposto.
- O dono não sabe quanto de CBS e IBS incide em cada item, que preço mantém a margem, nem se vale ir para o Simples híbrido.

## 2. O que o ContaAI faz (60 s, junto com a demonstração ou o vídeo)

- **Calcula com as calculadoras oficiais da Receita Federal** (regime regular 1.7.2 e Simples Nacional 1.0.2, MIT, publicadas pela Portaria Cotec nº 342/2026). Nenhum código nosso calcula alíquota, base ou tributo (P1, [README](../README.md)).
- **A IA não faz conta:** só chama as ferramentas do backend e explica o que voltou. Um verificador barra a resposta que cita um número fora dos resultados (ADR 0006).
- **A classificação fiscal é decisão do dono ou do contador:** o ContaAI propõe as opções que a calculadora oficial aceita e só calcula depois da confirmação (P3).
- **Decisão de regime:** o crédito que o cliente leva, o caixa da empresa e o preço de empate, com as premissas e a fonte de cada uma (ADR 0007).
- **Recorrência:** a nota de compra entra, a margem é recalculada, e o alerta sugere o preço (ADR 0008).
- **Contador:** a carteira de clientes num painel, com convites, o seletor de empresa e sugestões de preço; o contador sugere, e o dono decide (ADR 0019).

## 3. Por que confiar (30 s)

- Toda conta vem das calculadoras oficiais, com a memória de cálculo e a lei a um clique.
- Contas com segundo fator (TOTP), sessão em cookie `HttpOnly` e `SameSite=Strict`, o segredo do segundo fator cifrado, logs sem IP e sem CNPJ e as calculadoras numa rede sem internet ([segurança](seguranca.md), ADRs 0015 e 0020).
- Testes: as respostas de referência contra as calculadoras (golden), os testes do backend e da tela, uma varredura do OWASP ZAP sem falha e 26 testes de ponta a ponta no navegador (ADR 0020).
- O chat com IA real só com consentimento específico (LGPD, art. 33, VIII), com cota diária e troca automática para o roteiro sem IA (ADR 0019).

## 4. Modelo de negócio (30 s)

Os canais do plano v2.0 (seção 20). **São hipóteses: nenhum deles foi validado com cliente.**

| Canal | Como cobra |
|---|---|
| Contadores (principal) | Por CNPJ ativo por mês, com o painel de vários clientes |
| Bancos, maquininhas e ERPs | Licença ou API embutida |
| Direto ao empresário | Grátis para o MEI; plano pago para ME e EPP, com alertas e decisão de regime |

- **Validação:** a mensagem aos contadores está em [validação](validacao.md). **Citar só uma resposta registrada e autorizada.** Sem resposta, dizer que a validação está em andamento.
- **O MEI** ainda não está no cadastro (as regras do SIMEI na reforma não foram lidas; lista interna de pendências, F9).

## 5. Próximos passos (15 s)

- A nota pela foto do DANFE, para quem não recebeu o XML (estudo feito; [plano v2.1](plano-v2.1.md)).
- Uma entrada resistente a phishing (passkey), o PostgreSQL e o MEI (lista interna de pendências, seção 4).

## 6. Fecho (15 s)

> "O ContaAI é um copiloto de preço e margem para a pequena empresa na reforma tributária. Toda conta vem das calculadoras oficiais da Receita; a IA só explica. É uma estimativa, não é parecer fiscal e não substitui o contador."

## Não dizer

- Números de mercado (tamanho, quantidade de escritórios ou de clientes por escritório): o plano v2.0 cita uma faixa sem fonte verificada.
- Que as alíquotas de 2027 são oficiais: são premissas (P6). 8,8% e 11,3% nunca como alíquota oficial.
- Nome de pessoa do time em slide, vídeo ou repositório.
