// Notas de compra (inventário §2, "Importar nota"): "o que mudou no custo com esta nota?".
//
// Blocos, na ordem das perguntas:
// 1. o recibo da última importação, o maior bloco, que só aparece depois de importar: o achado (o custo que
//    mudou e a margem que caiu), os alertas com "Aplicar", os itens casados, os itens sem par e as premissas;
// 2. o envio do XML, com as notas de exemplo para baixar (C2c);
// 3. as notas já importadas (GET /notas). "Ver o recibo" abre o recibo gravado de uma delas (GET
//    /notas/{cnpj_emitente}/{serie}/{numero}, C3b2), sem enviar o XML de novo.
//
// Uma linha sem par de código sem cadastro vira item ali mesmo ("Cadastrar este item", C3b2): o cadastro vem com o
// código, a NCM, a unidade e o fornecedor da linha, e o item nasce com o custo da nota. As linhas que a API recusaria
// não têm o botão e dizem por quê (regrasDoCatalogo.ts, cadastravelDaNota).
//
// Todo texto da nota (nome do emitente, descrição do item) é do fornecedor: a tela o mostra como texto, nunca
// como HTML (docs/seguranca.md). Nenhum número é refeito aqui: o recibo vem pronto do backend.

import { useEffect, useRef, useState } from 'react';
import { useAlertasAbertos, useCatalogo, useNotas, useReciboDaNota, type ChaveDaNota } from '../dados/empresa.ts';
import type { Catalogo, ItemCatalogo, ReciboNota } from '../dados/pedidos.ts';
import type { EstadoRecurso } from '../dados/recurso.ts';
import { Pagina } from '../shell/Pagina.tsx';
import { CadastrarItem } from './CadastroDoItem.tsx';
import { Envio } from './EnvioDaNota.tsx';
import { chaveDaNota, Importadas } from './NotasImportadas.tsx';
import { Recibo } from './ReciboDaNota.tsx';
import { Bloco, Carregando, FalhaDaRecarga, FalhaNoBloco } from './comum.tsx';
import type { OrigemDaNota } from './regrasDoCatalogo.ts';
import './telas.css';

/**
 * O recibo na tela: o da importação que acabou de acontecer (com o aviso de nota repetida, se veio), ou o gravado,
 * lido da API, quando a pessoa abre uma nota da lista ou cadastra um item a partir dela.
 */
function ReciboAberto(props: {
  chave: ChaveDaNota;
  doEnvio: ReciboNota | null;
  catalogo: EstadoRecurso<Catalogo>;
  abertos: ReadonlySet<string> | null;
  recursoDosAlertas: EstadoRecurso<unknown>;
  aoAplicado: () => void;
  aoCadastrar: (origem: OrigemDaNota) => void;
}) {
  const { chave, doEnvio } = props;
  const lido = useReciboDaNota(doEnvio === null ? chave : null);
  const recibo = doEnvio ?? lido.dados?.recibo;
  if (recibo === undefined) {
    return (
      <Bloco titulo={`Recibo da nota ${chave.numero}`} className="notas__recibo">
        {lido.erro !== undefined ? (
          <FalhaNoBloco erro={lido.erro} aoTentar={lido.recarregar} tentando={lido.carregando} />
        ) : (
          <Carregando linhas={4} />
        )}
      </Bloco>
    );
  }
  return (
    <>
      <FalhaDaRecarga recurso={lido} />
      <Recibo
        recibo={recibo}
        catalogo={props.catalogo.dados}
        recursoDoCatalogo={props.catalogo}
        abertos={props.abertos}
        recursoDosAlertas={props.recursoDosAlertas}
        aoAplicado={props.aoAplicado}
        aoCadastrar={props.aoCadastrar}
      />
    </>
  );
}

interface NotaAberta {
  chave: ChaveDaNota;
  /** O recibo da importação que acabou de acontecer; null, o gravado (lido da API). */
  doEnvio: ReciboNota | null;
  /** Muda a cada cadastro a partir do recibo: o recibo gravado é lido de novo. */
  leitura: number;
}

export function Notas() {
  const catalogo = useCatalogo();
  const notas = useNotas();
  const alertas = useAlertasAbertos();
  const [aberta, setAberta] = useState<NotaAberta | null>(null);
  const [origem, setOrigem] = useState<OrigemDaNota | null>(null);
  const [salvo, setSalvo] = useState<string | null>(null);
  const [irAoRecibo, setIrAoRecibo] = useState(0);
  const refRecibo = useRef<HTMLDivElement>(null);

  // Quem abre um recibo pela lista, ou cadastra um item dele, vai até ele (o recibo fica no alto da página).
  useEffect(() => {
    if (irAoRecibo > 0) {
      refRecibo.current?.focus({ preventScroll: true });
      // O jsdom dos testes não tem scrollIntoView; os navegadores têm.
      // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
      refRecibo.current?.scrollIntoView?.({ block: 'start' });
    }
  }, [irAoRecibo]);

  const recarregar = () => {
    notas.recarregar();
    alertas.recarregar();
    catalogo.recarregar();
  };

  const abrir = (chave: ChaveDaNota, doEnvio: ReciboNota | null) => {
    setSalvo(null);
    setAberta((a) => ({ chave, doEnvio, leitura: (a?.leitura ?? 0) + 1 }));
    setIrAoRecibo((n) => n + 1);
  };

  const cadastrado = (item: ItemCatalogo) => {
    setOrigem(null);
    setSalvo(`Item cadastrado: ${item.descricao}, com o custo desta nota.`);
    // Depois do cadastro, o recibo é o gravado: a linha passa a citar o item.
    setAberta((a) => (a === null ? a : { ...a, doEnvio: null, leitura: a.leitura + 1 }));
    // O recibo é montado de novo, sem o botão que abriu o cadastro: o foco vai à nota aberta (#202, C21-4).
    setIrAoRecibo((n) => n + 1);
    recarregar();
  };

  // Enquanto a lista recarrega, a anterior serve: um alerta só sai dela quando o preço é aplicado.
  const abertos = alertas.dados ? new Set(alertas.dados.alertas.map((a) => a.id)) : null;
  const empresa = notas.dados?.empresa ?? catalogo.dados?.empresa;

  return (
    <Pagina titulo="Notas" {...(empresa ? { subtitulo: empresa.razaoSocial } : {})}>
      <div className="grade">
        {aberta !== null && (
          // Com nome, porque recebe o foco (#202, R3-19).
          <div
            ref={refRecibo}
            tabIndex={-1}
            className="notas__aberta"
            role="group"
            aria-label={`Nota ${aberta.chave.numero} aberta`}
          >
            {/* Já na tela antes da frase: uma região viva que nasce com o texto nem sempre é lida (#202, C21-4). */}
            <p className={salvo === null ? 'so-leitor' : 'conta__salvo'} role="status">
              {salvo}
            </p>
            <ReciboAberto
              key={`${aberta.chave.cnpjEmitente}:${aberta.chave.serie}:${aberta.chave.numero}:${String(aberta.leitura)}`}
              chave={aberta.chave}
              doEnvio={aberta.doEnvio}
              catalogo={catalogo}
              abertos={abertos}
              recursoDosAlertas={alertas}
              aoAplicado={recarregar}
              aoCadastrar={setOrigem}
            />
          </div>
        )}
        <Envio
          aoImportada={(r) => {
            const chave = chaveDaNota(r.nota);
            if (chave !== null) {
              abrir(chave, r);
            }
            recarregar();
          }}
        />
        <Importadas
          recurso={notas}
          aberta={aberta?.chave ?? null}
          aoAbrir={(chave) => {
            abrir(chave, null);
          }}
        />
      </div>
      <CadastrarItem
        aberto={origem !== null}
        catalogo={catalogo.dados}
        origem={origem}
        aoFechar={() => {
          setOrigem(null);
        }}
        aoCadastrado={cadastrado}
      />
    </Pagina>
  );
}
