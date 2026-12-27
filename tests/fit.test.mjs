import { test } from 'node:test'
import assert from 'node:assert/strict'
import FitParser from 'fit-file-parser'
import { encodeFit } from '../src/fit.ts'
import { Ride } from '../src/ride.ts'
import { CyclingPower } from '../src/trainer.ts'
import { alpine, geo, locate, manifest } from '../src/world.ts'

const parse = (file) =>
  new FitParser({ force: false, mode: 'list', speedUnit: 'm/s', lengthUnit: 'm' }).parseAsync(
    file.buffer,
  )
const track = [
  [-122.3, 47.6, 10],
  [-122.3, 47.601, 16],
  [-122.295, 47.606, 2],
  [-122.28, 47.606, 2],
]

test('FIT carries GPS, elevation, grade, sensors, balance and a virtual cycling session', async () => {
  const ride = new Ride(geo('Lakeside', track, 'GPX'))
  const right = (percent) => ({ percent, right: true })
  ride.tick(40, 200, 90, 75, 140, { balance: right(52), target: 200 })
  ride.tick(20, 300, 95, 75, 155, { balance: right(49), target: 300 })
  ride.tick(5.2, 0, 0, 75)
  const activity = ride.finish()
  const fit = await parse(encodeFit(activity))
  assert.equal(fit.file_ids[0].type, 'activity')
  const [session] = fit.sessions
  assert.equal(session.sport, 'cycling')
  assert.equal(session.sub_sport, 'virtual_activity')
  assert.equal(session.max_power, 300)
  assert.equal(session.max_heart_rate, 155)
  assert.equal(session.total_ascent, Math.round(ride.gain))
  assert.ok(session.normalized_power > session.avg_power)
  assert.ok(session.total_descent > 0)
  assert.ok(Math.abs(session.total_distance - ride.distance) < 0.01)

  const { records } = fit
  assert.equal(new Set(records.map((r) => +new Date(r.timestamp))).size, records.length)
  assert.ok(Math.abs(records[0].position_lat - 47.6) < 1e-6)
  assert.ok(Math.abs(records[0].position_long + 122.3) < 1e-6)
  assert.equal(records[0].altitude, Math.round(activity.points[0].height * 5) / 5)
  assert.ok(Math.abs(records[5].grade - activity.points[5].grade) < 0.01)
  assert.equal(records[5].power, 200)
  assert.equal(records[5].cadence, 90)
  assert.equal(records[5].heart_rate, 140)
  assert.equal(records[5].target_power, 200)
  assert.deepEqual(records[5].left_right_balance, { value: 52, right: true })
  // Missing readings stay missing after the sensors stop.
  assert.equal(records.at(-1).heart_rate, undefined)
  assert.equal(records.at(-1).left_right_balance, undefined)
})

test('rides saved before GPS support still export', async () => {
  const ride = new Ride(alpine())
  ride.tick(5, 180, 80, 75)
  const old = ride.finish()
  old.points = old.points.map(({ t, watts, rpm, speed, distance, height }) => ({
    t,
    watts,
    rpm,
    speed,
    distance,
    height,
  }))
  const fit = await parse(encodeFit(old))
  assert.equal(fit.records.length, 6)
  assert.equal(fit.records[0].position_lat, undefined)
  assert.equal(fit.sessions[0].start_position_lat, undefined)
})

test('positions follow imported tracks, published grids and a fictional ocean', () => {
  const c = geo('Lakeside', track, 'GPX')
  c.points.forEach((p, i) => {
    const [lon, lat] = locate(c, p)
    assert.ok(Math.abs(lon - track[i][0]) < 1e-9 && Math.abs(lat - track[i][1]) < 1e-9)
  })
  assert.deepEqual(locate(alpine(), { x: 0, z: 0 }), [-120, -15])
  const world = (verticalDatum) =>
    manifest(
      {
        formatVersion: '0.1',
        name: 'A',
        origin: { longitudeDeg: -122.28447753, latitudeDeg: 47.6223555957, verticalDatum },
        routes: [{ id: 'a', name: 'A', steps: [{ edge: 'e', reverse: false }] }],
      },
      {
        nodes: { a: [0, 0, 0], b: [0, 0, -20] },
        edges: {
          e: {
            from: 'a',
            to: 'b',
            widthM: 7,
            samples: [
              [0, 0, 0, 0],
              [20, 0, 0, -20],
            ],
          },
        },
      },
    ).routes[0].load()
  // Expected values from PROJ, 8 km east and 12 km north of the origin.
  for (const [datum, lon, lat] of [
    ['NAVD88', -122.17632, 47.729603],
    ['EGM', -122.17783, 47.730235],
  ]) {
    const [x, y] = locate(world(datum), { x: 8000, z: -12000 })
    assert.ok(Math.abs(x - lon) < 1e-4 && Math.abs(y - lat) < 1e-4, `${datum} ${x} ${y}`)
  }
})

test('pedal balance keeps the side the sensor reports', () => {
  const read = (flags, share) =>
    new CyclingPower().read(new DataView(Uint8Array.of(flags, 0, 200, 0, share).buffer), 0).balance
  assert.deepEqual(read(3, 96), { percent: 52, right: true })
  assert.deepEqual(read(1, 96), { percent: 48, right: false })
  assert.equal(read(1, 255), undefined)
  assert.equal(read(0, 96), undefined)
})
