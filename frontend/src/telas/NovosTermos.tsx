// O novo aceite dos termos de uso (3c-B, ADR 0019; decisão C da 3c-a).
//
// - Quando a versão dos termos muda, o GET /conta traz `termosAtuais: false`. As páginas do app (a barra, o cadastro,
//   as configurações e os clientes da empresa) dão lugar a esta, até o aceite (POST /conta/termos). Os termos dizem
//   isso: "o ContaAI pede o seu aceite de novo ao entrar".
// - Ficam livres: a demonstração (dados fictícios, sem o cookie), as páginas públicas (os termos e a privacidade) e
//   Sua conta, onde a pessoa que não aceita baixa os dados ou exclui a conta (LGPD, art. 18 II, V e VI).
// - O que mudou vem do texto dos termos (Termos.tsx, versão de 28/11/2026), não de um resumo novo.
// - O backend não bloqueia as rotas por causa da versão: a cobrança é da tela (ADR 0019 e plano v2.1, 3c-a).

import { useRef, useState, type SubmitEvent } from 'react';
import { useSessao } from '../sessao/contexto.tsx';
import type { Conta } from '../sessao/conta.ts';
import { BotaoDemonstracao } from '../shell/demonstracao.tsx';
import { Link } from '../shell/navegacao.tsx';
import { Pagina } from '../shell/Pagina.tsx';
import { ROTA_DA_CONTA } from '../shell/rotas.ts';
import { AvisoDeFalha, CaixaDeMarcar, falhaDe, rotuloDoEnvio, useEspera } from './formulario.tsx';
import { VERSAO_TERMOS, dataDaVersao } from './legal.ts';
import './conta.css';

export const TITULO_NOVOS_TERMOS = 'Os termos de uso mudaram';

export const FRASE_ACEITE_NOVOS_TERMOS = 'Para continuar, marque que você aceita os termos de uso.';

/** As contas de antes do B0 não têm o aceite gravado (`termos: null`). */
function versaoAceita(conta: Conta): string {
  return conta.termos === null
    ? 'Não há registro de aceite dos termos nesta conta.'
    : `Você aceitou a versão de ${dataDaVersao(conta.termos.versao)}.`;
}

export function NovosTermos({ conta }: { conta: Conta }) {
  const sessao = useSessao();
  const espera = useEspera();
  const refCaixa = useRef<HTMLInputElement>(null);
  const [aceite, setAceite] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [falha, setFalha] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  const enviar = async (evento: SubmitEvent<HTMLFormElement>) => {
    evento.preventDefault();
    if (enviando || espera.aguardando) {
      return;
    }
    if (!aceite) {
      setErro(FRASE_ACEITE_NOVOS_TERMOS);
      setFalha(null);
      refCaixa.current?.focus();
      return;
    }
    setEnviando(true);
    setFalha(null);
    try {
      // Na resposta, a conta vem com os termos atuais, e o Shell mostra a página pedida.
      await sessao.conta.aceitarTermos(sessao.api, VERSAO_TERMOS);
    } catch (e) {
      const { texto, esperaS } = falhaDe(e);
      if (esperaS !== null) {
        espera.iniciar(esperaS);
      }
      setFalha(texto);
      setEnviando(false);
    }
  };

  return (
    <Pagina titulo={TITULO_NOVOS_TERMOS}>
      <section className="conta__secao" aria-labelledby="novos-termos-o-que">
        <h2 id="novos-termos-o-que">O que mudou</h2>
        <p>
          {versaoAceita(conta)} A versão de {dataDaVersao(VERSAO_TERMOS)} passou a valer, e o ContaAI pede o seu aceite de novo
          antes de mostrar os dados da empresa. Ela traz:
        </p>
        <ul>
          <li>cadastrar só a empresa que você representa ou para a qual tem autorização;</li>
          <li>os membros, o contador e os convites da organização, e o que cada um pode fazer;</li>
          <li>
            o chat: ele não faz conta nem decide a classificação, e a IA só responde depois que você aceita o aviso do envio
            dos dados ao provedor, que fica fora do Brasil.
          </li>
        </ul>
        <p>
          <Link para="/termos" target="_blank">
            Ler os termos de uso
          </Link>{' '}
          ·{' '}
          <Link para="/privacidade" target="_blank">
            Privacidade
          </Link>{' '}
          (abrem em outra aba)
        </p>
      </section>

      <section className="conta__secao" aria-labelledby="novos-termos-aceite">
        <h2 id="novos-termos-aceite">O aceite</h2>
        <form className="formulario" noValidate onSubmit={(e) => void enviar(e)}>
          <AvisoDeFalha texto={falha} />
          <CaixaDeMarcar
            ref={refCaixa}
            name="termos"
            checked={aceite}
            erro={erro}
            onChange={(e) => {
              setAceite(e.target.checked);
              setErro(null);
            }}
          >
            Li e aceito os termos de uso (versão de {dataDaVersao(VERSAO_TERMOS)}).
          </CaixaDeMarcar>
          <p className="conta__acoes">
            <button type="submit" className="botao-principal" disabled={enviando || espera.aguardando}>
              {rotuloDoEnvio(enviando, espera.restanteMs, 'Gravando…', 'Aceitar e continuar')}
            </button>
          </p>
        </form>
        <p>
          Se não quiser aceitar, você pode explorar a demonstração, que só tem dados fictícios, ou ir a{' '}
          <Link para={ROTA_DA_CONTA.caminho}>{ROTA_DA_CONTA.nome}</Link> para baixar os seus dados ou excluir a conta.
        </p>
        <p>
          <BotaoDemonstracao className="botao-secundario" />
        </p>
      </section>
    </Pagina>
  );
}
