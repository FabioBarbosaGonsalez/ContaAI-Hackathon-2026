// O código do convite (3c-a, decisão A): lido do fragmento, tirado do endereço e guardado só na memória.

import { describe, expect, it, vi } from 'vitest';
import { CAMINHO_DO_CONVITE, CAMINHO_DO_DESCADASTRO, FORMATO_DO_CODIGO, GuardaDoConvite, linkDoConvite } from './convite.ts';

const CODIGO = 'C0nv1te-de-teste_' + 'a'.repeat(26);

function endereco(pathname: string, hash: string, search = '') {
  return { pathname, hash, search };
}

describe('GuardaDoConvite', () => {
  it('lê o código do fragmento, tira o fragmento do endereço e avisa quem acompanha', () => {
    const guarda = new GuardaDoConvite();
    const ouvinte = vi.fn();
    guarda.assinar(ouvinte);
    const historico = { replaceState: vi.fn() };
    expect(guarda.lerDoEndereco(endereco('/convite', `#${CODIGO}`), historico)).toBe(true);
    expect(guarda.obter()).toBe(CODIGO);
    expect(guarda.pendente()).toBe(true);
    expect(historico.replaceState).toHaveBeenCalledWith(null, '', CAMINHO_DO_CONVITE);
    expect(ouvinte).toHaveBeenCalledTimes(1);
  });

  it('aceita a barra final e maiúsculas no caminho, e a consulta também sai do endereço', () => {
    const guarda = new GuardaDoConvite();
    const historico = { replaceState: vi.fn() };
    expect(guarda.lerDoEndereco(endereco('/Convite/', `#${CODIGO}`, '?x=1'), historico)).toBe(true);
    expect(guarda.obter()).toBe(CODIGO);
    expect(historico.replaceState).toHaveBeenCalledWith(null, '', '/convite');
  });

  it('um código fora do formato não é guardado, e o endereço é limpo do mesmo jeito', () => {
    for (const ruim of ['curto', `${CODIGO}a`, `${CODIGO.slice(0, 42)}!`, '<script>alert(1)</script>', `${'a'.repeat(42)}%`]) {
      const guarda = new GuardaDoConvite();
      const historico = { replaceState: vi.fn() };
      expect(guarda.lerDoEndereco(endereco('/convite', `#${ruim}`), historico)).toBe(true);
      expect(guarda.obter()).toBeNull();
      expect(historico.replaceState).toHaveBeenCalledTimes(1);
    }
  });

  it('fora da página do convite, ou sem fragmento, não mexe em nada', () => {
    const guarda = new GuardaDoConvite();
    const historico = { replaceState: vi.fn() };
    expect(guarda.lerDoEndereco(endereco('/painel', `#${CODIGO}`), historico)).toBe(false);
    expect(guarda.lerDoEndereco(endereco('/convite', ''), historico)).toBe(false);
    expect(guarda.lerDoEndereco(endereco('/convite', '#'), historico)).toBe(false);
    expect(guarda.lerDoEndereco(endereco('/convites', `#${CODIGO}`), historico)).toBe(false);
    expect(guarda.obter()).toBeNull();
    expect(historico.replaceState).not.toHaveBeenCalled();
  });

  it('o do descadastro só lê a página dele, com o mesmo cuidado (L6)', () => {
    const guarda = new GuardaDoConvite(CAMINHO_DO_DESCADASTRO);
    const historico = { replaceState: vi.fn() };
    expect(guarda.lerDoEndereco(endereco('/convite', `#${CODIGO}`), historico)).toBe(false);
    expect(guarda.lerDoEndereco(endereco('/descadastro', `#${CODIGO}`), historico)).toBe(true);
    expect(guarda.obter()).toBe(CODIGO);
    expect(historico.replaceState).toHaveBeenCalledWith(null, '', '/descadastro');
  });

  it('esquece o código e avisa; esquecer de novo não avisa', () => {
    const guarda = new GuardaDoConvite();
    expect(guarda.guardar(CODIGO)).toBe(true);
    const ouvinte = vi.fn();
    const parar = guarda.assinar(ouvinte);
    guarda.esquecer();
    guarda.esquecer();
    expect(guarda.obter()).toBeNull();
    expect(ouvinte).toHaveBeenCalledTimes(1);
    parar();
    guarda.guardar(CODIGO);
    expect(ouvinte).toHaveBeenCalledTimes(1);
  });

  it('não grava nada no navegador: nem localStorage, nem sessionStorage, nem cookie', () => {
    const guarda = new GuardaDoConvite();
    const antes = document.cookie;
    guarda.lerDoEndereco(endereco('/convite', `#${CODIGO}`), { replaceState: vi.fn() });
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
    expect(document.cookie).toBe(antes);
  });
});

describe('linkDoConvite', () => {
  it('monta a origem da tela, o caminho fixo e o código no fragmento', () => {
    expect(linkDoConvite('https://contaai.exemplo', CODIGO)).toBe(`https://contaai.exemplo/convite#${CODIGO}`);
  });

  it('recusa um código fora do formato (nada estranho vira endereço)', () => {
    expect(() => linkDoConvite('https://contaai.exemplo', 'a/../b')).toThrow();
    expect(() => linkDoConvite('https://contaai.exemplo', `${CODIGO}?x`)).toThrow();
  });

  it('o formato é o do contrato (CodigoDoConviteRequisicao)', async () => {
    const contrato = (await import('../../../docs/contrato/openapi.json')).default;
    const padrao = contrato.components.schemas.CodigoDoConviteRequisicao.properties.codigo.pattern;
    expect(FORMATO_DO_CODIGO.source).toBe(padrao);
  });
});
