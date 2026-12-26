import { test } from 'node:test'
import assert from 'node:assert/strict'
import { alpine, coast, geo } from '../src/world.ts'
import { landform } from '../src/landform.ts'

test('offline shorelines follow the authored coast and GPS elevation alone never indicates a beach', () => {
  const ride = coast()
  assert.equal(landform(ride, 0), 'city')
  assert.equal(landform(ride, 900), 'beach')
  assert.equal(landform(ride, 2500), 'cliff')
  assert.ok(ride.length > 5000 && ride.length < 5050)
  const lake = alpine()
  const districts = new Set(lake.points.map((p) => landform(lake, p.s)))
  for (const name of ['meadow', 'forest', 'beach', 'cliff', 'city']) assert.ok(districts.has(name))
  const flat = geo(
    'flat',
    [
      [0, 0, 0],
      [0, 0.01, 0],
    ],
    'GPX',
  )
  const climb = geo(
    'climb',
    [
      [0, 0, 0],
      [0, 0.01, 150],
    ],
    'GPX',
  )
  assert.equal(landform(flat, 500), 'meadow')
  assert.equal(landform(climb, 500), 'cliff')
})
