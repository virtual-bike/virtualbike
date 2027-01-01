import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { alpine } from '../src/world.ts'
import { RideGroup } from '../src/group.ts'
import { connectDisplay } from '../src/display.ts'
import { Session } from '../native/session.ts'
import { localWorlds } from '../server/worlds.mjs'

test('linked display follows one ride and only transmits geometry on route changes', (t) => {
  const packets = []
  let status
  globalThis.window = {
    rideDisplay: {
      start() {},
      listen: (fn) => (status = fn),
      send: (packet) => packets.push(packet),
    },
  }
  t.after(() => delete globalThis.window)
  const button = { dataset: {} }
  const push = connectDisplay(button, assert.fail)
  const course = alpine()
  course.source = () => {
    throw Error('private')
  }
  const group = new RideGroup(course)
  const send = (time, route = course) => push(time, route, group, 0.5, 23, 4, 217.5, 80, true, 1)
  send(0)
  assert.equal(packets.length, 0)
  status('ready')
  send(1)
  status('hybrid')
  status('rendered')
  assert.equal(button.dataset.renderer, 'hybrid')
  status('raster')
  assert.equal(button.dataset.state, 'rendered')
  assert.equal(button.dataset.renderer, 'raster')
  send(2)
  send(48)
  assert.equal(packets.length, 3)
  assert.equal(packets[0].road.theme, 'alpine')
  assert.equal(packets[0].road.points, course.points)
  assert.ok(!('source' in packets[0].road))
  const session = new Session(course)
  session.follow(packets[1], 0.1)
  assert.equal(session.ride.distance, 23)
  assert.equal(session.ride.speed, 4)
  assert.equal(session.watts, 218)
  assert.ok(session.firstPerson && session.angle > 0)
  const angle = session.angle
  session.follow({ ...packets[2], running: false, distance: 14 }, 0.1)
  assert.equal(session.angle, angle)
  assert.equal(session.ride.distance, 14)
  send(49, { ...course, name: 'Another road' })
  assert.equal(packets[3].road.name, 'Another road')
  status('closed')
  assert.equal(button.dataset.renderer, undefined)
  send(100)
  assert.equal(packets.length, 5)
})

test('installed worlds take precedence without mixing bundled and local files', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'vb-worlds-'))
  t.after(() => rmSync(root, { force: true, recursive: true }))
  const local = join(root, 'local'),
    bundled = join(root, 'bundled')
  const handler = localWorlds(local, bundled)
  function install(dir, name) {
    mkdirSync(join(dir, 'lake'), { recursive: true })
    writeFileSync(
      join(dir, 'lake/world.json'),
      JSON.stringify({ name, formatVersion: '0.1', routes: [{}] }),
    )
  }
  const list = () =>
    handler('/api/worlds', {}, (_code, data) => data.map((item) => item.name), assert.fail)
  install(bundled, 'Built-in')
  writeFileSync(join(bundled, 'lake/terrain.json'), '{}')
  assert.deepEqual(await list(), ['Built-in'])
  install(local, 'User')
  assert.deepEqual(await list(), ['User'])
  assert.equal(
    await handler('/api/worlds/lake/terrain.json', {}, assert.fail, (_message, code) => code),
    404,
  )
})

test('native terrain replies stay bound to the selected world and request', async (t) => {
  const { TerrainRequests } = await import('../src/terrain-link.ts')
  const requests = new TerrainRequests()
  let status, road
  const replies = []
  globalThis.window = {
    rideDisplay: {
      start() {},
      listen(fn) {
        status = fn
      },
      send(packet) {
        if (packet.road) road = packet.road
        if (packet.tile) {
          replies.push(packet)
          requests.reply(packet)
        }
      },
    },
  }
  t.after(() => delete globalThis.window)
  const button = { dataset: {} }
  const push = connectDisplay(button, assert.fail)
  const course = alpine()
  const reads = []
  course.environment = {
    kind: 'geographic',
    waterLevelM: 3,
    attribution: 'test',
    tiles: [{ path: 'private/home.json', radiusM: 130, positionM: [0, 0, 0] }],
  }
  course.source = async (path) => {
    reads.push(path)
    return new TextEncoder().encode('{"buildings":[]}')
  }
  status('ready')
  push(0, course, { riders: [] }, 0, 0, 0, 0, 0, false, 0)
  status('rendered')
  const world = road.world
  assert.equal(road.environment.tiles[0].path, '0')
  assert.equal(await requests.load(world, '0', status), '{"buildings":[]}')
  assert.equal(await requests.load(world, '2', status), null)
  assert.deepEqual(reads, ['private/home.json'])
  assert.equal(button.dataset.state, 'rendered')
  const stale = requests.load(world, '0', status)
  requests.reset()
  push(1, alpine(), { riders: [] }, 0, 0, 0, 0, 0, false, 0)
  status('tile:' + world + ':4:0')
  assert.equal(await stale, null)
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(replies.length, 2)
  assert.equal(reads.length, 2)
})
