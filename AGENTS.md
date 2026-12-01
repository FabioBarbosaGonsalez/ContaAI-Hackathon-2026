# Instruções para agentes de IA neste repositório

## "O que falta fazer?"

A resposta é o arquivo `PENDENCIAS.md`, e só ele. Ele fica só na máquina de quem trabalha no projeto (está no `.gitignore`, fora do GitHub); se não existir, diga isso em vez de montar uma lista. Ao receber essa pergunta (ou "o que resta", "próximos passos", "o que está pendente"):

1. Leia `PENDENCIAS.md` inteiro.
2. Liste **todos** os itens das quatro seções, com o número de cada um (P1, U1, C1, F1...), sem resumir, juntar ou omitir nenhum, e diga quais dependem de uma pessoa (seção 1).
3. Não invente pendências que não estão lá. Se notar algo que parece faltar e não está no arquivo, diga isso à parte, como uma observação, citando o arquivo e a linha onde viu.

## Ao trabalhar no repositório

- Ao resolver um item de `PENDENCIAS.md`, tire-o do arquivo local (ou marque-o como feito) junto com o PR. Ao deixar algo para depois, acrescente-o.
- As regras do projeto estão no fim do [plano v2.1](docs/plano-v2.1.md) ("Como cada etapa é feita"): só ferramentas gratuitas (sinalizar qualquer custo antes), nunca inventar informação (o que não foi verificado fica marcado assim), conferir segurança e vazamento de dados, e varrer o plano, o código e a documentação atrás de inconsistências ao fim de cada etapa.
- Nome e e-mail de integrantes do time nunca entram no repositório, nos commits, nos PRs nem em serviço externo.
- Segredos (chaves de API, tokens, o `.env`) nunca entram no git.
- O frontend não tem Prettier: o estilo é aspas simples, 120 colunas e vírgula final, formatado à mão.
- O fluxo de branches e PRs está em [CONTRIBUTING.md](CONTRIBUTING.md).
