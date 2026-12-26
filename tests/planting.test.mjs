import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Group, Vector3 } from 'three'
import { GroundCover, scatterVerge, selectGroundCover } from '../src/planting.ts'

function scatter(start, end, side = 1, reach = 2.1) {
  const points = []
  scatterVerge(start, end, side, reach, (...point) => points.push(point))
  return points.sort((a, b) => a[0] - b[0])
}

test('verge patches survive changes to chunk boundaries and avoid the road', () => {
  const run = scatter(-3.4, 132.6)
  assert.deepEqual(run, [...scatter(-3.4, 51.12), ...scatter(51.12, 132.6)])
  assert.notDeepEqual(run, scatter(-3.4, 132.6, -1))
  assert.deepEqual(scatter(0, 120, 1, 0.4), [])
  assert.ok(run.length > 300)
  for (const [s, d, , h, w] of run) {
    assert.ok(s >= -3.4 && s < 132.6)
    assert.ok(h > 0 && w > 0)
    assert.ok(d - w / 2 > 0 && d + w / 2 < 2.1)
  }
})

test('ground cover uses instanced 3D geometry with finite world bounds', () => {
  const plants = new GroundCover(),
    group = new Group()
  const run = scatter(120, 240, 1, 6)
  for (const [s, d, slot, h, w, a, light] of run)
    plants.add(new Vector3(d, 2, s), slot, h, w, a, light)
  plants.build(group)
  assert.ok(group.children.length >= 2 && group.children.length <= 5)
  let count = 0
  for (const mesh of group.children) {
    assert.equal(mesh.isInstancedMesh, true)
    assert.equal(mesh.material.map, null)
    mesh.computeBoundingBox()
    assert.ok(mesh.boundingBox.min.z > 110 && mesh.boundingBox.max.z < 250)
    assert.ok(mesh.geometry.attributes.position.count > 20)
    assert.ok(mesh.instanceMatrix.array.every(Number.isFinite))
    count += mesh.count
  }
  assert.ok(count >= run.length)
})

test('ground cover follows previews and camera changes without losing its original bounds', () => {
  const plants = new GroundCover(),
    group = new Group()
  for (const z of [-30, -5, 3, 20, 90]) plants.add(new Vector3(1, 0, z), 0, 1, 1, 0, 1)
  plants.build(group)
  const mesh = group.children[0],
    box = mesh.boundingBox.clone()
  function visible(z, eco = false, mode = 0) {
    selectGroundCover(mesh, new Vector3(0, 0, z), 0, eco, mode)
    return Array.from({ length: mesh.count }, (_, i) => mesh.instanceMatrix.array[16 * i + 14])
  }
  assert.deepEqual(visible(0), [-30, -5, 3])
  assert.deepEqual(visible(0, true), [3])
  assert.deepEqual(visible(0, false, 3), [-30, -5, 3, 20])
  assert.deepEqual(visible(220), [])
  assert.deepEqual(visible(90), [90])
  assert.deepEqual(visible(0), [-30, -5, 3])
  assert.ok(mesh.boundingBox.equals(box))
})
