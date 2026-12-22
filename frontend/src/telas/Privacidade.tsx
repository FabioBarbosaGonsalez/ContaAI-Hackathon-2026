// Política de privacidade (C2, T8; ADR 0016). Rascunho sem revisão jurídica.
//
// Fontes lidas em 2026-11-26:
// - LGPD (Lei nº 13.709/2018), no Planalto: art. 5º (definições), 7º (bases legais; o inciso V é a execução de
//   contrato a pedido do titular), 9º (o que informar ao titular), 18 (direitos) e 41 (encarregado);
// - ANPD, "Guia orientativo: cookies e proteção de dados pessoais" (out/2022): cookies necessários (p. 10), o
//   consentimento não é a base adequada para os estritamente necessários (p. 20), e a política de cookies pode
//   ser uma seção da política de privacidade, com finalidade, retenção e compartilhamento (p. 28-29).
//
// Cada dado guardado vem das migrações de backend/app/contas/migracoes e, os da empresa (C3a, ADR 0018), de
// backend/app/persistencia/migracoes; os prazos, de REGRAS_DA_CONTA e de COOKIES (conferidos com o backend em
// legal.test.ts). O id do espaço, de sessao/espaco.ts. O que vai às calculadoras, de
// backend/app/motores/requisicoes.py (os itens, a data, a UF, o município e a atividade).
//
// Lidos em 2026-11-28 (3c-B, ADR 0019): LGPD, art. 33, VIII (transferência internacional com consentimento específico
// e em destaque) e art. 8º, §§ 2º, 4º e 5º (prova, finalidade e revogação); a página de retenção da API da Anthropic
// ("Retained data is never used for model training without your express permission"). O prazo de guarda do provedor
// NÃO foi verificado: a página não cita um número. O texto do aviso do chat vem do backend (app/contas/aviso_ia.py).
//
// Risco registrado no plano v2.1 (C2, decisão 4): o art. 9º, III e IV, e o art. 41, § 1º, pedem o contato do
// controlador e do encarregado. A página mostra só "Equipe ContaAI", por decisão do usuário (PENDENCIAS.md, P6).
//
// L6 (ADR 0023): o alerta de margem por e-mail, com o consentimento (art. 7º, I) e a revogação (art. 8º, § 5º). O envio
// vem desligado; o serviço de entrega ainda não foi escolhido e, quando for, entra aqui pelo nome, como operador.
//
// E6 (ADR 0020): os logs do servidor, as cópias de segurança e o provedor de hospedagem (operador, art. 5º, VII),
// pendências que o ADR 0016 deixou para o deploy. As regras vêm de REGRAS_DO_DEPLOY (conferidas com deploy/ em
// legal.test.ts). O provedor é a Microsoft Azure, região West US 2 (PENDENCIAS.md, U5, feito em 2026-11-30).

import { CHAVE_ARMAZENAMENTO_ESPACO } from '../sessao/espaco.ts';
import { Link } from '../shell/navegacao.tsx';
import { ATUALIZACAO_PRIVACIDADE, COOKIES, REGRAS_DA_CONTA as R, REGRAS_DO_DEPLOY as D, dataDaVersao } from './legal.ts';
import { TextoLegal } from './TextoLegal.tsx';

export function Privacidade() {
  return (
    <TextoLegal
      titulo="Privacidade"
      subtitulo={`Atualizada em ${dataDaVersao(ATUALIZACAO_PRIVACIDADE)}`}
      outro={{ para: '/termos', nome: 'Termos de uso' }}
      secoes={[
        {
          id: 'privacidade-quem',
          titulo: 'Quem responde pelos dados',
          conteudo: (
            <>
              <p>Equipe ContaAI.</p>
            </>
          ),
        },
        {
          id: 'privacidade-demonstracao',
          titulo: 'Na demonstração, sem conta',
          conteudo: (
            <>
              <p>A demonstração não pede nenhum dado pessoal.</p>
              <p>
                Quando você cria um espaço próprio, o navegador guarda o identificador do espaço no armazenamento local
                (<code>localStorage</code>, chave <code>{CHAVE_ARMAZENAMENTO_ESPACO}</code>). É um código sorteado, sem dado
                pessoal, que abre o mesmo espaço em outra aba. Ele é apagado quando você sai do espaço ou quando o espaço
                vence.
              </p>
            </>
          ),
        },
        {
          id: 'privacidade-conta',
          titulo: 'Com conta: o que fica guardado',
          conteudo: (
            <>
              <ul>
                <li>o e-mail e o nome da organização;</li>
                <li>a senha, só como resumo Argon2id: a senha em si não é guardada;</li>
                <li>o segredo do segundo fator, para conferir os códigos do aplicativo;</li>
                <li>os códigos de recuperação, só como resumo SHA-256;</li>
                <li>as sessões abertas: só o resumo do token, o início, o último uso e o vencimento;</li>
                <li>quantas tentativas erradas seguidas houve, e a espera ou o bloqueio;</li>
                <li>avisos de segurança, como “código de recuperação usado”: só o tipo e a data, sem IP e sem navegador;</li>
                <li>a versão dos termos que você aceitou e a data do aceite;</li>
                <li>se você aceitou o aviso do chat com IA: a versão do aviso e a data do aceite;</li>
                <li>quantas perguntas você fez à IA no dia: só o número, sem o texto da conversa;</li>
                <li>
                  se você aceitou receber o alerta de margem por e-mail: a versão do aviso, a data do aceite, o código do
                  link para parar de receber e, para cada organização, quantos alertas faltam avisar e quando o próximo
                  e-mail pode sair;
                </li>
                <li>
                  os convites que o dono da organização fez e que ainda não foram aceitos: o e-mail convidado, o papel e o
                  vencimento. O link do convite é guardado só como resumo SHA-256. Na tela, o código fica depois do{' '}
                  <code>#</code> no endereço, parte que o navegador não manda ao servidor; ao abrir o link, a tela o tira do
                  endereço e o guarda só na memória da aba, sem gravar no navegador, e o envia à API só para abrir ou aceitar
                  o convite.
                </li>
              </ul>
              <p>Quando você cadastra a empresa, ficam guardados também, no espaço da sua organização:</p>
              <ul>
                <li>
                  o CNPJ, a razão social, o regime no Simples, a UF, o município, a atividade e as alíquotas do DAS que
                  você informar nas configurações;
                </li>
                <li>os itens do catálogo, os preços, os custos, as classificações e os alertas;</li>
                <li>
                  das notas de compra importadas: o emitente, a série, o número, a data, o resumo SHA-256 do arquivo e o
                  recibo da importação. O arquivo XML não é guardado: guarde as suas notas, porque o ContaAI não é o seu
                  arquivo fiscal;
                </li>
                <li>os clientes empresa: o CNPJ, a razão social, o regime, o local e a compra mensal;</li>
                <li>
                  as sugestões do contador: o item, o preço ou a classificação sugerida, o motivo, as datas e a referência à
                  conta de quem sugeriu (o e-mail dele não fica no espaço da empresa).
                </li>
              </ul>
              <p>
                Os dados da conta servem só para criar a conta, deixar você entrar e proteger a conta; os da empresa, para
                os cálculos que você pede. A base legal é a execução do contrato que os{' '}
                <Link para="/termos">termos de uso</Link> formam, a seu pedido (LGPD, art. 7º, V). O alerta de margem por
                e-mail depende do seu consentimento (LGPD, art. 7º, I): sem ele, nenhum e-mail é enviado.
              </p>
            </>
          ),
        },
        {
          id: 'privacidade-organizacao',
          titulo: 'Quem mais vê os dados da empresa',
          conteudo: (
            <>
              <p>
                As pessoas que o dono convida para a organização: os membros e o contador. Todos veem os dados da empresa. O
                contador só sugere, e quem decide é o dono ou um membro. Quem recebe uma sugestão vê o e-mail do contador
                que a fez. Só o dono vê a lista das pessoas da organização, com o e-mail de cada uma.
              </p>
              <p>
                Quando alguém sai ou é tirado da organização, o acesso acaba na hora. O arquivo dos dados do contador não leva
                as empresas dos clientes: elas são do cliente.
              </p>
            </>
          ),
        },
        {
          id: 'privacidade-cookies',
          titulo: 'Cookies',
          conteudo: (
            <>
              <p>O ContaAI usa dois cookies, só depois que você começa a entrar ou a criar a conta:</p>
              <div className="tabela__moldura">
                <table className="tabela legal__tabela">
                  <thead>
                    <tr>
                      <th scope="col">Cookie</th>
                      <th scope="col">Para quê</th>
                      <th scope="col">Quanto tempo</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td>
                        <code>{COOKIES.sessao}</code>
                      </td>
                      <td>Mantém você conectado.</td>
                      <td>
                        Até {R.sessaoOciosaMin} minutos sem uso, ou {R.sessaoTotalH} horas depois de entrar. Sair apaga.
                      </td>
                    </tr>
                    <tr>
                      <td>
                        <code>{COOKIES.passe}</code>
                      </td>
                      <td>Guarda a etapa entre a senha e o código, ou entre o cadastro e a confirmação do segundo fator.</td>
                      <td>{R.passeMin} minutos.</td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <p>
                Os dois são <code>HttpOnly</code> (o código da página não os lê), <code>Secure</code> (só andam por
                conexão segura) e <code>SameSite=Strict</code> (outro site não os envia). São estritamente necessários: sem
                eles não dá para entrar. Por isso não há pedido de consentimento para eles, como orienta o guia de cookies
                da ANPD (2022).
              </p>
              <p>O ContaAI não usa cookies de análise, de publicidade nem de terceiros.</p>
            </>
          ),
        },
        {
          id: 'privacidade-registros',
          titulo: 'Registros técnicos',
          conteudo: (
            <>
              <p>
                O banco de dados da conta não guarda o endereço IP. O limite de pedidos por IP fica só na memória do
                servidor e some quando ele reinicia. Sem conta, a cota de perguntas do dia à IA também é contada pelo
                IP, só na memória do servidor e com o IP trocado por um resumo com uma chave que muda a cada dia; a
                contagem some na virada do dia ou quando o servidor reinicia. O log técnico da API registra, de cada
                pedido, só o tipo, a rota sem os dados dela (por exemplo, <code>/empresas/{'{cnpj}'}</code>, nunca o
                CNPJ), o resultado e quanto tempo levou: sem o IP e sem dado pessoal. Um erro inesperado entra no log só
                com o tipo e o lugar do código onde aconteceu, sem a mensagem.
              </p>
              <p>
                O servidor que recebe os pedidos antes da API (o proxy, que faz o HTTPS) não grava log de acesso. Os logs
                técnicos ficam no servidor e giram por tamanho: até {D.arquivosDeLog} arquivos de {D.mbPorArquivoDeLog}{' '}
                MB por serviço; os mais antigos são apagados.
              </p>
            </>
          ),
        },
        {
          id: 'privacidade-compartilhamento',
          titulo: 'Com quem os dados são compartilhados',
          conteudo: (
            <>
              <p>
                As calculadoras oficiais rodam no próprio servidor do ContaAI e recebem só os dados dos itens e da operação
                (a data, a UF, o município e a atividade), nunca o CNPJ, a razão social ou um dado pessoal.
              </p>
              <p>
                O chat com IA, só se você aceitar o aviso: a pergunta, a conversa e os dados da empresa que o chat consulta
                (itens, custos, preços, margens e alertas, que podem trazer o nome e o CNPJ da empresa) vão à Anthropic, nos
                Estados Unidos. É uma transferência internacional de dados, feita com o seu consentimento específico (LGPD,
                art. 33, VIII), só para responder à pergunta. A Anthropic não usa esses dados para treinar modelos sem
                permissão. Por quanto tempo ela os guarda segue a política dela. Sem o aceite, o chat responde pelo roteiro
                do ContaAI e nada sai do ContaAI. Na demonstração, sem conta, o aceite vale só para a conversa aberta.
              </p>
              <p>
                O ContaAI não guarda a conversa do chat: ela fica só na aba aberta do navegador e some ao recarregar a
                página, ao trocar de empresa ou ao sair. O servidor registra só quem respondeu, quantas consultas foram
                feitas e quanto tempo levou, sem o texto.
              </p>
              <p>
                O servidor do ContaAI fica na Microsoft Azure, nos Estados Unidos, que guarda os dados em nome do ContaAI e
                só para isso (operador, LGPD, art. 5º, VII).
              </p>
              <p>
                O alerta de margem por e-mail, só se você aceitar recebê-lo: o seu endereço e a mensagem passam pelo serviço
                de envio de e-mail do ContaAI, só para a entrega. A mensagem diz quantos alertas novos há, sem o nome da
                empresa, os produtos nem os valores, no máximo uma vez a cada {R.horasEntreEmails} hora para cada
                organização. Hoje o envio está desligado, e nenhum serviço recebe o seu endereço; antes de ligá-lo, esta
                página vai dizer qual é.
              </p>
              <p>Fora isso, com ninguém.</p>
            </>
          ),
        },
        {
          id: 'privacidade-tempo',
          titulo: 'Por quanto tempo',
          conteudo: (
            <>
              <ul>
                <li>A conta e os dados dela: até você excluir a conta.</li>
                <li>
                  A empresa e os dados dela: até o dono excluir a empresa, e no máximo enquanto a organização existir. A
                  exclusão da conta da última pessoa que mantém a organização (um dono ou um membro) apaga a organização e
                  tudo o que ela guarda.
                </li>
                <li>
                  Um cadastro sem o segundo fator confirmado: deixa de valer {R.pendenteMin} minutos depois do cadastro, ou
                  da última entrada com a senha, e depois é apagado.
                </li>
                <li>As sessões e as etapas de entrada: apagadas depois de vencer.</li>
                <li>
                  Um convite: até ser aceito ou cancelado, ou {R.diasDoConvite} dias depois de criado, quando vence e é
                  apagado.
                </li>
                <li>A contagem de perguntas à IA: só a do dia; a dos dias anteriores é apagada.</li>
                <li>O aceite do aviso do chat com IA: até você retirar o aceite ou excluir a conta.</li>
                <li>
                  O aceite do alerta por e-mail: até você retirar o aceite ou excluir a conta. O código do link para parar de
                  receber fica até você excluir a conta, para o link de um e-mail antigo continuar servindo.
                </li>
                <li>
                  As cópias de segurança dos bancos: uma por dia, guardadas no servidor; ficam as {D.copiasDeSeguranca}{' '}
                  mais recentes. O que você exclui sai na hora dos dados em uso e, das cópias, em até{' '}
                  {D.copiasDeSeguranca} dias, quando a última cópia que o tem é apagada.
                </li>
              </ul>
            </>
          ),
        },
        {
          id: 'privacidade-direitos',
          titulo: 'Os seus direitos',
          conteudo: (
            <>
              <p>
                A LGPD (art. 18) garante, entre outros, confirmar que os seus dados são tratados, ter acesso a eles e pedir
                a eliminação. No ContaAI:
              </p>
              <ul>
                <li>ver os seus dados: em “Sua conta”, no menu da conta (o botão com o seu e-mail, na barra);</li>
                <li>
                  baixar os seus dados: em “Sua conta”, com a senha. O arquivo (JSON) tem os dados da conta e os das
                  empresas da sua organização, e diz o que fica de fora;
                </li>
                <li>
                  excluir a empresa: em “Configurações da empresa”, no mesmo menu, com a senha e o CNPJ digitado. Só o
                  dono da organização exclui. A exclusão apaga a empresa e os dados dela na hora (e das cópias de
                  segurança, em até {D.copiasDeSeguranca} dias);
                </li>
                <li>
                  retirar o aceite do chat com IA: em “Sua conta”, quando quiser, sem custo (LGPD, art. 8º, § 5º). A partir
                  daí, o chat responde pelo roteiro;
                </li>
                <li>
                  parar de receber o alerta por e-mail: em “Sua conta” ou pelo link de cada e-mail, sem precisar entrar,
                  quando quiser e sem custo (LGPD, art. 8º, § 5º);
                </li>
                <li>
                  excluir a conta: em “Sua conta”, com a senha. A exclusão apaga a conta na hora e, se ninguém mais mantiver
                  a organização (um dono ou um membro), também a organização e os dados dela; das cópias de segurança, em
                  até {D.copiasDeSeguranca} dias.
                </li>
              </ul>
            </>
          ),
        },
      ]}
    />
  );
}
