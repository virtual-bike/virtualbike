import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { Vector3, Quaternion, MathUtils } from 'three'
const { smoothstep: s } = MathUtils
const v = (...args) => new Vector3(...args)

// Read only the body surface. Joint helper groups in the OBJ stay offline.
function readBody(dir) {
  const points = [],
    faces = []
  let body = false
  const read = (file) => readFileSync(join(dir, file), 'utf8').split(/\r?\n/)
  for (const line of read('base.obj')) {
    if (line.startsWith('v ')) points.push(v(...line.slice(2).trim().split(/\s+/).map(Number)))
    if (line.startsWith('g ')) body = line.trim() === 'g body'
    if (body && line.startsWith('f '))
      faces.push(
        line
          .slice(2)
          .trim()
          .split(/\s+/)
          .map((x) => parseInt(x) - 1),
      )
  }
  const morph = (name, w) => {
    for (const line of read(name + '.target')) {
      if (!/^\d/.test(line)) continue
      const [i, x, y, z] = line.split(/\s+/).map(Number)
      points[i].addScaledVector(v(x, y, z), w)
    }
  }
  morph('caucasian-male-young', 0.65)
  morph('african-male-young', 0.2)
  morph('asian-male-young', 0.15)
  morph('universal-male-young-maxmuscle-averageweight', 0.52)
  morph('universal-male-young-maxmuscle-minweight', 0.21)
  for (const p of points) p.multiplyScalar(0.1)
  if (points.length !== 19158 || faces.length !== 13378) throw Error('Expected MakeHuman HM08')
  return { points, faces }
}

// Retarget the two arm segments in the bind pose. Use the upper arm's
// frame on the inside of the elbow and blend continuously to the forearm.
const shoulder = v(0.188, 0.575, 0.02),
  elbow = v(0.355, 0.383, 0.018),
  wrist = v(0.489, 0.255, 0.208)
const axis0 = v(0.154, -0.157, 0.004),
  axis1 = v(0.357, -0.36, 0.022),
  axis2 = v(0.518, -0.521, 0.085)
function align(p, q, a, b) {
  const input = q.clone().sub(p),
    output = b.clone().sub(a)
  const k = output.length() / input.length()
  const dir = input.normalize()
  const rotation = new Quaternion().setFromUnitVectors(dir, output.normalize())
  return (point) => {
    const delta = point.clone().sub(p)
    return delta
      .addScaledVector(dir, (k - 1) * dir.dot(delta))
      .applyQuaternion(rotation)
      .add(a)
  }
}
const upper = align(shoulder, elbow, axis0, axis1)
const lower = align(elbow, wrist, axis1, axis2)
function fitArm(p) {
  const blend = s(p.x - p.y + 0.78 * (p.z - elbow.z), -0.107, 0.086)
  return upper(p).lerp(lower(p), blend)
}

export function anatomy(dir, add, triangle) {
  const { points, faces } = readBody(dir)
  const cache = new Map()
  function vertex(i, part) {
    const key = i * 3 + part
    if (cache.has(key)) return cache.get(key)
    const point = points[i]
    const sign = point.x < 0 ? -1 : 1
    const p = v(Math.abs(point.x), point.y, point.z)
    let q, start, end, mix
    const suffix = sign > 0 ? '_L' : '_R'
    if (part === 0) {
      q = v(p.x * 0.94, (p.y - 0.772) * 0.94, (p.z - 0.047) * 0.9)
      const neck = 1 - s(p.y, 0.666, 0.735)
      q.z -= 0.019 * neck
      q.x *= 1 - 0.4 * neck
      q.y -= 0.024 * neck
      if (q.y > 0.055) q.y -= 0.023 * s(q.y, 0.055, 0.14)
      start = 'neck'
      end = 'head'
      mix = Math.max(s(q.y, -0.114, -0.028), s(q.z, 0.02, 0.057))
    } else if (part === 1) {
      q = fitArm(p)
      const d = q.x - q.y
      const taper = 1 - 0.35 * (1 - s(d, 0.535, 0.632)) - 0.065 * s(d, 0.87, 1)
      const mid = (q.x + q.y) * 0.5
      q.x += mid * (taper - 1)
      q.y += mid * (taper - 1)
      const center = 0.022 + 0.063 * s(d, 0.72, 1.04)
      q.z = center + (q.z - center) * taper
      start = 'upperarm' + suffix
      end = 'forearm' + suffix
      mix = s(d, 0.631, 0.806)
    } else {
      const above = (0.11 - p.y) / 0.421,
        below = (-0.311 - p.y) / 0.435
      const t = Math.max(0, below)
      const x = 0.109 + 0.042 * above + 0.004 * t
      const z = above < 1 ? -0.005 + 0.034 * above : 0.029 - 0.012 * t
      const taper = 0.86 + 0.105 * s(above, 0.81, 1.03)
      q = v(
        0.092 + 0.007 * t + (p.x - x) * taper,
        above < 1 ? -0.67 - 0.367 * above : -1.037 - 0.399 * t,
        0.021 - 0.017 * t + (p.z - z) * taper,
      )
      q.y -= 0.025 * s(t, 0.86, 1)
      start = 'thigh' + suffix
      end = 'calf' + suffix
      mix = s(-q.y, 0.972, 1.104)
      if (q.y < -1.37) {
        start = end
        end = 'foot' + suffix
        mix = s(-q.y, 1.37, 1.462)
      }
    }
    q.x *= sign
    const result = add(q, part, start, end, mix)
    cache.set(key, result)
    return result
  }
  for (const face of faces) {
    const p = v()
    for (const i of face) p.add(points[i])
    p.divideScalar(face.length)
    p.x = Math.abs(p.x)
    let part
    if (p.y > 0.682 && p.x < 0.105) part = 0
    else if (p.y < -0.196 && p.y > -0.745 && p.z < 0.143) part = 2
    else if (p.x > 0.226 && p.y > 0.245 && p.y < 0.584) {
      const q = fitArm(p)
      if (q.x - q.y < 0.457 || q.x - q.y > 1.066) continue
      part = 1
    } else continue
    const indices = face.map((i) => vertex(i, part))
    for (let j = 2; j < indices.length; j++) triangle(indices[0], indices[j - 1], indices[j])
  }
}
