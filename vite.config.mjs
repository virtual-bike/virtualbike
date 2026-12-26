import { localApi } from './server/api.mjs'
import { readFileSync } from 'node:fs'
import { defineConfig } from 'vite'
const assets = ['world.json', 'roads.json', 'pines.glb'].map((n) => 'examples/worlds/ridge/' + n)
const basis = ['basis_transcoder.js', 'basis_transcoder.wasm'].map((n) => 'basis/' + n)
function read(path) {
  return readFileSync(path.startsWith('basis/') ? 'node_modules/three/examples/jsm/libs/' + path : path)
}
function install(server) {
  server.middlewares.use(localApi())
  server.middlewares.use((req, res, next) => {
    const file = req.url.slice(1)
    if (!basis.includes(file)) return next()
    res.setHeader('Content-Type', file.endsWith('wasm') ? 'application/wasm' : 'text/javascript')
    res.end(read(file))
  })
}
export default defineConfig({
  server: { host: '127.0.0.1', port: 5173, strictPort: true, cors: false },
  preview: { host: '127.0.0.1', port: 5173, strictPort: true, cors: false },
  plugins: [
    {
      name: 'bike',
      configureServer: install,
      configurePreviewServer: install,
      generateBundle() {
        for (const fileName of [...assets, ...basis]) {
          this.emitFile({ type: 'asset', fileName, source: read(fileName) })
        }
      },
    },
  ],
})
