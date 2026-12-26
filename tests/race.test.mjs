import { raceVersion, roomSize } from '../src/race-config.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join as joinPath } from 'node:path'
import { createRaceServer } from '../server/race-server.mjs'
import { createServer } from 'node:http'
import { WebSocket } from 'ws'
import { attachRaces, advance } from '../server/races.mjs'
import { raceCourse } from '../src/race-course.ts'
import { Ride, roadSpeed } from '../src/ride.ts'
import { RideGroup } from '../src/group.ts'

async function game(t, countdown = 300) {
  const server = createServer()
  const close = attachRaces(server, {
    countdown,
    load: async (id) => ({ ...(await raceCourse(id)), length: 0.2 }),
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    close()
    server.close()
  })
  const host = '127.0.0.1:' + server.address().port
  return async (origin = 'http://' + host) => {
    const socket = new WebSocket('ws://' + host + '/race', { origin })
    const messages = []
    socket.on('message', (data) => messages.push(JSON.parse(data)))
    await once(socket, 'open')
    return {
      close: () => socket.close(),
      send: (msg) => socket.send(JSON.stringify(msg)),
      async wait(predicate) {
        const signal = AbortSignal.timeout(3000)
        for (;;) {
          while (messages.length) {
            const m = messages.shift()
            if (predicate(m)) return m
          }
          await once(socket, 'message', { signal })
        }
      },
      async state(test) {
        return (await this.wait((m) => m.state && test(m.state))).state
      },
    }
  }
}
const create = {
  version: raceVersion,
  minutes: 60,
  type: 'create',
  course: 'sprint',
  name: 'Kit',
  kg: 70,
  trainer: true,
}
const join = (code, name = 'Lee') => ({ version: raceVersion, type: 'join', code, name, kg: 75 })
const ready = { type: 'ready', ready: true, revision: 0 }
const start = { type: 'start', revision: 0 }
const power = {
  type: 'power',
  watts: 300,
  rpm: 85,
  paused: false,
  distance: 1e6,
  finish: 0,
  bpm: 122,
}

test('server owns start, race order and times, and keeps trainer weight and pulse private', async (t) => {
  const connect = await game(t)
  const a = await connect(),
    b = await connect('http://localhost:5173')
  a.send(create)
  const { code } = await a.state(() => true)
  a.send(start)
  assert.match((await a.wait((m) => m.error)).error, /ready/)
  b.send(join(code))
  a.send(ready)
  b.send(ready)
  await a.state((s) => s.riders.length === 2 && s.riders.every((p) => p.ready))
  b.send(start)
  b.send(ready)
  assert.equal((await b.state((s) => s.riders.every((p) => p.ready))).elapsed, null)
  a.send(start)
  await b.state((s) => s.elapsed < 0)
  a.send(power)
  b.send({ ...power, watts: 80 })
  assert.ok((await a.state((s) => s.elapsed < 0)).riders.every((p) => p.distance === 0))
  const state = await b.state((s) => s.riders.every((p) => p.finish !== null))
  const [winner, runnerUp] = state.riders
  assert.equal(winner.name, 'Kit')
  assert.equal(winner.trainer, true)
  assert.ok(winner.finish > 0 && winner.finish < runnerUp.finish)
  assert.equal(winner.distance, 0.2)
  assert.ok(!('kg' in winner) && !('bpm' in winner))
  a.close()
  assert.equal((await b.state((s) => s.riders[0].left)).riders[0].finish, winner.finish)
})

test('isolated rooms, host transfer, countdown cancellation and access checks', async (t) => {
  const connect = await game(t, 3000)
  await assert.rejects(connect('https://elsewhere.invalid'))
  const a = await connect(),
    b = await connect(),
    c = await connect()
  a.send(create)
  const { code } = await a.state(() => true)
  c.send(create)
  assert.notEqual((await c.state(() => true)).code, code)
  b.send(join(code, 'Kit'))
  assert.match((await b.wait((m) => m.error)).error, /name/)
  b.send(join(code))
  await a.state((s) => s.riders.length === 2)
  a.send(ready)
  b.send(ready)
  await a.state((s) => s.riders.every((p) => p.ready))
  a.send(start)
  await b.state((s) => s.elapsed < 0)
  a.close()
  const lobby = await b.state((s) => s.elapsed === null)
  assert.equal(lobby.riders.length, 1)
  assert.equal(lobby.host, lobby.riders[0].slot)
})

test('only the current host can change course and every rider must confirm the new revision', async (t) => {
  const connect = await game(t, 3000)
  const host = await connect(),
    guest = await connect()
  host.send(create)
  const { code } = await host.state(() => true)
  guest.send({ ...join(code), course: 'lake' })
  assert.equal((await guest.state(() => true)).course, 'sprint')
  const change = { type: 'course', course: 'climb' }
  guest.send(change)
  assert.match((await guest.wait((m) => m.error)).error, /host/)
  host.send(ready)
  guest.send(ready)
  await host.state((s) => s.riders.length === 2 && s.riders.every((p) => p.ready))
  host.send(change)
  const switched = await guest.state((s) => s.course === 'climb')
  assert.ok(switched.riders.every((p) => !p.ready))
  guest.send(ready)
  assert.ok((await guest.state(() => true)).riders.every((p) => !p.ready))
  host.send({ ...ready, revision: switched.revision })
  guest.send({ ...ready, revision: switched.revision })
  await host.state((s) => s.revision === 1 && s.riders.every((p) => p.ready))
  host.send({ ...start, revision: switched.revision })
  await host.state((s) => s.elapsed < 0)
  host.send({ ...change, course: 'lake' })
  assert.match((await host.wait((m) => m.error)).error, /started/)
})

test('race physics, stale power cutoff, jersey stability and local recording', async () => {
  const route = await raceCourse('sprint')
  assert.equal(route.points.at(-1).s, 250)
  assert.ok(roadSpeed(0, { grade: 10 }, 180, 75, 0.05) > 0)
  const me = { slot: 0, work: 0, gain: 0, speed: 0, distance: 0, watts: 180, rpm: 80, finish: null }
  const room = { route, start: 0, elapsed: 0, players: [{ kg: 75, seen: 0, data: me }] }
  advance(room, 1000)
  const d = me.distance
  assert.ok(d > 0)
  advance(room, 3100)
  assert.equal(me.distance, d)
  assert.equal(me.watts, 0)
  const ride = new Ride(route)
  ride.syncRace(me, 3.1, 123)
  const record = ride.finish()
  assert.equal(record.points.at(-1).bpm, 123)
  assert.equal(record.points.at(-1).distance, d)
  const group = new RideGroup(route)
  group.count = 0
  group.reset(route)
  const other = { ...me, slot: 2, distance: 2 }
  group.syncRace(route, 1, me, [other, me])
  group.syncRace(route, 2, me, [me, { ...other, distance: 3 }])
  assert.equal(group.riders[1].previous, 2)
  assert.equal(group.riders.filter((r) => r.active).length, 1)
})

test('the shared HTTP service exposes static assets without local integrations or secrets', async (t) => {
  const root = mkdtempSync(joinPath(tmpdir(), 'virtualbike-races-'))
  writeFileSync(joinPath(root, 'index.html'), '<title>Race</title>')
  writeFileSync(joinPath(root, '.env.local'), 'ignored')
  const server = createRaceServer(root)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    server.close()
    rmSync(root, { recursive: true, force: true })
  })
  const base = 'http://127.0.0.1:' + server.address().port
  assert.equal(await (await fetch(base + '/?lang=en')).text(), '<title>Race</title>')
  assert.deepEqual(await (await fetch(base + '/healthz')).json(), {
    app: 'virtualbike',
    version: raceVersion,
    roomSize: 10,
  })
  for (const path of [
    '/api/status',
    '/api/ble/scan',
    '/.env.local',
    '/.local/worlds',
    '/%2e%2e/server/api.mjs',
    '/race',
  ]) {
    assert.equal((await fetch(base + path)).status, 404)
  }
})

test('ten riders race, the eleventh is rejected and the last slot renders nine rivals', async (t) => {
  const connect = await game(t)
  const clients = [await connect()]
  clients[0].send(create)
  const { code } = await clients[0].state(() => true)
  assert.equal(roomSize, 10)
  for (let i = 1; i < roomSize; i++) {
    const guest = await connect()
    guest.send(join(code, 'Rider ' + i))
    assert.equal((await guest.wait((m) => m.slot !== undefined)).slot, i)
    guest.send(ready)
    clients.push(guest)
  }
  const extra = await connect()
  extra.send(join(code, 'Extra'))
  assert.match((await extra.wait((m) => m.error)).error, /full/)
  await clients[0].state((s) => s.riders.length === 10 && s.riders.slice(1).every((p) => p.ready))
  clients[0].send(start)
  await clients[9].state((s) => s.elapsed < 0)
  clients.forEach((client, i) => client.send({ ...power, watts: 100 + i * 20 }))
  const state = await clients[9].state((s) => s.elapsed >= 0)
  const course = await raceCourse('sprint')
  for (const me of state.riders) {
    const group = new RideGroup(course)
    group.syncRace(course, state.elapsed, me, state.riders)
    assert.equal(group.riders.filter((p) => p.active).length, 9)
    assert.equal(new Set(group.riders.map((p) => p.offset)).size, 9)
    assert.ok(group.riders.every((p) => Number.isFinite(p.offset)))
  }
  const final = await clients[9].state((s) => s.riders.every((p) => p.finish !== null))
  assert.equal(final.riders[0].slot, 9)
})
test('server announces its release and requires the exact version before create or join', async (t) => {
  const connect = await game(t)
  const host = await connect()
  assert.equal((await host.wait((m) => m.version)).version, raceVersion)
  host.send(create)
  const { code } = await host.state(() => true)
  for (const msg of [
    { ...create, version: undefined },
    { ...join(code), version: '0.1.0' },
  ]) {
    const visitor = await connect()
    visitor.send(msg)
    assert.match((await visitor.wait((m) => m.error)).error, /Version mismatch/)
  }
})

test('one and two hour rooms expire independently, measured from creation', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1000 })
  const connect = await game(t)
  const a = await connect(),
    b = await connect()
  a.send({ ...create, minutes: 30 })
  assert.match((await a.wait((m) => m.error)).error, /duration/i)
  a.send(create)
  b.send({ ...create, minutes: 120 })
  const first = await a.state(() => true),
    second = await b.state(() => true)
  assert.equal(first.ends, 3601000)
  assert.equal(second.ends, 7201000)
  t.mock.timers.tick(3600001)
  await new Promise((resolve) => setTimeout(resolve, 210))
  const guest = await connect()
  guest.send(join(first.code))
  assert.match((await guest.wait((m) => m.error)).error, /not found/i)
  guest.send(join(second.code))
  assert.equal((await guest.state(() => true)).riders.length, 2)
})
