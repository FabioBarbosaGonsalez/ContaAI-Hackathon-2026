# ADR 0023: o alerta de margem por e-mail (etapa L6)

- Status: aceito, com o envio **desligado** por padrão; faltam escolher o serviço de e-mail e verificar o e-mail no cadastro (#189)
- Data: 2026-12-22
- Etapa: L6, issue #116
- Completa: o [ADR 0008](0008-nfe-historico-e-alertas.md) (os alertas) e o [ADR 0015](0015-contas.md) (as contas)
- Código: `backend/app/correio.py`, `backend/app/contas/avisos.py`, `aviso_email.py`, `migracoes/0007_alerta_por_email.sql`,
  `backend/app/api/rotas/correio.py`; `frontend/src/telas/Conta.tsx`, `Descadastro.tsx`

## Contexto

O alerta de margem só aparecia para quem abria o ContaAI. A #116 pede que ele chegue também por e-mail. O serviço de
envio, o gasto e o domínio são decisões do time que ainda não foram tomadas, e o e-mail do cadastro não é verificado
(ADR 0015, decisão 2): a caixa pode ser de outra pessoa.

## Decisões

1. **SMTP, com a biblioteca padrão** (`smtplib`). Qualquer serviço de e-mail serve, sem dependência nova e sem prender o
   projeto a um deles. Só liga com `CONTAAI_SMTP_HOST`; pela metade (sem remetente ou sem o endereço público), a API não
   sobe e diz o que falta.
2. **TLS sempre,** com o certificado conferido (`starttls` ou `tls`). Se o servidor não oferecer o STARTTLS, nem a senha
   nem a mensagem saem. Sem criptografia, só com o servidor na própria máquina (teste).
3. **Consentimento por pessoa** (LGPD, art. 7º, I), desligado até a pessoa aceitar em "Sua conta". Fica gravada a versão
   do aviso e a data. Se o texto mudar, a versão muda e o envio para até um novo aceite. Vale para todas as organizações
   de que a pessoa participa, em qualquer papel, porque todo integrante já lê os alertas.
4. **Mensagem com o mínimo:** quantos alertas novos há e os links. Sem o nome da organização, produto, valor ou CNPJ,
   porque o e-mail não é verificado.
5. **Fila no `contas.db`,** uma linha por pessoa e organização, com a contagem do que falta avisar. No máximo um e-mail
   por hora para cada organização: uma leva de notas vira um aviso só. Falhou, tenta de novo depois de 1 min, 5 min,
   15 min, 1 h e 4 h; depois desiste, e o alerta continua no Painel. Endereço recusado de vez (5xx): desiste na hora.
   Os números são nossos, sem norma por trás. Logo antes de cada envio, a fila confere de novo o aceite e já marca a
   próxima saída para dali a uma hora: quem parou no meio de uma leva não recebe, e uma gravação que falhe depois do
   envio não repete o e-mail a cada passada.
6. **Descadastro sem entrar na conta** (LGPD, art. 8º, § 5º): em "Sua conta", pelo link `/descadastro#código` e pelo
   botão do programa de e-mail (`List-Unsubscribe-Post`, RFC 8058). Abrir o link não muda nada, porque antivírus de
   e-mail abrem os links; só o clique descadastra. O código fica no fragmento, que não vai ao servidor. No botão do
   programa de e-mail ele vai na query, como a RFC pede; a API não grava a query no log, e o log de erros do
   Caddy, que a gravava (com o IP) quando a API estava fora do ar, passou a sair sem o pedido (`deploy/Caddyfile`).
7. **O código fica em texto no banco,** e não como resumo: o servidor precisa dele para montar cada e-mail, e ele só
   serve para parar os avisos. Dura até a conta ser excluída, para o link de um e-mail antigo continuar servindo.

## Consequências

- **Não ligar em produção antes da #189.** Sem verificar o e-mail, uma pessoa pode cadastrar o endereço de outra e
  aceitar por ela. A mensagem mínima, o limite por hora e o descadastro sem login reduzem o dano, mas o consentimento
  não seria de quem recebe.
- Ao escolher o serviço, o aviso (`aviso_email.py`, com versão nova) e a página de privacidade passam a dizer o nome dele
  e, se ele ficar fora do Brasil, a transferência internacional.
- O envio é "pelo menos uma vez": se a API cair entre o servidor aceitar o e-mail e a fila registrar isso, ele sai de
  novo uma hora depois. Ao parar, a API termina o envio em curso e não começa outro.
- A fila supõe um processo só da API, como o deploy roda. Dois mandariam o mesmo aviso.

- O limite por hora vale por conta: quem tem vários endereços que chegam à mesma caixa (`nome+1@...`) recebe um aviso
  de cada. O endereço que o envio leria como outro (`(1)nome@...`) é recusado. O resto fica com a #189.

## Descartado

- **A API HTTP de um serviço:** prenderia o projeto a ele antes da escolha.
- **Um e-mail por alerta:** uma nota com muitos produtos encheria a caixa.
- **Descadastrar ao abrir o link:** o antivírus de e-mail descadastraria a pessoa.
