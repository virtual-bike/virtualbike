import { test } from 'node:test'
import assert from 'node:assert/strict'
import { localApi } from '../server/api.mjs'

test('Strava sync limits scope, pages cycling activities, refreshes once and protects uploads', async (t) => {
  process.env.STRAVA_CLIENT_ID = '123'
  process.env.STRAVA_CLIENT_SECRET = 'test-only'
  const handler = localApi()
  let tokens = 0,
    activityReads = 0
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    if (url.endsWith('/oauth/token')) {
      tokens++
      return Response.json({
        access_token: 'fake-access',
        refresh_token: 'fake-refresh',
        expires_at: tokens === 1 ? 0 : Date.now() / 1000 + 3600,
      })
    }
    assert.equal(init.headers.Authorization, 'Bearer fake-access')
    if (url.includes('/athlete/activities?')) {
      assert.match(url, /page=2$/)
      const ride = {
        id: 47,
        sport_type: 'GravelRide',
        name: 'Lake',
        start_date: '2026-01-01T00:00:00Z',
        distance: 230,
        elapsed_time: 50,
      }
      return Response.json([ride, { ...ride, sport_type: 'Run' }, { ...ride, manual: true }])
    }
    assert.ok(url.includes('/activities/47/streams?'))
    activityReads++
    return Response.json({
      time: { data: [0, 1] },
      distance: { data: [0, 2] },
      unrelated: { data: [1] },
    })
  })
  async function request(url, method = 'GET') {
    let status, body
    await handler(
      {
        url: '/api/' + url,
        method,
        headers: { 'x-virtualbike': '1', host: '127.0.0.1:5173' },
        socket: { remoteAddress: '127.0.0.1' },
      },
      {
        writeHead(n) {
          status = n
        },
        end(data) {
          body = data
        },
      },
    )
    assert.doesNotMatch(body, /fake-access|test-only|fake-refresh/)
    return { status, data: body.startsWith('<') ? null : JSON.parse(body) }
  }
  const auth = new URL((await request('strava/connect?mode=sync')).data.url)
  assert.equal(auth.searchParams.get('scope'), 'activity:read')
  const state = auth.searchParams.get('state')
  assert.equal(
    (await request('strava/callback?state=wrong&code=x&scope=activity:read')).status,
    400,
  )
  assert.equal(
    (await request('strava/callback?state=' + state + '&code=x&scope=activity:read')).status,
    200,
  )
  assert.equal((await request('status')).data.canRead, true)
  const [result] = await Promise.all([
    request('strava/rides?page=2'),
    request('strava/rides?page=2'),
  ])
  assert.equal(tokens, 2)
  assert.equal(result.data.rides.length, 1)
  assert.equal(result.data.rides[0].name, 'Lake')
  assert.equal((await request('strava/streams?id=999')).status, 400)
  assert.equal((await request('strava/upload', 'POST')).status, 403)
  assert.deepEqual((await request('strava/streams?id=47')).data.streams, {
    time: [0, 1],
    distance: [0, 2],
  })
  assert.equal(activityReads, 1)
  const upload = new URL((await request('strava/connect?mode=upload')).data.url)
  assert.equal(upload.searchParams.get('scope'), 'activity:read,activity:write')
  await request('strava/disconnect', 'POST')
  assert.equal((await request('status')).data.canRead, false)
  assert.notEqual((await request('strava/streams?id=47')).status, 200)
})
