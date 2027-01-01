import { attachRaces } from './server/races.mjs'
import { localApi } from './server/api.mjs'
import { readFileSync } from 'node:fs'
import { defineConfig } from 'vite'
const assets = ['world.json', 'roads.json', 'pines.glb'].map((n) => 'examples/worlds/ridge/' + n)
const basis = ['basis_transcoder.js', 'basis_transcoder.wasm'].map((n) => 'basis/' + n)
function read(path) {
  return readFileSync(
    path.startsWith('basis/') ? 'node_modules/three/examples/jsm/libs/' + path : path,
  )
}
function install(server, port) {
  if (server.httpServer) attachRaces(server.httpServer, { local: true })
  server.middlewares.use(localApi(port))
  server.middlewares.use((req, res, next) => {
    const file = req.url.slice(1)
    if (!basis.includes(file)) return next()
    res.setHeader('Content-Type', file.endsWith('wasm') ? 'application/wasm' : 'text/javascript')
    res.end(read(file))
  })
}
export default defineConfig({
  build: { target: 'es2022' },
  server: {
    fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/.local/**'] },
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    cors: false,
  },
  preview: { host: '127.0.0.1', port: 5173, strictPort: true, cors: false },
  plugins: [
    {
      // App hosts install rideDisplay before the controller runs. In a tab
      // load the WebGPU bridge in the same order, before enabling shortcuts.
      name: 'native-display',
      apply: (_, env) => env.mode === 'app',
      transformIndexHtml: {
        order: 'pre',
        handler(html) {
          const app = html.replace(
            /^[ \t]*<script[^>]*src="\/src\/browser\.ts"[^>]*><\/script>\r?\n?/m,
            '',
          )
          if (app === html) throw Error('Cannot isolate the native display')
          return app
        },
      },
    },
    {
      name: 'bike',
      configureServer: (server) => install(server, server.config.server.port),
      configurePreviewServer: (server) => install(server, server.config.preview.port),
      generateBundle() {
        for (const fileName of [...assets, ...basis]) {
          this.emitFile({ type: 'asset', fileName, source: read(fileName) })
        }
      },
    },
  ],
})
