import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'

test('near trees have complementary coverage, bounded counts and a missing-species fallback', async (t) => {
  t.mock.method(T.TextureLoader.prototype, 'load', () => new T.Texture())
  const { RoadsideTrees, nearTrees } = await import('../src/trees.ts')
  const scene = new T.Scene()
  const stand = new RoadsideTrees()
  for (let i = 0; i < 15; i++)
    stand.tree(new T.Vector3(i + 2, 0, 0), 7, 4, 0.15 * i, new T.Color(), false)
  stand.tree(new T.Vector3(0, 0, 0), 8, 3, 0, new T.Color(), true)
  const trees = new T.Group()
  stand.build(trees)
  scene.add(trees)
  const tick = nearTrees(scene, async (path) => {
    if (path.includes('spruce')) throw Error('unavailable')
    const mock = new T.Group()
    mock.add(new T.Mesh(new T.BoxGeometry(), new T.MeshStandardMaterial()))
    return { scene: mock }
  })
  await new Promise((resolve) => setImmediate(resolve))
  const detail = scene.children.find((m) => m.isInstancedMesh)
  tick(new T.Vector3(), false, true, 0.016)
  assert.equal(detail.count, 8)
  for (const mesh of [detail, ...trees.children]) {
    const shader = {
      vertexShader: '#include <begin_vertex>',
      fragmentShader: '#include <clipping_planes_fragment>',
    }
    mesh.material.onBeforeCompile(shader)
    assert.ok(
      shader.fragmentShader.includes(
        mesh === detail ? 'noiseValue >= mixLevel' : 'noiseValue < mixLevel',
      ),
    )
  }
  assert.equal(trees.children[0].geometry.attributes.treeMix.array.at(-1), 0)
  tick(new T.Vector3(1, 0, 0), true, true, 0.016)
  assert.ok(detail.count <= 6)
  tick(new T.Vector3(1, 0, 0), true, true, 0.016)
  assert.equal(detail.count, 4)
  tick(new T.Vector3(70, 0, 0), true, true, 0.016)
  assert.equal(detail.count, 0)
  for (const mesh of trees.children)
    assert.ok(mesh.geometry.attributes.treeMix.array.every((x) => x === 0))
})
