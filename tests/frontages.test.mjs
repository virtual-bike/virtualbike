import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseEnvironment, parseTerrain } from '../src/geography.ts'
import { frontages } from '../src/frontages.ts'
import { readPng } from '../src/background.ts'

const env = (facadeAtlas, sidewalkM = 2.7) => ({
  kind: 'geographic',
  attribution: 'Local test',
  waterLevelM: -1000,
  sidewalkM,
  tiles: [{ path: 'ground.json', positionM: [0, 0, 0], radiusM: 40, facadeAtlas }],
})
const rectangle = [
  [6, 0],
  [6, -10],
  [13, -10],
  [13, 0],
]
const terrain = (frontUV, ring = rectangle) => ({
  x: 0,
  z: -10,
  step: 10,
  cols: 2,
  rows: 2,
  heights: [0, 0, 0, 0],
  buildings: [{ height: 5.25, ring, frontUV }],
})

test('photographic frontages use bounded local PNG atlases and rectangular UV regions', async () => {
  const ref = 'photos/atlas.png'
  assert.equal(parseEnvironment(env(ref)).tiles[0].facadeAtlas, ref)
  for (const path of ['../atlas.png', 'atlas.jpg', 'https://other.test/atlas.png'])
    assert.throws(() => parseEnvironment(env(path)))
  for (const width of [-1, 0.2, 7, NaN]) assert.throws(() => parseEnvironment(env(ref, width)))
  for (const uv of [
    [0, 0, 1],
    [1, 0, 0, 1],
    [0, 0, 1, 2],
    [0, 0, 1, NaN],
  ])
    assert.throws(() => parseTerrain(terrain(uv)))
  assert.throws(() => parseTerrain(terrain([0, 0, 1, 1], rectangle.slice(0, 3))))
  const header = Buffer.alloc(33)
  header.set(Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex'))
  header.writeUInt32BE(4097, 16)
  header.writeUInt32BE(100, 20)
  await assert.rejects(
    readPng(ref, async () => header),
    /Invalid/,
  )
})
test('a photo covers only the first wall with top-left UV origin and releases its bitmap', () => {
  let closed = 0
  const { buildings } = parseTerrain(terrain([0.25, 0, 0.75, 1]))
  const g = frontages(
    buildings,
    () => ({ edge: 3, y: 1 }),
    { close: () => closed++ },
    { tree() {} },
  )
  const [wall, shell] = g.children
  assert.equal(wall.geometry.getAttribute('position').count, 6)
  assert.deepEqual(
    [...wall.geometry.getAttribute('uv').array],
    [0.25, 1, 0.75, 1, 0.25, 0, 0.75, 1, 0.75, 0, 0.25, 0],
  )
  assert.ok(shell.geometry.getAttribute('position').count > 24)
  assert.equal(wall.material.depthWrite, true)
  assert.equal(wall.material.map.flipY, false)
  wall.material.map.dispose()
  assert.equal(closed, 1)
})
