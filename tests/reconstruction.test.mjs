import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { reconstruction } from '../src/splats/reconstruction.ts'

test('KITTI splats project forward in camera space and sort far to near', () => {
  const records = new Uint8Array(32 * 4)
  const floats = new Float32Array(records.buffer)
  for (const [i, z] of [6, 15, -4, 2].entries()) {
    floats[i * 8 + 2] = z
    floats.fill(i === 3 ? 5 : 0.05, i * 8 + 3, i * 8 + 6)
    records.set([255, 0, 0, 255, 255, 128, 128, 128], i * 32 + 24)
  }
  const street = reconstruction(records)
  const camera = new T.PerspectiveCamera(50, 2, 0.1, 250)
  const canvas = { width: 1280, height: 640 }
  assert.equal(street.update(camera, canvas, false), 2)
  const ids = street.mesh.geometry.getAttribute('pointId')
  assert.deepEqual(Array.from(ids.array.slice(0, 2)), [1, 0])
  camera.position.z = -10
  assert.equal(street.update(camera, canvas, true), 1)
  assert.equal(ids.getX(0), 1)
})

test('horizon draws in world coordinates beyond the camera far plane and releases its texture', () => {
  const records = new Uint8Array(4 * 32)
  const floats = new Float32Array(records.buffer)
  for (const [i, z] of [-10000, -500, 500, -10].entries()) {
    floats[8 * i + 2] = z
    floats.fill(16, 8 * i + 3, 8 * i + 6)
    records.set([1, 2, 3, 220, 255, 128, 128, 128], 32 * i + 24)
  }
  const layer = reconstruction(records, true)
  const camera = new T.PerspectiveCamera(55, 2, 0.08, 3400)
  const canvas = { width: 1024, height: 512 }
  const scene = new T.Scene()
  scene.add(layer.mesh)
  assert.equal(layer.update(camera, canvas, false), 2)
  assert.deepEqual([...layer.mesh.geometry.getAttribute('pointId').array.slice(0, 2)], [0, 1])
  const ids = layer.mesh.geometry.getAttribute('pointId')
  const version = ids.version
  camera.position.x += 0.2
  assert.equal(layer.update(camera, canvas, false), 2)
  assert.equal(ids.version, version)
  camera.rotation.y = Math.PI
  assert.equal(layer.update(camera, canvas, false), 1)
  assert.equal(ids.getX(0), 2)
  let released = false
  layer.mesh.material.uniforms.points.value.addEventListener('dispose', () => {
    released = true
  })
  layer.dispose()
  assert.equal(released, true)
  assert.equal(scene.children.length, 0)
})

test('roadside respects page transforms, rider depth and both fade limits', () => {
  const records = new Uint8Array(5 * 32)
  const floats = new Float32Array(records.buffer)
  for (const [i, z] of [7, 8, 50, 72, -9].entries()) {
    floats[8 * i + 2] = z
    floats.fill(0.1, 8 * i + 3, 8 * i + 6)
    records.set([40, 65, 255, 255, 255, 128, 128, 128], 32 * i + 24)
  }
  const layer = reconstruction(records, 'roadside')
  layer.mesh.quaternion.set(1, 0, 0, 0)
  const camera = new T.PerspectiveCamera(57, 2, 0.08, 3400)
  assert.equal(layer.update(camera, { width: 1280, height: 640 }, false), 2)
  assert.deepEqual([...layer.mesh.geometry.getAttribute('pointId').array.slice(0, 2)], [2, 1])
  assert.equal(layer.mesh.material.depthTest, true)
  assert.equal(layer.mesh.material.depthWrite, false)
  layer.dispose()
})
