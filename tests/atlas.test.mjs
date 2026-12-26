import { test } from 'node:test'
import assert from 'node:assert/strict'
import { geo, alpine } from '../src/world.ts'
import { projection, terrarium, withScenery } from '../src/atlas.ts'

test('GPS projection round-trips both hemispheres, including the edges of adjacent tiles', () => {
  for (const [lon, lat] of [
    [-122.27, 47.5],
    [10, 60],
    [170, -44],
    [0, 0],
  ]) {
    const c = geo(
      'test',
      [
        [lon, lat, 10],
        [lon + 0.001, lat + 0.002, 19],
      ],
      'GPX',
    )
    const { xyz, local } = projection(c.origin)
    for (const zoom of [13, 14]) {
      const u = ((lon + 0.001 + 180) / 360) * 2 ** zoom
      const v =
        ((1 - Math.asinh(Math.tan(((lat + 0.002) * Math.PI) / 180)) / Math.PI) / 2) * 2 ** zoom
      const [x, z] = local(u, v, zoom)
      assert.ok(Math.abs(c.points[1].x - x) < 1e-6)
      assert.ok(Math.abs(c.points[1].z - z) < 1e-6)
      const projected = xyz(x, z, zoom)
      assert.ok(Math.abs(projected[0] - u) < 1e-8)
      assert.ok(Math.abs(projected[1] - v) < 1e-8)
      for (const i of [-1, 0, 1]) {
        const [a, b] = local(...xyz(i * 256 + 128, 128, zoom), zoom)
        assert.ok(Math.abs(a - (i * 256 + 128)) < 1e-6 && Math.abs(b - 128) < 1e-6)
      }
    }
  }
})
test('scenery selection preserves the road, cannot geolocate fictional scenes, and handles polar routes', () => {
  const c = geo(
    'test',
    [
      [1, 1, 0],
      [1, 1.001, 14],
    ],
    'GPX',
  )
  const live = withScenery(c, true)
  assert.equal(c.environment, undefined)
  assert.equal(live.points, c.points)
  assert.equal(live.gain, c.gain)
  assert.match(live.environment.attribution, /OpenFreeMap/)
  const regenerated = withScenery(live, false)
  assert.equal(regenerated.environment, undefined)
  assert.equal(regenerated.points, c.points)
  assert.ok(Number.isInteger(regenerated.scenerySeed))
  const fiction = alpine()
  assert.equal(withScenery(fiction, true), fiction)
  assert.throws(
    () =>
      withScenery(
        geo(
          'test',
          [
            [1, 86, 0],
            [1, 86.001, 14],
          ],
          'GPX',
        ),
        true,
      ),
    /85°/,
  )
})
test('Terrarium samples decode metres around sea level without losing the fractional channel', () => {
  const bytes = new Uint8ClampedArray([127, 254, 64, 255, 128, 0, 0, 255, 132, 100, 128, 255])
  assert.equal(terrarium(bytes, 0), -1.75)
  assert.equal(terrarium(bytes, 4), 0)
  assert.equal(terrarium(bytes, 8), 1124.5)
})
