import { localWorlds } from './worlds.mjs'
import { bridge } from './bridge.mjs'
import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { parseEnv } from 'node:util'
import { randomUUID } from 'node:crypto'

function config(path) {
  try {
    return parseEnv(readFileSync(path, 'utf8'))
  } catch {
    return {}
  }
}
// Single-rider loopback server. Never expose these values to Vite's client env.
export function localApi(port = 5173) {
  const ble = bridge()
  const worlds = localWorlds()
  const home = config(homedir() + '/.env.local'),
    local = config('.env.local')
  const get = (k) => process.env[k] || local[k] || home[k]
  const id = get('STRAVA_CLIENT_ID'),
    secret = get('STRAVA_CLIENT_SECRET')
  const key = get('RWGPS_API_KEY'),
    token = get('RWGPS_AUTH_TOKEN')
  const strava = 'https://www.strava.com'
  let state, account
  const pending = new Map()
  async function exchange(fields) {
    const response = await fetch(strava + '/oauth/token', {
      method: 'POST',
      body: new URLSearchParams({ client_id: id, client_secret: secret, ...fields }),
      signal: AbortSignal.timeout(15000),
    })
    if (!response.ok) throw Error()
    account = await response.json()
  }
  return async (req, res, next) => {
    if (!req.url?.startsWith('/api/')) return next()
    const send = (code, data) => {
      res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
      res.end(JSON.stringify(data))
    }
    const fail = (msg, code = 400) => send(code, { error: msg })
    if (
      !['localhost:' + port, '127.0.0.1:' + port].includes(req.headers.host) ||
      !['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress)
    )
      return fail('Local access only', 403)
    const origin = 'http://' + req.headers.host
    const url = new URL(req.url, origin),
      path = url.pathname,
      q = url.searchParams
    const redirect = origin + '/api/strava/callback'
    try {
      if (path === '/api/strava/callback') {
        if (
          !state ||
          state.expires < Date.now() ||
          q.get('state') !== state.nonce ||
          state.origin !== origin
        )
          return fail('Invalid or expired Strava authorization.')
        state = null
        if (!q.get('code') || !q.get('scope')?.split(',').includes('activity:write'))
          return fail('Strava upload permission was not granted. Return to VirtualBike and retry.')
        await exchange({
          grant_type: 'authorization_code',
          code: q.get('code'),
          redirect_uri: redirect,
        })
        res.writeHead(200, { 'Content-Type': 'text/html', 'Referrer-Policy': 'no-referrer' })
        return res.end(
          '<p>Strava connected. You can close this tab.</p><script>window.close()</script>',
        )
      }
      if (
        req.headers['x-virtualbike'] !== '1' ||
        (req.headers.origin && req.headers.origin !== origin)
      )
        return fail('Local requests only.', 403)
      if (path === '/api/worlds' || path.startsWith('/api/worlds/'))
        return await worlds(decodeURIComponent(path), res, send, fail)
      if (path.startsWith('/api/ble/')) return await ble(path, q, req, res, send, fail)
      if (path === '/api/route') {
        const route = q.get('id')
        if (!/^\d{1,12}$/.test(route)) return fail('Enter a Ride with GPS route ID.')
        if (!key || !token)
          return fail(
            'Set RWGPS_API_KEY and RWGPS_AUTH_TOKEN in .env.local and restart, or import a GPX file.',
          )
        const response = await fetch('https://ridewithgps.com/api/v1/routes/' + route + '.json', {
          headers: { authorization: 'Basic ' + Buffer.from(key + ':' + token).toString('base64') },
          redirect: 'error',
          signal: AbortSignal.timeout(25000),
        })
        if (!response.ok)
          return fail(
            'Ride with GPS returned ' +
              response.status +
              '. Check your credentials and route access.',
            response.status,
          )
        const { route: r } = await response.json()
        return send(200, { name: r.name, points: r.track_points.map(({ x, y, e }) => [x, y, e]) })
      }
      if (path === '/api/status')
        return send(200, {
          rwgps: !!(key && token),
          configured: !!(id && secret),
          connected: !!account,
        })
      if (!id || !secret)
        return fail('Set STRAVA_CLIENT_ID and STRAVA_CLIENT_SECRET in .env.local and restart.')
      if (path === '/api/strava/connect') {
        state = { nonce: randomUUID(), expires: Date.now() + 600000, origin }
        return send(200, {
          url:
            strava +
            '/oauth/authorize?' +
            new URLSearchParams({
              client_id: id,
              scope: 'activity:write',
              response_type: 'code',
              redirect_uri: redirect,
              state: state.nonce,
            }),
        })
      }
      if (!account) return fail('Connect Strava first.')
      if (path === '/api/strava/disconnect' && req.method === 'POST') {
        account = null
        pending.clear()
        return send(200, { ok: true })
      }
      if (account.expires_at < Date.now() / 1000 + 60)
        await exchange({ grant_type: 'refresh_token', refresh_token: account.refresh_token })
      const headers = { Authorization: 'Bearer ' + account.access_token }
      if (path === '/api/strava/upload' && req.method === 'POST') {
        const external = q.get('ride')
        if (!/^[a-f0-9-]{36}$/.test(external)) return fail('Invalid ride.')
        if (pending.has(external)) return send(200, await pending.get(external))
        const parts = []
        let size = 0
        for await (const chunk of req) {
          size += chunk.length
          if (size > 12_000_000) return fail('FIT file exceeds 12 MB.')
          parts.push(chunk)
        }
        const file = Buffer.concat(parts)
        if (file.toString('ascii', 8, 12) !== '.FIT') return fail('Invalid FIT file.')
        if (pending.has(external)) return send(200, await pending.get(external))
        const form = new FormData()
        for (const [k, v] of Object.entries({
          data_type: 'fit',
          sport_type: 'VirtualRide',
          trainer: '1',
          external_id: external,
          name: 'VirtualBike · ' + (q.get('name') || 'Ride').slice(0, 100),
        }))
          form.append(k, v)
        form.append('file', new Blob([file]), external + '.fit')
        const upload = fetch(strava + '/api/v3/uploads', {
          method: 'POST',
          headers,
          body: form,
          signal: AbortSignal.timeout(30000),
        }).then(async (r) => {
          const data = await r.json()
          if (!r.ok || !data.id) throw Error()
          return { id: data.id_str || String(data.id) }
        })
        pending.set(external, upload)
        try {
          return send(200, await upload)
        } catch {
          pending.delete(external)
          throw Error()
        }
      }
      if (path === '/api/strava/progress' && /^\d+$/.test(q.get('id'))) {
        const r = await fetch(strava + '/api/v3/uploads/' + q.get('id'), {
          headers,
          signal: AbortSignal.timeout(10000),
        })
        if (!r.ok) return fail('Strava status unavailable.')
        const data = await r.json()
        return send(200, {
          failed: !!data.error,
          activity: data.activity_id_str || data.activity_id,
        })
      }
      return fail('Unknown endpoint.', 404)
    } catch {
      return fail('Service unavailable. Check the connection and authorization, then retry.', 502)
    }
  }
}
