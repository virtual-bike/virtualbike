import { readFileSync, writeFileSync } from 'node:fs'
import * as T from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import { tailor, refineLimbs } from './fit.ts'
import { anatomy } from './athlete.mjs'
import { writeMesh } from './export.mjs'
if (!process.argv[2]) throw Error('Pass the MakeHuman asset directory. See tools/rider/README.md.')
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
loader.register(() => ({
  name: 'skipTextures',
  loadMaterial: async () => new T.MeshStandardMaterial(),
}))
const source = readFileSync(new URL('cyclist.glb', import.meta.url))
const glb = await loader.parseAsync(
  source.buffer.slice(source.byteOffset, source.byteOffset + source.byteLength),
  '',
)
const body = glb.scene.getObjectByName('cyclist')
const skeleton = body.skeleton
const names = skeleton.bones.map((b) => b.name)
const bind = skeleton.boneInverses[names.indexOf('head')]
const inverse = bind.clone().invert()
tailor(body, glb.scene.getObjectByName('head'))
const old = body.geometry.attributes
const index = body.geometry.index.array
const xyz = [],
  fit = [],
  joints = [],
  weights = [],
  faces = []
const retained = new Map()
function copy(i) {
  if (retained.has(i)) return retained.get(i)
  const k = xyz.length / 3
  for (const [key, out] of [
    ['position', xyz],
    ['fit', fit],
    ['skinIndex', joints],
    ['skinWeight', weights],
  ]) {
    for (let j = 0; j < old[key].itemSize; j++) out.push(old[key].getComponent(i, j))
  }
  retained.set(i, k)
  return k
}
// Preserve the fitted kit and contact surfaces. The new wrist and the
// original hand overlap inside the cuff, away from the visible skin.
for (let i = 0; i < index.length; i += 3) {
  const part = old.fit.getW(index[i])
  if (part === 0 || part === 2 || part === 6) continue
  const tri = [index[i], index[i + 1], index[i + 2]]
  if (part === 1 && tri.every((k) => Math.abs(old.fit.getX(k)) - old.fit.getY(k) < 0.981)) continue
  for (const k of tri) faces.push(copy(k))
}
// Extend the open neck seam into a fitted stand collar. Each ring blends
// the original shoulder weights into the neck so it follows the rider.
const edges = new Map()
const pointKey = (i) => ['X', 'Y', 'Z'].map((a) => old.fit['get' + a](i).toFixed(4)).join(',')
for (let i = 0; i < index.length; i += 3) {
  if (old.fit.getW(index[i]) !== 5) continue
  for (let j = 0; j < 3; j++) {
    const a = index[i + j],
      b = index[i + ((j + 1) % 3)]
    if (old.fit.getY(a) < -0.15 || old.fit.getY(b) < -0.15) continue
    const key = [pointKey(a), pointKey(b)].sort().join('/')
    if (edges.has(key)) edges.delete(key)
    else edges.set(key, [a, b])
  }
}
const seam = new Map()
function collar(i) {
  const key = pointKey(i)
  if (seam.has(key)) return seam.get(key)
  const ring = []
  const p = new T.Vector3().fromBufferAttribute(old.position, i).applyMatrix4(bind)
  const phi = Math.atan2(p.x, (p.z + 0.014) * 1.46)
  const end = new T.Vector3(
    0.059 * Math.sin(phi),
    -0.052 - 0.014 * Math.cos(phi),
    -0.008 + 0.065 * Math.cos(phi),
  )
  for (const fraction of [0, 0.32, 0.73, 0.94, 1, 1.12]) {
    const t = Math.min(1, fraction)
    const point = p.clone().lerp(end, t)
    point.y -= 0.011 * Math.sin(Math.PI * t)
    if (fraction > 1) point.lerp(new T.Vector3(0, -0.077, -0.013), 0.51)
    ring.push(xyz.length / 3)
    fit.push(phi, t, fraction, 8)
    xyz.push(...point.applyMatrix4(inverse).toArray())
    const bones = new Map()
    for (let j = 0; j < 4; j++) {
      const joint = old.skinIndex.getComponent(i, j)
      bones.set(joint, (bones.get(joint) || 0) + (1 - t) * old.skinWeight.getComponent(i, j))
    }
    const neck = names.indexOf('neck')
    bones.set(neck, (bones.get(neck) || 0) + t)
    const ranked = [...bones].sort((a, b) => b[1] - a[1])
    for (let j = 0; j < 4; j++) {
      joints.push(ranked[j]?.[0] ?? 0)
      weights.push(ranked[j]?.[1] ?? 0)
    }
  }
  seam.set(key, ring)
  return ring
}
for (const [a, b] of edges.values()) {
  const l = collar(a),
    r = collar(b)
  for (let i = 1; i < l.length; i++) faces.push(r[i - 1], l[i - 1], l[i], l[i], r[i], r[i - 1])
}
anatomy(
  process.argv[2],
  (q, part, start, end, t) => {
    const i = xyz.length / 3
    fit.push(...q.toArray(), part)
    xyz.push(...q.applyMatrix4(inverse).toArray())
    joints.push(names.indexOf(start), names.indexOf(end), 0, 0)
    weights.push(1 - t, t, 0, 0)
    return i
  },
  (a, b, c) => faces.push(a, b, c),
)
if (joints.includes(-1)) throw Error('Missing joint')
const geometry = new T.BufferGeometry()
geometry.setIndex(faces)
geometry.setAttribute('position', new T.Float32BufferAttribute(xyz, 3))
geometry.setAttribute('fit', new T.Float32BufferAttribute(fit, 4))
geometry.setAttribute('skinIndex', new T.Uint16BufferAttribute(joints, 4))
geometry.setAttribute('skinWeight', new T.Float32BufferAttribute(weights, 4))
geometry.computeVertexNormals()
// Keep the original panel smoothing across the clothing's UV seams.
for (const [i, k] of retained)
  geometry.attributes.normal.setXYZ(
    k,
    ...new T.Vector3().fromBufferAttribute(old.normal, i).toArray(),
  )
refineLimbs(geometry)
body.geometry = geometry
body.normalizeSkinWeights()
const { position, skinIndex } = geometry.attributes
geometry.setAttribute('skinIndex', new T.Uint8BufferAttribute(skinIndex.array, 4))
for (const [key, precision] of [
  ['fit', 10000],
  ['normal', 1000],
  ['position', 10000],
]) {
  const a = geometry.attributes[key].array
  for (let i = 0; i < a.length; i++) a[i] = Math.round(a[i] * precision) / precision
}
const data = await writeMesh(
  JSON.parse(source.subarray(20, 20 + source.readUInt32LE(12))),
  skeleton,
  geometry,
)
writeFileSync(new URL('../../public/art/racer.glb', import.meta.url), data)
console.log(position.count, geometry.index.count / 3, 'triangles', data.length, 'bytes')
