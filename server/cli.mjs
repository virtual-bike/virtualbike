import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { parseArgs } from 'node:util'
import { raceVersion } from '../src/race-config.ts'
import { localApi } from './api.mjs'
import { attachRaces } from './races.mjs'
import { listen, startRaceServer, staticHandler } from './race-server.mjs'

const help = `Usage: virtualbike [server] [options]

  virtualbike          Ride locally and open the browser (127.0.0.1:5173)
  virtualbike server   Run the shared race server (127.0.0.1:8787)

  --port NUMBER        Choose a port
  --no-open            Leave the browser closed
  -v, --version        Print the version
  -h, --help           Show help

HOST and PORT apply only to the shared server. Press Ctrl+C to stop.`

function openBrowser(url) {
  const [program, ...args] =
    process.platform === 'win32'
      ? ['rundll32.exe', 'url.dll,FileProtocolHandler', url]
      : [process.platform === 'darwin' ? 'open' : 'xdg-open', url]
  const child = spawn(program, args, { stdio: 'ignore', windowsHide: true })
  const manual = () => console.log('Open ' + url + ' in your browser to ride.')
  child.once('error', manual)
  child.once('exit', (code) => {
    if (code) manual()
  })
  child.unref()
}

export function run(args) {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      port: { type: 'string' },
      'no-open': { type: 'boolean' },
      version: { type: 'boolean', short: 'v' },
      help: { type: 'boolean', short: 'h' },
    },
  })
  if (values.help) return console.log(help)
  if (values.version) return console.log(raceVersion)
  const shared = positionals[0] === 'server'
  if (positionals.length && (!shared || positionals.length > 1)) throw Error(help)
  const value = values.port ?? (shared ? process.env.PORT || '8787' : '5173')
  const port = Number(value)
  if (!/^\d+$/.test(value) || port < 1 || port > 65535) throw Error('Use a port from 1 to 65535.')
  if (shared) return startRaceServer(port)

  const serve = staticHandler()
  const api = localApi(port)
  const server = createServer((req, res) => {
    if (!['localhost:' + port, '127.0.0.1:' + port].includes(req.headers.host))
      return res.writeHead(403).end()
    api(req, res, () => serve(req, res))
  })
  attachRaces(server, { local: true })
  listen(server, '127.0.0.1', port, values['no-open'] ? undefined : openBrowser)
}
