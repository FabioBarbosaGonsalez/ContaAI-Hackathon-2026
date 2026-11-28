// Testes de ponta a ponta (E6d, ADR 0020): o navegador contra a pilha do deploy (deploy/compose.yml), com o proxy, a
// API e os dois motores de verdade. Não entram no `npm test` (o Vitest só lê src/).
//
//   npm run e2e                                         # contra https://localhost:8443 (a pilha local do deploy)
//   CONTAAI_E2E_URL=https://<domínio> npm run e2e       # contra a URL pública
//   CONTAAI_E2E_TOKEN=<token> ...                       # se a demonstração pedir o token no chat (CONTAAI_TOKEN_DEMO)
//
// Um teste por vez: os limites por IP da API (espaços, entrada e chat) valem para quem roda os testes.

import { defineConfig, devices } from '@playwright/test';

const URL_BASE = process.env.CONTAAI_E2E_URL ?? 'https://localhost:8443';
// Só na máquina: o certificado da pilha local é da CA interna do Caddy. Na URL pública, o certificado precisa valer.
const LOCAL = new URL(URL_BASE).hostname === 'localhost';

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 90_000,
  expect: { timeout: 20_000 },
  reporter: [['list']],
  use: {
    baseURL: URL_BASE,
    ignoreHTTPSErrors: LOCAL,
    locale: 'pt-BR',
    timezoneId: 'America/Sao_Paulo',
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
