// A tabela produto → imagem (#133): os itens da demonstração, a ordem NCM → descrição, o produto sem imagem e o
// casamento da tabela com a lista do script e com os arquivos em public/produtos/.

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { arquivosDaTabela, imagemDoProduto } from './imagemDoProduto.ts';

const FRONTEND = resolve(import.meta.dirname, '../..');
const PASTA = resolve(FRONTEND, 'public/produtos');
const LISTA = JSON.parse(readFileSync(resolve(FRONTEND, 'scripts/imagens-dos-produtos.json'), 'utf-8')) as {
  imagens: Record<string, string>;
};

describe('imagemDoProduto', () => {
  // Os cinco itens do catálogo de demonstração (backend/app/mocks/catalogo.json).
  it.each([
    ['10063021', 'Arroz polido não parboilizado, pacote 5 kg', 'arroz'],
    ['22030000', 'Cerveja de malte, lata 350 ml', 'cerveja'],
    ['18063210', 'Chocolate não recheado, barra 90 g', 'chocolate'],
    ['19053100', 'Biscoito doce, pacote 140 g', 'biscoito'],
    ['02013000', 'Carne bovina desossada, resfriada (kg)', 'carne'],
  ])('a demonstração: NCM %s, %s', (ncm, descricao, arquivo) => {
    expect(imagemDoProduto({ ncm, descricao })).toBe(arquivo);
  });

  it('a NCM vem antes da descrição', () => {
    expect(imagemDoProduto({ ncm: '19053100', descricao: 'Biscoito de chocolate' })).toBe('biscoito');
    expect(imagemDoProduto({ ncm: '1806.32.10', descricao: 'Barra' })).toBe('chocolate');
  });

  it('o prefixo mais longo da NCM vence', () => {
    expect(imagemDoProduto({ ncm: '22041010', descricao: 'Espumante' })).toBe('espumante');
    expect(imagemDoProduto({ ncm: '22042100', descricao: 'Vinho tinto' })).toBe('vinho');
  });

  it('sem NCM que case, a primeira palavra conhecida da descrição', () => {
    expect(imagemDoProduto({ ncm: '19059090', descricao: 'Biscoito de chocolate' })).toBe('biscoito');
    expect(imagemDoProduto({ descricao: 'Suco de laranja integral' })).toBe('suco');
    expect(imagemDoProduto({ descricao: 'PÃO DE QUEIJO congelado' })).toBe('pao');
  });

  it('a expressão de duas palavras conta onde começa', () => {
    expect(imagemDoProduto({ descricao: 'Batata frita congelada' })).toBe('batata-frita');
    expect(imagemDoProduto({ descricao: 'Papel higiênico folha dupla' })).toBe('papel-higienico');
    expect(imagemDoProduto({ descricao: 'Bolo de batata doce' })).toBe('bolo');
  });

  it('o plural simples casa', () => {
    expect(imagemDoProduto({ descricao: 'Ovos brancos, dúzia' })).toBe('ovo');
    expect(imagemDoProduto({ descricao: 'Limões taiti' })).toBe('limao');
    expect(imagemDoProduto({ descricao: 'Pães de forma' })).toBe('pao');
  });

  it('só a palavra inteira casa: "salgadinho" não é sal', () => {
    expect(imagemDoProduto({ descricao: 'Salgadinho de milho' })).toBe('milho');
  });

  it('sem correspondência, nenhuma imagem (nunca a de outro produto)', () => {
    expect(imagemDoProduto({ ncm: '22011000', descricao: 'Água mineral sem gás 500 ml' })).toBeNull();
    expect(imagemDoProduto({ ncm: null, descricao: 'Produto X' })).toBeNull();
    expect(imagemDoProduto({ descricao: '' })).toBeNull();
  });
});

describe('os arquivos das imagens', () => {
  it('a tabela usa exatamente a lista do script', () => {
    expect(arquivosDaTabela()).toEqual(Object.keys(LISTA.imagens).sort());
  });

  it('cada arquivo da lista está em public/produtos/, e nada mais', () => {
    const webp = readdirSync(PASTA)
      .filter((f) => f.endsWith('.webp'))
      .map((f) => f.replace(/\.webp$/, ''))
      .sort();
    expect(webp).toEqual(Object.keys(LISTA.imagens).sort());
  });

  it('cada arquivo tem a sua classe em src/telas/produtos.css', () => {
    const css = readFileSync(resolve(FRONTEND, 'src/telas/produtos.css'), 'utf-8');
    const classes = [...css.matchAll(/\.produto-foto--([a-z-]+) \{\n {2}background-image: url\('\/produtos\/\1\.webp'\);/g)]
      .map((m) => m[1])
      .sort();
    expect(classes).toEqual(Object.keys(LISTA.imagens).sort());
  });

  it('a licença MIT do Fluent Emoji vai junto', () => {
    const licenca = resolve(PASTA, 'LICENCA-fluentui-emoji.txt');
    expect(existsSync(licenca)).toBe(true);
    expect(readFileSync(licenca, 'utf-8')).toContain('MIT License');
  });
});
