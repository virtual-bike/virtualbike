import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { Group, MeshStandardMaterial, Raycaster, Vector3 } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import { rigCyclist } from '../src/rider.ts'

// Exercise the shipped skeleton and bike meshes without needing a browser's texture decoder.
async function model(name) {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
  loader.register(() => ({
    name: 'skip-textures',
    loadMaterial: async () => new MeshStandardMaterial(),
  }))
  const bytes = fs.readFileSync('public/art/' + name + '.glb')
  return (
    await loader.parseAsync(
      bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length),
      '',
    )
  ).scene
}

test('the hands stay on the hoods and shoes follow the pedals throughout a full crank rotation', async () => {
  const root = new Group()
  const rider = await model('racer')
  const bike = await model('road-bicycle')
  const pose = rigCyclist(root, rider, bike)
  const at = (name) => root.getObjectByName(name).getWorldPosition(new Vector3())
  const relative = (target, anchor) => root.getObjectByName(anchor).worldToLocal(at(target))
  // Check real mesh surfaces before tracking the rigid contacts around a crank revolution.
  pose(0, 0)
  function checkContact(origin, part) {
    const riderSurface = new Raycaster(origin, new Vector3(0, 1, 0)).intersectObject(
      rider.getObjectByName('cyclist'),
      false,
    )[0]
    const bicycleSurface = new Raycaster(
      origin.clone().add(new Vector3(0, 0.15, 0)),
      new Vector3(0, -1, 0),
    ).intersectObject(bike.getObjectByName(part), true)[0]
    assert.ok(riderSurface && bicycleSurface, part + ' has no contact surface')
    assert.ok(
      riderSurface.point.distanceTo(bicycleSurface.point) < 0.003,
      part + ' misses the rider',
    )
  }
  for (const side of ['L', 'R']) {
    const sign = side === 'L' ? -1 : 1
    checkContact(new Vector3(0.21 * sign, 0.86, -0.55), 'handlebar_mesh')
    const spindle = at('pedal_' + side)
    spindle.x += 0.04 * sign
    checkContact(spindle, 'pedal_' + side)
  }
  const offsets = new Map()
  for (let i = 0; i <= 72; i++) {
    root.position.set(i * 0.5, i * 0.04, -i)
    root.rotation.set(0.08, i * 0.02, 0.17)
    root.updateMatrixWorld()
    pose((Math.PI * i) / 36, i)
    for (const side of ['L', 'R']) {
      for (const [joint, anchor] of [
        ['hand_' + side, 'handlebar_mesh'],
        ['foot_' + side, 'pedal_' + side],
        ['toe_' + side, 'pedal_' + side],
      ]) {
        const offset = relative(joint, anchor)
        if (!i) offsets.set(joint, offset)
        assert.ok(offset.distanceTo(offsets.get(joint)) < 0.001, joint + ' drifted at step ' + i)
      }
    }
  }
})

test('the fitted kit keeps a complete skin and replaces the stock helmet', async () => {
  const root = new Group()
  const modelScene = await model('racer')
  const rider = modelScene.getObjectByName('cyclist')
  const pose = rigCyclist(root, modelScene, await model('road-bicycle'))
  pose(0.69, 3)
  const { position, normal, skinIndex, skinWeight, fit } = rider.geometry.attributes
  assert.ok(position.count > 20000)
  for (const attribute of [normal, skinIndex, skinWeight, fit])
    assert.equal(attribute.count, position.count)
  for (let i = 0; i < position.count; i++) {
    let sum = 0
    for (let j = 0; j < 4; j++) {
      assert.ok(skinIndex.getComponent(i, j) < rider.skeleton.bones.length)
      sum += skinWeight.getComponent(i, j)
    }
    assert.ok(Math.abs(sum - 1) < 1e-5)
  }
  for (const i of rider.geometry.index.array) {
    assert.ok(i < position.count)
    assert.notEqual(fit.getW(i), 6)
  }
  const helmet = modelScene.getObjectByName('head').children.filter((c) => c.isMesh)
  assert.ok(helmet.some((m) => m.material.isShaderMaterial))
  for (const item of helmet) {
    item.geometry.computeBoundingSphere()
    assert.ok(Number.isFinite(item.geometry.boundingSphere.radius))
  }
})

test('the bike shares vertices across views and restores the original side geometry', async () => {
  const { MeshoptSimplifier } = await import('meshoptimizer/meshopt_simplifier.module.js')
  const { bikeDetail } = await import('../src/rider.ts')
  await MeshoptSimplifier.ready
  const bike = await model('road-bicycle')
  const body = bike.getObjectByName('body')
  const geometry = body.geometry,
    original = geometry.index
  const athlete = (await model('racer')).getObjectByName('cyclist')
  const full = athlete.geometry.index
  const change = bikeDetail(bike, athlete)
  change(false)
  assert.ok(athlete.geometry.index.count < full.count / 2)
  const reduced = geometry.index
  assert.ok(reduced.count < original.count)
  assert.equal(reduced.count % 3, 0)
  for (const i of reduced.array) assert.ok(i < geometry.attributes.position.count)
  change(true)
  assert.equal(geometry.index, original)
  assert.equal(athlete.geometry.index, full)
  change(false)
  assert.equal(geometry.index, reduced)
})

test('rocking and descending preserve hand and foot contacts through transitions', async () => {
  const root = new Group()
  const bike = await model('road-bicycle')
  const pose = rigCyclist(root, await model('racer'), bike)
  const at = (name) => root.getObjectByName(name).getWorldPosition(new Vector3())
  const offsets = new Map()
  pose(0, 0)
  const seat = at('hips').y
  const head = at('head').y
  for (const [standing, tuck] of [
    [0, 0],
    [1, 0],
    [0.4, 0.6],
    [0, 1],
  ]) {
    for (let i = 0; i < 36; i++) {
      pose((i * Math.PI) / 18, i, { standing, tuck })
      if (standing === 1) {
        assert.ok(at('hips').y > seat + 0.02)
        if (i === 0) assert.ok(bike.rotation.z < -0.08)
        if (i === 18) assert.ok(bike.rotation.z > 0.08)
      }
      if (tuck === 1) assert.ok(at('head').y < head - 0.09)
      for (const side of ['L', 'R']) {
        for (const part of ['hand', 'foot', 'toe']) {
          const key = part + '_' + side
          const anchor = part === 'hand' ? 'handlebar_mesh' : 'pedal_' + side
          const p = root.getObjectByName(anchor).worldToLocal(at(key))
          if (!offsets.has(key)) offsets.set(key, p)
          assert.ok(p.distanceTo(offsets.get(key)) < 0.001, key)
        }
      }
    }
  }
})

test('frame paint leaves fittings and other riders untouched', async () => {
  const { framePaint } = await import('../src/cyclist-rig.ts')
  const bike = await model('road-bicycle')
  const other = bike.clone()
  const stock = other.getObjectByName('body')
  const paint = framePaint(bike)
  const body = bike.getObjectByName('body')
  const coat = bike.getObjectByName('frame-paint')
  paint('#bf0451')
  assert.equal(coat.material.color.getHexString(), 'bf0451')
  assert.equal(body.material, stock.material)
  assert.equal(stock.material.color.getHexString(), 'ffffff')
  assert.deepEqual(
    [...coat.geometry.index.array, ...body.geometry.index.array],
    [...stock.geometry.index.array],
  )
  assert.equal(Math.max(...coat.geometry.index.array), 2323)
  assert.ok(body.geometry.index.array.every((i) => i >= 2324))
  assert.equal(other.getObjectByName('frame-paint'), undefined)
})
