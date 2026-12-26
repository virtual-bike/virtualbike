import { test } from 'node:test'
import assert from 'node:assert/strict'
import { bakeLook, cubeSize as n, readLook } from '../src/film.ts'

test('missing and invalid camera filters use Cinema', () => {
  assert.equal(readLook(null), 'Cinema')
  assert.equal(readLook('toString'), 'Cinema')
  assert.equal(readLook('Classic'), 'Classic')
  assert.equal(readLook('Natural'), 'Natural')
})

for (const look of ['Natural', 'Cinema']) {
  test(
    look + ' maps dark to bright scene values monotonically with headroom for highlights',
    () => {
      const cube = bakeLook(look)
      assert.equal(cube.length, n ** 3 * 4)
      function rgb(r, g, b) {
        const k = 4 * (r + n * (g + n * b))
        return Array.from(cube.slice(k, k + 3))
      }
      let prev = [0, 0, 0]
      for (let i = 0; i < n; i++) {
        const gray = rgb(i, i, i)
        assert.ok(gray.every((channel, j) => channel >= prev[j]))
        if (look === 'Natural') assert.equal(new Set(gray).size, 1)
        prev = gray
      }
      // Scene white is near slice 25. Brighter lights should stay distinct.
      assert.ok(rgb(25, 25, 25).every((channel, j) => channel + 10 < prev[j]))
      assert.ok(rgb(20, 0, 0)[0] > rgb(20, 0, 0)[2])
      assert.ok(rgb(0, 0, 20)[2] > rgb(0, 0, 20)[0])
    },
  )
}
