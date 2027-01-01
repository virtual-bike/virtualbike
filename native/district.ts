// Native close-up detail sits on the same bays, doors and foundations as
// the shared footprints. Draw each material once per geographic tile.
import * as T from 'three/webgpu'
import { Surface } from '../src/surface.ts'
import type { Facade } from '../src/buildings.ts'
import { bridgeAt, type RoadIndex, type Terrain } from '../src/geography.ts'
import { section } from '../src/road-section.ts'
import { direction, sample, type Course } from '../src/world.ts'

export type DistrictMaterials = Record<
  'brick' | 'timber' | 'trim' | 'glass' | 'concrete',
  T.Material
>
export type Frontage = { station: number; side: number }
const white = new T.Color(0xf8f7ee)
const frame = new T.Color(0x303539)
function add(group: T.Group, surface: Surface, material: T.Material, shadow = true) {
  if (!surface.pos.length) return
  const mesh = surface.mesh()
  mesh.material.dispose()
  const view = new T.Mesh(mesh.geometry, material)
  view.castShadow = shadow
  view.receiveShadow = true
  group.add(view)
}

// elevation() clamps off-tile samples to the boundary. Skip speculative
// walkways that would depend on that height across an adjoining tile.
export function insidePlot(t: Terrain, p: T.Vector3, margin = 0) {
  return (
    p.x >= t.x + margin &&
    p.x <= t.x + (t.cols - 1) * t.step - margin &&
    p.z >= t.z + margin &&
    p.z <= t.z + (t.rows - 1) * t.step - margin
  )
}
export function facades(c: Course, nearest: RoadIndex, t?: Terrain) {
  const brick = new Surface(),
    timber = new Surface(),
    trim = new Surface(),
    glass = new Surface()
  const fronts: Frontage[] = []
  const paths = new Surface()
  function wall({ at, base, story, levels, bay, bays, door, plan, paint, ground }: Facade) {
    const w = bay * bays
    const center = at(w / 2, base, 0)
    const { s, edge } = nearest(center.x, center.z)
    if (edge < 29 && edge > 3 && w > 3) {
      const p = sample(c, s),
        a = direction(c, s)
      const side = (center.x - p.x) * Math.cos(a) + (center.z - p.z) * Math.sin(a) > 0 ? 1 : -1
      fronts.push({ station: s, side })
    }
    if (edge > 32 || bay < 1.35 || glass.pos.length > 72000) return
    const modern = plan.name === 'Cedar' || plan.name === 'Lake flats'
    const masonry = plan.name === 'Brick court' || plan.name === 'Tudor'
    const casing = new T.Color(plan.trim)
    const boards = paint.clone().multiplyScalar(1.75)
    const seed = Math.floor(Math.abs(center.x * 127 + center.z * 31))
    if (door >= 0 && edge > 6 && edge < 22 && !bridgeAt(c.environment, s)) {
      const entry = at((door + 0.5) * bay, base, 1.5)
      const station = nearest(entry.x, entry.z).s
      const lane = section(c, station)
      const side =
        entry.distanceToSquared(lane.pos(lane.w)) < entry.distanceToSquared(lane.pos(-lane.w))
          ? 1
          : -1
      const end = lane.pos(side * (lane.w + 1.66), 0.13)
      const forward = end.clone().sub(entry).setY(0).normalize()
      const normal = at(0, 0, 1).sub(at(0, 0, 0))
      if (
        normal.dot(forward) > 0.86 &&
        Math.abs(station - s) < 15 &&
        !bridgeAt(c.environment, station) &&
        (!t || (insidePlot(t, entry, 0.6) && insidePlot(t, end, 0.6))) &&
        Math.abs(ground(end.x, end.z) - end.y) < 0.46
      ) {
        const across = new T.Vector3(forward.z, 0, -forward.x)
        const steps = Math.ceil(entry.distanceTo(end))
        const point = (i: number, d: number) => {
          const p = entry
            .clone()
            .lerp(end, i / steps)
            .addScaledVector(across, d)
          const h = ground(p.x, p.z) + 0.04
          p.y = T.MathUtils.lerp(h, end.y, Math.max(0, 1 - (steps - i) / 2))
          return p
        }
        for (let i = 0; i < steps; i++) {
          paths.quad(
            point(i, -0.56),
            point(i, 0.56),
            point(i + 1, 0.56),
            point(i + 1, -0.56),
            white,
            0.56,
            0.5,
          )
          for (const d of [-0.56, 0.56]) {
            const a = point(i, d),
              b = point(i + 1, d)
            paths.quad(a, b, b.clone().setY(b.y - 0.45), a.clone().setY(a.y - 0.45), white)
          }
        }
        // A short stretch of garden fence beside the entrance, with a gap
        // in front of the door. Stop well before the roadside curb.
        const fenceDepth = Math.min(edge - 3, 7)
        const fits = [0, Math.min(w, 15)].every((x) => {
          const p = at(x, 0, fenceDepth)
          return (!t || insidePlot(t, p, 0.1)) && nearest(p.x, p.z).edge > 2.4
        })
        if (fits && w > 6 && edge > 9 && seed % 3 !== 0) {
          const oak = new T.Color(seed % 2 ? 0xe6e0cf : 0x9a7958)
          const place = (x: number, y: number, depth: number) => {
            const p = at(x, 0, fenceDepth + depth)
            p.y = ground(p.x, p.z) + y
            return p
          }
          const doorX =
            (door + 0.5) * bay +
            (forward.dot(at(1, 0, 0).sub(at(0, 0, 0))) * (fenceDepth - 1.5)) / normal.dot(forward)
          for (let i = 0; i < Math.min(w, 15) - 0.16; i += 0.175) {
            if (Math.abs(i - doorX) < 1.08) continue
            const h = 1.05 + 0.04 * Math.sin(Math.floor(i / 0.175) * 0.19)
            trim.quad(
              place(i, -0.08, 0),
              place(i + 0.133, -0.08, 0),
              place(i + 0.133, h, 0),
              place(i, h, 0),
              oak,
            )
            trim.quad(
              place(i, h, 0),
              place(i + 0.133, h, 0),
              place(i + 0.133, h, -0.052),
              place(i, h, -0.052),
              white,
            )
          }
          for (const height of [0.26, 0.82]) {
            for (const [l, r] of [
              [0, doorX - 1],
              [doorX + 1, Math.min(w, 15)],
            ])
              for (let i = l; i < r; i++) {
                const j = Math.min(i + 1, r)
                trim.quad(
                  place(i, height, -0.065),
                  place(j, height, -0.065),
                  place(j, height + 0.089, -0.065),
                  place(i, height + 0.089, -0.065),
                  oak,
                )
              }
          }
        }
      }
    }
    const face = (
      surface: Surface,
      x: number,
      y: number,
      width: number,
      height: number,
      d: number,
      tint: T.Color,
      scale = 1,
    ) =>
      surface.quad(
        at(x, y, d),
        at(x + width, y, d),
        at(x + width, y + height, d),
        at(x, y + height, d),
        tint,
        width / scale,
        height / scale,
      )
    for (let j = 0; j < levels; j++) {
      const low = base + j * story
      const brickLevel = masonry && (j === 0 || plan.name === 'Brick court')
      if (brickLevel) face(brick, 0, low, w, story, 0.018, white, 3)
      else {
        face(timber, 0, low, w, story, 0.018, boards, 3.1)
        // Project the lower edge of each clapboard into the light.
        if (edge < 21)
          for (let row = 1; row < 16; row++) {
            const y = low + (row * story) / 16
            trim.quad(
              at(0, y, 0.02),
              at(w, y, 0.02),
              at(w, y - 0.017, 0.048),
              at(0, y - 0.017, 0.048),
              paint,
            )
          }
      }
      for (let k = 0; k < bays; k++) {
        if (j === 0 && k === door) continue
        const width = bay * plan.opening,
          x = bay * (k + 0.5) - width / 2
        const y = low + story * plan.sill,
          height = story * (0.82 - plan.sill)
        const variant = (seed + j * 17 + k * 23) % 7
        const tint = new T.Color(
          [0x41525e, 0x263543, 0x718288, 0x2e424e, 0x46545a, 0x263038, 0x59686a][variant],
        )
        face(glass, x, y, width, height, 0.064, tint)
        const rail = modern ? 0.048 : 0.077
        for (const u of [x - rail, x + width]) {
          face(trim, u, y - rail, rail, height + rail * 2, 0.118, casing)
          const inner = u < x ? x : x + width
          trim.quad(
            at(inner, y, 0.063),
            at(inner, y + height, 0.063),
            at(inner, y + height, 0.118),
            at(inner, y, 0.118),
            frame,
          )
        }
        face(trim, x, y - rail, width, rail, 0.118, casing)
        face(trim, x, y + height, width, rail, 0.118, casing)
        const panes = width > 2.25 ? 3 : 2
        for (let i = 1; i < panes; i++)
          face(
            trim,
            x + (width * i) / panes - 0.022,
            y,
            0.044,
            height,
            0.082,
            modern ? frame : casing,
          )
        if (!modern) face(trim, x, y + height * 0.61, width, 0.036, 0.083, casing)
        if (variant === 2 || variant === 6) {
          const h = height * (variant === 2 ? 0.38 : 0.7)
          face(trim, x, y + height - h, width, h, 0.071, new T.Color(0x978d79))
        }
      }
    }
  }
  function build(group: T.Group, m: DistrictMaterials) {
    add(group, paths, m.concrete)
    add(group, brick, m.brick)
    add(group, timber, m.timber)
    add(group, trim, m.trim)
    add(group, glass, m.glass, false)
  }
  return { fronts, wall, build }
}

// Infer a sidewalk only alongside road-facing homes. Intervals are shared
// with planting so grass and shrubs cannot grow through the concrete.
export function sidewalks(c: Course, fronts: Frontage[]) {
  const occupied = new Set<number>()
  for (const { station, side } of fronts) {
    for (let s = Math.floor(station) - 17; s <= station + 17; s++) {
      if (!bridgeAt(c.environment, s)) occupied.add(s * 2 + (side > 0 ? 1 : 0))
    }
  }
  return (s: number, side: number) => occupied.has(Math.floor(s) * 2 + (side > 0 ? 1 : 0))
}

export function pavement(
  group: T.Group,
  c: Course,
  start: number,
  end: number,
  urban: ReturnType<typeof sidewalks>,
  m: DistrictMaterials,
) {
  const walk = new Surface()
  for (const side of [-1, 1]) {
    for (let s = start; s < end; s++) {
      if (!urban(s, side) || bridgeAt(c.environment, s)) continue
      const a = section(c, s),
        b = section(c, s + 1)
      const strip = (d: number, h: number, e: number, k: number, tint: T.Color) => {
        walk.quad(
          a.pos(side * (a.w + d), h),
          b.pos(side * (b.w + d), h),
          b.pos(side * (b.w + e), k),
          a.pos(side * (a.w + e), k),
          tint,
          0.5,
          Math.hypot(e - d, h - k) * 0.5,
        )
      }
      strip(-0.018, -0.15, -0.018, 0.122, white)
      strip(-0.018, 0.122, 0.17, 0.136, white)
      strip(0.17, 0.136, 0.2, 0.111, frame)
      const slab = new T.Color().setScalar(0.79 + 0.14 * Math.sin(Math.floor(s / 2) * 119))
      strip(0.2, 0.111, 1.67, 0.131, slab)
      strip(1.67, 0.131, 1.67, -0.22, slab)
      if (s % 2 === 0) {
        const endSlab = section(c, s + 0.024)
        walk.quad(
          a.pos(side * (a.w + 0.2), 0.114),
          a.pos(side * (a.w + 1.67), 0.134),
          endSlab.pos(side * (endSlab.w + 1.67), 0.134),
          endSlab.pos(side * (endSlab.w + 0.2), 0.114),
          frame,
        )
      }
    }
  }
  add(group, walk, m.concrete)
}
