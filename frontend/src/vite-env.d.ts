/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Endereço da API (src/api/config.ts). Público: vai para o navegador. */
  readonly VITE_CONTAAI_API?: string;
  /** O commit do build (deploy/web.Dockerfile), no rodapé. Público. */
  readonly VITE_CONTAAI_COMMIT?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
