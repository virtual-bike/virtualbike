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
    await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length), '')
  ).scene
}

test('the hands stay on the hoods and shoes follow the pedals throughout a full crank rotation', async () => {
  const root = new Group()
  const rider = await model('cyclist')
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
    assert.ok(riderSurface.point.distanceTo(bicycleSurface.point) < 0.003, part + ' misses the rider')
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
