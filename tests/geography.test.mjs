import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync, symlinkSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { localWorlds } from '../server/worlds.mjs'
import {
  parseEnvironment,
  backgroundAt,
  bridgeAt,
  parseTerrain,
  gradeTerrain,
  elevation,
  roadIndex,
} from '../src/geography.ts'
import { manifest } from '../src/world.ts'

const read = (name) => JSON.parse(readFileSync('examples/worlds/ridge/' + name + '.json'))
const environment = {
  kind: 'geographic',
  waterLevelM: 0,
  attribution: 'Synthetic',
  tiles: [{ path: 'terrain/0.json', positionM: [0, 0, -100], radiusM: 180 }],
}
const terrain = { x: -4, z: -104, step: 4, cols: 2, rows: 2, heights: [1, 2, 4, 5] }

test('geographic tiles preserve route grades and meet at shared grid vertices', () => {
  const data = read('world')
  data.environment = environment
  const c = manifest(data, read('roads')).routes[0].load()
  const nearest = roadIndex(c)
  assert.equal(nearest(0, -100).y, 4)
  assert.ok(nearest(0, -100).edge < 0)
  assert.ok(nearest(8, -100).edge > 0)
  const left = parseTerrain({ ...terrain })
  assert.equal(elevation(left, -2, -102), 3)
  const right = parseTerrain({ ...terrain, x: 0, heights: [2, 1, 5, 4] })
  const a = gradeTerrain(left, nearest),
    b = gradeTerrain(right, nearest)
  assert.equal(elevation(a, 0, -100), 3.84)
  assert.equal(elevation(a, 0, -102), elevation(b, 0, -102))
  assert.equal(c.gain, 8)
  assert.equal(elevation(left, 0, -100), 5)
  const afar = parseTerrain({ ...terrain, x: 250 })
  assert.deepEqual(gradeTerrain(afar, nearest).heights, afar.heights)
})
test('invalid geographic references and feature data fail before rendering', () => {
  assert.equal(parseEnvironment(undefined), undefined)
  for (const path of ['../road.json', 'x.glb', '/world.json', 'https://example.org/file.json']) {
    assert.throws(() =>
      parseEnvironment({ ...environment, tiles: [{ ...environment.tiles[0], path }] }),
    )
  }
  assert.throws(() => parseEnvironment({ ...environment, roadNames: [{ startM: -1, name: 'x' }] }))
  for (const fields of [
    { rows: 1 },
    { cols: 513 },
    { heights: [0, 0, NaN, 0] },
    { step: 0 },
    { trees: [[0, 1, Infinity]] },
    { water: [[[0, 1]]] },
    { buildings: [{ ring: [], height: 1 }] },
    {
      streets: [
        [
          [0, 1],
          [2, null],
        ],
      ],
    },
  ]) {
    assert.throws(() => parseTerrain({ ...terrain, ...fields }))
  }
})
test('local world library ignores incomplete builds and rejects private paths and symlinks', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'vbike-test-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  mkdirSync(join(root, 'demo'))
  mkdirSync(join(root, 'unfinished'))
  writeFileSync(join(root, 'demo/world.json'), JSON.stringify({ ...read('world'), environment }))
  writeFileSync(join(root, 'private.json'), '{}')
  symlinkSync(join(root, 'private.json'), join(root, 'demo/other.json'))
  const alias = join(root, 'library-link')
  symlinkSync(root, alias, 'dir')
  symlinkSync(join(root, 'demo'), join(root, 'redirect'), 'dir')
  const handler = localWorlds(alias)
  const run = (path) =>
    handler(
      '/api/worlds' + path,
      {},
      (_, data) => data,
      () => false,
    )
  assert.deepEqual(await run(''), [
    { id: 'demo', name: read('world').name, count: 3, geographic: true },
  ])
  for (const path of [
    '/demo/../private.json',
    '/demo/other.json',
    '/redirect/world.json',
    '/demo/.env.local',
    '/demo/secret.js',
    '/../demo/world.json',
  ]) {
    assert.equal(await run(path), false)
  }
})

test('bridge spans keep lower terrain below the road and reject reversed or overlapping spans', () => {
  const span = { startM: 80, endM: 120 }
  const env = parseEnvironment({ ...environment, bridges: [span] })
  assert.equal(bridgeAt(env, 79), undefined)
  assert.equal(bridgeAt(env, 80), span)
  assert.equal(bridgeAt(env, 120), undefined)
  const road = () => ({ edge: -3, s: 100, y: 16 })
  assert.equal(gradeTerrain(terrain, road, env).heights[0], 1)
  assert.equal(gradeTerrain(terrain, road).heights[0], 15.84)
  for (const bridges of [[span, span], [{ startM: 2, endM: 1 }], [{}], [{ startM: -1, endM: 1 }]]) {
    assert.throws(() => parseEnvironment({ ...environment, bridges }))
  }
})

test('offline land cover is a bounded grid and mapped water is opt-in', () => {
  const mapped = parseEnvironment({ ...environment, mappedWater: true })
  assert.equal(mapped.mappedWater, true)
  assert.throws(() => parseEnvironment({ ...environment, mappedWater: 1 }))
  const t = parseTerrain({ ...terrain, cover: [0, 4, 8, 10] })
  assert.deepEqual(t.cover, new Uint8Array([0, 4, 8, 10]))
  for (const cover of [[1], [0, 4, 11, 9], [0, -1, 0, 0], [0.5, 0, 1, 2]])
    assert.throws(() => parseTerrain({ ...terrain, cover }))
})

test('backgrounds follow the closest terrain tile and inherit the world setting', () => {
  const mountain = {
    kind: 'relief',
    path: 'relief.png',
    x: -50,
    z: -60,
    step: 60,
    baseM: 0,
    scaleM: 10,
    snowLineM: 1500,
  }
  const city = { kind: 'panorama', path: 'sky/city.png', yawDeg: 90 }
  const env = parseEnvironment({
    ...environment,
    background: mountain,
    tiles: [
      ...environment.tiles,
      { path: 'terrain/1.json', positionM: [0, 0, -300], radiusM: 180, background: city },
    ],
  })
  assert.equal(backgroundAt(env, 0, -195), mountain)
  assert.equal(backgroundAt(env, 0, -205), city)
  assert.equal(backgroundAt(env, 0, -500), mountain)
  assert.equal(backgroundAt(environment, 0, 0), undefined)
  for (const b of [
    null,
    {},
    { ...city, kind: 'video' },
    { ...city, path: '../bad.png' },
    { ...city, path: 'https://example.org/city.png' },
    { ...city, path: 'image.svg' },
    { ...city, yawDeg: Infinity },
    { ...mountain, step: 0 },
    { ...mountain, scaleM: 0 },
    { ...mountain, snowLineM: NaN },
  ]) {
    assert.throws(() => parseEnvironment({ ...environment, background: b }))
    assert.throws(() =>
      parseEnvironment({ ...environment, tiles: [{ ...environment.tiles[0], background: b }] }),
    )
  }
})

test('Washington surveys share one DEM with registered UTM origins and unchanged roads', async () => {
  const { openWorld } = await import('../src/load.ts')
  const example = read('world')
  const route = async (longitudeDeg, latitudeDeg, background, id = 'lake-washington-loop') => {
    const manifest = {
      ...example,
      id,
      environment: { ...environment, background },
      origin: { longitudeDeg, latitudeDeg, verticalDatum: 'NAVD88', heightM: 0 },
    }
    const choice = await openWorld(async (path) =>
      new TextEncoder().encode(JSON.stringify(path === 'world.json' ? manifest : read('roads'))),
    )
    return choice.routes[0].load()
  }
  const main = await route(-122.28447753001758, 47.62235559570322)
  const old = await route(-122.30205746680723, 47.639433805753995)
  const short = await route(-122.27437471560182, 47.56953751804902, undefined, 'lake-washington')
  const dem = main.environment.background
  const png = readFileSync('public/' + dem.path)
  assert.equal(png.readUInt32BE(16), 2048)
  assert.equal(png.readUInt32BE(20), 2048)
  assert.equal(png[25], 2)
  assert.equal(dem.inset.step, 20)
  assert.equal(dem.x + 1024 * dem.step, 0)
  assert.equal(old.environment.background.x - dem.x, 1338)
  assert.equal(old.environment.background.z - dem.z, 1886)
  assert.equal(short.environment.background.x - dem.x, -814)
  assert.equal(short.environment.background.z - dem.z, -5863)
  const custom = { kind: 'panorama', path: 'local.png' }
  const override = await route(-122.28447753001758, 47.62235559570322, custom)
  assert.deepEqual(override.environment.background, custom)
  assert.deepEqual(override.points, main.points)
  assert.equal((await route(-122.3, 47.7)).environment.background, undefined)
  for (const fields of [
    { rangeM: 0 },
    { rangeM: 1e7 },
    { inset: null },
    { inset: { ...dem.inset, step: 108 } },
    { inset: { ...dem.inset, scaleM: 0 } },
  ]) {
    assert.throws(() => parseEnvironment({ ...environment, background: { ...dem, ...fields } }))
  }
})
