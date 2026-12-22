# LGPD no ContaAI

Este documento junta, para quem desenvolve e para quem avalia o projeto, o que o ContaAI trata de dado pessoal, com
que base, com quem compartilha, por quanto tempo guarda e como a pessoa exerce os direitos dela. O texto para o
usuário é a página **Privacidade** (`frontend/src/telas/Privacidade.tsx`, atualizada em 2026-12-22, `legal.ts`); este
documento a resume e aponta o código de cada regra. Se os dois divergirem, a página e o código valem, e este documento
está errado.

**Sem revisão jurídica.** A política e este resumo foram escritos pelo time a partir da lei e do guia da ANPD (as
fontes estão no começo de `Privacidade.tsx`), e não foram revistos por um advogado.

## Quem responde

A página mostra só "Equipe ContaAI". O art. 9º, III e IV, e o art. 41, § 1º, pedem o contato do controlador e do
encarregado; ele não aparece por decisão do usuário (risco registrado no plano v2.1, C2, decisão 4).

## Base legal

- **Conta e empresa:** execução do contrato formado pelos termos de uso, a pedido do titular (art. 7º, V). Os dados da
  conta servem para criar a conta, deixar a pessoa entrar e protegê-la; os da empresa, para os cálculos que ela pede.
  O aceite dos termos fica gravado com a versão e a data (`POST /contas`, campo `termosAceitos`; `POST /conta/termos`
  para aceitar uma versão nova).
- **Chat com IA real:** consentimento específico e em destaque para a transferência internacional (art. 33, VIII),
  gravado com a versão do aviso e a data (`POST /conta/ia`; o texto do aviso vem de `backend/app/contas/aviso_ia.py`) e
  revogável a qualquer momento, sem custo (art. 8º, § 5º; `POST /conta/ia/retirar`). Sem o aceite, o chat responde
  pelo roteiro do ContaAI e nada sai do servidor. Na demonstração, sem conta, o aceite vale só para a conversa aberta.
- **Alerta de margem por e-mail:** consentimento (art. 7º, I), gravado com a versão do aviso e a data
  (`POST /conta/alerta-por-email`; o texto vem de `backend/app/contas/aviso_email.py`) e revogável a qualquer momento,
  sem custo e sem precisar entrar (art. 8º, § 5º). O envio está desligado ([ADR 0023](adr/0023-alerta-por-email.md)).
- **Cookies:** os dois cookies são estritamente necessários, e por isso não há pedido de consentimento para eles
  (guia de cookies da ANPD, 2022, p. 20).

## Dados tratados

**Na demonstração, sem conta:** nenhum dado pessoal. O espaço de avaliação guarda no navegador só um identificador
sorteado (`localStorage`, `frontend/src/sessao/espaco.ts`).

**Com conta** (`backend/app/contas/migracoes/`):

- o e-mail e o nome da organização;
- a senha só como resumo Argon2id; o segredo do segundo fator, cifrado com AES-256-GCM no deploy
  ([ADR 0020](adr/0020-deploy.md)); os códigos de recuperação e o token da sessão só como resumo SHA-256;
- as sessões (início, último uso, vencimento), as falhas seguidas de entrada e a espera ou o bloqueio;
- os avisos de segurança, só o tipo e a data, sem IP e sem navegador;
- a versão dos termos e do aviso do chat aceitos, com a data;
- quantas perguntas a pessoa fez à IA no dia, só o número, sem o texto;
- de quem aceitou o alerta por e-mail: a versão do aviso, a data, o código do link para parar de receber e, por
  organização, quantos alertas faltam avisar, as tentativas e quando o próximo e-mail pode sair;
- os convites pendentes: o e-mail convidado, o papel e o vencimento, com o link só como resumo SHA-256.

**Da empresa**, no banco da organização (`backend/app/persistencia/migracoes/`, [ADR 0018](adr/0018-telas-da-empresa-propria.md)):
o CNPJ, a razão social e o cadastro fiscal; o catálogo, os preços, os custos, as classificações e os alertas; das
notas importadas, o emitente, a série, o número, a data, o resumo SHA-256 do arquivo e o recibo (o XML não é
guardado); os clientes empresa; e as sugestões do contador, com a referência à conta de quem sugeriu (o e-mail dele não
vai ao banco do cliente).

**Registros técnicos:** o banco da conta não guarda o IP. O limite por IP e a cota de perguntas de quem não tem conta
ficam só na memória do processo, e o IP da cota é trocado por um resumo BLAKE2b com chave que muda a cada dia
(`pessoa_do_ip`, em `backend/app/seguranca.py`). O log da API grava o método, a rota sem os dados dela (o CNPJ não
entra), o resultado e a duração, sem IP e sem dado pessoal; um erro inesperado entra só com o tipo e o lugar no código.
O proxy não grava log de acesso. Os logs giram em até 3 arquivos de 10 MB por serviço (`deploy/compose.yml`, conferido
em `frontend/src/telas/legal.test.ts`). O que o projeto faz para proteger esses dados está em
[docs/seguranca.md](seguranca.md).

## Com quem os dados são compartilhados

| Quem | O quê | Papel na LGPD |
|---|---|---|
| As calculadoras oficiais da Receita | Só os itens e a operação (data, UF, município, atividade), nunca o CNPJ, a razão social ou dado pessoal (`backend/app/motores/requisicoes.py`) | Rodam no próprio servidor do ContaAI; nada sai dele |
| Anthropic, nos Estados Unidos | Só com o aceite do aviso: a pergunta, a conversa e os dados da empresa que o chat consulta (que podem trazer o nome e o CNPJ) | Transferência internacional com consentimento (art. 33, VIII). A Anthropic não usa os dados para treinar modelos sem permissão; o prazo de guarda dela **não foi verificado** (a página dela não cita um número) |
| Microsoft Azure, região West US 2 | O servidor inteiro: os bancos, os logs e as cópias de segurança | Operador (art. 5º, VII), que guarda os dados em nome do ContaAI |
| O serviço de envio de e-mail | **Hoje, nada: o envio está desligado e o serviço não foi escolhido.** Quando ligado, só de quem aceitou: o endereço e a mensagem, com quantos alertas novos há e os links, sem a empresa, produto ou valor | Operador; a página de privacidade precisa dizer o nome dele antes de ligar |
| Os integrantes da organização | Os dados da empresa; o dono vê também a lista de integrantes com o e-mail de cada um | Quem o dono convidou; o contador só sugere |

O ContaAI não guarda a conversa do chat: ela fica na aba aberta e some ao recarregar, trocar de empresa ou sair. Não há
cookie de análise, de publicidade nem de terceiros.

## Retenção

| Dado | Por quanto tempo | Onde está a regra |
|---|---|---|
| A conta e os dados dela | Até a pessoa excluir a conta | `Contas.excluir` |
| A empresa e os dados dela | Até o dono excluir a empresa, e no máximo enquanto a organização existir | `POST /empresas/{cnpj}/excluir` |
| Cadastro sem o segundo fator confirmado | 30 minutos depois do cadastro ou da última entrada com a senha, e depois é apagado | `PENDENTE` |
| Sessões | 30 minutos sem uso ou 8 horas no total; apagadas depois de vencer | `SESSAO_OCIOSA`, `SESSAO_TOTAL` |
| Etapa entre a senha e o código | 5 minutos | `PASSE` |
| Convite | Até ser aceito ou cancelado, ou 7 dias | `CONVITE` |
| Contagem de perguntas à IA | Só a do dia | `backend/app/agente/cota.py` |
| Aceite do aviso do chat | Até a pessoa retirar o aceite ou excluir a conta | `POST /conta/ia/retirar` |
| Aceite do alerta por e-mail | Até a pessoa retirar o aceite ou excluir a conta | `POST /conta/alerta-por-email/retirar`, `POST /email/descadastrar` |
| Código do link para parar de receber, e a linha da fila | O código, até a exclusão da conta (o link de um e-mail antigo continua servindo); a linha, até a pessoa sair da organização ou excluir a conta | `migracoes/0007_alerta_por_email.sql` |
| Cópias de segurança | Uma por dia; ficam as 7 mais recentes. O que é excluído sai das cópias em até 7 dias | `deploy/backup.sh`, `MANTER` |

As constantes sem arquivo indicado estão em `backend/app/contas/comum.py`. O `frontend/src/telas/legal.test.ts`
confere que os números da página são os do backend e do `deploy/`.

## Direitos do titular (art. 18)

| Direito | Como | Rota |
|---|---|---|
| Confirmação e acesso | "Sua conta", no menu da conta | `GET /conta` |
| Portabilidade (cópia dos dados) | "Sua conta" → baixar os dados, com a senha. Um JSON com a conta e as empresas da organização, que diz o que fica de fora; o arquivo do contador não leva as empresas dos clientes | `POST /conta/dados` |
| Eliminação da empresa | "Configurações da empresa", com a senha e o CNPJ digitado; só o dono | `POST /empresas/{cnpj}/excluir` |
| Revogação do consentimento do chat | "Sua conta", quando quiser | `POST /conta/ia/retirar` |
| Revogação do consentimento do alerta por e-mail | "Sua conta" ou o link de cada e-mail, sem entrar | `POST /conta/alerta-por-email/retirar`, `POST /email/descadastrar` |
| Eliminação da conta | "Sua conta", com a senha. Apaga a conta e todas as organizações que ficariam sem dono ou membro, com o banco de cada uma. A única dona de uma organização com outros membros precisa passar a posse antes (409) | `POST /conta/excluir` |

A senha pedida de novo nas ações definitivas conta como falha de entrada quando está errada, com a mesma espera e o
mesmo bloqueio da entrada ([ADR 0015](adr/0015-contas.md)). O dado excluído é sobrescrito com zeros
(`secure_delete`), e o WAL é esvaziado depois da exclusão, para não ficar legível no arquivo
(`backend/app/persistencia/banco.py`).

## Em aberto

- Sem revisão jurídica da política e dos termos.
- O contato do controlador e do encarregado não aparece (decisão do usuário).
- O prazo de guarda da Anthropic não foi verificado.
- O e-mail não é verificado no cadastro ([docs/seguranca.md](seguranca.md), "Em aberto"). Por isso, o alerta por e-mail
  não deve ser ligado em produção antes da #189: o aceite poderia não ser de quem recebe.
