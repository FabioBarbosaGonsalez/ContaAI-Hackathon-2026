import { afterEach, describe, expect, it } from 'vitest';
import { atualizarEnderecoCanonico, caminhoCanonico } from './canonico.ts';

const BASE = 'https://contaai.exemplo/';

function montarCabecalho(): void {
  const link = document.createElement('link');
  link.rel = 'canonical';
  link.href = BASE;
  const og = document.createElement('meta');
  og.setAttribute('property', 'og:url');
  og.setAttribute('content', BASE);
  document.head.append(link, og);
}

describe('atualizarEnderecoCanonico', () => {
  afterEach(() => {
    document.head.replaceChildren();
  });

  it('troca o caminho do canônico e do og:url, mantendo a origem do index.html', () => {
    montarCabecalho();
    atualizarEnderecoCanonico('/termos');
    expect(document.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.href).toBe(`${BASE}termos`);
    expect(document.querySelector('meta[property="og:url"]')?.getAttribute('content')).toBe(`${BASE}termos`);
  });

  it('volta para a inicial ao navegar de novo para /', () => {
    montarCabecalho();
    atualizarEnderecoCanonico('/privacidade');
    atualizarEnderecoCanonico('/');
    expect(document.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.href).toBe(BASE);
  });

  it('mantém a origem do index.html quando o caminho começa com // ou \\ (sem trocar o host)', () => {
    montarCabecalho();
    for (const caminho of ['//outro.exemplo/x', '/\\outro.exemplo/x']) {
      atualizarEnderecoCanonico(caminho);
      expect(new URL(document.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.href ?? '').origin).toBe(
        'https://contaai.exemplo',
      );
      expect(new URL(document.querySelector('meta[property="og:url"]')?.getAttribute('content') ?? '').origin).toBe(
        'https://contaai.exemplo',
      );
    }
  });

  it('normaliza o caminho: minúsculas e sem a barra final, com a raiz em / (issue #173)', () => {
    montarCabecalho();
    atualizarEnderecoCanonico('/Termos/');
    expect(document.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.href).toBe(`${BASE}termos`);
    expect(document.querySelector('meta[property="og:url"]')?.getAttribute('content')).toBe(`${BASE}termos`);
    atualizarEnderecoCanonico('/');
    expect(document.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.href).toBe(BASE);
  });

  it.each([
    ['/', '/'],
    ['//', '/'],
    ['/termos', '/termos'],
    ['/termos/', '/termos'],
    ['/Termos/', '/termos'],
    ['/PRIVACIDADE//', '/privacidade'],
    ['/empresa/Nova/', '/empresa/nova'],
  ])('caminhoCanonico(%j) é %j', (caminho, esperado) => {
    expect(caminhoCanonico(caminho)).toBe(esperado);
  });

  it('não faz nada sem o <link rel="canonical"> (como nos testes de tela)', () => {
    expect(() => {
      atualizarEnderecoCanonico('/termos');
    }).not.toThrow();
  });
});
