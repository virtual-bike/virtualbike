import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { Cloud, GaussianLayer } from '../src/splats/gaussians.ts'

const canvas = { width: 960, height: 540 }
const camera = () => new T.PerspectiveCamera(60, 16 / 9, 0.08, 3400)
function dot(cloud, x, z) {
  cloud.add(new T.Vector3(x, 0, z), 0.1, 0.2, 0.3, new T.Color(0xffffff), 0.7)
}

test('Gaussian layer culls offscreen samples and reorders after a turn', () => {
  const layer = new GaussianLayer()
  const view = camera()
  const cloud = new Cloud()
  layer.clouds.set('test', cloud)
  dot(cloud, 0, -2)
  dot(cloud, 0, -12)
  dot(cloud, 0, 8)
  dot(cloud, 40, -4)
  assert.equal(layer.update(view, canvas, 1), 2)
  const centre = layer.mesh.geometry.getAttribute('centre')
  assert.deepEqual([centre.getZ(0), centre.getZ(1)], [-12, -2])
  view.rotation.y = Math.PI
  assert.equal(layer.update(view, canvas, 1), 1)
  assert.equal(centre.getZ(0), 8)
  assert.equal(layer.update(view, canvas, 0), 0)
  assert.equal(layer.mesh.visible, false)
})

test('Facade samples stop at the demo detail range while lake scenery stays visible', () => {
  const layer = new GaussianLayer()
  const view = camera()
  const house = new Cloud()
  house.range = 90
  const shore = new Cloud()
  layer.clouds.set('house', house)
  layer.clouds.set('lake', shore)
  dot(house, 0, -20)
  dot(shore, 0, -720)
  assert.equal(layer.update(view, canvas, 1), 2)
  view.position.z = 95
  assert.equal(layer.update(view, canvas, 1), 1)
  assert.equal(layer.mesh.geometry.getAttribute('centre').getZ(0), -720)
})
