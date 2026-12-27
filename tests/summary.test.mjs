import { test } from 'node:test'
import assert from 'node:assert/strict'
import { decodeHeart, Pulse } from '../src/heart.ts'
import { decodeBike } from '../src/trainer.ts'
import { fromStrava, importFile } from '../src/activities.ts'
import { Ride } from '../src/ride.ts'
import { encodeFit } from '../src/fit.ts'
import { alpine } from '../src/world.ts'
import { RidePhotos } from '../src/photos.ts'
import { rideStats } from '../src/summary.ts'

const packet = (...a) => new DataView(Uint8Array.from(a).buffer)
test('a final sub-second sprint counts toward the peak and last record', () => {
  const ride = new Ride(alpine())
  ride.tick(1.1, 120, 70, 75, 120)
  ride.tick(0.2, 520, 110, 75, 142)
  ride.tick(0.2, 160, 80, 75, 137)
  const a = ride.finish()
  assert.deepEqual(rideStats(a).power, [179, 520])
  assert.equal(a.points.at(-1).watts, 160)
  assert.equal(a.points.at(-1).bpm, 137)
})
test('heart readings respect contact, packet length, FTMS optional fields and timeout', (t) => {
  assert.equal(decodeHeart(packet(6, 140)), 140)
  assert.equal(decodeHeart(packet(1, 145, 0)), 145)
  assert.equal(decodeHeart(packet(1, 145)), undefined)
  assert.equal(decodeHeart(packet(4, 135)), undefined)
  assert.equal(decodeHeart(packet(0, 255)), undefined)
  const data = decodeBike(packet(0xc4, 3, 0, 0, 180, 0, 202, 0, 180, 0, 0, 0, 0, 0, 0, 151))
  assert.deepEqual(data, { power: 202, cadence: 90, bpm: 151 })
  let now = 0
  t.mock.method(performance, 'now', () => now)
  const pulse = new Pulse()
  pulse.record(155)
  assert.equal(pulse.bpm, 155)
  now = 5100
  assert.equal(pulse.bpm, undefined)
})
test('summary uses valid heart readings and preserves missing data through FIT', async () => {
  const ride = new Ride(alpine())
  ride.tick(5, 180, 82, 75, 141)
  ride.tick(4, 0, 0, 75)
  ride.tick(4, 320, 100, 75, 163)
  const a = ride.finish()
  const stats = rideStats(a)
  assert.deepEqual(stats.power, [168, 320])
  assert.equal(stats.heart[1], 163)
  assert.ok(stats.heart[0] > 141 && stats.heart[0] < 163)
  assert.equal(stats.cadence[1], 100)
  const copy = await importFile(new File([encodeFit(a)], 'session.fit'))
  assert.deepEqual(
    copy.points.map((p) => p.bpm),
    a.points.map((p) => p.bpm),
  )
  assert.deepEqual(rideStats(copy).heart, stats.heart)
})
test('Strava heart data excludes null readings, missing metrics are not invented', () => {
  const a = fromStrava({
    ride: { id: '1', name: 'Group', start: 10000 },
    streams: {
      time: [0, 1, 2, 3],
      distance: [0, 4, 6, 12],
      heartrate: [120, null, 0, 160],
    },
  })
  const stats = rideStats(a)
  assert.deepEqual(stats.heart, [140, 160])
  assert.equal(stats.power, undefined)
  assert.equal(stats.cadence, undefined)
  assert.deepEqual(stats.speed, [14.4, 21.6])
})
test('photo milestones are spaced by time and distance, failures do not block saving', async () => {
  const roll = new RidePhotos(async (view) => {
    if (view === 'wide') throw Error('No image')
    return new Blob([view])
  })
  for (const [t, d] of [
    [0, 0],
    [9, 18],
    [10, 280],
    [40, 300],
    [45, 505],
    [70, 530],
    [100, 790],
  ])
    roll.automatic(t, d, 1000)
  roll.automatic(130, 1000, 1000, true)
  const shots = await roll.collect()
  assert.deepEqual(
    shots.map((s) => s.view),
    ['side', 'chase', 'side', 'chase'],
  )
  while (!roll.full) await roll.take('current', 140, 1000)
  assert.throws(() => roll.take('current', 140, 1000), /12 photos/)
})

test('Linux heart rate and trainer streams are independent', async (t) => {
  const { HeartMonitor } = await import('../src/heart.ts')
  const { Trainer } = await import('../src/trainer.ts')
  const trainer = new Trainer(() => assert.fail('Trainer disconnected'))
  const heart = new HeartMonitor()
  let source, lost
  t.mock.method(globalThis, 'fetch', async (url) => {
    assert.ok(url.startsWith('/api/ble/ride?'))
    return new Response(
      new ReadableStream({
        start(controller) {
          const sensor = url.includes('sensor=heart')
          if (sensor) source = controller
          controller.enqueue(
            new TextEncoder().encode(
              '{"id":"session"}\n{"ready":true}\n' +
                (sensor ? '{"heart":[6,147]}\n' : '{"data":[64,2,0,0,201,0,125]}\n'),
            ),
          )
        },
      }),
    )
  })
  try {
    await trainer.localConnect('trainer', 'KICKR')
    await heart.localConnect('strap', 'Chest strap', (reason) => {
      lost = reason
    })
    assert.equal(heart.bpm, 147)
    assert.equal(trainer.pulse.bpm, 125)
    source.enqueue(new TextEncoder().encode('{"heart":[4,147]}\n'))
    await new Promise((r) => setTimeout(r, 10))
    assert.equal(heart.bpm, undefined)
    source.close()
    await new Promise((r) => setTimeout(r, 10))
    assert.ok(lost)
    assert.equal(heart.name, '')
    assert.equal(trainer.power, 201)
    assert.equal(trainer.connected, true)
  } finally {
    heart.disconnect()
    trainer.disconnect()
  }
})
