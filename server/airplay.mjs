import { execFile, spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { hostname } from 'node:os'

// dns-sd -Z prints zone records with escaped instance names (e.g. Living\032Room).
export function airplayDisplays(zone, localHost = hostname()) {
  const hosts = new Map()
  const displays = new Set()
  const normalize = (host) =>
    host
      .toLowerCase()
      .replace(/\.$/, '')
      .replace(/\.local$/, '')
  for (const line of zone.split('\n')) {
    const record = /^(\S+)\._airplay\._tcp\.?\s+(SRV|TXT)\s+(.+)$/i.exec(line)
    if (!record) continue
    const [, name, type, data] = record
    if (type === 'SRV') hosts.set(name, data.trim().split(/\s+/)[3])
    else {
      // The Screen flag is bit 7 of the low AirPlay features word. Exclude speakers.
      const features = /"features=(0x[\da-f]+|\d+)[,"]/i.exec(data)
      if (features && Number(features[1]) & 0x80) displays.add(name)
    }
  }
  return [...displays]
    .filter((name) => hosts.get(name) && normalize(hosts.get(name)) !== normalize(localHost))
    .map((name) =>
      name.replace(/\\(\d{3}|.)/g, (_, value) =>
        value.length === 3 ? String.fromCharCode(Number(value)) : value,
      ),
    )
    .sort()
}

let pending
export function discoverAirplay() {
  // Bonjour browsing runs indefinitely. Share one bounded scan across local tabs.
  pending ??= new Promise((resolve, reject) => {
    const child = spawn('/usr/bin/dns-sd', ['-Z', '_airplay._tcp', 'local.'], {
      stdio: ['ignore', 'pipe', 'ignore'],
    })
    let zone = ''
    const timer = setTimeout(() => child.kill(), 2500)
    child.stdout.setEncoding('utf8').on('data', (chunk) => {
      zone += chunk
      if (zone.length > 1024 * 1024) {
        child.kill()
        reject(Error('Too many Bonjour records'))
      }
    })
    child.once('error', reject)
    child.once('close', (code) => {
      clearTimeout(timer)
      if (!child.killed && code !== 0) return reject(Error('Bonjour unavailable'))
      resolve(airplayDisplays(zone))
    })
  }).finally(() => {
    pending = undefined
  })
  return pending
}

const helper = fileURLToPath(new URL('../server/cast.js', import.meta.url))

export function macCast() {
  let displays = [],
    expires = 0,
    busy = false
  return async (path, q, req, res, send, fail) => {
    const scan = path === '/api/airplay'
    if (req.method !== (scan ? 'GET' : 'POST')) return fail('Method not allowed.', 405)
    if (process.platform !== 'darwin') return fail('Casting requires macOS.', 501)
    if (scan) {
      displays = await discoverAirplay()
      expires = Date.now() + 120000
      return send(200, { displays })
    }
    const mode = q.get('mode')
    const name = q.get('display') || ''
    if (
      !['chrome', 'airplay'].includes(mode) ||
      (name &&
        (mode !== 'airplay' ||
          Date.now() > expires ||
          !displays.includes(name) ||
          name.includes('\0')))
    )
      return fail('Search again and choose a display.')
    if (busy) return fail('Cast request in progress.', 409)
    busy = true
    const controller = new AbortController()
    res.once('close', () => controller.abort())
    try {
      const { stdout } = await promisify(execFile)(
        '/usr/bin/osascript',
        ['-l', 'JavaScript', helper, mode, name],
        { timeout: 10000, signal: controller.signal },
      )
      return send(200, { status: stdout.trim() })
    } catch {
      if (!res.destroyed) return send(200, { status: 'unavailable' })
    } finally {
      busy = false
    }
  }
}
