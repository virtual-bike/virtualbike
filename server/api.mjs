import { localWorlds } from './worlds.mjs'
import { macCast } from './airplay.mjs'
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
export function localApi(port = 5173, bundledWorlds) {
  const ble = bridge()
  const cast = macCast()
  const worlds = localWorlds(undefined, bundledWorlds)
  const home = config(homedir() + '/.env.local'),
    local = config('.env.local')
  const get = (k) => process.env[k] || local[k] || home[k]
  let id = get('STRAVA_CLIENT_ID'),
    secret = get('STRAVA_CLIENT_SECRET')
  const key = get('RWGPS_API_KEY'),
    token = get('RWGPS_AUTH_TOKEN')
  const strava = 'https://www.strava.com'
  let state, account, refresh
  const listed = new Map()
  const pending = new Map()
  async function exchange(fields) {
    const response = await fetch(strava + '/oauth/token', {
      method: 'POST',
      body: new URLSearchParams({ client_id: id, client_secret: secret, ...fields }),
      signal: AbortSignal.timeout(15000),
    })
    if (!response.ok) throw Error()
    const data = await response.json()
    if (!data?.access_token || !data.refresh_token || !Number.isFinite(data.expires_at))
      throw Error()
    return data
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
          return fail(
            state?.chinese
              ? 'Strava 授权无效或已过期。'
              : 'Invalid or expired Strava authorization.',
          )
        const request = state
        state = null
        const scopes = q.get('scope')?.split(',') || []
        const read = scopes.includes('activity:read') || scopes.includes('activity:read_all')
        const write = scopes.includes('activity:write')
        const privateRoutes = scopes.includes('read_all')
        const routes = privateRoutes || scopes.includes('read')
        const granted = { sync: read, upload: write, routes, privateRoutes }
        if (!q.get('code') || !granted[request.mode])
          return fail(
            request.chinese
              ? '未获得授权，请返回 VirtualBike 重试。'
              : 'Permission was declined. Return to VirtualBike to retry.',
          )
        const data = await exchange({
          grant_type: 'authorization_code',
          code: q.get('code'),
          redirect_uri: redirect,
        })
        listed.clear()
        pending.clear()
        refresh = null
        account = { ...data, read, write, routes, privateRoutes }
        res.writeHead(200, {
          'Cache-Control': 'no-store',
          'Content-Type': 'text/html; charset=utf-8',
          'Referrer-Policy': 'no-referrer',
        })
        return res.end(
          request.chinese
            ? '<p lang="zh-CN">Strava 已连接。可以关闭此标签页。</p><script>window.close()</script>'
            : '<p>Strava connected. You can close this tab.</p><script>window.close()</script>',
        )
      }
      if (
        req.headers['x-virtualbike'] !== '1' ||
        (req.headers.origin && req.headers.origin !== origin)
      )
        return fail('Local requests only.', 403)
      if (path === '/api/airplay' || path === '/api/cast') {
        if (path === '/api/cast' && req.headers.origin !== origin)
          return fail('Local requests only.', 403)
        return await cast(path, q, req, res, send, fail)
      }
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
      // Pick up newly added credentials without restarting a working trainer bridge.
      if (path === '/api/status' && (!id || !secret)) {
        const homeVars = config(homedir() + '/.env.local'),
          project = config('.env.local')
        id ||= project.STRAVA_CLIENT_ID || homeVars.STRAVA_CLIENT_ID
        secret ||= project.STRAVA_CLIENT_SECRET || homeVars.STRAVA_CLIENT_SECRET
      }
      if (path === '/api/status')
        return send(200, {
          rwgps: !!(key && token),
          configured: !!(id && secret),
          connected: !!account,
          canRead: !!account?.read,
          canUpload: !!account?.write,
          canRoutes: !!account?.routes,
          canPrivateRoutes: !!account?.privateRoutes,
        })
      if (!id || !secret)
        return fail('Set STRAVA_CLIENT_ID and STRAVA_CLIENT_SECRET in .env.local and restart.')
      if (path === '/api/strava/connect') {
        const mode = q.get('mode') ?? 'sync'
        if (!['sync', 'upload', 'routes', 'privateRoutes'].includes(mode))
          return fail('Invalid Strava authorization mode.')
        const scopes = []
        if (mode === 'routes' || mode === 'privateRoutes' || account?.routes) scopes.push('read')
        if (mode === 'privateRoutes' || account?.privateRoutes) scopes.push('read_all')
        if (mode === 'sync' || account?.read) scopes.push('activity:read')
        if (mode === 'upload' || account?.write) scopes.push('activity:write')
        state = {
          mode,
          chinese: q.get('lang') === 'zh-CN',
          nonce: randomUUID(),
          expires: Date.now() + 600000,
          origin,
        }
        return send(200, {
          url:
            strava +
            '/oauth/authorize?' +
            new URLSearchParams({
              client_id: id,
              scope: scopes.join(','),
              response_type: 'code',
              redirect_uri: redirect,
              state: state.nonce,
            }),
        })
      }
      if (!account) return fail('Connect Strava first.')
      if (path === '/api/strava/disconnect' && req.method === 'POST') {
        state = account = refresh = null
        listed.clear()
        pending.clear()
        return send(200, { ok: true })
      }
      const session = account
      if (session.expires_at < Date.now() / 1000 + 60) {
        // Refresh tokens rotate. Share a single exchange across overlapping reads.
        refresh ??= exchange({ grant_type: 'refresh_token', refresh_token: session.refresh_token })
          .then((data) => Object.assign(session, data))
          .finally(() => {
            if (account === session) refresh = null
          })
        await refresh
        if (account !== session) return fail('Strava session changed.', 401)
      }
      const headers = { Authorization: 'Bearer ' + session.access_token }
      if (path === '/api/strava/route' || path === '/api/strava/routes') {
        if (!session.routes) return fail('Authorize Strava routes first.', 403)
        const list = path.endsWith('/routes')
        const route = q.get('id')
        const page = q.get('page') ?? '1'
        if (list && (!Number.isSafeInteger(session.athlete?.id) || !/^[1-9]\d{0,3}$/.test(page)))
          return fail('Strava route list unavailable. Reconnect Strava.')
        if (!list && !/^[1-9]\d{0,18}$/.test(route)) return fail('Enter a Strava route URL or ID.')
        const resource = list
          ? '/athletes/' + session.athlete.id + '/routes?per_page=30&page=' + page
          : '/routes/' + route + '/export_gpx'
        const r = await fetch(strava + '/api/v3' + resource, {
          headers,
          signal: AbortSignal.timeout(25000),
          redirect: 'error',
        })
        if (account !== session) return fail('Strava session changed.', 401)
        if (r.status === 429) return fail('Strava request limit reached. Try again later.', 429)
        if (r.status === 401) {
          session.routes = session.privateRoutes = false
          return fail('Reconnect Strava to grant route access.', 401)
        }
        if (!r.ok || !r.body)
          return fail('Strava route unavailable. Check the route ID and access permissions.', 502)
        const parts = []
        let size = 0
        for await (const chunk of r.body) {
          size += chunk.length
          if (size > 20_000_000) return fail('Strava route data exceeds 20 MB.')
          parts.push(chunk)
        }
        if (account !== session) return fail('Strava session changed.', 401)
        const body = Buffer.concat(parts).toString('utf8')
        if (!list) return send(200, { gpx: body })
        // Strava route IDs exceed JavaScript's safe integer range. Preserve
        // the original decimal digits even when id_str is absent.
        const data = JSON.parse(body, (key, value, context) =>
          key === 'id' && typeof value === 'number' ? context.source : value,
        )
        const routes = []
        for (const item of data) {
          const id = item.id_str || item.id
          if (
            !/^[1-9]\d{0,18}$/.test(id) ||
            (item.private && !(session.privateRoutes && q.get('private') === '1'))
          )
            continue
          routes.push({
            id,
            name: String(item.name || 'Strava ' + id).slice(0, 100),
            distance: Number.isFinite(item.distance) ? item.distance : 0,
          })
        }
        return send(200, { routes, more: data.length === 30 })
      }
      if (path === '/api/strava/rides' || path === '/api/strava/streams') {
        if (!session.read) return fail('Authorize activity reading in Strava.', 403)
        const list = path.endsWith('/rides')
        const page = q.get('page') ?? '1'
        const activity = q.get('id')
        if (list ? !/^[1-9]\d{0,3}$/.test(page) : !listed.has(activity))
          return fail('Select a ride from your Strava activity list.')
        const url = list
          ? '/athlete/activities?per_page=30&page=' + page
          : '/activities/' +
            activity +
            '/streams?keys=time,distance,altitude,watts,cadence,heartrate,latlng,velocity_smooth&key_by_type=true'
        const r = await fetch(strava + '/api/v3' + url, {
          headers,
          signal: AbortSignal.timeout(20000),
          redirect: 'error',
        })
        if (account !== session) return fail('Strava session changed.', 401)
        if (r.status === 429) return fail('Strava request limit reached. Try again later.', 429)
        if (r.status === 401 || r.status === 403) {
          session.read = false
          return fail('Reconnect Strava to grant activity access.', r.status)
        }
        if (!r.ok)
          return fail('This Strava activity is unavailable or has no recorded samples.', 502)
        const data = await r.json()
        if (account !== session) return fail('Strava session changed.', 401)
        if (list) {
          const rides = []
          for (const item of data) {
            if (!/Ride$/.test(item.sport_type || item.type) || !Number.isSafeInteger(item.id))
              continue
            const ride = {
              id: String(item.id),
              name: String(item.name || 'Strava ride').slice(0, 100),
              start: Date.parse(item.start_date),
              distance: item.distance,
              seconds: item.elapsed_time,
              gain: item.total_elevation_gain,
            }
            if (
              !Number.isFinite(ride.start) ||
              !(ride.distance > 0 && ride.seconds > 0) ||
              item.manual
            )
              continue
            listed.set(ride.id, ride)
            rides.push(ride)
          }
          return send(200, { rides, more: data.length === 30 })
        }
        const streams = {}
        for (const key of [
          'time',
          'distance',
          'altitude',
          'watts',
          'cadence',
          'heartrate',
          'latlng',
          'velocity_smooth',
        ]) {
          const series = data[key]?.data
          if (Array.isArray(series)) {
            if (series.length > 150000) return fail('Ride exceeds 150,000 samples.')
            streams[key] = series
          }
        }
        return send(200, { ride: listed.get(activity), streams })
      }
      if (!session.write) return fail('Authorize Strava uploads first.', 403)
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
          // Leave `trainer` unset. Strava hides the map of indoor-flagged rides.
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
