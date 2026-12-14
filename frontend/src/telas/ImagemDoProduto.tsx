// A imagem do produto (#133), no Painel ("O que fazer agora", "Meus produtos") e no Catálogo. A imagem 3D vem da
// tabela de src/dados/imagemDoProduto.ts (NCM, depois a descrição) e é servida pelo próprio site.
//
// Ela é o fundo do quadro, por uma classe de produtos.css (.produto-foto--cerveja), e não um <img>: assim nenhum
// endereço é montado de um valor (docs/seguranca.md, regras da interface, item 2) e o navegador só baixa a imagem do
// produto que aparece. Decorativa (aria-hidden): o nome do produto está sempre ao lado. O quadro tem tamanho fixo,
// para a linha não pular quando a imagem chega. Sem imagem que case, o quadro fica com o ícone neutro de produto:
// nunca a imagem de outro produto.

import { imagemDoProduto } from '../dados/imagemDoProduto.ts';
import { Icone } from '../shell/Icones.tsx';
import './produtos.css';

interface Props {
  produto: { ncm?: string | null | undefined; descricao: string };
  pequena?: boolean;
}

export function ImagemDoProduto({ produto, pequena = false }: Props) {
  const arquivo = imagemDoProduto(produto);
  const classes = ['produto-imagem'];
  if (pequena) classes.push('produto-imagem--pequena');
  if (arquivo !== null) classes.push('produto-imagem--foto', `produto-foto--${arquivo}`);
  return (
    <span className={classes.join(' ')} aria-hidden="true">
      {arquivo === null && <Icone nome="produtos" />}
    </span>
  );
}
