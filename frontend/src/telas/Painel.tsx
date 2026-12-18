// Painel do negócio (inventário §2): "qual item está perdendo margem e o que eu faço?".
//
// Na ordem do redesenho (ADR 0021, etapa 3), para o dono que abre o app e quer saber o que mudou e o que fazer. Os
// blocos ficam em arquivos próprios; aqui ficam os pedidos à API e a ordem:
// 1. a faixa de situação no topo (etapa 8, #131; ResumoDoPainel.tsx): quantos produtos dão o lucro da meta, quantos
//    precisam de preço novo e quantos têm o cadastro incompleto. Só contagens que a API já entrega (o catálogo e o
//    cálculo); nenhuma série no tempo, porque a API não tem histórico;
// 2. "O que fazer agora" (#130; AlertaDoPainel.tsx): a frase simples, a barra do lucro contra a meta, o preço de hoje
//    ao lado do preço da meta e o campo do novo preço, que a pessoa digita (#129). Sem alerta aberto, o bloco diz isso
//    e o caminho para importar a próxima nota;
// 3. ao lado, "Meus produtos" (#132) e a última nota de compra (ResumoDoPainel.tsx), e o cadastro a corrigir, como a
//    carne com a NCM que não combina (MargensDoPainel.tsx);
// 4. a margem de cada item contra a meta (MargensDoPainel.tsx), e as premissas da simulação.
//
// A empresa nova, sem itens (C3a, ADR 0018): não há margem nem cálculo (o carrinho pede pelo menos um item). O Painel
// diz isso no lugar das margens e mostra a empresa cadastrada e a última nota.
//
// As sugestões do contador (3c-a, decisão F): na conta, quantas estão pendentes, com o caminho ao Catálogo, onde o dono e
// o membro aceitam ou recusam na linha do item. O contador vê quantas das dele esperam.
//
// Um fato, uma variável: a margem do alerta e a da linha do item saem do mesmo cálculo do backend
// (test_tela.py::test_a_tela_refaz_a_margem_do_alerta_so_com_o_catalogo).

import { useId, useState } from 'react';
import { catalogoVazio, useAlertasAbertos, useCalculo, useCatalogo, useEmpresaDaTela } from '../dados/empresa.ts';
import { diaPorExtenso, saudacao } from '../dados/formatar.ts';
import { quantasPendentes, sugestoesEmPalavras, usePapelNasSugestoes, useSugestoes } from '../dados/sugestoes.ts';
import { useAbrirChat } from '../shell/abrirChat.ts';
import { Icone } from '../shell/Icones.tsx';
import { Link } from '../shell/navegacao.tsx';
import { Pagina } from '../shell/Pagina.tsx';
import { ROTA_DA_EMPRESA } from '../shell/rotas.ts';
import { BlocoAlerta, type Aplicado } from './AlertaDoPainel.tsx';
import {
  Bloco,
  Carregando,
  ComoCalculamos,
  FalhaDaRecarga,
  FalhaDasSugestoes,
  FalhaNoBloco,
  SemCalculo,
} from './comum.tsx';
import { CorrigirClassificacao, type PedidoDeCorrecao } from './Dialogos.tsx';
import { Explicacao, type PedidoDeExplicacao } from './Explicacao.tsx';
import { BlocoMargens, BlocoPendencias, TITULO_MARGENS } from './MargensDoPainel.tsx';
import { PrimeirosPassos } from './PrimeirosPassos.tsx';
import { BlocoNota, BlocoProdutos, PainelSemItens, ResumoDoPainel } from './ResumoDoPainel.tsx';
import './empresa.css';
import './telas.css';

/** A contagem das sugestões pendentes, na conta. Sem pendente (ou fora da conta), nada aparece. */
function SugestoesPendentes() {
  const papel = usePapelNasSugestoes();
  const sugestoes = useSugestoes();
  const quantas = quantasPendentes(sugestoes.dados);
  if (papel === 'nenhum') {
    return null;
  }
  // Também quando só a recarga falhou: a contagem de antes fica, com o aviso (revisão da L4, R3-1).
  const falha = sugestoes.erro !== undefined && (
    <FalhaDasSugestoes sugestoes={sugestoes} className="painel__sugestoes" polida />
  );
  if (quantas === 0) {
    return falha;
  }
  const frase =
    papel === 'sugere'
      ? `${sugestoesEmPalavras(quantas)} sua${quantas === 1 ? '' : 's'} ${quantas === 1 ? 'espera' : 'esperam'} o dono ou um membro decidir.`
      : `${sugestoesEmPalavras(quantas)} do contador ${quantas === 1 ? 'espera' : 'esperam'} a decisão de quem edita a empresa.`;
  return (
    <>
      {falha}
      <p className="painel__sugestoes">
        {frase} <Link para="/catalogo">Ver no Catálogo</Link>
      </p>
    </>
  );
}

/**
 * A caixa de pergunta do cabeçalho (etapa 8, #128): o que a pessoa digita abre o chat com a pergunta no rascunho, para
 * ela conferir e enviar. Sem o microfone do desenho: não há entrada por voz. Só aparece onde o shell oferece o chat.
 */
function CaixaDePergunta() {
  const abrirChat = useAbrirChat();
  const [texto, setTexto] = useState('');
  const idCampo = useId();
  if (abrirChat === null) {
    return null;
  }
  return (
    <form
      className="pergunta-rapida"
      role="search"
      aria-label="Pergunte ao ContaAI"
      onSubmit={(evento) => {
        evento.preventDefault();
        abrirChat(texto.trim() === '' ? undefined : texto.trim());
        setTexto('');
      }}
    >
      <label htmlFor={idCampo} className="so-leitor">
        Pergunte qualquer coisa sobre seus preços
      </label>
      <Icone nome="buscar" className="pergunta-rapida__icone" />
      <input
        id={idCampo}
        className="pergunta-rapida__campo"
        type="text"
        enterKeyHint="send"
        autoComplete="off"
        placeholder="Pergunte qualquer coisa sobre seus preços…"
        value={texto}
        onChange={(evento) => {
          setTexto(evento.target.value);
        }}
      />
      <button type="submit" className="pergunta-rapida__enviar" aria-label="Levar a pergunta ao chat">
        <Icone nome="seta" />
      </button>
    </form>
  );
}

export function Painel() {
  // Na empresa da conta, o caminho às configurações (C3b). A demonstração não tem configurações.
  const tipoDaEmpresa = useEmpresaDaTela().tipo;
  const daConta = tipoDaEmpresa === 'conta';
  const acao = daConta ? { acao: <Link para={ROTA_DA_EMPRESA.caminho}>{ROTA_DA_EMPRESA.nome}</Link> } : {};
  const catalogo = useCatalogo();
  const calculo = useCalculo(catalogo.dados, catalogo.dados?.empresa.regimeAtual ?? null);
  const alertas = useAlertasAbertos();
  const [correcao, setCorrecao] = useState<PedidoDeCorrecao | null>(null);
  const [explicacao, setExplicacao] = useState<PedidoDeExplicacao | null>(null);
  const [aplicado, setAplicado] = useState<Aplicado | null>(null);

  const recarregarTudo = () => {
    catalogo.recarregar();
    alertas.recarregar();
  };

  const empresa = catalogo.dados?.empresa;
  // Como no Regime (B8 do teste da demo): o subtítulo não troca de texto quando o cálculo chega. A descrição do cenário
  // já diz que é simulação; a frase das alíquotas fica nas premissas.
  // O cabeçalho do desenho (etapa 8, #128): a saudação pela hora, sem nome (a conta não guarda o nome da pessoa), e a
  // data de hoje no subtítulo. A descrição do cenário continua: os números são de uma simulação.
  const agora = new Date();
  const hoje = diaPorExtenso(agora);
  const subtitulo = [empresa?.razaoSocial, hoje, catalogo.dados?.cenario.descricao].filter(Boolean).join(' · ');
  const cabecalho = {
    titulo: saudacao(agora),
    tituloDaAba: 'Início',
    classeDoTitulo: 'titulo-saudacao',
    aoLado: <CaixaDePergunta />,
  };

  if (catalogo.erro !== undefined && catalogo.dados === undefined) {
    return (
      <Pagina {...cabecalho}>
        <FalhaNoBloco erro={catalogo.erro} aoTentar={catalogo.recarregar} tentando={catalogo.carregando} />
      </Pagina>
    );
  }
  // O cálculo falhou e não há um anterior (#183, E-1): a falha fica em Margens; os outros blocos dizem que dependem
  // dele.
  const semCalculo = calculo.erro !== undefined && calculo.dados === undefined;
  if (catalogo.dados !== undefined && catalogoVazio(catalogo.dados)) {
    // Sem cálculo, a frase de simulação é a descrição do cenário da empresa (como no Regime antes da resposta).
    return (
      <Pagina
        {...cabecalho}
        subtitulo={`${catalogo.dados.empresa.razaoSocial} · ${hoje} · ${catalogo.dados.cenario.descricao}`}
        {...acao}
      >
        <PainelSemItens catalogo={catalogo.dados} />
      </Pagina>
    );
  }

  return (
    <Pagina {...cabecalho} {...(subtitulo ? { subtitulo } : {})} {...acao}>
      <SugestoesPendentes />
      {tipoDaEmpresa === 'demonstracao' && <PrimeirosPassos />}
      <FalhaDaRecarga recurso={catalogo} polida />
      <FalhaDaRecarga recurso={calculo} />
      {/* Sem o cálculo, a faixa não tem número nenhum para mostrar: some, em vez de ficar em "Carregando". */}
      {!semCalculo && <ResumoDoPainel catalogo={catalogo.dados} calculo={calculo.dados} />}
      <div className="grade">
        <BlocoAlerta
          recurso={alertas}
          aoAplicado={(a) => {
            setAplicado(a);
            recarregarTudo();
          }}
          aoExplicar={setExplicacao}
          aplicado={aplicado}
          catalogo={catalogo.dados}
          aoMudarAplicado={(a) => {
            setAplicado(a);
            recarregarTudo();
          }}
        />
        <div className="painel__coluna">
          <BlocoProdutos catalogo={catalogo.dados} calculo={calculo.dados} semCalculo={semCalculo} />
          <BlocoNota catalogo={catalogo.dados} />
          <BlocoPendencias
            catalogo={catalogo.dados}
            calculo={calculo.dados}
            semCalculo={semCalculo}
            aoCorrigir={setCorrecao}
          />
        </div>
        {semCalculo ? (
          <Bloco titulo={TITULO_MARGENS} className="painel__margens">
            <FalhaNoBloco erro={calculo.erro} aoTentar={calculo.recarregar} tentando={calculo.carregando} />
          </Bloco>
        ) : (
          <BlocoMargens catalogo={catalogo.dados} calculo={calculo.dados} aoCorrigir={setCorrecao} />
        )}
        <Bloco titulo="Premissas da simulação" className="painel__premissas">
          {semCalculo ? (
            <SemCalculo onde={TITULO_MARGENS} />
          ) : calculo.dados === undefined ? (
            <Carregando />
          ) : (
            <>
              {calculo.dados.avisoSimulacao && <p className="texto-suave">{calculo.dados.avisoSimulacao}</p>}
              <ComoCalculamos premissas={calculo.dados.premissas} />
            </>
          )}
        </Bloco>
      </div>
      {catalogo.dados && (
        <CorrigirClassificacao
          pedido={correcao}
          catalogo={catalogo.dados}
          aoFechar={() => {
            setCorrecao(null);
          }}
          aoGravar={recarregarTudo}
        />
      )}
      <Explicacao
        pedido={explicacao}
        aoFechar={() => {
          setExplicacao(null);
        }}
      />
    </Pagina>
  );
}
