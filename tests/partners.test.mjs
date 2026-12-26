import { test } from 'node:test'
import assert from 'node:assert/strict'
import { laneOffset, RideGroup, replayAt, paceIndex, replayIndex } from '../src/group.ts'
import { Ride, encodeFit } from '../src/ride.ts'
import { alpine, geo } from '../src/world.ts'
import { fromStrava, importFile, activityFromReadings } from '../src/activities.ts'

test('recorded time interpolates distance, including stopped segments and end of replay', () => {
  const ride = { id: '42', name: 'Ride', start: 1700000000000, gain: 24 }
  const a = fromStrava({
    ride,
    streams: {
      distance: [120, 140, 140, 162],
      time: [0, 2, 5, 7],
      cadence: [78, 0, 83, 84],
      watts: [180, 0, 170, 160],
      latlng: [
        [48, 2],
        [48, 2.001],
        [48, 2.001],
        [48, 2.002],
      ],
    },
  })
  assert.equal(a.id, 'strava-42')
  assert.equal(a.avg, 100)
  assert.deepEqual(a.track[0], [2, 48, null])
  assert.equal(a.gain, 24)
  assert.deepEqual(replayAt(a, 1), { distance: 10, rpm: 78, finished: false })
  assert.deepEqual(replayAt(a, 3), { distance: 20, rpm: 0, finished: false })
  assert.equal(replayAt(a, 6).distance, 31)
  assert.equal(replayAt(a, 7).finished, true)
  const c = alpine(),
    group = new RideGroup(c)
  group.setReplay(a, c, 2)
  assert.equal(group.riders[replayIndex].distance, 20)
  group.advance(c, 7, 30, 75)
  assert.equal(group.riders[replayIndex].active, false)
  group.reset(c)
  assert.equal(group.riders[replayIndex].distance, 0)
})
test('an exported indoor FIT round trips without GPS and a broken CRC is rejected', async () => {
  const ride = new Ride(alpine())
  ride.tick(15, 190, 84, 73)
  const data = encodeFit(ride.finish())
  const file = () => new File([data], 'My ride.fit')
  const a = await importFile(file())
  assert.equal(a.track, undefined)
  assert.equal(a.name, 'My ride')
  assert.equal(a.avg, 190)
  assert.equal(a.points[0].rpm, 84)
  assert.ok(Math.abs(a.points.at(-1).distance - ride.distance) < 0.01)
  data[30] ^= 1
  await assert.rejects(() => importFile(file()), /Invalid FIT/)
})
test('reject unusable activity streams, preserve missing power and GPS-only distance', () => {
  const gps = activityFromReadings('Track', 'GPX', [
    { time: 0, lat: 0, lon: 0 },
    { time: 1000, lat: 0.001, lon: 0 },
  ])
  assert.equal(gps.hasPower, false)
  assert.equal(Math.round(gps.points.at(-1).distance), 111)
  assert.throws(() => activityFromReadings('Empty', 'TCX', [{ time: 0 }, { time: 2 }]))
  assert.throws(() => activityFromReadings('Broken', 'GPX', [{ time: 10 }, { time: 5 }]))
  assert.throws(() => fromStrava({ ride: {}, streams: {} }))
})
test('pacer shares rider physics, stays independent and stops advancing on pause', () => {
  const route = geo(
    'Flat',
    [
      [0, 0, 0],
      [0, 0.02, 0],
    ],
    'Test',
  )
  const ride = new Ride(route),
    group = new RideGroup(route)
  group.configure(3, 180, route, 0, 0)
  for (let i = 0; i < 300; i++) {
    ride.tick(0.05, 180, 82, 75)
    group.advance(route, ride.time, ride.distance, 75)
  }
  const pace = group.riders[paceIndex]
  assert.ok(Math.abs(pace.distance - ride.distance - 5) < 0.001)
  const before = pace.distance
  group.advance(route, ride.time, ride.distance, 75)
  assert.equal(pace.distance, before)
  group.configure(0, 280, route, ride.distance, ride.speed)
  assert.ok(!group.riders.slice(0, 3).some((r) => r.active))
  group.advance(route, ride.time + 10, ride.distance, 75)
  assert.ok(pace.distance > before)
  group.configure(0, 280, route, ride.distance, ride.speed, true)
  assert.equal(pace.distance, ride.distance + 5)
  assert.equal(ride.avg, 180)
})

test('faster and slower traffic pass the player in opposite orders', () => {
  const course = alpine(),
    ride = new Ride(course),
    group = new RideGroup(course)
  const [slow, , fast] = group.riders
  assert.ok(slow.distance > 0 && fast.distance < 0)
  let caught = false,
    passed = false
  for (let i = 0; i < 600; i++) {
    ride.tick(0.05, 180, 86, 75)
    group.advance(course, ride.time, ride.distance, 75)
    if (slow.distance < ride.distance) caught = true
    if (fast.distance > ride.distance) passed = true
  }
  assert.ok(caught && passed)
})

test('a full group has separated passing lines beside the player on both roads and shared paths', () => {
  const group = new RideGroup(alpine())
  for (const r of group.riders) {
    r.active = true
    r.distance = 33
  }
  for (const width of [3.4, 7.6]) {
    const offsets = group.riders.map((r) => laneOffset(r, width, 0, group.riders))
    offsets.push(Math.min(1.24, width * 0.225))
    offsets.sort((a, b) => a - b)
    offsets.forEach((x, i) => {
      assert.ok(Math.abs(x) < width / 2 - 0.25)
      if (i) assert.ok(x - offsets[i - 1] > 0.48)
    })
  }
})
