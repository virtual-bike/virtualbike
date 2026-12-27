import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { alpine, geo, manifest, pathOK, sample } from '../src/world.ts'
import { Ride } from '../src/ride.ts'
import { encodeFit, crc } from '../src/fit.ts'
import { Trainer, CyclingPower, simulation, decodeBike } from '../src/trainer.ts'
const read = (name) => JSON.parse(fs.readFileSync('examples/worlds/ridge/' + name + '.json'))
const world = () => manifest(read('world'), read('roads'), async () => new Uint8Array())
test('routes share a summit, support reverse traversal and retain physical distances', () => {
  const [main, branch, reverse] = world().routes.map((r) => r.load())
  assert.equal(main.gain, 8)
  assert.equal(main.length, Math.hypot(200, 8) * 2)
  assert.equal(sample(main, 50).grade, 4)
  assert.equal(sample(main, 250).grade, -4)
  assert.equal(sample(branch, 250).grade, 0)
  assert.equal(sample(reverse, 0).z, -400)
  assert.equal(sample(reverse, reverse.length).z, 0)
  assert.equal(sample(branch, branch.length).x, 100)
})
test('bad paths, disconnected routes and unsupported reversals are rejected', () => {
  for (const p of ['../x', 'https://host/a', '/abs', 'x\\z', 'a/%2e', 'a/./x'])
    assert.equal(pathOK(p), false)
  const w = read('world'),
    r = read('roads')
  r.edges.ascent.bidirectional = false
  assert.throws(() => manifest(w, r).routes[2].load())
  w.routes[0].steps[1].reverse = true
  assert.throws(() => manifest(w, r).routes[0].load())
  r.edges.ascent.samples[1][0] = 0
  assert.throws(() => manifest(w, r).routes[1].load())
})
test('missing elevation interpolates and duplicates are skipped', () => {
  const c = geo(
    'Track',
    [
      [0, 0, 0],
      [0, 0, 0],
      [0, 0.001, null],
      [0, 0.002, 8],
    ],
    'GPX',
  )
  assert.equal(c.points.length, 3)
  assert.equal(c.points[1].y, 4)
  assert.throws(() =>
    geo(
      'Track',
      [
        [0, 0, 1],
        [2, 0, 5],
      ],
      'GPX',
    ),
  )
})
test('scenery does not affect speed, and power drives motion', () => {
  const c = alpine(),
    a = new Ride(c),
    b = new Ride({ ...c, tiles: [{}] })
  a.tick(60, 210, 90, 70)
  b.tick(60, 210, 90, 70)
  assert.ok(a.distance > 150)
  assert.equal(a.distance, b.distance)
  assert.equal(a.avg, 210)
  const v = a.speed
  a.tick(2, 0, 0, 70)
  assert.ok(a.speed < v)
})
test('FIT header, records and file checksums', () => {
  const a = new Ride(alpine())
  a.tick(15.2, 175, 83, 71)
  const file = encodeFit(a.finish())
  assert.equal(String.fromCharCode(...file.subarray(8, 12)), '.FIT')
  assert.equal(new DataView(file.buffer).getUint32(4, true), file.length - 16)
  assert.equal(crc(file.slice(0, 14)), 0)
  assert.equal(crc(file), 0)
})
test('FTMS fields include optional preceding values', () => {
  const data = new DataView(
    Uint8Array.from([0x7e, 0, 1, 2, 1, 1, 180, 0, 0, 0, 0, 0, 0, 0, 0, 4, 1]).buffer,
  )
  assert.deepEqual(decodeBike(data), { power: 260, cadence: 90 })
  assert.equal(new DataView(simulation(-100).buffer).getInt16(3, true), -600)
  assert.equal(new DataView(simulation(100).buffer).getInt16(3, true), 800)
})
test('FTMS control requires opt-in, ramps, resets and stops', async () => {
  const t = new Trainer(() => {})
  const sent = []
  t.cp = {
    async writeValueWithResponse(data) {
      sent.push(Array.from(data))
      t.reply(new DataView(Uint8Array.of(128, data[0], 1).buffer))
    },
  }
  await t.setGrade(7)
  assert.deepEqual(sent, [])
  await t.enable()
  await t.setGrade(7)
  assert.equal(t.grade, 1)
  await t.disable()
  assert.deepEqual(
    sent.map((x) => x[0]),
    [0, 7, 17, 17, 17, 8],
  )
  assert.deepEqual(sent.at(-2), Array.from(simulation(0)))
  assert.equal(t.active, false)
})
test('Linux bridge reads cadence, drops a lost stream, and never writes without opt-in', async () => {
  const original = globalThis.fetch
  let source,
    lost = false,
    commands = 0
  const t = new Trainer(() => {
    lost = true
  })
  try {
    globalThis.fetch = async (url) => {
      if (!url.startsWith('/api/ble/ride?')) {
        commands++
        return new Response()
      }
      return new Response(
        new ReadableStream({
          start(controller) {
            source = controller
            controller.enqueue(
              new TextEncoder().encode(
                '{"id":"test"}\n{"ready":true,"control":true}\n{"data":[68,0,0,0,180,0,211,0]}\n',
              ),
            )
          },
        }),
      )
    }
    await t.localConnect('test', 'Test KICKR')
    assert.equal(t.connected, true)
    assert.equal(t.power, 211)
    assert.equal(t.cadence, 90)
    assert.equal(commands, 0)
    source.close()
    await new Promise((resolve) => setTimeout(resolve, 5))
    assert.equal(lost, true)
    assert.equal(t.connected, false)
  } finally {
    t.disconnect()
    globalThis.fetch = original
  }
})
test('Hub reads use one pinned revision for manifest, roads and scenery', async () => {
  const { hub } = await import('../src/load.ts')
  const orig = globalThis.fetch
  const version = 'a'.repeat(40)
  const urls = []
  globalThis.fetch = async (url) => {
    urls.push(url)
    if (url.includes('/api/')) return Response.json({ sha: version })
    if (url.endsWith('world.json')) return Response.json(read('world'))
    if (url.endsWith('roads.json')) return Response.json(read('roads'))
    return new Response(new Uint8Array([1]))
  }
  try {
    const w = await hub('https://huggingface.co/datasets/test/ridge')
    const c = w.routes[0].load()
    await c.source(c.tiles[0].path)
    assert.equal(urls.length, 4)
    for (const url of urls.slice(1))
      assert.ok(
        url.startsWith('https://huggingface.co/datasets/test/ridge/resolve/' + version + '/'),
      )
    await assert.rejects(() => hub('https://example.org/other/dataset'))
  } finally {
    globalThis.fetch = orig
  }
})
test('an offline archive loads the same roads and embedded GLB', async () => {
  const { localWorld } = await import('../src/load.ts')
  const { zipSync } = await import('fflate')
  const bytes = zipSync(
    Object.fromEntries(
      ['roads.json', 'world.json', 'pines.glb'].map((p) => [
        p,
        fs.readFileSync('examples/worlds/ridge/' + p),
      ]),
    ),
  )
  const w = await localWorld([new File([bytes], 'test.vbike')])
  const c = w.routes[0].load()
  assert.equal(c.gain, 8)
  assert.equal((await c.source('pines.glb')).length, 11500)
})

test('Cycling Power packets decode optional fields, idle values and both crank rollovers', () => {
  const cps = new CyclingPower()
  const data = new DataView(new ArrayBuffer(16))
  data.setUint16(0, 0x34, true) // torque, wheel, cranks
  data.setUint16(12, 65535, true)
  data.setUint16(14, 65000, true)
  assert.deepEqual(cps.read(data, 100), { power: 0, cadence: undefined })
  data.setInt16(2, 218, true)
  data.setUint16(12, 1, true)
  data.setUint16(14, 1000, true)
  assert.deepEqual(cps.read(data, 1600), { power: 218, cadence: 80 })
  assert.equal(cps.read(data, 2600).cadence, undefined)
  assert.equal(cps.read(data, 4700).cadence, 0)
})

test('Linux power-only notifications keep zero watts live and preserve link errors', async () => {
  const original = globalThis.fetch
  let source
  let reason
  const t = new Trainer((message) => {
    reason = message
  })
  try {
    globalThis.fetch = async () =>
      new Response(
        new ReadableStream({
          start(controller) {
            source = controller
            controller.enqueue(
              new TextEncoder().encode(
                '{"id":"test"}\n{"cps":[0,0,0,0]}\n{"ready":true,"control":false,"warning":"Probe failed"}\n',
              ),
            )
          },
        }),
      )
    await t.localConnect('test', 'Test KICKR')
    assert.equal(t.power, 0)
    assert.ok(t.last > 0)
    assert.equal(t.warning, 'Probe failed')
    source.enqueue(new TextEncoder().encode('{"data":[68,0]}\n{"cps":[0,0,210,0]}\n'))
    await new Promise((resolve) => setTimeout(resolve, 5))
    assert.equal(t.power, 210)
    source.enqueue(new TextEncoder().encode('{"error":"Adapter reset"}\n'))
    await new Promise((resolve) => setTimeout(resolve, 5))
    assert.equal(reason, 'Adapter reset')
    assert.equal(t.connected, false)
    assert.equal(t.last, 0)
  } finally {
    t.disconnect()
    globalThis.fetch = original
  }
})

test('ERG speed ignores the gradient but still records it', () => {
  const ride = (flat) => {
    const r = new Ride(alpine())
    r.tick(120, 180, 85, 75, undefined, undefined, flat)
    return r
  }
  assert.ok(ride(true).speed > 8.5 && ride(true).speed < 10.5)
  assert.ok(ride(true).speed > ride(false).speed + 3)
  assert.ok(ride(true).points.some((p) => p.grade > 2))
})

test('ride time counts only while the bike moves', () => {
  const ride = new Ride(alpine())
  const ticks = (seconds, watts, flat = true) => {
    for (let i = 0; i < seconds * 20; i++)
      ride.tick(0.05, watts, 85, 75, undefined, undefined, flat)
  }
  ticks(60, 0)
  assert.equal(ride.time, 0)
  assert.equal(ride.distance, 0)
  ticks(120, 200)
  assert.ok(Math.abs(ride.time - 120) < 0.01)
  assert.equal(ride.avg, 200)
  // Five seconds of coasting, a short stop, then a long wait that costs nothing.
  ticks(20, 0)
  assert.equal(ride.speed, 0)
  const stopped = ride.time
  assert.ok(stopped > 125 && stopped < 134, `${stopped}`)
  ticks(600, 0)
  assert.equal(ride.time, stopped)
  ticks(10, 200)
  assert.ok(Math.abs(ride.time - stopped - 10) < 0.01)
  assert.ok(ride.avg > 180)
  // Rolling downhill is still riding.
  ride.distance = ride.route.points.find((p) => p.grade < -4).s
  ride.speed = 8
  const before = ride.time
  ticks(10, 0, false)
  assert.ok(ride.speed > 5 && Math.abs(ride.time - before - 10) < 0.01)
})
