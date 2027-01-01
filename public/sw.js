/**
 * HesabYar Offline-First Native Service Worker (v5)
 * Caches all application code, styles, fonts, and assets locally on device
 * so the web application runs completely offline without network connectivity.
 */

const CACHE = 'hesabyar-v9-ios-viewport'

const PRECACHE_PATHS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
]

function resolveScopedUrls(paths) {
  const scope = self.registration?.scope || self.location.href
  return paths.map((p) => new URL(p, scope).href)
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then(async (cache) => {
        const urls = resolveScopedUrls(PRECACHE_PATHS)
        await Promise.allSettled(
          urls.map(async (u) => {
            try {
              const res = await fetch(u, { cache: 'reload' })
              if (res && res.ok) {
                await cache.put(u, res)
              }
            } catch {
              // Ignore individual precache failures so install always completes cleanly
            }
          }),
        )
      })
      .then(() => self.skipWaiting()),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((key) => key !== CACHE).map((key) => caches.delete(key)),
        ),
      )
      .then(async () => {
        try {
          const current = await caches.open(CACHE)
          const requests = await current.keys()
          for (const req of requests) {
            const u = new URL(req.url)
            if (
              u.pathname.includes('/node_modules/') ||
              u.pathname.startsWith('/@') ||
              u.pathname.includes('/src/') ||
              u.searchParams.has('v') ||
              u.searchParams.has('t')
            ) {
              await current.delete(req)
            }
          }
        } catch {
          // ignore
        }
      })
      .then(() => self.clients.claim()),
  )
})

function isDocumentRequest(request) {
  if (request.mode === 'navigate') return true
  try {
    const url = new URL(request.url)
    return url.pathname.endsWith('/index.html') || url.pathname.endsWith('/')
  } catch {
    return false
  }
}

async function cachedIndex() {
  const cache = await caches.open(CACHE)
  const scope = self.registration.scope
  return (
    (await cache.match(scope)) ||
    (await cache.match(new URL('index.html', scope).href)) ||
    (await cache.match('/')) ||
    (await cache.match('/index.html')) ||
    null
  )
}

/**
 * Cache-First with background revalidation (Stale-While-Revalidate)
 * Perfect for JS bundles, CSS, icons, and fonts for immediate offline native speed.
 */
async function cacheFirstWithRevalidate(request) {
  const cache = await caches.open(CACHE)
  const cachedResponse = await cache.match(request)

  const fetchPromise = fetch(request)
    .then((networkResponse) => {
      if (networkResponse && networkResponse.ok && networkResponse.type !== 'opaque') {
        cache.put(request, networkResponse.clone()).catch(() => {})
      }
      return networkResponse
    })
    .catch(() => null)

  return cachedResponse || (await fetchPromise)
}

/**
 * Network-First with Cache fallback for navigation & HTML document requests
 */
async function networkFirstDocument(request) {
  try {
    const fresh = await fetch(request, { cache: 'reload' })
    if (fresh && fresh.ok) {
      const cache = await caches.open(CACHE)
      cache.put(request, fresh.clone()).catch(() => {})
      return fresh
    }
  } catch {
    // Offline or network error
  }

  const cache = await caches.open(CACHE)
  const cached = (await cache.match(request)) || (await cachedIndex())
  if (cached) return cached

  return new Response(
    '<!DOCTYPE html><html lang="fa" dir="rtl"><head><meta charset="utf-8"/><title>حساب‌یار - حالت آفلاین</title></head><body style="font-family:sans-serif;text-align:center;padding:40px;"><h2>حالت آفلاین</h2><p>برنامه در حافظه دستگاه موجود است. لطفاً صفحه را رفرش کنید.</p></body></html>',
    {
      status: 200,
      headers: { 'Content-Type': 'text/html; charset=utf-8' },
    },
  )
}

self.addEventListener('fetch', (event) => {
  const request = event.request
  if (request.method !== 'GET') return

  let url
  try {
    url = new URL(request.url)
  } catch {
    return
  }

  // 1. External Fonts (Google Fonts, Vazirmatn webfonts) -> Cache First
  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    event.respondWith(cacheFirstWithRevalidate(request))
    return
  }

  // Allow same-origin requests only for application shell
  if (url.origin !== self.location.origin) return

  // 2. CRITICAL: Never intercept or cache Vite development modules or dependency chunks
  const isViteDev =
    url.pathname.startsWith('/@') ||
    url.pathname.includes('/node_modules/') ||
    url.pathname.includes('/src/') ||
    url.searchParams.has('v') ||
    url.searchParams.has('t')

  if (isViteDev) {
    return // Let browser fetch directly from Vite dev server without caching
  }

  // 2.5 CRITICAL: Never cache version.json so GitHub Pages updates are detected immediately
  if (url.pathname === '/version.json' || url.pathname.endsWith('/version.json')) {
    event.respondWith(
      fetch(request, { cache: 'no-store' }).catch(
        () =>
          new Response(JSON.stringify({ offline: true }), {
            status: 503,
            headers: { 'Content-Type': 'application/json; charset=utf-8' },
          }),
      ),
    )
    return
  }

  // 3. Navigation / Document requests -> Network first with cached index fallback
  if (isDocumentRequest(request)) {
    event.respondWith(networkFirstDocument(request))
    return
  }

  // 4. Static Production Assets: JS, CSS, fonts, images -> Cache first with revalidation
  const isStaticAsset =
    url.pathname.includes('/assets/') ||
    url.pathname.endsWith('.js') ||
    url.pathname.endsWith('.css') ||
    url.pathname.endsWith('.woff') ||
    url.pathname.endsWith('.woff2') ||
    url.pathname.endsWith('.png') ||
    url.pathname.endsWith('.svg') ||
    url.pathname.endsWith('.ico') ||
    url.pathname.endsWith('.webmanifest')

  if (isStaticAsset) {
    event.respondWith(cacheFirstWithRevalidate(request))
    return
  }

  // 4. API endpoints -> Network first, offline json fallback
  if (url.pathname.startsWith('/api/')) {
    event.respondWith(
      fetch(request).catch(
        () =>
          new Response(
            JSON.stringify({
              success: false,
              offline: true,
              error: 'عدم دسترسی به اینترنت (حالت آفلاین فعال است)',
            }),
            {
              status: 503,
              headers: { 'Content-Type': 'application/json; charset=utf-8' },
            },
          ),
      ),
    )
    return
  }

  // Fallback default
  event.respondWith(cacheFirstWithRevalidate(request))
})

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'PRECACHE_ALL_ASSETS' && Array.isArray(event.data.urls)) {
    caches.open(CACHE).then((cache) => {
      event.data.urls.forEach((u) => {
        fetch(u)
          .then((res) => {
            if (res && res.ok) cache.put(u, res)
          })
          .catch(() => {})
      })
    })
  }
  if (event.data && event.data.type === 'CLEAR_CACHES_FOR_UPDATE') {
    event.waitUntil(
      caches.keys().then((keys) => Promise.all(keys.map((key) => caches.delete(key)))),
    )
    return
  }
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting()
  }
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const rawUrl = (event.notification && event.notification.data && event.notification.data.url) || './notifications'
  const relative = rawUrl.startsWith('/') ? `.${rawUrl}` : rawUrl
  const targetUrl = new URL(relative, self.registration?.scope || self.location.origin).href

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) {
          client.postMessage({ type: 'HY_OPEN_URL', url: rawUrl })
          return client.focus()
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl)
      }
      return undefined
    }),
  )
})
