// Parar de receber o alerta de margem por e-mail (L6, #116; ADR 0023): `/descadastro#código`, o link de cada e-mail.
//
// - Vale sem entrar na conta (LGPD, art. 8º, § 5º: revogar é gratuito e facilitado), e também para quem ainda não
//   aceitou os termos novos. O e-mail não é verificado no cadastro: quem recebe pode nem ter conta.
// - O código já foi lido do endereço e tirado dele quando a página abriu (sessao/convite.ts) e fica só na memória.
// - Abrir a página não muda nada: os antivírus de e-mail abrem os links. Só o clique descadastra.

import { useEffect, useRef, useState } from 'react';
import { useSessao } from '../sessao/contexto.tsx';
import { useCodigoDoDescadastro } from '../sessao/ganchos.ts';
import { Link } from '../shell/navegacao.tsx';
import { Pagina } from '../shell/Pagina.tsx';
import { ROTA_DA_CONTA, ROTA_DO_DESCADASTRO } from '../shell/rotas.ts';
import { AvisoDeFalha, falhouAoEnviar, rotuloDoEnvio, useEspera } from './formulario.tsx';

export const FRASE_DESCADASTRADO = 'Pronto: você não recebe mais os alertas de margem por e-mail.';
export const FRASE_SEM_CODIGO_DO_DESCADASTRO =
  'Este endereço precisa do link completo do e-mail. Abra de novo o link que você recebeu: se a página foi recarregada, o código não fica guardado.';

export function Descadastro() {
  const sessao = useSessao();
  const codigo = useCodigoDoDescadastro();
  const espera = useEspera();
  const [enviando, setEnviando] = useState(false);
  const [falha, setFalha] = useState<{ codigo: string; texto: string } | null>(null);
  const [concluido, setConcluido] = useState(false);
  const refFeito = useRef<HTMLParagraphElement>(null);
  // Um segundo link pode chegar na mesma aba (só o fragmento muda, sem recarregar): com um código novo, a tela volta a
  // pedir o clique, e a falha do anterior não aparece.
  const feito = concluido && codigo === null;

  // O botão clicado some: o foco vai à frase, que o leitor de tela lê, e não ao body (#183, A-1).
  useEffect(() => {
    if (feito) {
      refFeito.current?.focus();
    }
  }, [feito]);

  const descadastrar = async (doLink: string) => {
    setEnviando(true);
    setFalha(null);
    try {
      await sessao.conta.descadastrar(sessao.api, doLink);
      setConcluido(true);
      if (sessao.descadastro.obter() === doLink) {
        sessao.descadastro.esquecer();
      }
    } catch (e) {
      const mostrar = (texto: string) => {
        setFalha({ codigo: doLink, texto });
      };
      falhouAoEnviar(e, mostrar, espera.iniciar);
    } finally {
      setEnviando(false);
    }
  };

  return (
    <Pagina titulo={ROTA_DO_DESCADASTRO.nome}>
      <div className="conta__secao porta__curta">
        {feito && (
          <p ref={refFeito} tabIndex={-1}>
            {FRASE_DESCADASTRADO}
          </p>
        )}
        {!feito && codigo === null && (
          <>
            <p>{FRASE_SEM_CODIGO_DO_DESCADASTRO}</p>
            <p>
              Se você tem conta, também dá para parar em <Link para={ROTA_DA_CONTA.caminho}>Sua conta</Link>.
            </p>
          </>
        )}
        {!feito && codigo !== null && (
          <>
            <p>
              O ContaAI deixa de avisar por e-mail quando uma nota de compra derrubar a margem de um produto. Os alertas
              continuam no Painel.
            </p>
            <AvisoDeFalha texto={falha?.codigo === codigo ? falha.texto : null} />
            <p className="conta__acoes">
              <button
                type="button"
                className="botao-principal"
                disabled={enviando || espera.aguardando}
                onClick={() => void descadastrar(codigo)}
              >
                {rotuloDoEnvio(enviando, espera.restanteMs, 'Enviando…', 'Parar de receber')}
              </button>
            </p>
          </>
        )}
      </div>
    </Pagina>
  );
}
