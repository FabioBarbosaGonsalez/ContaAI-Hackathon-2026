// O painel do contador (3c-a, etapa 8; decisão D1 do plano; ADR 0019): "qual cliente precisa de mim primeiro?".
//
// - Com a conta: GET /contador/painel traz as empresas de todas as organizações da pessoa (as dela e as dos clientes
//   que a convidaram), a que tem mais alertas abertos primeiro. "Abrir" troca a organização da sessão, se for outra
//   (o mesmo pedido do seletor, POST /conta/organizacao), e vai ao Painel.
// - A tela mostra uma empresa por organização (decisão B): a primeira em ordem de CNPJ, como em useEmpresaDaTela. Uma
//   empresa que não é essa (só pela API, com mais de uma por organização) aparece na lista sem "Abrir".
// - Na demonstração: a carteira de exemplo, com empresas fictícias. Só a Distribuidora Serra Azul tem os dados nas
//   outras páginas; as outras ficam sem "Abrir".
// - A página não depende da empresa da organização da sessão: o contador pode estar na própria organização, sem
//   empresa, e ver as dos clientes (Shell.tsx não mostra a primeira vez aqui).
// - Nomes, CNPJs e organizações vêm da API e vão como texto (o React escapa).

import { useId, useState } from 'react';
import { chamar } from '../api/cliente.ts';
import { CNPJ_DEMONSTRACAO, NOME_DO_PAPEL, useOrigemDosDados } from '../dados/empresa.ts';
import { cnpj, dataDoDocumento, inteiro, noMeioDaFrase, porcentagem } from '../dados/formatar.ts';
import { NOME_REGIME, type Esquemas } from '../dados/pedidos.ts';
import { useRecurso } from '../dados/recurso.ts';
import type { Conta } from '../sessao/conta.ts';
import { useSessao } from '../sessao/contexto.tsx';
import { useConta, useModo } from '../sessao/ganchos.ts';
import { useTrocarOrganizacao } from '../shell/MenuDaConta.tsx';
import { navegar } from '../shell/navegacao.tsx';
import { Pagina } from '../shell/Pagina.tsx';
import { INICIO_DO_APP } from '../shell/rotas.ts';
import { Bloco, Carregando, DoItem, FalhaDaRecarga, FalhaNoBloco } from './comum.tsx';
import { AvisoDeFalha } from './formulario.tsx';
import './telas.css';

type Linha = Esquemas['EmpresaNoPainel'];

/** A frase do alerta mais recente da empresa, ou a falta dele. */
export function fraseDoAlerta(linha: Linha): string {
  const a = linha.alertaMaisRecente;
  if (a === null) {
    return 'Nenhum alerta aberto.';
  }
  return `A margem de ${noMeioDaFrase(a.descricaoItem)} caiu de ${porcentagem(a.margemAntesPct)} para ${porcentagem(
    a.margemDepoisPct,
  )}.`;
}

/**
 * A linha de exemplo da carteira da demonstração (melhoria 7 do teste da demo): ela não abre (os dados dela não estão
 * nas outras páginas), e a frase diz ali mesmo o que o contador veria ao abri-la.
 */
export function fraseDoExemplo(linha: Pick<Linha, 'alertasAbertos'>): string {
  const n = linha.alertasAbertos;
  const veria =
    n === 0
      ? 'veria o Painel dela, em dia'
      : `veria ${n === 1 ? 'o alerta' : `os ${inteiro(n)} alertas`} no Painel dela, com o preço que recupera a margem`;
  return `Empresa de exemplo, sem dados nas outras páginas. Na carteira de um contador, ${veria}. Para ver isso aqui, abra a Distribuidora Serra Azul.`;
}

/** A situação da empresa em palavras, antes do número (ADR 0021, etapa 5): quantos alertas esperam pelo contador. */
export function situacaoDaEmpresa(linha: Pick<Linha, 'alertasAbertos'>): string {
  const n = linha.alertasAbertos;
  if (n === 0) {
    return 'Em dia';
  }
  return n === 1 ? '1 alerta aberto' : `${inteiro(n)} alertas abertos`;
}

/** A faixa do topo da caixa de entrada: as empresas, as que precisam do contador e os alertas abertos. */
function ResumoDaCarteira({ empresas }: { empresas: Linha[] }) {
  const idTitulo = useId();
  const comAlerta = empresas.filter((e) => e.alertasAbertos > 0).length;
  const abertos = empresas.reduce((soma, e) => soma + e.alertasAbertos, 0);
  return (
    <section className="resumo" aria-labelledby={idTitulo}>
      <h2 id={idTitulo} className="so-leitor">
        Resumo da carteira
      </h2>
      <dl className="resumo__faixa resumo__faixa--tres">
        <div className="resumo__celula">
          <dt>Empresas</dt>
          <dd className="num resumo__valor">{inteiro(empresas.length)}</dd>
          <dd className="resumo__nota">na carteira</dd>
        </div>
        <div className="resumo__celula">
          <dt>Precisam de você</dt>
          <dd className={`num resumo__valor${comAlerta > 0 ? ' negativo' : ''}`}>{inteiro(comAlerta)}</dd>
          <dd className="resumo__nota">{comAlerta === 0 ? 'todas em dia' : 'com alerta de margem aberto'}</dd>
        </div>
        <div className="resumo__celula">
          <dt>Alertas abertos</dt>
          <dd className="num resumo__valor">{inteiro(abertos)}</dd>
          <dd className="resumo__nota">somando as empresas</dd>
        </div>
      </dl>
    </section>
  );
}

/**
 * A empresa abre na tela? Na conta: quando é a que a tela mostra na organização dela (a primeira do GET /conta, em
 * ordem de CNPJ). Na demonstração: só a Distribuidora Serra Azul.
 */
export function abreNaTela(linha: Linha, conta: Conta | null): boolean {
  if (conta === null) {
    return linha.empresa.cnpj === CNPJ_DEMONSTRACAO;
  }
  const org = conta.organizacoes.find((o) => o.id === linha.organizacao);
  return org !== undefined && org.empresas[0] === linha.empresa.cnpj;
}

/** A chave da carteira: na conta, as organizações e as empresas de cada uma; fora dela, a origem dos dados. */
function useChaveDaCarteira(conta: Conta | null): string | null {
  const origem = useOrigemDosDados();
  const modo = useModo();
  if (modo.tipo !== 'pronto') {
    return null;
  }
  if (conta !== null) {
    return `carteira:conta:${conta.organizacoes.map((o) => `${o.id}=${o.empresas.join(',')}`).join(';')}`;
  }
  return origem === null ? null : `carteira:${origem}`;
}

export function Contador() {
  const sessao = useSessao();
  const estado = useConta();
  const conta = estado.tipo === 'conectada' && !estado.naDemo ? estado.conta : null;
  const chave = useChaveDaCarteira(conta);
  const carteira = useRecurso(chave, (sinal) => chamar(sessao.api.GET('/contador/painel', { signal: sinal })));
  const { trocar, trocando, erro } = useTrocarOrganizacao();
  const [abrindo, setAbrindo] = useState<string | null>(null);

  const abrir = async (linha: Linha) => {
    if (conta !== null && linha.organizacao !== undefined && linha.organizacao !== null) {
      if (linha.organizacao !== conta.organizacao.id) {
        setAbrindo(linha.empresa.cnpj);
        const trocou = await trocar(linha.organizacao);
        setAbrindo(null);
        if (!trocou) {
          return;
        }
      }
    }
    navegar(INICIO_DO_APP);
  };

  const nomeDaOrganizacao = (id: string | null | undefined) =>
    conta?.organizacoes.find((o) => o.id === id)?.nome ?? '—';

  let corpo;
  if (carteira.erro !== undefined && carteira.dados === undefined) {
    corpo = (
      <FalhaNoBloco erro={carteira.erro} aoTentar={carteira.recarregar} tentando={carteira.carregando} />
    );
  } else if (carteira.dados === undefined) {
    corpo = <Carregando linhas={4} />;
  } else if (carteira.dados.empresas.length === 0) {
    corpo = (
      <div className="vazio">
        <p className="vazio__titulo">Nenhuma empresa na carteira ainda.</p>
        <p className="texto-suave">
          A empresa de um cliente aparece aqui quando o dono dela convida você como contador, em Pessoas da organização,
          e você aceita o convite.
        </p>
      </div>
    );
  } else {
    corpo = (
      <div className="tabela__moldura">
        <table className="tabela tabela--lista tabela--linhas">
          <caption className="so-leitor">Empresas da carteira, a que tem mais alertas abertos primeiro</caption>
          <thead>
            <tr>
              <th scope="col">Empresa</th>
              {conta !== null && <th scope="col">Organização</th>}
              <th scope="col">Situação</th>
              <th scope="col">Alerta mais recente</th>
              <th scope="col">Última nota</th>
              <th scope="col">
                <span className="so-leitor">Ações</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {carteira.dados.empresas.map((linha) => {
              const { empresa } = linha;
              const abre = abreNaTela(linha, conta);
              return (
                <tr key={`${linha.organizacao ?? ''}:${empresa.cnpj}`}>
                  <th scope="row" className="tabela__item">
                    <span className="tabela__nome">{empresa.razaoSocial}</span>
                    <span className="tabela__sub">
                      <span className="num">{cnpj(empresa.cnpj)}</span> · {empresa.municipioNome} · {empresa.uf} ·{' '}
                      {NOME_REGIME[empresa.regimeAtual]}
                    </span>
                  </th>
                  {conta !== null && (
                    <td data-rotulo="Organização">
                      {nomeDaOrganizacao(linha.organizacao)}
                      {linha.papel !== undefined && linha.papel !== null && (
                        <span className="tabela__sub">{NOME_DO_PAPEL[linha.papel]}</span>
                      )}
                    </td>
                  )}
                  <td data-rotulo="Situação" className="tabela__sem-quebra">
                    <span className={`tabela__impacto${linha.alertasAbertos > 0 ? ' negativo' : ''}`}>
                      {situacaoDaEmpresa(linha)}
                    </span>
                    <span className="tabela__sub">
                      <span className="num">{inteiro(linha.alertasAplicados)}</span>{' '}
                      {linha.alertasAplicados === 1 ? 'aplicado' : 'aplicados'}
                    </span>
                  </td>
                  <td data-rotulo="Alerta mais recente">{fraseDoAlerta(linha)}</td>
                  <td data-rotulo="Última nota" className="num">
                    {dataDoDocumento(linha.ultimaNota)}
                  </td>
                  <td className="tabela__acoes">
                    {abre ? (
                      <button
                        type="button"
                        className="botao-secundario"
                        // aria-disabled, e não disabled: o botão clicado não perde o foco (#202, R3-17).
                        aria-disabled={trocando !== null || undefined}
                        onClick={() => {
                          if (trocando === null) {
                            void abrir(linha);
                          }
                        }}
                      >
                        {abrindo === empresa.cnpj ? 'Abrindo…' : 'Abrir o Painel'}
                        {/* De qual empresa é (#183, J-2): eram N "Abrir o Painel" iguais para o leitor de tela. */}
                        <DoItem nome={empresa.razaoSocial} />
                      </button>
                    ) : (
                      <span className="tabela__sub tabela__sub--texto">
                        {conta === null ? fraseDoExemplo(linha) : 'Uma empresa por organização na tela'}
                      </span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    );
  }

  return (
    <Pagina titulo="Contador" {...(carteira.dados ? { subtitulo: carteira.dados.aviso } : {})}>
      <AvisoDeFalha texto={erro} />
      {carteira.dados !== undefined && carteira.dados.empresas.length > 0 && (
        <ResumoDaCarteira empresas={carteira.dados.empresas} />
      )}
      <Bloco
        titulo="Carteira"
        extra={
          <span className="bloco__meta">
            {conta === null
              ? 'Na demonstração, só a Distribuidora Serra Azul abre o Painel; as outras são de exemplo.'
              : 'Para sugerir um preço ou uma classificação, abra a empresa e vá ao Catálogo.'}
          </span>
        }
      >
        <FalhaDaRecarga recurso={carteira} />
        {corpo}
      </Bloco>
    </Pagina>
  );
}
