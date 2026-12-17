// As notas de compra já importadas (Notas, GET /notas): a lista, da emissão mais recente para a mais antiga, com o
// "Ver o recibo" de cada uma, e a chave da nota com que o recibo gravado é pedido.

import type { ChaveDaNota, useNotas } from '../dados/empresa.ts';
import { cnpj as formatarCnpj, dataDoDocumento, inteiro } from '../dados/formatar.ts';
import type { NotaImportada, ReciboNota } from '../dados/pedidos.ts';
import { Bloco, Carregando, FalhaDaRecarga, FalhaNoBloco } from './comum.tsx';

/** A chave da nota no GET do recibo; sem série (só em recibos muito antigos), não há como pedi-lo. */
export function chaveDaNota(nota: ReciboNota['nota']): ChaveDaNota | null {
  return nota.serie ? { cnpjEmitente: nota.emitente.cnpj, serie: nota.serie, numero: nota.numero } : null;
}

function mesmaNota(a: ChaveDaNota | null, b: ChaveDaNota | null): boolean {
  return a !== null && b !== null && a.cnpjEmitente === b.cnpjEmitente && a.serie === b.serie && a.numero === b.numero;
}

function LinhaDaNota({ n, aberta, aoAbrir }: { n: NotaImportada; aberta: boolean; aoAbrir: (chave: ChaveDaNota) => void }) {
  const chave = chaveDaNota(n.nota);
  return (
    <tr>
      <th scope="row" className="tabela__item">
        <span className="tabela__nome">
          Nota <span className="num">{n.nota.numero}</span>
        </span>
        <span className="tabela__sub">
          {n.nota.serie ? `série ${n.nota.serie}` : 'sem série'}
          {n.nota.homologacao ? ' · nota de teste' : ''}
        </span>
      </th>
      <td data-rotulo="Emissão" className="num">
        {dataDoDocumento(n.nota.dataEmissao)}
      </td>
      <td data-rotulo="Emitente">
        {n.nota.emitente.nome}
        <span className="tabela__sub">
          <span className="num">{formatarCnpj(n.nota.emitente.cnpj)}</span>
        </span>
      </td>
      <td data-rotulo="Itens casados" className="num">
        {inteiro(n.itensCasados)}
      </td>
      <td data-rotulo="Sem par" className="num">
        {inteiro(n.itensSemPar)}
      </td>
      <td data-rotulo="Alertas" className="num">
        {inteiro(n.alertasGerados)}
        {n.alertasGerados > 0 && (
          <span className="tabela__sub tabela__sub--texto">
            {n.alertasAbertos === 0 ? 'todos aplicados' : `${inteiro(n.alertasAbertos)} ${n.alertasAbertos === 1 ? 'aberto' : 'abertos'}`}
          </span>
        )}
      </td>
      <td className="tabela__acoes">
        {aberta ? (
          <span className="texto-suave">Recibo aberto</span>
        ) : (
          chave && (
            <button
              type="button"
              className="botao-texto"
              aria-label={`Ver o recibo da nota ${n.nota.numero}`}
              onClick={() => {
                aoAbrir(chave);
              }}
            >
              Ver o recibo
            </button>
          )
        )}
      </td>
    </tr>
  );
}

interface PropsImportadas {
  recurso: ReturnType<typeof useNotas>;
  aberta: ChaveDaNota | null;
  aoAbrir: (chave: ChaveDaNota) => void;
}

export function Importadas({ recurso, aberta, aoAbrir }: PropsImportadas) {
  const notas = recurso.dados?.notas;
  let corpo;
  if (recurso.erro !== undefined && notas === undefined) {
    corpo = <FalhaNoBloco erro={recurso.erro} aoTentar={recurso.recarregar} tentando={recurso.carregando} />;
  } else if (notas === undefined) {
    corpo = <Carregando linhas={3} />;
  } else if (notas.length === 0) {
    corpo = (
      <div className="vazio">
        <p className="vazio__titulo">Nenhuma nota importada ainda.</p>
        <p className="texto-suave">
          Importe a primeira nota de compra no bloco acima: o custo dos itens que casarem com o catálogo entra sozinho, e
          ela passa a aparecer aqui, com o recibo guardado.
        </p>
      </div>
    );
  } else {
    corpo = (
      <div className="tabela__moldura">
        <table className="tabela tabela--lista tabela--linhas">
          <caption className="so-leitor">Notas de compra importadas, da emissão mais recente para a mais antiga</caption>
          <thead>
            <tr>
              <th scope="col">Nota</th>
              <th scope="col" className="num">
                Emissão
              </th>
              <th scope="col">Emitente</th>
              <th scope="col" className="num">
                Itens casados
              </th>
              <th scope="col" className="num">
                Sem par
              </th>
              <th scope="col" className="num">
                Alertas
              </th>
              <th scope="col">
                <span className="so-leitor">Recibo</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {notas.map((n) => (
              <LinhaDaNota
                key={`${n.nota.emitente.cnpj}:${n.nota.serie ?? ''}:${n.nota.numero}`}
                n={n}
                aberta={mesmaNota(aberta, chaveDaNota(n.nota))}
                aoAbrir={aoAbrir}
              />
            ))}
          </tbody>
        </table>
      </div>
    );
  }
  return (
    <Bloco
      titulo="Notas importadas"
      className="notas__lista"
      extra={notas && notas.length > 0 ? <span className="bloco__meta">mais recentes primeiro</span> : undefined}
    >
      <FalhaDaRecarga recurso={recurso} />
      {corpo}
    </Bloco>
  );
}
