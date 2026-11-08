/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Base URL of the API (defaults to same-origin `/api/v1`). */
  readonly VITE_API_BASE_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
