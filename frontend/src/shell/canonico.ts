// O endereço canônico e o og:url da página aberta (issue #85).
//
// O mesmo index.html serve todas as rotas (o proxy devolve ele para /termos, /privacidade...), e ele traz os dois
// apontando para a página inicial publicada. Sem a troca, toda página diria aos buscadores que é cópia da inicial.
// A origem vem do próprio index.html: o código da tela não tem endereço absoluto (docs/seguranca.md, regras da
// interface, item 6). Só o caminho entra: o que vem depois do # (o código do convite) nunca vai para essas tags.
//
// O caminho entra como pathname, e não como endereço relativo: aberto como https://site//outro.exemplo/x, o
// pathname é "//outro.exemplo/x", e new URL(caminho, base) trocaria o host. Assim, a origem é sempre a do index.html.
//
// O caminho sai normalizado (issue #173), como a tela o aceita (rotas.ts): /Termos/ e /termos são a mesma página, e
// o canônico das duas é /termos. A raiz continua /. Nenhum caminho da tela tem parte que diferencie maiúsculas (o
// código do convite vem depois do #); se um dia tiver (um id no caminho), a minúscula precisa ficar só no resto.

import { normalizar } from './rotas.ts';

/**
 * O caminho canônico: o mesmo normalizar das rotas (rotas.ts: minúsculas, sem a barra final). Só barras ("//")
 * viram "" ali, e "/" aqui: o canônico precisa de um caminho.
 */
export function caminhoCanonico(caminho: string): string {
  const normalizado = normalizar(caminho);
  return normalizado === '' ? '/' : normalizado;
}

export function atualizarEnderecoCanonico(caminho: string): void {
  const canonico = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (canonico === null) {
    return;
  }
  const endereco = new URL(new URL(canonico.href).origin);
  endereco.pathname = caminhoCanonico(caminho);
  canonico.href = endereco.href;
  document.querySelector('meta[property="og:url"]')?.setAttribute('content', endereco.href);
}
