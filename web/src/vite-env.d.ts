/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_URL?: string;
  readonly VITE_AUTH_MODE?: 'dev' | 'clerk';
  readonly VITE_DEV_USER?: string;
  readonly VITE_ENROLLMENT_ID?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
