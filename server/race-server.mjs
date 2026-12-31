import { raceVersion, roomSize } from '../src/race-config.ts'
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
  '.hdr': 'application/octet-stream',
  '.glb': 'model/gltf-binary',
}

// Both modes serve the same built client. Only the personal launcher mounts local APIs.
export function staticHandler(root = fileURLToPath(new URL('../dist/', import.meta.url))) {
  const files = new Map()
  for (const file of readdirSync(root, { recursive: true, withFileTypes: true })) {
    const path = join(file.parentPath, file.name)
    if (file.isFile() && types[extname(path)])
      files.set('/' + relative(root, path).replaceAll('\\', '/'), path)
  }
  if (!files.has('/index.html')) throw Error('Missing client. Run npm run build first.')
  return (req, res) => {
    const path = req.url.split('?')[0]
    if (path === '/healthz' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
      return res.end(
        JSON.stringify({
          app: 'virtualbike',
          version: raceVersion,
          roomSize,
        }),
      )
    }
    const file = files.get(path === '/' ? '/index.html' : path)
    if (!file || !['GET', 'HEAD'].includes(req.method)) return res.writeHead(404).end()
    if (file.endsWith('.html')) res.setHeader('Cache-Control', 'no-cache')
    res.setHeader('Content-Type', types[extname(file)])
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'no-referrer')
    if (req.method === 'HEAD') return res.end()
    createReadStream(file)
      .on('error', () => res.destroy())
      .pipe(res)
  }
}

export function createRaceServer(root) {
  const server = createServer(staticHandler(root))
  attachRaces(server, { origins: (process.env.RACE_ORIGINS || '').split(',').map((s) => s.trim()) })
  return server
}

export function listen(server, host, port, onReady) {
  function shutdown() {
    server.close(() => process.exit(0))
    setTimeout(() => process.exit(0), 2000).unref()
  }
  process.once('SIGTERM', shutdown)
  process.once('SIGINT', shutdown)
  server.once('error', (err) => {
    console.error(err.code === 'EADDRINUSE' ? 'Port ' + port + ' is already in use.' : err.message)
    process.exit(1)
  })
  server.listen(port, host, () => {
    const url = 'http://' + (host.includes(':') ? '[' + host + ']' : host) + ':' + port + '/'
    console.log('VirtualBike ' + raceVersion + ' • ' + url)
    onReady?.(url)
  })
}

export function startRaceServer(port = Number(process.env.PORT || 8787)) {
  // Railway provides PORT and routes public HTTPS to this process.
  const host = process.env.HOST || (process.env.PORT ? '0.0.0.0' : '127.0.0.1')
  listen(createRaceServer(), host, port)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) startRaceServer()
