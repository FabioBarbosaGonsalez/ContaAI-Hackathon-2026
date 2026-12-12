// O endereço canônico e o og:url da página aberta (issue #85).
//
// O mesmo index.html serve todas as rotas (o proxy devolve ele para /termos, /privacidade...), e ele traz os dois
// apontando para a página inicial publicada. Sem a troca, toda página diria aos buscadores que é cópia da inicial.
// A origem vem do próprio index.html: o código da tela não tem endereço absoluto (docs/seguranca.md, regras da
// interface, item 6). Só o caminho entra: o que vem depois do # (o código do convite) nunca vai para essas tags.
//
// O caminho entra como pathname, e não como endereço relativo: aberto como https://site//outro.exemplo/x, o
// pathname é "//outro.exemplo/x", e new URL(caminho, base) trocaria o host. Assim, a origem é sempre a do index.html.

export function atualizarEnderecoCanonico(caminho: string): void {
  const canonico = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (canonico === null) {
    return;
  }
  const endereco = new URL(new URL(canonico.href).origin);
  endereco.pathname = caminho;
  canonico.href = endereco.href;
  document.querySelector('meta[property="og:url"]')?.setAttribute('content', endereco.href);
}
