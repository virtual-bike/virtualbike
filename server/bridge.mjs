import { fileURLToPath } from 'node:url'
import { spawn, execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { promisify } from 'node:util'
import { createInterface } from 'node:readline'

const python = '.venv/bin/python'
export function bridge() {
  const connected = new Set()
  const trainer = channel(false, connected)
  const monitor = channel(true, connected)
  return (path, q, ...args) => (q.get('sensor') === 'heart' ? monitor : trainer)(path, q, ...args)
}

function channel(heart, connected) {
  const devices = new Map()
  const script = [fileURLToPath(new URL('../server/ble.py', import.meta.url))]
  if (heart) script.push('--heart')
  let session,
    scanning = false
  return async function handle(path, q, req, res, send, fail) {
    if (process.platform !== 'linux' || !existsSync(python))
      return fail('Install the optional Linux bridge. See README for setup.')
    if (path === '/api/ble/scan') {
      if (session || scanning) return fail('Bluetooth is already in use by another tab.')
      scanning = true
      try {
        const { stdout } = await promisify(execFile)(python, script, { timeout: 15000 })
        const result = JSON.parse(stdout)
        if (result.error) return fail(result.error)
        devices.clear()
        return send(200, {
          devices: result.devices
            .filter((d) => !connected.has(d.address))
            .map(({ name, address }) => {
              const id = randomUUID()
              devices.set(id, address)
              return { id, name }
            }),
        })
      } catch {
        return fail(
          'Could not scan. Check Linux Bluetooth permissions and install server/requirements.txt.',
        )
      } finally {
        scanning = false
      }
    }
    if (req.method !== 'POST') return fail('Expected POST.')
    if (path === '/api/ble/ride') {
      if (session || !devices.has(q.get('id'))) return fail('Scan again before connecting.')
      const address = devices.get(q.get('id'))
      if (connected.has(address)) return fail('Scan again before connecting.')
      const id = randomUUID(),
        child = spawn(python, [...script, address])
      connected.add(address)
      devices.clear()
      session = { child, id, last: Date.now() }
      res.writeHead(200, { 'Content-Type': 'application/x-ndjson', 'Cache-Control': 'no-store' })
      res.write(JSON.stringify({ id }) + '\n')
      const heartbeat = setInterval(() => {
        if (session?.id !== id || Date.now() - session.last > 10000) res.end()
      }, 2000)
      res.once('close', () => {
        clearInterval(heartbeat)
        connected.delete(address)
        child.stdin.end()
        if (session?.id === id) session = null
      })
      child.stdin.on('error', () => res.end())
      child.on('error', () => res.end())
      child.on('close', () => res.end())
      createInterface({ input: child.stdout }).on('line', (line) => {
        if (!res.destroyed && !res.writableEnded) res.write(line + '\n')
      })
      return
    }
    if (path === '/api/ble/send' && session && session.id === q.get('id')) {
      session.last = Date.now()
      const cmd = q.get('cmd')
      if (!heart && cmd && /^\d{1,3}(,\d{1,3}){0,6}$/.test(cmd))
        session.child.stdin.write('[' + cmd + ']\n')
      return send(200, {})
    }
    return fail('Local trainer session unavailable.')
  }
}
