import { copyFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'

function getBase(): string {
  if (process.env.VITE_BASE_URL) return process.env.VITE_BASE_URL
  if (process.env.BASE_URL) return process.env.BASE_URL
  if (process.env.GITHUB_REPOSITORY) {
    const repo = process.env.GITHUB_REPOSITORY.split('/')[1]
    if (repo && !repo.endsWith('.github.io')) {
      return `/${repo}/`
    }
  }
  if (process.env.GITHUB_ACTIONS === 'true') {
    return '/Hesabyar-new/'
  }
  return '/'
}

function readPackageVersion(): string {
  try {
    const raw = readFileSync(resolve(__dirname, 'package.json'), 'utf8')
    const parsed = JSON.parse(raw) as { version?: string }
    return typeof parsed.version === 'string' && parsed.version.trim() ? parsed.version.trim() : '0.5.0'
  } catch {
    return '0.5.0'
  }
}

function createBuildInfo(command: 'build' | 'serve') {
  const version = readPackageVersion()
  const rawSha = process.env.GITHUB_SHA || process.env.COMMIT_SHA || process.env.RENDER_GIT_COMMIT || ''
  const commitSha = rawSha ? rawSha.slice(0, 7) : ''
  const builtAt = new Date().toISOString()
  if (command === 'serve') {
    return {
      version,
      buildId: 'dev-local',
      commitSha,
      builtAt,
    }
  }
  const stamp = Date.now().toString(36)
  const buildId = commitSha ? `${version}-${commitSha}-${stamp}` : `${version}-${stamp}`
  return {
    version,
    buildId,
    commitSha,
    builtAt,
  }
}

export default defineConfig(({ command }) => {
  const buildInfo = createBuildInfo(command)

  return {
    base: getBase(),
    define: {
      __APP_BUILD_INFO__: JSON.stringify(buildInfo),
    },
    resolve: {
      dedupe: ['react', 'react-dom'],
    },
    optimizeDeps: {
      include: ['react', 'react-dom', 'react/jsx-runtime', 'react/jsx-dev-runtime', 'react-router-dom'],
    },
    server: {
      host: '0.0.0.0',
      port: 3000,
      allowedHosts: true,
      hmr: false,
    },
    preview: {
      host: '0.0.0.0',
      port: 3000,
      allowedHosts: true,
    },
    plugins: [
      react(),
      {
        name: 'disable-vite-client-ws',
        apply: 'serve',
        transform(code, id) {
          if (
            id.includes('vite/dist/client/client.mjs') &&
            code.includes('transport.connect(createHMRHandler(handleMessage))')
          ) {
            return {
              code: code.replace(
                'transport.connect(createHMRHandler(handleMessage))',
                '/* HMR disabled */ void 0',
              ),
              map: null,
            }
          }
        },
      },
      {
        name: 'hesabyar-version-manifest',
        configureServer(server) {
          server.middlewares.use((req, res, next) => {
            const urlPath = (req.url || '').split('?')[0]
            if (urlPath === '/version.json' || urlPath.endsWith('/version.json')) {
              res.setHeader('Content-Type', 'application/json; charset=utf-8')
              res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate')
              res.end(JSON.stringify(buildInfo))
              return
            }
            next()
          })
        },
        closeBundle() {
          const distDir = resolve(__dirname, 'dist')
          const indexHtml = resolve(distDir, 'index.html')
          const notFoundHtml = resolve(distDir, '404.html')
          const versionJson = resolve(distDir, 'version.json')
          if (existsSync(indexHtml)) {
            copyFileSync(indexHtml, notFoundHtml)
          }
          if (existsSync(distDir)) {
            writeFileSync(versionJson, JSON.stringify(buildInfo, null, 2), 'utf8')
          }
        },
      },
    ],
    test: {
      environment: 'node',
    },
  }
})
