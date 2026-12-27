import { test } from 'node:test'
import assert from 'node:assert/strict'
import { powerZone, zoneWatts } from '../src/zones.ts'

test('FTP splits power into six zones at 60, 76, 90, 105 and 119%', () => {
  const zone = (watts) => powerZone(watts, 200) + 1
  assert.deepEqual(
    [0, 118, 120, 151, 152, 179, 180, 209, 210, 237, 238, 900].map(zone),
    [1, 1, 2, 3, 3, 4, 4, 5, 5, 6, 6, 6],
  )
  // Settings must list the same limits as the graph, with no gap or overlap.
  for (const ftp of [97, 200, 233, 251, 400]) {
    let next = 0
    zoneWatts(ftp).forEach(([from, to], i) => {
      assert.equal(from, next)
      assert.equal(powerZone(from, ftp), i)
      if (to !== Infinity) assert.equal(powerZone(to, ftp), i)
      next = to + 1
    })
  }
})
