/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Set on the static host (Vercel): the API server's own origin, e.g. https://saultcafe.onrender.com. */
  readonly VITE_API_ORIGIN?: string;
}
interface ImportMeta {
  readonly env: ImportMetaEnv;
}
