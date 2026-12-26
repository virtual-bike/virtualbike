import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildings } from '../src/buildings.ts'

const site = {
  x: 0,
  z: 0,
  step: 64,
  cols: 2,
  rows: 2,
  heights: [1, 1, 2, 3],
}
const near = (_, z) => ({ edge: z })
const far = () => ({ edge: Infinity })
function home(x = 0, height = 6.3) {
  return {
    height,
    ring: [
      [x, 9],
      [x + 12, 9],
      [x + 12, 17],
      [x, 17],
      [x, 9],
    ],
  }
}
function draw(houses, nearest = near) {
  const shrubs = []
  const mesh = buildings(
    { ...site, buildings: houses },
    nearest,
    () => assert.fail('Consumed the shared grove RNG'),
    {
      tree(p) {
        shrubs.push(p)
      },
    },
  )
  assert.equal(mesh.isMesh, true)
  assert.equal(mesh.castShadow, true)
  assert.equal(mesh.geometry.groups.length, 0)
  return { attrs: mesh.geometry.attributes, shrubs }
}

test('buildings batch stable meshes with extra relief and landscaping near the route', () => {
  const houses = [home(), home(16, 9.4)]
  const a = draw(houses),
    b = draw(houses),
    distant = draw(houses, far)
  for (const [name, attribute] of Object.entries(a.attrs)) {
    assert.ok(attribute.array.every(Number.isFinite))
    assert.deepEqual(attribute.array, b.attrs[name].array)
  }
  assert.ok(a.shrubs.length > 0)
  assert.deepEqual(a.shrubs, b.shrubs)
  assert.equal(distant.shrubs.length, 0)
  assert.ok(a.attrs.position.count > distant.attrs.position.count)
  assert.ok(a.attrs.position.count < 16000)
  assert.ok(a.attrs.position.array.every((n, i) => i % 3 !== 2 || n > 6))
})
test('pitched and flat roof triangles preserve a concave footprint in either winding', () => {
  const families = new Set()
  for (let i = 0; i < 48; i++) {
    const x = i * 7.13
    const ring = [
      [x, 8],
      [x + 10, 8],
      [x + 10, 12],
      [x + 5, 12],
      [x + 5, 16],
      [x, 16],
    ]
    if (i % 2) ring.reverse()
    const {
      attrs: { position, uv },
    } = draw([{ ring, height: i < 30 ? 6.3 : 9.4 }], far)
    let area = 0
    for (let p = 0; p < position.count; p += 3) {
      const u = uv.getX(p)
      if (u >= 32) families.add(Math.floor(u / 32))
      if (u >= 0) continue
      const dx = (k) => position.getX(p + k) - position.getX(p)
      const dz = (k) => position.getZ(p + k) - position.getZ(p)
      area += 0.5 * Math.abs(dx(1) * dz(2) - dx(2) * dz(1))
    }
    assert.ok(Math.abs(area - 60) < 0.002)
  }
  assert.equal(families.size, 6)
})
test('collapsed footprints and corners in the road reserve are omitted', () => {
  const bad = {
    height: 6,
    ring: [
      [0, 0],
      [1, 0],
      [1, 0],
    ],
  }
  assert.equal(draw([bad, home()], () => ({ edge: 0.5 })).attrs.position.count, 0)
  assert.equal(draw([bad], far).attrs.position.count, 0)
})
