/// <reference types="vite/client" />

interface AppBuildInfo {
  readonly version: string
  readonly buildId: string
  readonly commitSha?: string
  readonly builtAt: string
}

declare const __APP_BUILD_INFO__: AppBuildInfo

interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL?: string
  readonly VITE_SUPABASE_ANON_KEY?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
