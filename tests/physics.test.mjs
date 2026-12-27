import assert from 'node:assert/strict'
import test from 'node:test'
import { advance } from '../server/races.mjs'
import { paceIndex, RideGroup } from '../src/group.ts'
import { Ride, roadSpeed } from '../src/ride.ts'
import { raceCourse } from '../src/race-course.ts'
import { alpine, geo } from '../src/world.ts'

test('road forces project weight onto the slope and blend riding postures', () => {
  const step = 0.05
  const mass = 84
  for (const [grade, speed, watts, area] of [
    [0, 10, 180, 0.335], // seated
    [10, 5, 300, 0.45], // standing climb
    [-20, 20, 0, 0.27], // downhill tuck
    [-6, 14, 180, 0.3025], // halfway into a tuck
  ]) {
    const angle = Math.atan(grade / 100)
    const gravity = 9.81 * Math.sin(angle)
    const rolling = 0.004 * 9.81 * Math.cos(angle)
    const aero = (0.5 * 1.225 * area * speed ** 2) / mass
    const expected = speed + step * ((0.97 * watts) / speed / mass - gravity - rolling - aero)
    const actual = roadSpeed(speed, { grade }, watts, 75, step)
    assert.ok(Math.abs(actual - expected) < 1e-9)
    assert.ok(roadSpeed(speed, { grade, gravel: true }, watts, 75, step) < actual)
  }
})

// Identical 10% descents with a single sparse GPS waypoint at the turn.
function descent(bend) {
  return geo(
    'Descent',
    [[0, 0, 100], [0, 0.003, 66.64], bend ? [0.003, 0.003, 33.28] : [0, 0.006, 33.28]],
    'GPX',
  )
}

test('braking starts on the approach to a sharp corner and releases on exit', () => {
  function run(course) {
    const ride = new Ride(course)
    const apex = course.points[1].s
    return [-120, -35, 0, 100].map((offset) => {
      while (ride.distance < apex + offset && ride.time < 120) {
        const speed = ride.speed
        ride.tick(0.05, 180, 80, 75)
        assert.ok(ride.speed >= speed - 2.65 * 0.05)
      }
      assert.ok(ride.distance >= apex + offset)
      return ride.speed
    })
  }
  const straight = run(descent(false))
  const turn = run(descent(true))
  assert.equal(turn[0], straight[0])
  assert.ok(turn[1] < straight[1] - 2)
  assert.ok(turn[2] < 6 && straight[2] > 18)
  assert.ok(turn[3] > turn[2] + 6)
  const gravel = descent(true)
  for (const p of gravel.points) p.gravel = true
  assert.ok(run(gravel)[2] < turn[2])
})

test('a slight bend across the heading wrap stays fast on a straight descent', () => {
  const route = geo(
    'Southbound',
    [
      [0, 0, 100],
      [0.000001, -0.003, 66.64],
      [0, -0.006, 33.28],
    ],
    'GPX',
  )
  const ride = new Ride(route)
  ride.tick(40, 180, 80, 75)
  const crossing = ride.points.find((p) => p.distance >= route.points[1].s)
  assert.ok(crossing.speed > 18)
})

test('race, solo rider and pacer follow the same braking profile', () => {
  const route = descent(true)
  const ride = new Ride(route)
  const group = new RideGroup(route)
  group.configure(0, 180, route, 0, 0)
  const pacer = group.riders[paceIndex]
  pacer.distance = 0
  const data = { distance: 0, speed: 0, watts: 180, work: 0, gain: 0, finish: null }
  const player = { kg: 75, seen: 0, data }
  const room = { route, start: 0, elapsed: 0, players: [player] }
  for (let now = 50; now <= 40000; now += 50) {
    player.seen = now
    advance(room, now)
    ride.tick(0.05, 180, 80, 75)
    group.advance(route, ride.time, ride.distance, 75)
    for (const rider of [data, pacer]) {
      assert.ok(Math.abs(rider.speed - ride.speed) < 1e-6)
      assert.ok(Math.abs(rider.distance - ride.distance) < 1e-6)
    }
  }
  assert.ok(ride.distance > route.points[1].s)
})

test('Lake Aurora keeps short ramps, a gentle sprint and a controlled descent', async () => {
  const course = alpine()
  const grades = course.points.map((p) => Math.abs(p.grade))
  assert.ok(grades.filter((g) => g <= 8).length / grades.length > 0.95)
  assert.ok(Math.max(...grades) > 8 && Math.max(...grades) < 10)
  assert.ok(course.length > 12750 && course.length < 12850)
  const sprint = await raceCourse('sprint')
  assert.ok(sprint.points.every((p) => Math.abs(p.grade) < 1.5))
  const ride = new Ride(course)
  ride.tick(4000, 180, 80, 75)
  assert.equal(ride.distance, course.length)
  const peak = ride.finish().peakSpeed * 3.6
  assert.ok(peak > 65 && peak < 75)
  const bend = ride.points.find((p) => p.distance >= 11345)
  assert.ok(bend.speed * 3.6 < 56)
})
