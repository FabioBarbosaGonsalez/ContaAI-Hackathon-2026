// Página inicial (C2, T3; ADR 0016): o que é o ContaAI, a frase de simulação e o caminho para a demonstração.
//
// - "Explorar a demonstração" é o primeiro botão e não pede cadastro (plano v2.1, decisão 1).
// - Os textos dizem o que as telas fazem com as palavras do inventário (.taste-skill/app/inventario.md §2) e do
//   README. Nenhum número da demonstração fica escrito no texto: eles vêm da API, nas telas. A imagem do Painel
//   (melhoria 8 do teste da demo) é uma foto da tela, com a legenda de dados fictícios.
// - Criar conta e Entrar (C2b) vêm depois, e só quando as contas existem (modo real) e ninguém entrou.
// - "Como funciona" e "Por que confiar" (issue #172) têm o mesmo texto do HTML estático do index.html, que é o que lê
//   quem está sem JavaScript. Em "Por que confiar", só fatos que dá para conferir: as calculadoras oficiais, o código
//   aberto, os testes de cada mudança (.github/workflows) e os dados fictícios. Nada de depoimento ou número.

import { useConta, useContasLigadas, useModo } from '../sessao/ganchos.ts';
import { BotaoDemonstracao, BotaoMinhaConta } from '../shell/demonstracao.tsx';
import { Link } from '../shell/navegacao.tsx';
import { Pagina } from '../shell/Pagina.tsx';
import { DESCRICAO_ESPACO } from '../shell/StatusSessao.tsx';
import './publicas.css';
import './telas.css';

const TELAS = [
  { nome: 'Painel', texto: 'Qual item está perdendo margem e o preço que a recupera.' },
  { nome: 'Catálogo', texto: 'A CBS e o IBS de cada item, no Simples tradicional e no híbrido.' },
  { nome: 'Regime', texto: 'Tradicional ou híbrido para vender a empresas: o crédito do cliente e o caixa.' },
  { nome: 'Notas', texto: 'O que a nota de compra mudou no custo e na margem.' },
] as const;

const PASSOS = [
  { nome: 'Abra a demonstração', texto: 'Ela não pede cadastro.' },
  { nome: 'Pergunte ao copiloto', texto: 'Fale de um item, de um preço ou da margem.' },
  {
    nome: 'Confira nas telas',
    texto: 'Os números são conferidos antes de aparecer. Decida preço e regime com o seu contador.',
  },
] as const;

const MOTIVOS = [
  {
    nome: 'Contas oficiais',
    texto:
      'As calculadoras da Reforma Tributária do Consumo são da Receita Federal, em código aberto sob licença MIT. O ContaAI usa o código oficial publicado, sem alterá-lo.',
  },
  {
    nome: 'Código aberto',
    texto: 'O código do ContaAI é público no GitHub, no repositório ContaAI-Hackathon-2026, sob licença MIT.',
  },
  {
    nome: 'Testes a cada mudança',
    texto:
      'Toda mudança passa por testes automáticos e por análise de segurança. As que mexem nos motores ou no servidor passam também por testes de referência e de ponta a ponta.',
  },
  {
    nome: 'Dados fictícios',
    texto: 'Na demonstração, a distribuidora, os CNPJs e as notas são inventados.',
  },
] as const;

// Cada cartão é um item de lista com um h3 (revisão da L2): o nome entra na navegação por títulos do leitor de tela.
// Os passos de "Como funciona" têm ordem e vão numa lista numerada (ol); os outros, numa lista simples (ul).
function Cartoes({ itens, passos = false }: { itens: readonly { nome: string; texto: string }[]; passos?: boolean }) {
  const conteudo = itens.map((item) => (
    <li key={item.nome} className="inicio__item">
      <h3>{item.nome}</h3>
      <p>{item.texto}</p>
    </li>
  ));
  return passos ? (
    <ol className="inicio__lista inicio__lista--tres">{conteudo}</ol>
  ) : (
    <ul className="inicio__lista">{conteudo}</ul>
  );
}

function ComoGravar() {
  const modo = useModo();
  if (modo.tipo !== 'pronto') {
    return null;
  }
  if (modo.saude.modo === 'mock') {
    return <p>Nesta instalação, a demonstração é só leitura: nada é gravado.</p>;
  }
  return (
    <p>
      A demonstração compartilhada é só para ver. Ao mudar um preço ou importar uma nota, o seu espaço de teste é
      criado na hora. {DESCRICAO_ESPACO}
    </p>
  );
}

export function Inicio() {
  const conta = useConta();
  const contasLigadas = useContasLigadas();
  const oferecerConta =
    contasLigadas && (conta.tipo === 'anonima' || conta.tipo === 'encerrada' || conta.tipo === 'erro');
  return (
    <Pagina titulo="Preço e margem na reforma tributária">
      <div className="inicio">
        <div className="inicio__topo">
          <div className="inicio__texto">
            <p className="inicio__lide">
              Para a pequena empresa do Simples: quanto de CBS e IBS cada item paga (e o Imposto Seletivo, nos itens
              sujeitos a ele), que preço mantém a margem e se vale o Simples híbrido para vender a empresas.
            </p>
            <p className="inicio__apoio">
              As contas vêm das calculadoras oficiais da Receita Federal. De 2027 em diante, as alíquotas são premissas,
              e cada resultado mostra que é simulação.
            </p>
            <div className="inicio__acoes">
              <BotaoDemonstracao className="botao-principal" />
              {conta.tipo === 'conectada' && <BotaoMinhaConta className="botao-secundario" />}
              {oferecerConta && (
                <>
                  <Link para="/criar-conta" className="botao-secundario">
                    Criar conta
                  </Link>
                  <Link para="/entrar" className="botao-secundario">
                    Entrar
                  </Link>
                </>
              )}
            </div>
            <p className="texto-suave">A demonstração não pede cadastro e usa uma distribuidora fictícia.</p>
          </div>
          {/* Melhoria 8 do teste da demo: o produto à vista em 5 segundos. É uma imagem do Painel da demonstração (dados
              fictícios); os números de verdade vêm da API, nas telas. */}
          <figure className="inicio__figura">
            <img
              src="/painel-alerta.webp"
              width={840}
              height={480}
              alt="O Painel da demonstração: o custo da cerveja subiu numa nota de compra, o lucro caiu de 24,12% para 11,19%, abaixo da meta de 15%, e o ContaAI mostra o preço que volta à meta, R$ 3,97."
            />
            <figcaption className="texto-suave">
              O Painel da demonstração: a nota de compra derruba a margem, e o ContaAI mostra o preço que a recupera.
              Dados fictícios.
            </figcaption>
          </figure>
        </div>

        <section className="inicio__telas" aria-labelledby="inicio-como">
          <h2 id="inicio-como">Como funciona</h2>
          <Cartoes itens={PASSOS} passos />
        </section>

        <section className="inicio__telas" aria-labelledby="inicio-telas">
          <h2 id="inicio-telas">O que a demonstração mostra</h2>
          <Cartoes itens={TELAS} />
          <ComoGravar />
        </section>

        <section className="inicio__telas" aria-labelledby="inicio-confiar">
          <h2 id="inicio-confiar">Por que confiar</h2>
          <Cartoes itens={MOTIVOS} />
        </section>
      </div>
    </Pagina>
  );
}
