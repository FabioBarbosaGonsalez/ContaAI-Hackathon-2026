// A conta de quem entrou (C1 e C2, ADR 0015 e ADR 0016).
//
// - A sessão é um cookie HttpOnly: o JavaScript não o lê. A tela só sabe se há conta pelo GET /conta, que ela
//   pede ao abrir, e só no modo real (no modo mock, as rotas de conta respondem 501).
// - Nada da conta vai ao localStorage, ao sessionStorage ou ao endereço da página. Recarregar pede o GET /conta
//   de novo.
// - Quem tem conta também pode ver a demonstração compartilhada, como todo mundo (plano v2.1, C2, decisão 2).
//   Nesse caso, os pedidos de dados saem sem o cookie (`credentials: 'omit'`, no middleware da sessão), e a API
//   responde como a quem não tem conta.
// - As ações (cadastrar, ativar, entrar, código, sair, sair de todos e excluir, C2b; cadastrar a empresa, C3a) só
//   mudam o estado da conta.
//   Cada ação que muda quem entrou ou o que a conta alcança avisa as outras abas (`avisarOutrasAbas`, ligado em
//   instancias.ts, sessao/abas.ts): o cookie é o mesmo em todas, e elas leem o GET /conta de novo.
//   As ações da organização (3c-a, ADR 0019) também: trocar de organização (o seletor), aceitar um convite e sair da
//   organização. As três trocam o token do cookie, e a resposta é a conta já na organização nova.
//   O segredo do segundo fator e os códigos de recuperação voltam a quem chamou e não ficam aqui: o componente
//   os guarda na memória dele, e eles somem quando a pessoa sai do passo (plano v2.1, C2b, etapa 4).

import { chamar, chamarComCabecalhos, type ClienteApi } from '../api/cliente.ts';
import type { components } from '../api/esquema.gen.ts';
import { ErroApi } from '../api/problema.ts';
import type { SessaoModo } from './modo.ts';

export type Conta = components['schemas']['ContaResposta'];
export type DadosDoCadastro = components['schemas']['CadastroRequisicao'];
export type Cadastro = components['schemas']['CadastroResposta'];
export type DadosDaEntrada = components['schemas']['EntrarRequisicao'];
export type SegundaEtapa = { codigo: string } | { codigoRecuperacao: string };
export type DadosDaEmpresa = components['schemas']['EmpresaCadastroRequisicao'];
export type EmpresaCadastrada = components['schemas']['EmpresaResposta'];
export type VersaoDosTermos = components['schemas']['AceitarTermosRequisicao']['termosAceitos'];
export type VersaoDoAvisoIa = components['schemas']['AceitarIaRequisicao']['aceiteIa'];
type VersaoDoAvisoEmail = components['schemas']['AceitarAlertaPorEmailRequisicao']['aceite'];
export type Papel = Conta['organizacao']['papel'];
export type OrganizacaoNoSeletor = Conta['organizacoes'][number];

/** Depois da senha certa: o código, ou (conta pendente) o QR de novo, com o mesmo formato do cadastro. */
export type ProximoPasso = { etapa: 'codigo'; expiraEm: string } | { etapa: 'ativacao'; cadastro: Cadastro };

/** O que a ativação devolve além da conta: os 10 códigos de recuperação, mostrados uma vez só. */
export interface Ativacao {
  codigosRecuperacao: string[];
  aviso: string;
}

/** Com um código de recuperação, o código novo que entra no lugar dele (mostrado uma vez só). */
export interface Entrada {
  novoCodigoRecuperacao: string | null;
  aviso: string | null;
}

export type EstadoConta =
  /** Sem contas: modo mock, ou a API ainda não respondeu ao /saude. */
  | { tipo: 'desligada' }
  | { tipo: 'carregando' }
  /** Ninguém entrou neste navegador. */
  | { tipo: 'anonima' }
  /** `naDemo`: a pessoa escolheu ver a demonstração; a conta continua aberta. */
  | { tipo: 'conectada'; conta: Conta; naDemo: boolean }
  /** A pessoa tinha entrado, e a API respondeu 401: a sessão venceu ou foi encerrada em outro aparelho. */
  | { tipo: 'encerrada' }
  /**
   * O GET /conta falhou por outro motivo (rede, 5xx): não dá para saber se há conta. `naDemo`: a pessoa escolheu ver a
   * demonstração assim mesmo; sem a escolha, a tela não mostra dados fictícios a quem pode ter conta.
   */
  | { tipo: 'erro'; erro: ErroApi; naDemo: boolean };

/** O arquivo dos dados da conta, pronto para salvar. */
export interface ArquivoDosDados {
  nome: string;
  texto: string;
}

/** O nome que a tela usa quando o Content-Disposition falta ou não tem o formato esperado. */
export const NOME_DO_ARQUIVO_PADRAO = 'contaai-dados.json';

/**
 * O nome do arquivo do Content-Disposition (`attachment; filename="contaai-dados-2026-11-27.json"`). Só letras,
 * dígitos, ponto, hífen e sublinhado, terminando em .json: nenhum caminho nem caractere estranho vira nome.
 */
export function nomeDoArquivo(cabecalho: string | null): string {
  const achado = /filename="([A-Za-z0-9._-]{1,100}\.json)"/u.exec(cabecalho ?? '');
  const nome = achado?.[1];
  return nome !== undefined && !nome.startsWith('.') ? nome : NOME_DO_ARQUIVO_PADRAO;
}

type Ouvinte = () => void;

export class SessaoConta {
  private estado: EstadoConta = { tipo: 'desligada' };
  private readonly ouvintes = new Set<Ouvinte>();
  private pedido: Promise<void> | null = null;
  /**
   * Sobe a cada ação que muda a conta (entrar, sair...). Um GET /conta que saiu antes e chega depois da ação não
   * desfaz o que ela fez: a resposta é descartada.
   */
  private versao = 0;

  /**
   * @param avisarOutrasAbas chamado depois de cada ação que muda a conta nesta aba. Não leva dado nenhum: quem
   *   recebe pergunta à API (GET /conta).
   */
  private readonly avisarOutrasAbas: () => void;

  constructor(avisarOutrasAbas: () => void = () => undefined) {
    this.avisarOutrasAbas = avisarOutrasAbas;
  }

  readonly assinar = (ouvinte: Ouvinte): (() => void) => {
    this.ouvintes.add(ouvinte);
    return () => this.ouvintes.delete(ouvinte);
  };

  readonly obter = (): EstadoConta => this.estado;

  /** A tela mostra os dados da conta (e não os da demonstração): os pedidos levam o cookie e nenhum espaço. */
  naConta(): boolean {
    return this.estado.tipo === 'conectada' && !this.estado.naDemo;
  }

  /**
   * Antes do /saude: a tela ainda não sabe se há conta, e nenhum dado é pedido até saber (useOrigemDosDados).
   * Sem isso, os pedidos da demonstração sairiam no intervalo entre o /saude e o /conta.
   */
  aguardar(): void {
    if (this.estado.tipo !== 'conectada' && this.estado.tipo !== 'carregando') {
      this.mudar({ tipo: 'carregando' });
    }
  }

  /**
   * Pergunta à API quem entrou (GET /conta). Só no modo real; fora dele, as contas ficam desligadas.
   * Chamadas ao mesmo tempo esperam o mesmo pedido.
   */
  carregar(cliente: ClienteApi, modo: SessaoModo): Promise<void> {
    if (!modo.espacoDisponivel()) {
      this.mudar({ tipo: 'desligada' });
      return Promise.resolve();
    }
    this.pedido ??= this.consultar(cliente).finally(() => {
      this.pedido = null;
    });
    return this.pedido;
  }

  private async consultar(cliente: ClienteApi): Promise<void> {
    const anterior = this.estado;
    const versao = this.versao;
    if (anterior.tipo !== 'conectada') {
      this.mudar({ tipo: 'carregando' });
    }
    try {
      const { dados } = await chamar(cliente.GET('/conta'));
      if (versao !== this.versao) {
        return;
      }
      this.mudar({ tipo: 'conectada', conta: dados, naDemo: anterior.tipo === 'conectada' && anterior.naDemo });
    } catch (erro) {
      if (versao !== this.versao) {
        return;
      }
      if (erro instanceof ErroApi && erro.status === 401) {
        this.mudar(anterior.tipo === 'conectada' ? { tipo: 'encerrada' } : { tipo: 'anonima' });
        return;
      }
      this.mudar({
        tipo: 'erro',
        erro: erro instanceof ErroApi ? erro : new ErroApi({ tipo: 'rede', causa: erro }),
        naDemo: (anterior.tipo === 'conectada' || anterior.tipo === 'erro') && anterior.naDemo,
      });
    }
  }

  /** A API respondeu 401 a um pedido com o cookie: a sessão acabou. Só muda quem estava conectado. */
  marcarEncerrada(): void {
    if (this.estado.tipo === 'conectada') {
      this.mudar({ tipo: 'encerrada' });
    }
  }

  /** "Sua sessão terminou" foi lido: a tela segue como quem não tem conta. */
  dispensarAviso(): void {
    if (this.estado.tipo === 'encerrada') {
      this.mudar({ tipo: 'anonima' });
    }
  }

  /**
   * Quem tem conta passa a ver a demonstração (sem o cookie nos pedidos de dados). Vale também quando não deu para
   * conferir a conta: aí a demonstração só aparece por esta escolha.
   */
  verDemonstracao(): void {
    if ((this.estado.tipo === 'conectada' || this.estado.tipo === 'erro') && !this.estado.naDemo) {
      this.mudar({ ...this.estado, naDemo: true });
    }
  }

  /** Volta da demonstração para os dados da conta. */
  voltarParaConta(): void {
    if (this.estado.tipo === 'conectada' && this.estado.naDemo) {
      this.mudar({ ...this.estado, naDemo: false });
    }
  }

  // ---- Ações da conta (C2b). Todas lançam ErroApi; quem chama mostra a frase (formulario.tsx, falhaDe). ----

  /**
   * Primeiro passo do cadastro (POST /contas): a conta nasce pendente, e o passe da ativação vai no cookie.
   * O estado não muda: só a ativação abre a sessão. 409: e-mail já usado; 422: senha recusada; 429: limite.
   */
  async cadastrar(cliente: ClienteApi, dados: DadosDoCadastro): Promise<Cadastro> {
    const resposta = await chamar(cliente.POST('/contas', { body: dados }));
    return resposta.dados;
  }

  /**
   * O primeiro código do aplicativo (POST /contas/ativar): a conta passa a valer e a sessão começa.
   * 401: código errado ou passe vencido (a sessão da tela não muda); 429: espera.
   */
  async ativar(cliente: ClienteApi, codigo: string): Promise<Ativacao> {
    const { dados } = await chamar(cliente.POST('/contas/ativar', { body: { codigo } }));
    this.abrir(dados.conta);
    return { codigosRecuperacao: dados.codigosRecuperacao, aviso: dados.aviso };
  }

  /**
   * Primeira etapa da entrada (POST /sessoes): e-mail e senha. Certos, o passe vai no cookie, e a resposta diz o
   * próximo passo:
   * - `codigo`: falta o código (confirmarCodigo);
   * - `ativacao`: a conta ainda não confirmou o primeiro código. Vem um segredo novo para o QR, e o próximo passo
   *   é `ativar`, como no cadastro (plano v2.1, C2b, decisão 1). O segredo volta a quem chamou e não fica aqui.
   * O estado não muda. 401: algum dos dois errado (a frase não diz qual); 429: espera ou bloqueio.
   */
  async entrar(cliente: ClienteApi, dados: DadosDaEntrada): Promise<ProximoPasso> {
    const { dados: resposta } = await chamar(cliente.POST('/sessoes', { body: dados }));
    if (resposta.etapa === 'ativacao') {
      const { otpauth, segredo, expiraEm, aviso } = resposta;
      return { etapa: 'ativacao', cadastro: { otpauth, segredo, expiraEm, aviso } };
    }
    return { etapa: 'codigo', expiraEm: resposta.expiraEm };
  }

  /**
   * Segunda etapa (POST /sessoes/codigo): o código do aplicativo ou um de recuperação. Certo, a sessão começa.
   * 401: código errado ou passe vencido; 429: espera.
   */
  async confirmarCodigo(cliente: ClienteApi, segunda: SegundaEtapa): Promise<Entrada> {
    const { dados } = await chamar(cliente.POST('/sessoes/codigo', { body: segunda }));
    this.abrir(dados.conta);
    return { novoCodigoRecuperacao: dados.novoCodigoRecuperacao ?? null, aviso: dados.aviso ?? null };
  }

  /**
   * Sai neste aparelho (DELETE /sessoes/atual): a API apaga a sessão no servidor e o cookie. Se o pedido falha
   * (rede, 5xx), a sessão pode continuar aberta no servidor: o estado não muda, e o erro sobe.
   */
  async sair(cliente: ClienteApi): Promise<void> {
    await chamar(cliente.DELETE('/sessoes/atual'));
    this.fechar();
  }

  /**
   * Sai em todos os aparelhos (DELETE /sessoes). O 401 quer dizer que a sessão já tinha acabado: o resultado é o
   * mesmo, e a tela segue como quem saiu.
   */
  async sairDeTodos(cliente: ClienteApi): Promise<void> {
    try {
      await chamar(cliente.DELETE('/sessoes'));
    } catch (erro) {
      if (!(erro instanceof ErroApi && erro.status === 401)) {
        throw erro;
      }
    }
    this.fechar();
  }

  /**
   * Exclui a conta (POST /conta/excluir), com a senha de novo. Na API, o 401 tanto é "senha errada" quanto "sem
   * sessão"; para saber qual, a tela pergunta de novo quem entrou (GET /conta). Sem sessão, o estado vira
   * "encerrada". O erro sobe nos dois casos. 409: a dona precisa passar a posse antes; 429: espera.
   */
  async excluir(cliente: ClienteApi, senha: string): Promise<void> {
    try {
      await chamar(cliente.POST('/conta/excluir', { body: { senha } }));
    } catch (erro) {
      if (erro instanceof ErroApi && erro.status === 401 && this.estado.tipo === 'conectada') {
        await this.consultar(cliente);
      }
      throw erro;
    }
    this.fechar();
  }

  /**
   * Cadastra a empresa da conta (POST /empresas, C3a, ADR 0018). Na resposta 201, a conta passa a ter o CNPJ sem
   * esperar outro GET /conta: a resposta é da própria API e diz qual empresa entrou. Um GET /conta que saiu antes e
   * chega depois não a tira (o contador `versao`). A tela passa a mostrar os dados da conta.
   * 401: a sessão acabou (o middleware marca); 403: só o dono cadastra; 409: já cadastrada ou o limite; 422: CNPJ,
   * município ou atividade recusados; 429: limite; 502 e 503: os motores.
   */
  async cadastrarEmpresa(cliente: ClienteApi, dados: DadosDaEmpresa): Promise<EmpresaCadastrada> {
    const { dados: resposta } = await chamar(cliente.POST('/empresas', { body: dados }));
    const atual = this.estado;
    if (atual.tipo === 'conectada') {
      const cnpj = resposta.empresa.cnpj;
      const empresas = atual.conta.empresas.includes(cnpj)
        ? atual.conta.empresas
        : [...atual.conta.empresas, cnpj].sort();
      this.versao += 1;
      this.mudar({ tipo: 'conectada', conta: { ...atual.conta, empresas }, naDemo: false });
      this.avisarOutrasAbas();
    }
    return resposta;
  }

  /**
   * Exclui a empresa da conta (POST /empresas/{cnpj}/excluir, ADR 0017, etapa 7), com a senha e o CNPJ digitado de
   * novo. No 204, a conta deixa de ter o CNPJ sem esperar outro GET /conta, e a tela volta à primeira vez. Como em
   * `excluir`, o 401 tanto é a senha errada quanto a sessão que acabou: a tela pergunta de novo quem entrou.
   * 403: só o dono exclui; 404: a empresa já não está na conta; 422: o CNPJ digitado não é o da empresa; 429: espera.
   */
  async excluirEmpresa(cliente: ClienteApi, cnpj: string, senha: string, cnpjConfirmacao: string): Promise<void> {
    try {
      await chamar(
        cliente.POST('/empresas/{cnpj}/excluir', {
          params: { path: { cnpj } },
          body: { senha, cnpjConfirmacao },
        }),
      );
    } catch (erro) {
      if (erro instanceof ErroApi && erro.status === 401 && this.estado.tipo === 'conectada') {
        await this.consultar(cliente);
      }
      if (erro instanceof ErroApi && erro.status === 404 && this.estado.tipo === 'conectada') {
        await this.consultar(cliente); // outra aba pode ter excluído: a conta é lida de novo
      }
      throw erro;
    }
    const atual = this.estado;
    if (atual.tipo === 'conectada') {
      const empresas = atual.conta.empresas.filter((c) => c !== cnpj);
      this.versao += 1;
      this.mudar({ tipo: 'conectada', conta: { ...atual.conta, empresas }, naDemo: false });
      this.avisarOutrasAbas();
    }
  }

  /**
   * Aceita a versão atual dos termos de uso (POST /conta/termos, 3c-B, ADR 0019). Quem aceitou uma versão anterior
   * (ou nenhuma, as contas de antes do B0) só volta às páginas do app depois disso. A resposta é a conta, com
   * `termosAtuais: true`, e a tela passa a mostrá-la sem outro GET /conta. O 401 é a sessão que acabou (o middleware
   * marca); 422: versão que não é a atual; 429: espera.
   */
  async aceitarTermos(cliente: ClienteApi, versao: VersaoDosTermos): Promise<void> {
    const { dados } = await chamar(cliente.POST('/conta/termos', { body: { termosAceitos: versao } }));
    if (this.estado.tipo === 'conectada') {
      this.versao += 1;
      this.mudar({ tipo: 'conectada', conta: dados, naDemo: false });
      this.avisarOutrasAbas();
    }
  }

  /**
   * O aceite do aviso do chat com IA (POST /conta/ia, LGPD art. 33, VIII; 3c-b, etapa 6) e a retirada
   * (POST /conta/ia/retirar, art. 8º, § 5º). As duas devolvem a conta com o `aceiteIa` novo, e a tela passa a mostrá-la
   * sem outro GET /conta. O 401 é a sessão que acabou (o middleware marca); 422: versão que não é a atual; 429: espera.
   */
  async aceitarIa(cliente: ClienteApi, versao: VersaoDoAvisoIa): Promise<void> {
    const { dados } = await chamar(cliente.POST('/conta/ia', { body: { aceiteIa: versao } }));
    this.trocarConta(dados);
  }

  async retirarIa(cliente: ClienteApi): Promise<void> {
    const { dados } = await chamar(cliente.POST('/conta/ia/retirar'));
    this.trocarConta(dados);
  }

  /**
   * O aceite do alerta de margem por e-mail (POST /conta/alerta-por-email, L6) e a retirada. Como no da IA, as duas
   * devolvem a conta. 409: o servidor não envia e-mails; 422: versão que não é a atual.
   */
  async aceitarAlertaPorEmail(cliente: ClienteApi, versao: VersaoDoAvisoEmail): Promise<void> {
    const { dados } = await chamar(cliente.POST('/conta/alerta-por-email', { body: { aceite: versao } }));
    this.trocarConta(dados);
  }

  async retirarAlertaPorEmail(cliente: ClienteApi): Promise<void> {
    const { dados } = await chamar(cliente.POST('/conta/alerta-por-email/retirar'));
    this.trocarConta(dados);
  }

  /**
   * O descadastro pelo link do e-mail (POST /email/descadastrar). O código pode ser de outra conta: a resposta não diz
   * de quem é, então a tela pergunta de novo (GET /conta) sem aproveitar um pedido que saiu antes, e avisa as outras
   * abas. Falhar essa consulta não desfaz o descadastro.
   */
  async descadastrar(cliente: ClienteApi, codigo: string): Promise<void> {
    await chamar(cliente.POST('/email/descadastrar', { params: { query: { codigo } } }));
    if (this.estado.tipo === 'conectada' || this.estado.tipo === 'carregando') {
      this.versao += 1;
      void this.consultar(cliente);
    }
    this.avisarOutrasAbas();
  }

  private trocarConta(conta: Conta): void {
    if (this.estado.tipo === 'conectada') {
      this.versao += 1;
      this.mudar({ tipo: 'conectada', conta, naDemo: this.estado.naDemo });
      this.avisarOutrasAbas();
    }
  }

  /**
   * O arquivo com os seus dados (POST /conta/dados, LGPD, art. 18 II e V), com a senha de novo. Volta o texto do
   * JSON como a API o mandou (sem reformatar) e o nome do arquivo do Content-Disposition, conferido. O estado não
   * muda. O 401 é tratado como em `excluir`. 429: espera.
   */
  async baixarDados(cliente: ClienteApi, senha: string): Promise<ArquivoDosDados> {
    try {
      const { dados, cabecalhos } = await chamarComCabecalhos(
        cliente.POST('/conta/dados', { body: { senha }, parseAs: 'text' }),
      );
      return { nome: nomeDoArquivo(cabecalhos.get('Content-Disposition')), texto: dados };
    } catch (erro) {
      if (erro instanceof ErroApi && erro.status === 401 && this.estado.tipo === 'conectada') {
        await this.consultar(cliente);
      }
      throw erro;
    }
  }

  // ---- A organização (3c-a, ADR 0019). ----

  /**
   * O seletor (POST /conta/organizacao): a sessão passa a ver outra organização da pessoa. O cookie leva um token
   * novo, e a resposta é a conta na organização escolhida: a tela mostra os dados dela (a chave de todo dado leva o
   * id da organização, useOrigemDosDados) e avisa as outras abas. 404: a pessoa já não faz parte dela (outra aba ou
   * o dono a tirou): a conta é lida de novo. 401: a sessão acabou (o middleware marca); 429: espera.
   */
  async trocarOrganizacao(cliente: ClienteApi, organizacao: string): Promise<void> {
    try {
      const { dados } = await chamar(cliente.POST('/conta/organizacao', { body: { organizacao } }));
      this.substituir(dados);
    } catch (erro) {
      if (erro instanceof ErroApi && erro.status === 404 && this.estado.tipo === 'conectada') {
        await this.consultar(cliente);
      }
      throw erro;
    }
  }

  /**
   * Aceita o convite (POST /convites/aceitar): a pessoa entra na organização com o papel do convite, e a sessão
   * passa a vê-la (token novo). O código vai no corpo, nunca no endereço. 404: inexistente, usado, vencido ou de
   * outro e-mail (a mesma frase nos quatro casos); 401: a sessão acabou; 429: espera.
   */
  async aceitarConvite(cliente: ClienteApi, codigo: string): Promise<Conta> {
    const { dados } = await chamar(cliente.POST('/convites/aceitar', { body: { codigo } }));
    this.substituir(dados);
    return dados;
  }

  /**
   * Sai da organização da sessão (POST /organizacao/sair). A sessão passa à organização mais antiga que sobra, e a
   * resposta é a conta nela. 409: a última organização da pessoa, a única pessoa que a mantém, ou o único dono com
   * outro membro (passar a posse antes).
   */
  async sairDaOrganizacao(cliente: ClienteApi): Promise<void> {
    const { dados } = await chamar(cliente.POST('/organizacao/sair'));
    this.substituir(dados);
  }

  /**
   * Passa a posse a um membro (POST /organizacao/posse, 204). Quem passou vira membro: a conta é lida de novo (o
   * papel muda) e as outras abas são avisadas. 404: o integrante saiu; 422: só um membro recebe a posse.
   */
  async transferirPosse(cliente: ClienteApi, integrante: string): Promise<void> {
    await chamar(cliente.POST('/organizacao/posse', { body: { integrante } }));
    this.versao += 1;
    await this.consultar(cliente);
    this.avisarOutrasAbas();
  }

  /** A API devolveu a conta numa organização nova: a tela passa a mostrá-la, sem outro GET /conta. */
  private substituir(conta: Conta): void {
    if (this.estado.tipo === 'conectada') {
      this.versao += 1;
      this.mudar({ tipo: 'conectada', conta, naDemo: false });
      this.avisarOutrasAbas();
    }
  }

  /** A sessão começou: a tela passa a mostrar os dados da conta (e não os da demonstração). */
  private abrir(conta: Conta): void {
    this.versao += 1;
    this.mudar({ tipo: 'conectada', conta, naDemo: false });
    this.avisarOutrasAbas();
  }

  /** A pessoa saiu (ou excluiu a conta): a tela segue como quem não tem conta, sem o aviso de sessão encerrada. */
  private fechar(): void {
    this.versao += 1;
    this.mudar({ tipo: 'anonima' });
    this.avisarOutrasAbas();
  }

  private mudar(novo: EstadoConta): void {
    this.estado = novo;
    for (const ouvinte of this.ouvintes) {
      ouvinte();
    }
  }
}
