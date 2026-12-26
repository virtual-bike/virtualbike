import { createReadStream, readdirSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { attachRaces } from './races.mjs'

const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
  '.glb': 'model/gltf-binary',
}

// Only serve built client assets. The personal API (accounts, BLE, private
// routes) belongs to the loopback app and must never be mounted here.
export function createRaceServer(root = fileURLToPath(new URL('../dist/', import.meta.url))) {
  const files = new Map()
  for (const file of readdirSync(root, { recursive: true, withFileTypes: true })) {
    const path = join(file.parentPath, file.name)
    if (file.isFile() && types[extname(path)])
      files.set('/' + relative(root, path).replaceAll('\\', '/'), path)
  }
  const server = createServer((req, res) => {
    const path = req.url.split('?')[0]
    const file = files.get(path === '/' ? '/index.html' : path)
    if (!file || !['GET', 'HEAD'].includes(req.method)) return res.writeHead(404).end()
    res.setHeader('Content-Type', types[extname(file)])
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'no-referrer')
    if (req.method === 'HEAD') return res.end()
    createReadStream(file)
      .on('error', () => res.destroy())
      .pipe(res)
  })
  attachRaces(server, { origins: (process.env.RACE_ORIGINS || '').split(',').map((s) => s.trim()) })
  return server
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const host = process.env.HOST || '127.0.0.1'
  const port = Number(process.env.PORT || 8787)
  createRaceServer().listen(port, host, () =>
    console.log('VirtualBike • http://' + host + ':' + port),
  )
}
