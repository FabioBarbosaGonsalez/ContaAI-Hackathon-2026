// O envio do XML da nota de compra (Notas): o campo do arquivo, o "Importar nota" e as notas de exemplo para baixar
// ou importar num clique (C2c). Uma importação por vez: a vez é reservada e liberada aqui, no Envio, e passada às
// notas de exemplo por props.

import { useId, useRef, useState, type ChangeEvent } from 'react';
import { TEMPO_LIMITE_PADRAO_MS } from '../api/cliente.ts';
import { fraseDaGravacao } from '../api/problema.ts';
import { ACEITA_NOTA, conferirArquivoDaNota } from '../api/upload.ts';
import { importarNota, useEmpresaDaTela, useGravacao } from '../dados/empresa.ts';
import { notasDeExemplo, type NotaDeExemplo } from '../dados/notasDeExemplo.ts';
import type { ReciboNota } from '../dados/pedidos.ts';
import { useSessao } from '../sessao/contexto.tsx';
import { ArquivoParaBaixar } from '../shell/navegacao.tsx';
import { chaveDaNota } from './NotasImportadas.tsx';
import { AvisoDeGravar, Bloco, BotaoGravar, FalhaEmLinha, useBarreiraDeGravar } from './comum.tsx';

/** O que a nota de exemplo e o envio do arquivo compartilham: uma importação por vez (#183, I-5). */
interface PropsDoExemplo {
  aoImportada: (recibo: ReciboNota) => void;
  /** Quem está importando agora: o arquivo da nota de exemplo, ou IMPORTANDO_O_ARQUIVO; null, ninguém. */
  importando: string | null;
  /** Reserva a vez de importar; false quando outra importação já tem a vez (ver Envio). */
  reservar: (quem: string) => boolean;
  liberar: () => void;
}

/** O valor de `importando` quando é o arquivo escolhido que está sendo importado (não tem nome de exemplo). */
const IMPORTANDO_O_ARQUIVO = '(arquivo escolhido)';

/** Na demonstração, o espaço é criado antes, e outra importação pode começar nesse meio tempo: o clique diz por quê. */
const FRASE_PERDEU_A_VEZ = 'Outra nota estava sendo importada. Espere ela terminar e clique de novo.';

/**
 * As notas fictícias de data/demo/notas para baixar (C2c). Aparecem também na demonstração compartilhada e no
 * modo mock, onde ninguém importa: a pessoa baixa a nota e cria um espaço para importar. O link é um arquivo da
 * mesma origem com `download` (ArquivoParaBaixar confere o endereço), sem blob: nem script.
 *
 * Na empresa da conta, não aparecem (C3, decisão 3): as notas são da Serra Azul, e a API recusa, com 422, a nota de
 * outro destinatário.
 */
function NotasDeExemplo({ aoImportada, importando, reservar, liberar }: PropsDoExemplo) {
  const idTitulo = useId();
  const idDescricao = useId();
  const empresa = useEmpresaDaTela();
  const notas = notasDeExemplo();
  if (notas.length === 0 || empresa.tipo !== 'demonstracao') {
    return null;
  }
  return (
    <section className="exemplos" aria-labelledby={idTitulo}>
      <h3 id={idTitulo}>Notas de exemplo (fictícias)</h3>
      <p className="texto-suave">
        “Testar com esta nota” importa o exemplo num clique. Na demonstração compartilhada, cria antes o seu espaço de
        teste.
      </p>
      <ul className="exemplos__lista">
        {notas.map((n, i) => (
          <li key={n.arquivo} className="exemplos__linha">
            <span className="exemplos__nome">
              <span className="num">{n.arquivo}</span>
              <span id={`${idDescricao}-${String(i)}`} className="exemplos__descricao">
                {n.descricao}
              </span>
            </span>
            <span className="exemplos__acoes">
              <TestarComNota
                nota={n}
                aoImportada={aoImportada}
                importando={importando}
                reservar={reservar}
                liberar={liberar}
              />
              <ArquivoParaBaixar
                endereco={n.endereco}
                nome={n.arquivo}
                className="botao-texto"
                aria-describedby={`${idDescricao}-${String(i)}`}
              >
                Baixar o XML
              </ArquivoParaBaixar>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * Importa a nota de exemplo num clique (teste da demo, melhoria 2): lê o XML servido pela própria tela (o mesmo do
 * "Baixar") e o envia como se a pessoa o tivesse escolhido. Na demonstração compartilhada, o BotaoGravar cria o espaço
 * antes e segue com a importação.
 */
function TestarComNota(props: PropsDoExemplo & { nota: NotaDeExemplo }) {
  const { nota, aoImportada, importando, reservar, liberar } = props;
  const { api } = useSessao();
  const gravacao = useGravacao();
  const idMotivo = useId();
  const [falha, setFalha] = useState<string | null>(null);
  const enviando = importando === nota.arquivo;

  const testar = async () => {
    // A vez é conferida na hora, e não pelo `importando` do clique: na demonstração, o espaço é criado antes, e
    // outra importação pode ter começado nesse meio tempo (#183).
    if (!reservar(nota.arquivo)) {
      setFalha(FRASE_PERDEU_A_VEZ);
      return;
    }
    setFalha(null);
    let recibo: ReciboNota;
    try {
      // Com tempo limite, como os pedidos à API: sem ele, um arquivo que não chega prendia a vez de importar (R3-12).
      const resposta = await fetch(nota.endereco, {
        credentials: 'same-origin',
        signal: AbortSignal.timeout(TEMPO_LIMITE_PADRAO_MS),
      });
      if (!resposta.ok) {
        throw new Error('arquivo');
      }
      const arquivo = new File([await resposta.blob()], nota.arquivo, { type: 'text/xml' });
      recibo = (await importarNota(api, arquivo)).dados;
    } catch (erro) {
      setFalha(fraseDaGravacao(erro, 'Não foi possível importar a nota de exemplo.'));
      return;
    } finally {
      liberar();
    }
    // Fora do try: a nota já entrou, e um erro ao mostrá-la não pode dizer que a importação falhou.
    aoImportada(recibo);
  };

  // O motivo discreto já aparece uma vez, no botão "Importar nota" acima: aqui, só o aviso depois do clique.
  const barreira = useBarreiraDeGravar(gravacao);
  return (
    <>
      <button
        type="button"
        className="botao-secundario"
        // aria-disabled, e não disabled: o botão clicado fica desligado enquanto importa e não perde o foco.
        aria-disabled={importando !== null || undefined}
        aria-describedby={barreira.tentou === false ? undefined : idMotivo}
        onClick={() => {
          if (importando !== null) {
            return;
          }
          if (!barreira.barrar(undefined, () => void testar())) {
            void testar();
          }
        }}
      >
        {enviando ? 'Importando…' : 'Testar com esta nota'}
      </button>
      {barreira.tentou !== false && <AvisoDeGravar gravacao={gravacao} tentou={barreira.tentou} id={idMotivo} />}
      <FalhaEmLinha texto={falha} />
    </>
  );
}

export function Envio({ aoImportada }: { aoImportada: (recibo: ReciboNota) => void }) {
  const { api } = useSessao();
  const gravacao = useGravacao();
  const idCampo = useId();
  const idAjuda = useId();
  const idRecusa = useId();
  const idMotivo = useId();
  const refCampo = useRef<HTMLInputElement>(null);
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [recusa, setRecusa] = useState<string | null>(null);
  // Cada recusa é um alerta novo: outro arquivo com o mesmo motivo é dito de novo (#183).
  const [vezDaRecusa, setVezDaRecusa] = useState(0);
  const [falha, setFalha] = useState<string | null>(null);
  const [importando, setImportando] = useState<string | null>(null);
  // A vez de importar, lida na hora: o `importando` de um clique antigo pode estar velho (#183).
  const refImportando = useRef<string | null>(null);
  // Nota importada sem série: não há recibo para abrir, e a frase diz que ela entrou (#183, I-6).
  const [semRecibo, setSemRecibo] = useState(false);
  const enviando = importando === IMPORTANDO_O_ARQUIVO;

  /** Uma importação por vez (I-5): a do arquivo escolhido ou a de uma nota de exemplo. */
  const reservar = (quem: string): boolean => {
    if (refImportando.current !== null) {
      return false;
    }
    refImportando.current = quem;
    // Uma importação nova apaga o "Nota importada" da anterior: se esta falhar, a frase não volta, falsa.
    setSemRecibo(false);
    setImportando(quem);
    return true;
  };
  const liberar = () => {
    refImportando.current = null;
    setImportando(null);
  };

  const importada = (recibo: ReciboNota) => {
    setSemRecibo(chaveDaNota(recibo.nota) === null);
    aoImportada(recibo);
  };

  const escolher = (e: ChangeEvent<HTMLInputElement>) => {
    const escolhido = e.target.files?.[0] ?? null;
    setFalha(null);
    if (escolhido === null) {
      setArquivo(null);
      setRecusa(null);
      return;
    }
    const conferencia = conferirArquivoDaNota(escolhido);
    setArquivo(conferencia.ok ? escolhido : null);
    setRecusa(conferencia.ok ? null : conferencia.motivo);
    if (!conferencia.ok) {
      e.target.value = ''; // o campo não fica com o nome do arquivo recusado (#183, I-4)
      setVezDaRecusa((v) => v + 1);
    }
  };

  const enviar = async () => {
    if (arquivo === null) {
      return;
    }
    if (!reservar(IMPORTANDO_O_ARQUIVO)) {
      setFalha(FRASE_PERDEU_A_VEZ);
      return;
    }
    setFalha(null);
    let recibo: ReciboNota;
    try {
      recibo = (await importarNota(api, arquivo)).dados;
    } catch (erro) {
      setFalha(fraseDaGravacao(erro, 'Não foi possível importar a nota.'));
      return;
    } finally {
      liberar();
    }
    setArquivo(null);
    if (refCampo.current) {
      refCampo.current.value = '';
    }
    importada(recibo);
  };

  return (
    <Bloco titulo="Importar nota de compra" className="notas__envio">
      <p className="texto-suave importar__intro">
        Cada nota de compra atualiza o custo dos itens que você já tem no catálogo e mostra se alguma margem caiu.
      </p>
      <ol className="importar">
        <li className="importar__passo">
          <span className="importar__numero" aria-hidden="true">
            1
          </span>
          <div className="importar__corpo">
            <span className="importar__titulo">Escolha a nota</span>
            <div className="campo">
              <label htmlFor={idCampo}>Arquivo XML da NF-e</label>
              <input
                ref={refCampo}
                id={idCampo}
                type="file"
                accept={ACEITA_NOTA}
                className="campo__arquivo"
                aria-describedby={recusa === null ? idAjuda : `${idAjuda} ${idRecusa}`}
                aria-invalid={recusa !== null}
                disabled={importando !== null}
                onChange={escolher}
              />
              <p id={idAjuda} className="campo__ajuda">
                O arquivo .xml da NF-e de compra (modelo 55), o que o fornecedor envia (ou deixa baixar) com a nota. Até 1 MB.
              </p>
              {/* A recusa fica junto do campo, e não depois do passo 3, e o campo a lê junto da ajuda (#183, I-4). */}
              <FalhaEmLinha key={vezDaRecusa} id={idRecusa} texto={recusa} />
            </div>
          </div>
        </li>
        <li className="importar__passo">
          <span className="importar__numero" aria-hidden="true">
            2
          </span>
          <div className="importar__corpo">
            <span className="importar__titulo">Importe</span>
            <BotaoGravar
              gravacao={gravacao}
              principal
              ocupado={importando !== null || arquivo === null}
              falta={importando === null && arquivo === null ? 'Escolha o arquivo XML primeiro.' : null}
              idMotivo={idMotivo}
              onClick={() => void enviar()}
            >
              {enviando ? 'Importando…' : 'Importar nota'}
            </BotaoGravar>
          </div>
        </li>
        <li className="importar__passo">
          <span className="importar__numero" aria-hidden="true">
            3
          </span>
          <div className="importar__corpo">
            <span className="importar__titulo">Confira o recibo</span>
            <span className="texto-suave">
              O custo que mudou, a margem que caiu abaixo da meta (com o preço que a devolve) e os itens que ainda não
              estão no catálogo.
            </span>
          </div>
        </li>
      </ol>
      {/* A região viva é uma só, sempre montada: avisa a importação do arquivo e a de uma nota de exemplo, e, no fim,
          a nota que entrou sem recibo. Só ganha corpo visível quando há a frase de sucesso. */}
      <p className={importando === null && semRecibo ? 'aviso-neutro' : 'so-leitor'} role="status">
        {importando !== null
          ? 'Importando a nota: calculando o crédito e a margem de cada item.'
          : semRecibo
            ? 'Nota importada. Ela já está na lista de notas importadas, abaixo; sem série, não há recibo para abrir.'
            : ''}
      </p>
      <FalhaEmLinha texto={falha} />
      <NotasDeExemplo
        aoImportada={importada}
        importando={importando}
        reservar={reservar}
        liberar={liberar}
      />
    </Bloco>
  );
}
