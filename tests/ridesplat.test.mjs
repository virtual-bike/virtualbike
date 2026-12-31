import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { zipSync } from 'fflate'
import { openWorld, localWorld } from '../src/load.ts'
import { decodePage, openRideSplat } from '../src/ridesplat.ts'

const json = (x) => new TextEncoder().encode(JSON.stringify(x))
const fixture = async (file) =>
  JSON.parse(await readFile('examples/worlds/ridge/' + file + '.json', 'utf8'))
const lengthM = 2 * Math.hypot(200, 8)
function example() {
  return {
    version: 1,
    routeId: 'crossing',
    lengthM,
    loop: true,
    pages: [0, 1, 2].map((i) => ({
      path: 'rs/' + i + '.rsp',
      count: 1,
      positionM: [0, 0, -i * 100],
      rotation: [0, 0, 0, 1],
    })),
    spans: [
      { endM: 200, ids: [0, 1] },
      { endM: lengthM, ids: [0, 2] },
    ],
  }
}
function one() {
  const data = Buffer.alloc(73)
  data.write('RSP1')
  data.writeUInt32LE(1, 4)
  data.set([1, 2, 3, 255, 255, 128, 128, 128], 65)
  return data
}
async function files(index = example(), path = 'rs/index.json') {
  const world = await fixture('world')
  world.routes[0].rideSplat = path
  return {
    'world.json': json(world),
    'roads.json': json(await fixture('roads')),
    'rs/index.json': json(index),
    'rs/0.rsp': one(),
  }
}

test('route binding is lazy, carries grade and shares the far page over the lap seam', async () => {
  const calls = []
  const assets = await files()
  const choice = await openWorld(async (path) => {
    calls.push(path)
    return assets[path]
  })
  const ride = choice.routes[0].load()
  assert.equal(ride.gain, 8)
  assert.equal(await openRideSplat(choice.routes[2].load()), undefined)
  assert.deepEqual(calls, ['world.json', 'roads.json'])
  const corridor = await openRideSplat(ride)
  assert.deepEqual(corridor.at(199.999), { active: [0, 1], prefetch: [2] })
  assert.deepEqual(corridor.at(200), { active: [0, 2], prefetch: [1] })
  assert.deepEqual(corridor.at(lengthM), corridor.at(200))
  assert.equal(calls.length, 3)
  assert.equal((await corridor.read(0)).points.length, 32)
  await assert.rejects(corridor.read(3))
  assert.deepEqual(calls.slice(3), ['rs/0.rsp'])
})
test('small offline archive and open route keep a bounded final span', async () => {
  const assets = await files({ ...example(), layer: 'roadside', loop: false })
  const archive = new File([zipSync(assets)], 'ride.vbike')
  const c = (await localWorld([archive])).routes[0].load()
  const rs = await openRideSplat(c)
  assert.equal(rs.layer, 'roadside')
  assert.deepEqual(rs.at(lengthM).prefetch, [])
  assert.equal(new Float32Array((await rs.read(0)).points.buffer)[3], 1)
})
test('reject stale, unsafe, excessive and incomplete scenery without losing the course', async () => {
  for (const mutate of [
    (x) => x.version++,
    (x) => (x.routeId = 'return'),
    (x) => x.lengthM++,
    (x) => x.spans[1].endM--,
    (x) => (x.pages[0].path = '../bad.rsp'),
    (x) => (x.pages[0].path = 'https://outside/page.rsp'),
    (x) => (x.pages[0].rotation = [0, 0, 0, 0]),
    (x) => (x.spans[0].ids = [1, 1]),
    (x) => (x.spans[0].ids = [100]),
    (x) => x.pages.forEach((p) => (p.count = 900000)),
  ]) {
    const index = example()
    mutate(index)
    const assets = await files(index)
    const c = (await openWorld(async (p) => assets[p])).routes[0].load()
    await assert.rejects(openRideSplat(c), /Invalid RideSplat/)
    assert.equal(c.length, lengthM)
  }
  const unsafe = await files(example(), '../bad.json')
  assert.equal((await openWorld(async (p) => unsafe[p])).routes[0].load().rideSplat, undefined)
  for (const bytes of [
    one().subarray(0, 72),
    one().fill(0, 0, 4),
    one().fill(255, 8, 12),
    one().fill(128, 69),
  ])
    assert.throws(() => decodePage(bytes, 1))
})

test('the horizon opt-in only accepts one shared page covering the whole ride', async () => {
  const index = { ...example(), layer: 'horizon' }
  const load = async () => {
    const assets = await files(index)
    return openRideSplat((await openWorld(async (p) => assets[p])).routes[0].load())
  }
  await assert.rejects(load(), /Invalid RideSplat/)
  index.pages.length = 1
  index.spans = [{ endM: lengthM, ids: [0] }]
  const rs = await load()
  assert.equal(rs.layer, 'horizon')
  assert.deepEqual(rs.at(0), rs.at(lengthM))
  assert.deepEqual(rs.at(lengthM).prefetch, [])
})
