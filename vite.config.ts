import { cpSync, createReadStream, existsSync, statSync } from 'node:fs'
import { sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'

// The store GeoJSON lives in ./data (outside public/) so the sibling
// city-heatmap-data worker can own the whole directory. Vite doesn't serve it
// by default, so this plugin maps /data/* to ./data in dev and copies it into
// the build output - keeping every `data/...` URL (cities.ts, index.html)
// unchanged.
function serveData(): Plugin {
  const dataDir = fileURLToPath(new URL('./data', import.meta.url))
  let base = '/'
  return {
    name: 'serve-data',
    configResolved(config) {
      base = config.base
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (!req.url) return next()
        let url = req.url.split('?')[0]
        if (base !== '/' && url.startsWith(base)) url = '/' + url.slice(base.length)
        if (!url.startsWith('/data/')) return next()
        const file = fileURLToPath(new URL('.' + url.slice('/data'.length), new URL('./data/', import.meta.url)))
        // `sep` suffix: a bare prefix test would also accept siblings such as ./data-old
        if (!file.startsWith(dataDir + sep) || !existsSync(file) || !statSync(file).isFile()) return next()
        res.setHeader('Content-Type', 'application/geo+json')
        createReadStream(file).pipe(res)
      })
    },
    closeBundle() {
      if (!existsSync(dataDir)) return
      cpSync(dataDir, fileURLToPath(new URL('./dist/data', import.meta.url)), { recursive: true })
    },
  }
}

// GitHub Pages cannot send response headers, so the Content-Security-Policy
// ships as a <meta> tag. Build only: the dev server needs inline scripts (React
// refresh) and a websocket (HMR). Every origin the app talks to is listed here:
// OpenFreeMap (style, tiles, glyphs, sprites) and Nominatim (address search).
// `data:` / `blob:` cover the distance-field PNG and MapLibre's worker + images;
// inline style attributes are needed for the popup type badges.
// Note: `frame-ancestors` is ignored in a <meta> policy (it needs a real header).
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "style-src-attr 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "connect-src 'self' data: blob: https://tiles.openfreemap.org https://nominatim.openstreetmap.org",
  'worker-src blob:',
  'child-src blob:',
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'none'",
].join('; ')

function cspMeta(): Plugin {
  return {
    name: 'csp-meta',
    apply: 'build',
    transformIndexHtml: () => [
      {
        tag: 'meta',
        attrs: { 'http-equiv': 'Content-Security-Policy', content: CSP },
        injectTo: 'head-prepend',
      },
    ],
  }
}

export default defineConfig({
  // served from https://<user>.github.io/city-heatmap-front/
  base: '/city-heatmap-front/',
  plugins: [react(), serveData(), cspMeta()],
  build: {
    // Vite 8 bundles with Rolldown: vendor chunks are declared as groups (the
    // Rollup object form of `manualChunks` is gone).
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'maplibre', test: /node_modules[\\/]maplibre-gl[\\/]/ },
            { name: 'react', test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/ },
          ],
        },
      },
    },
  },
})
