import { createServer } from 'node:http'
import { localApi } from './api.mjs'
import { attachRaces } from './races.mjs'
import { staticHandler } from './race-server.mjs'

export function createLocalServer(port, { root, bundledWorlds } = {}) {
  const serve = staticHandler(root)
  const api = localApi(port, bundledWorlds)
  const server = createServer((req, res) => {
    if (!['localhost:' + port, '127.0.0.1:' + port].includes(req.headers.host))
      return res.writeHead(403).end()
    api(req, res, () => serve(req, res))
  })
  attachRaces(server, { local: true })
  return server
}
