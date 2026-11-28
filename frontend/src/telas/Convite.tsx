// Abrir o convite (3c-a, etapa 7, decisão A; ADR 0019): `/convite#código`.
//
// - O código já foi lido do endereço e tirado dele quando a página abriu (sessao/convite.ts). Fica só na memória
//   desta aba.
// - Sem sessão: a página pede para entrar com a conta do e-mail convidado ou criar uma com ele. Depois de entrar ou de
//   criar a conta, a tela volta aqui (useIrDepoisDeEntrar), sem recarregar.
// - Com a sessão: POST /convites/abrir diz quem convida e com que papel; a pessoa aceita ou deixa para depois. O 404
//   tem a mesma frase para o código inexistente, usado, vencido ou de outro e-mail (o link vazado não diz nada a mais).
// - Aceito, o código é esquecido, e a tela vai ao Painel da organização nova (ao do contador, se o papel é contador).
//   "Agora não" também o esquece: o link continua valendo até vencer, e basta abri-lo de novo.
// - O nome da organização vem da API e vai como texto (o React escapa).

import { useEffect, useState } from 'react';
import { chamar } from '../api/cliente.ts';
import { ErroApi } from '../api/problema.ts';
import { NOME_DO_PAPEL } from '../dados/empresa.ts';
import { instante } from '../dados/formatar.ts';
import { useRecurso } from '../dados/recurso.ts';
import { useSessao } from '../sessao/contexto.tsx';
import { useCodigoDoConvite, useConta } from '../sessao/ganchos.ts';
import { Link, navegar } from '../shell/navegacao.tsx';
import { Pagina } from '../shell/Pagina.tsx';
import { INICIO_DO_APP, ROTA_DO_CONVITE } from '../shell/rotas.ts';
import { Carregando } from './comum.tsx';
import { AvisoDeFalha, falhaDe, rotuloDoEnvio, useEspera } from './formulario.tsx';
import { O_QUE_O_PAPEL_FAZ } from './Organizacao.tsx';
import { PortaDaConta } from './PortaDaConta.tsx';
import './conta.css';

export const FRASE_SEM_CODIGO =
  'Este endereço precisa do link completo do convite. Abra de novo o link que você recebeu: se a página foi recarregada, o código não fica guardado.';

function SemCodigo() {
  return (
    <div className="vazio porta__curta">
      <p>{FRASE_SEM_CODIGO}</p>
      <p>
        <Link para={INICIO_DO_APP}>Ir ao Painel</Link>
      </p>
    </div>
  );
}

function Encerrado({ frase }: { frase: string }) {
  return (
    <div className="vazio porta__curta">
      <p role="alert">{frase}</p>
      <p>
        <Link para={INICIO_DO_APP}>Ir ao Painel</Link>
      </p>
    </div>
  );
}

function Aberto({ codigo, email, aoEncerrar }: { codigo: string; email: string; aoEncerrar: (frase: string) => void }) {
  const sessao = useSessao();
  const espera = useEspera();
  const [aceitando, setAceitando] = useState(false);
  const [falha, setFalha] = useState<string | null>(null);
  // A chave leva o e-mail: entrar com outra conta nesta aba pergunta de novo.
  const convite = useRecurso(`convite:${email}:${codigo}`, (sinal) =>
    chamar(sessao.api.POST('/convites/abrir', { body: { codigo }, signal: sinal })),
  );

  // 404: o código não serve mais (ou é de outro e-mail). A página diz isso, e o código é esquecido.
  const recusa = convite.erro instanceof ErroApi && convite.erro.status === 404 ? convite.erro.message : null;
  useEffect(() => {
    if (recusa !== null) {
      aoEncerrar(recusa);
      sessao.convite.esquecer();
    }
  }, [recusa, aoEncerrar, sessao]);

  const aceitar = async () => {
    if (aceitando || espera.aguardando || convite.dados === undefined) {
      return;
    }
    const { papel } = convite.dados;
    setAceitando(true);
    setFalha(null);
    try {
      await sessao.conta.aceitarConvite(sessao.api, codigo);
      navegar(papel === 'contador' ? '/contador' : INICIO_DO_APP, { substituir: true });
      sessao.convite.esquecer();
    } catch (e) {
      if (e instanceof ErroApi && e.status === 404) {
        aoEncerrar(e.message);
        sessao.convite.esquecer();
        return;
      }
      const { texto, esperaS } = falhaDe(e);
      if (esperaS !== null) {
        espera.iniciar(esperaS);
      }
      setFalha(texto);
      setAceitando(false);
    }
  };

  if (recusa !== null) {
    return null;
  }
  if (convite.erro !== undefined) {
    return (
      <div className="vazio porta__curta">
        <AvisoDeFalha texto={falhaDe(convite.erro).texto} />
        <p>
          <button type="button" className="botao-secundario" onClick={convite.recarregar}>
            Tentar de novo
          </button>
        </p>
      </div>
    );
  }
  if (convite.dados === undefined) {
    return <Carregando linhas={3} />;
  }
  const { organizacao, papel, expiraEm } = convite.dados;
  return (
    <section className="conta__secao porta__curta" aria-labelledby="convite-titulo">
      <h2 id="convite-titulo">{organizacao} convida você</h2>
      <dl className="lado__lista">
        <div className="lado__item">
          <dt>Papel</dt>
          <dd>
            {NOME_DO_PAPEL[papel]}. {O_QUE_O_PAPEL_FAZ[papel]}
          </dd>
        </div>
        <div className="lado__item">
          <dt>Conta</dt>
          <dd translate="no">{email}</dd>
        </div>
        <div className="lado__item">
          <dt>Vale até</dt>
          <dd>{instante(expiraEm)}</dd>
        </div>
      </dl>
      <p>
        Aceito, a organização passa a aparecer no menu da sua conta, e a tela abre os dados dela. Você pode sair dela
        quando quiser, em Pessoas da organização.
      </p>
      <AvisoDeFalha texto={falha} />
      <p className="conta__acoes">
        <button
          type="button"
          className="botao-principal"
          disabled={aceitando || espera.aguardando}
          onClick={() => void aceitar()}
        >
          {rotuloDoEnvio(aceitando, espera.restanteMs, 'Aceitando…', 'Aceitar o convite')}
        </button>
        <button
          type="button"
          className="botao-secundario"
          disabled={aceitando}
          onClick={() => {
            navegar(INICIO_DO_APP, { substituir: true });
            sessao.convite.esquecer();
          }}
        >
          Agora não
        </button>
      </p>
    </section>
  );
}

function ComConta({ codigo, aoEncerrar }: { codigo: string; aoEncerrar: (frase: string) => void }) {
  const conta = useConta();
  if (conta.tipo !== 'conectada') {
    return null; // a PortaDaConta só mostra este conteúdo a quem entrou
  }
  return <Aberto codigo={codigo} email={conta.conta.email} aoEncerrar={aoEncerrar} />;
}

export function Convite() {
  const codigo = useCodigoDoConvite();
  const conta = useConta();
  const [encerrado, setEncerrado] = useState<string | null>(null);

  let corpo;
  if (encerrado !== null) {
    corpo = <Encerrado frase={encerrado} />;
  } else if (codigo === null) {
    corpo = <SemCodigo />;
  } else {
    corpo = (
      <>
        {(conta.tipo === 'anonima' || conta.tipo === 'encerrada') && (
          <p className="porta__curta">
            O convite é para uma conta do ContaAI com o e-mail que recebeu o link. Entre com ela, ou crie a conta com
            esse e-mail: depois, a tela volta a este convite.
          </p>
        )}
        <PortaDaConta exige="conta" paraQue="ver o convite">
          <ComConta codigo={codigo} aoEncerrar={setEncerrado} />
        </PortaDaConta>
      </>
    );
  }
  return <Pagina titulo={ROTA_DO_CONVITE.nome}>{corpo}</Pagina>;
}
