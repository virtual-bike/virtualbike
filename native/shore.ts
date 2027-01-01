import * as T from 'three/webgpu'
import { section } from '../src/road-section.ts'
import { clamp, type Course } from '../src/world.ts'
import { landform } from '../src/landform.ts'
import type { Terrain } from '../src/geography.ts'
import { variation } from './biome.ts'

// Use the original 360 m districts. Lot positions must survive streaming,
// so pick them by distance along the route, never by the current camera.
export function town(c: Course, s: number) {
  return (
    (c.theme === 'coast' || c.theme === 'alpine') && landform(c, clamp(s, 0, c.length)) === 'city'
  )
}

export function shoreLots(c: Course, start: number, end: number) {
  const lots: Terrain['buildings'] = []
  for (let s = Math.max(0, Math.ceil(start / 20) * 20); s + 14 < Math.min(c.length, end); s += 20) {
    if (!town(c, s)) continue
    const a = section(c, s),
      b = section(c, s + 14)
    const corners = [a.pos(a.w + 4), b.pos(b.w + 4), b.pos(b.w + 14), a.pos(a.w + 14)]
    if (corners[0].distanceTo(corners[1]) <= 9) continue
    lots.push({
      ring: corners.map((p) => [p.x, p.z]),
      height: 3.2 * (2 + Math.floor(variation(s, 17) * 4)),
    })
  }
  return lots
}

// Both fictional routes run north. Keep the near shoulder perpendicular to
// the road, then extrude west/east to avoid folding the bank on tight bends.
export function shorePoint(c: Course, s: number, d: number) {
  const side = Math.sign(d),
    r = Math.abs(d)
  const a = section(c, s)
  const p = a.pos(side * (a.w + Math.min(3, r)), -0.075)
  p.x += side * Math.max(0, r - 3)
  const coast = c.theme === 'coast'
  const level = coast ? 0 : 54
  if (side < 0) {
    const reach = (coast ? 15 : 10) + Math.sin(s * 0.061) * 2.7 + Math.sin(s * 0.22) * 0.76
    const t = clamp((r - 1) / reach, 0, 1)
    p.y += (level - 1.3 - p.y) * t * t
  } else {
    // Grade the inland lots flat and ease back into the hills at the edges.
    const blend = town(c, s)
      ? 0
      : Math.min(town(c, s - 36) ? (s % 360) / 36 : 1, town(c, s + 36) ? (360 - (s % 360)) / 36 : 1)
    const bank = Math.max(0, r - 1)
    const slope = 0.22 + 0.105 * Math.cos(s * 0.054) + 0.072 * Math.sin(s * 0.124)
    p.y +=
      blend *
      (bank * (slope + 0.09 * Math.sin(s * 0.023 + r * 0.14)) +
        Math.min(1, bank * 0.29) *
          (0.51 * Math.cos(r * 0.46 + s * 0.11) + 0.12 * Math.sin(s * 0.57 + r * 0.52)))
  }
  return p
}

export function shore(
  c: Course,
  start: number,
  end: number,
  grass: T.Material,
  water: T.Material,
  ridge: T.Material,
) {
  const group = new T.Group()
  const coast = c.theme === 'coast',
    level = coast ? 0 : 54
  function grid(
    rows: number,
    cols: number,
    mat: T.Material,
    vertex: (j: number, i: number) => [T.Vector3, number, number, number],
  ) {
    const positions = [],
      uv = [],
      colors = [],
      index = []
    for (let j = 0; j < rows; j++)
      for (let i = 0; i < cols; i++) {
        const [p, r, g, b] = vertex(j, i)
        positions.push(p.x, p.y, p.z)
        uv.push(p.x / 5, p.z / 5)
        colors.push(r, g, b)
        const k = j * cols + i
        if (j && i) index.push(k - cols - 1, k - cols, k, k, k - 1, k - cols - 1)
      }
    const geo = new T.BufferGeometry()
    geo.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
    geo.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
    geo.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
    geo.setIndex(index)
    geo.computeVertexNormals()
    const mesh = new T.Mesh(geo, mat)
    mesh.receiveShadow = true
    group.add(mesh)
  }
  for (const side of [-1, 1]) {
    const offsets =
      side < 0
        ? [32, 22, 17, 14, 12, 10, 8, 6, 4, 3, 2, 1, 0.25, -0.2]
        : [-0.2, 0.25, 1, 2, 3, 4, 6, 9, 12, 16, 21, 29, 40, 56, 80, 120, 170, 260]
    grid(Math.ceil((end - start) / 2) + 1, offsets.length, grass, (j, i) => {
      const s = start + j * 2,
        r = offsets[i]
      const p = shorePoint(c, s, side * Math.max(0.01, r))
      if (r < 0) p.x += side * r
      const v =
        0.83 +
        0.18 * Math.sin(s * 0.21 + r * 0.4) +
        0.11 * Math.sin(s * 0.061 - r * 0.84) +
        0.1 * variation(s, r)
      return r < 0.5 || p.y < level + 0.8
        ? [p, 0.91 * v, 0.94 * v, 0.91 * v]
        : [p, 0.62 * v, 1.13 * v, 0.55 * v]
    })
  }
  const origin = section(c, (start + end) * 0.5).pos(0)
  // Keep water below the lowest part of the road and use world UVs. The
  // reflection pattern must not slide when the next road section streams in.
  grid(2, 2, water, (j, i) => [
    new T.Vector3(origin.x + (i - 0.5) * 8000, level, origin.z + (0.5 - j) * 8000),
    1,
    1,
    1,
  ])
  // Layered ridgelines with a stable angular profile in the distance.
  for (let k = 0; k < 3; k++) {
    const radius = 1100 + k * 475
    grid(17, 513, ridge, (j, i) => {
      const a = (i * Math.PI) / 256,
        b = a + k * 1.72,
        t = j / 16
      const peak =
        0.48 +
        0.17 * Math.sin(b * 5) +
        0.11 * Math.sin(b * 11 + 1.1) +
        0.061 * Math.cos(b * 27) +
        0.025 * Math.sin(b * 67) +
        0.025 * variation(i % 512, k)
      const top = (coast ? 75 : 340) * (peak + k * 0.34) - (coast ? 33 : 0)
      const d = radius * (0.71 + 0.29 * t + 0.032 * Math.cos(b * 7))
      const y = level - 18 + t * (top + 18)
      const p = new T.Vector3(origin.x + d * Math.sin(a), y, origin.z - d * Math.cos(a))
      const light = 0.64 + 0.25 * Math.cos(b * 19 - t * 4) + variation(i % 512, j) * 0.22
      const haze = 0.07 + k * 0.115
      const snow = coast ? 0 : clamp((y - 408) / 52 + light - 0.8, 0, 1) * 0.53
      return [
        p,
        haze + light * 0.033 + snow,
        haze * 1.16 + 0.079 * light + snow,
        haze * 1.49 + 0.096 * light + snow,
      ]
    })
  }
  return group
}
