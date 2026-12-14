// O tipo do produto (#133): os itens da demonstração, a ordem NCM → descrição e o produto sem tipo.

import { describe, expect, it } from 'vitest';
import { tipoDoProduto } from './tipoDoProduto.ts';

describe('tipoDoProduto', () => {
  // Os cinco itens do catálogo de demonstração (backend/app/mocks/catalogo.json).
  it.each([
    ['10063021', 'Arroz polido não parboilizado, pacote 5 kg', 'arroz'],
    ['22030000', 'Cerveja de malte, lata 350 ml', 'cerveja'],
    ['18063210', 'Chocolate não recheado, barra 90 g', 'chocolate'],
    ['19053100', 'Biscoito doce, pacote 140 g', 'biscoito'],
    ['02013000', 'Carne bovina desossada, resfriada (kg)', 'carne'],
  ])('a demonstração: NCM %s, %s', (ncm, descricao, tipo) => {
    expect(tipoDoProduto({ ncm, descricao })).toBe(tipo);
  });

  it('a NCM vem antes da descrição', () => {
    expect(tipoDoProduto({ ncm: '19053100', descricao: 'Biscoito de chocolate' })).toBe('biscoito');
    expect(tipoDoProduto({ ncm: '1806.32.10', descricao: 'Barra' })).toBe('chocolate');
  });

  it('o prefixo mais longo da NCM vence', () => {
    expect(tipoDoProduto({ ncm: '22041010', descricao: 'Espumante' })).toBe('espumante');
    expect(tipoDoProduto({ ncm: '22042100', descricao: 'Vinho tinto' })).toBe('vinho');
  });

  it('sem NCM que case, a primeira palavra conhecida da descrição', () => {
    expect(tipoDoProduto({ ncm: '19059090', descricao: 'Biscoito de chocolate' })).toBe('biscoito');
    expect(tipoDoProduto({ descricao: 'Suco de laranja integral' })).toBe('suco');
    expect(tipoDoProduto({ descricao: 'PÃO DE QUEIJO congelado' })).toBe('pao');
  });

  it('a expressão de duas palavras conta onde começa', () => {
    expect(tipoDoProduto({ descricao: 'Batata frita congelada' })).toBe('batata-frita');
    expect(tipoDoProduto({ descricao: 'Papel higiênico folha dupla' })).toBe('papel-higienico');
    expect(tipoDoProduto({ descricao: 'Bolo de batata doce' })).toBe('bolo');
  });

  it('água pela NCM e pela palavra; água de coco é coco', () => {
    expect(tipoDoProduto({ ncm: '22011000', descricao: 'Mineral sem gás 500 ml' })).toBe('agua');
    expect(tipoDoProduto({ descricao: 'Água mineral 1,5 l' })).toBe('agua');
    expect(tipoDoProduto({ descricao: 'Água de coco 1 l' })).toBe('coco');
  });

  it('o plural simples casa', () => {
    expect(tipoDoProduto({ descricao: 'Ovos brancos, dúzia' })).toBe('ovo');
    expect(tipoDoProduto({ descricao: 'Limões taiti' })).toBe('limao');
    expect(tipoDoProduto({ descricao: 'Pães de forma' })).toBe('pao');
  });

  it('só a palavra inteira casa: "salgadinho" não é sal', () => {
    expect(tipoDoProduto({ descricao: 'Salgadinho de milho' })).toBe('milho');
  });

  it('sem correspondência, nenhum tipo (nunca o de outro produto)', () => {
    expect(tipoDoProduto({ ncm: '39241000', descricao: 'Pote plástico 500 ml' })).toBeNull();
    expect(tipoDoProduto({ ncm: null, descricao: 'Produto X' })).toBeNull();
    expect(tipoDoProduto({ descricao: '' })).toBeNull();
  });
});
