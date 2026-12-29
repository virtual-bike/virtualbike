import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Session } from '../native/session.ts'
import { alpine } from '../src/world.ts'
import { Ride } from '../src/ride.ts'

test('native simulation follows the shared Ride model and pauses cleanly', () => {
  const c = alpine(),
    s = new Session(c),
    ref = new Ride(c)
  for (let i = 0; i < 100; i++) {
    s.tick(0.05)
    ref.tick(0.05, 180, 82.5, 75)
  }
  assert.equal(s.ride.distance, ref.distance)
  assert.equal(s.ride.speed, ref.speed)
  const angle = s.angle
  s.key('Space')
  s.tick(0.1)
  assert.equal(s.angle, angle)
  assert.equal(s.ride.time, ref.time)
  s.key('KeyC')
  assert.equal(s.firstPerson, true)
  s.key('Space')
  s.tick(10)
  assert.ok(s.ride.time - ref.time < 0.201)
})
test('native course seeks clamp to the route and reset ride telemetry', () => {
  const c = alpine(),
    s = new Session(c, -1)
  s.key('ArrowLeft')
  assert.equal(s.ride.distance, 0)
  s.key('ArrowRight')
  s.key('PageUp')
  assert.equal(s.ride.distance, 1100)
  s.key('End')
  assert.equal(s.ride.distance, c.length - 1000)
  s.key('PageUp')
  assert.ok(s.finished)
  s.tick(0.1)
  assert.equal(s.ride.time, 0)
  s.key('KeyR')
  assert.equal(s.ride.distance, 0)
  assert.equal(s.ride.points.length, 0)
  for (let i = 0; i < 99; i++) s.key('ArrowDown')
  assert.equal(s.watts, 0)
  for (let i = 0; i < 99; i++) s.key('ArrowUp')
  assert.equal(s.watts, 1200)
})

test('native range loading rejects stale tiles and reuses plant and DEM buffers', async () => {
  const { scenery } = await import('../native/scenery.ts')
  const { MeshStandardMaterial } = await import('three/webgpu')
  const mat = new MeshStandardMaterial()
  const palette = {
    trees: [],
    grass: mat,
    road: mat,
    yellow: mat,
    white: mat,
    plants: mat,
    leaf: mat,
    mountain: mat,
  }
  const c = alpine()
  c.points = [0, 1000].map((s) => ({ x: 0, y: 1, z: -s, s, grade: 0, width: 7, gravel: false }))
  c.length = 1000
  c.environment = {
    mappedWater: true,
    waterLevelM: -100,
    tiles: [
      { positionM: [0, 0, 0], radiusM: 32, path: 'first.json' },
      { positionM: [0, 0, -900], radiusM: 32, path: 'last.json' },
    ],
  }
  const calls = []
  const deferred = Promise.withResolvers()
  const read = async (path) => {
    calls.push(path)
    if (path === 'first.json') await deferred.promise
    return { x: -5, z: -905, rows: 2, cols: 2, step: 10, heights: [1, 1, 1, 1] }
  }
  const scene = scenery(
    c,
    palette,
    read,
    { width: 2, height: 2, x: 0, z: 0, step: 100, scaleM: 1, baseM: 0 },
    new Uint8Array(8),
  )
  const start = scene.update(0)
  await scene.update(900)
  const count = scene.group.children.length
  deferred.resolve()
  await start
  assert.equal(scene.group.children.length, count)
  const meshes = []
  scene.group.traverse((o) => {
    if (o.isInstancedMesh || o.userData.threeRTTraced === false) meshes.push(o)
  })
  const dem = meshes.find((o) => o.userData.threeRTTraced === false)
  const version = dem.geometry.attributes.position.version
  await scene.update(928)
  await scene.update(710)
  assert.deepEqual(calls, ['first.json', 'last.json'])
  assert.ok(dem.geometry.attributes.position.version > version)
  for (const mesh of meshes) assert.equal(scene.group.getObjectById(mesh.id), mesh)
  scene.dispose()
  mat.dispose()
})
