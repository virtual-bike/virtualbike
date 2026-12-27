import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  ridingWidth,
  laneOffset,
  RideGroup,
  replayAt,
  paceIndex,
  replayIndex,
} from '../src/group.ts'
import { Ride } from '../src/ride.ts'
import { encodeFit } from '../src/fit.ts'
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
test('an exported FIT round trips with its GPS track and a broken CRC is rejected', async () => {
  const ride = new Ride(alpine())
  ride.tick(15, 190, 84, 73)
  const data = encodeFit(ride.finish())
  const file = () => new File([data], 'My ride.fit')
  const a = await importFile(file())
  assert.equal(a.track.length, 16)
  assert.deepEqual(a.track[0].slice(0, 2).map(Math.round), [-120, -15])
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

test('a pass keeps the outside rider steady and turns the bikes along their paths', () => {
  for (const watts of [180, 300, 480]) {
    const c = alpine(),
      ride = new Ride(c),
      group = new RideGroup(c)
    group.configure(3, 205, c, 0, 0)
    const outside = group.riders[0].offset
    let turned = false,
      leaned = false
    for (let i = 0; i < 1200; i++) {
      ride.tick(0.05, watts, 84, 75)
      group.advance(c, ride.time, ride.distance, 75)
      assert.equal(group.riders[0].offset, outside)
      for (const r of group.riders) {
        if (!r.active) continue
        const dx = r.offset - r.previousOffset
        assert.ok(Math.abs(dx) <= 0.55 * 0.05 + 1e-6)
        assert.ok(Math.abs(r.steering) <= Math.atan(0.13) + 1e-6)
        assert.ok(Math.abs(r.lean) < 0.08)
        if (Math.abs(dx) > 0.001) {
          assert.equal(Math.sign(r.steering), Math.sign(dx))
          turned = true
        }
        if (Math.abs(r.lean) > 0.003) leaned = true
        if (Math.abs(r.distance - ride.distance) < 1.75) assert.ok(Math.abs(r.offset - 1.24) > 0.65)
        // When a distant rider is recycled, no rendered frame crosses the player.
        assert.ok(Math.abs(r.distance - r.previous) < 2)
      }
    }
    assert.ok(turned && leaned)
    const paused = structuredClone(group.riders)
    group.advance(c, ride.time, ride.distance, 75)
    assert.deepEqual(group.riders, paused)
  }
})

test('lines taper before a narrow path and open gradually after leaving it', () => {
  const course = alpine()
  for (const p of course.points) if (p.s >= 100 && p.s <= 160) p.width = 3.4
  assert.ok(ridingWidth(course, 80) < ridingWidth(course, 20))
  assert.ok(ridingWidth(course, 180) < ridingWidth(course, 230))
  for (let s = 0; s < 230; s++) {
    assert.ok(Math.abs(ridingWidth(course, s) - ridingWidth(course, s + 1)) < 0.071)
  }
  const group = new RideGroup(course)
  const ride = new Ride(course)
  group.configure(3, 205, course, 0, 0)
  while (ride.distance < 230) {
    ride.tick(0.05, 350, 85, 75)
    group.advance(course, ride.time, ride.distance, 75)
    for (const r of group.riders) {
      if (!r.active) continue
      assert.ok(Math.abs(r.offset - r.previousOffset) <= 0.55 * 0.05 + 0.00001)
      if (r.distance >= 100 && r.distance < 160) assert.ok(Math.abs(r.offset) <= 1.38)
    }
  }
})
