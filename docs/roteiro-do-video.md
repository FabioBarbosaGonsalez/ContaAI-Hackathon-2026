# Roteiro do vídeo (3 minutos)

Para a pessoa do time que vai gravar. Segue a seção 19 do plano v2.0, ajustada ao que a tela mostra hoje. Todos os números abaixo foram lidos da própria tela, na pilha do deploy, em 2026-11-28. Se algum número mudar na hora de gravar, vale o da tela.

## Antes de gravar

- Abrir a URL pública (ou `https://localhost:8443`, com a pilha do deploy de pé) numa janela anônima, em 1440 px de largura.
- Na página inicial: **Explorar a demonstração**. Depois, no alto da tela: **Criar meu espaço de teste**. Só o espaço deixa gravar a correção, importar a nota e aplicar o preço, e ele não muda a demonstração dos outros.
- Deixar à mão o arquivo `data/demo/notas/nfe-compra-2.xml`. Ele também pode ser baixado na própria tela de Notas.
- O chat responde pelo roteiro, sem IA e sem custo. Com a IA real ligada, a resposta muda de texto, mas os números continuam vindo das calculadoras oficiais.

## As cenas

| Tempo | Na tela | O que dizer |
|---|---|---|
| 0:00 a 0:25 | Página inicial, depois o Painel da Distribuidora Serra Azul (fictícia) | "Esta é a Distribuidora Serra Azul, uma empresa de pequeno porte do Simples, fictícia. Em 2027 começa a CBS. Quem compra dela, o Mercado Bom Preço, também fictício, quer crédito de imposto, e no Simples tradicional ela quase não gera crédito. O risco é perder o cliente." |
| 0:25 a 1:00 | Chat: o exemplo "Cadastra arroz polido, cerveja de malte e chocolate não recheado". Os cartões trazem as NCMs e as classificações que a calculadora oficial aceita. Depois, no Painel, **Corrigir** na carne (VSN-047), a escolha de uma das classificações válidas e **Gravar a classificação** (a escolha é de quem conhece o produto; o roteiro não indica qual é a certa) | "O dono escreve o que vende. O ContaAI busca a NCM nos dados abertos da Receita e mostra as classificações que a calculadora oficial aceita, mas a decisão é dele ou do contador: nada é calculado antes da confirmação. Aqui a calculadora recusou a classificação da carne, o erro VSN-047, e a tela mostra as opções válidas." |
| 1:00 a 1:40 | Regime: a venda ao Mercado Bom Preço, o caixa da empresa, o preço de empate e as premissas | "Agora a decisão de regime. No Simples híbrido, o cliente leva R$ 1.626,26 de crédito por mês, contra R$ 233,63 no tradicional. Em troca, a empresa paga R$ 173,90 a mais de imposto por mês. Para empatar com um concorrente do regime regular no tradicional, o preço teria de cair para R$ 18.489,49. É simulação: as alíquotas de 2027 são premissas, e cada uma está aqui com a fonte." |
| 1:40 a 2:15 | Notas: importar a `nfe-compra-2.xml`. O recibo da nota 1002. Depois, no Painel, o preço que volta à meta (R$ 3,97): digitar 3,97 em **Seu novo preço** e clicar em **Mudar o preço**. Por fim, **Por que esse valor?** num item do Catálogo | "Todo mês chegam notas de compra. O custo da cerveja subiu 17,31%, e a margem caiu de 24,12% para 11,19%, abaixo da meta de 15%. O ContaAI sugere R$ 3,97, calculado pela calculadora oficial. Quem decide e digita o preço é o dono. A tela mostra a memória de cálculo e a lei a um clique." |
| 2:15 a 2:45 | Contador: a carteira com as três empresas fictícias, a Mercearia Vale Verde primeiro, com 2 alertas | "O contador vê a carteira inteira, com a empresa que tem mais alertas primeiro. O modelo de negócio é por CNPJ ativo por mês: um escritório acompanha os clientes do Simples na transição num painel só." |
| 2:45 a 3:00 | O rodapé, com o aviso e as versões das calculadoras | "Toda conta vem das calculadoras oficiais da Receita Federal; a IA só interpreta e explica. **É uma estimativa baseada nas calculadoras oficiais. Não é parecer fiscal e não substitui o contador.** Os dados são fictícios, e 2027 é simulação." |

A frase em negrito precisa ser **dita em voz** (checklist da seção 21 e princípio P9).

## Diferenças em relação à seção 19 do plano v2.0

- **A correção ao vivo:** o plano previa o REG-011. Na demonstração de hoje, o item a corrigir é a carne, com o VSN-047 (a NCM não combina com a classificação). O cartão do chat também mostra as classificações válidas antes de confirmar.
- **A citação do contador:** só entra no vídeo com resposta e autorização registradas em [validação](validacao.md) (lista interna de pendências, P7). Sem isso, a cena do contador fica sem citação.

## Depois de gravar

- Conferir que o aviso foi dito em voz e que nenhum dado real aparece (outra aba, notificação, e-mail).
- O vídeo é da pessoa que gravou e fica fora do repositório. O link entra no README.
