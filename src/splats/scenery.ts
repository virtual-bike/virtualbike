import * as T from 'three'
import type { Facade } from '../buildings.ts'
import type { RoadIndex } from '../geography.ts'
import { Cloud, type GaussianLayer } from './gaussians.ts'

function random(seed: number) {
  return () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
}

export function residence(
  layer: GaussianLayer,
  nearest: RoadIndex,
  wall: Facade,
  start: number,
  end: number,
) {
  const { at, base, story, levels, bay, bays, door, plan, paint, ground } = wall
  const w = bay * bays,
    mid = at(w / 2, base, 0)
  const road = nearest(mid.x, mid.z)
  const key = mid.toArray().join(',')
  if (road.s < start - 80 || road.s > end + 80 || road.edge > 34 || layer.clouds.has(key)) return
  const cloud = new Cloud()
  cloud.range = 90
  layer.clouds.set(key, cloud)
  const rand = random(Math.round(mid.x * 311 + mid.z * 901))
  const axis = at(1, 0, 0).sub(at(0, 0, 0))
  const normal = at(0, 0, 1).sub(at(0, 0, 0))
  const light = 0.43 + 1.48 * Math.max(0, normal.x * 0.91 + normal.z * 0.24)
  const color = new T.Color()
  function spot(
    u: number,
    h: number,
    d: number,
    sx: number,
    sy: number,
    c: T.ColorRepresentation,
    gain: number,
    alpha = 0.94,
  ) {
    cloud.add(at(u, h, d), sx, sy, 0.014, color.set(c).multiplyScalar(gain), alpha, axis.x, axis.z)
  }
  for (let j = 0; j < levels; j++)
    for (let k = 0; k < bays; k++) {
      const x = (k + 0.5) * bay,
        floor = base + j * story
      const r = bay * plan.opening * 0.5,
        sill = story * plan.sill,
        top = story * 0.82
      const entry = j === 0 && k === door
      // Sample siding in courses, keeping the original frame, door and eaves.
      for (let row = 0; row < 22; row++)
        for (let col = 0; col < 8; col++) {
          const u = bay * ((col + 0.5) / 8 - 0.5),
            h = ((row + 0.5) * story) / 22
          if (Math.abs(u) < r + 0.09 && h < top + 0.08 && (entry || h > sill - 0.08)) continue
          const shade = 0.58 + 0.42 * Math.sin((h / story) * Math.PI)
          spot(
            x + u,
            floor + h,
            0.045,
            bay * 0.077,
            0.055,
            paint,
            light * shade * (0.78 + 0.36 * rand()),
            0.52,
          )
        }
      if (entry) continue
      // Broken treeline reflected in the glass, with individual curtains and blinds.
      const warm = rand() < 0.1
      const blind = rand() ** 3 * 0.58
      const trim = new T.Color(plan.trim)
      for (let col = 0; col < 14; col++) {
        const a = (col + 0.5) / 14
        const u = x + (a - 0.5) * r * 1.86
        const skyline = 0.28 + 0.16 * Math.sin(u * 4) + rand() * 0.19
        for (let row = 0; row < 13; row++) {
          const v = (row + 0.5) / 13
          const curtain = (a < 0.13 || a > 0.87) && rand() < 0.86
          const c =
            v > 1 - blind
              ? '#baae96'
              : curtain
                ? '#b4a68f'
                : warm
                  ? '#f6a659'
                  : v > skyline
                    ? '#668aa2'
                    : '#263733'
          spot(
            u,
            floor + sill + 0.06 + (top - sill - 0.12) * v,
            0.075,
            r * 0.078,
            (top - sill) * 0.036,
            c,
            (0.48 + rand() * 0.43) * (warm ? 1.12 : 0.73),
            0.85,
          )
        }
      }
      for (let i = 0; i < 16; i++) {
        const v = (i + 0.5) / 16
        spot(x, floor + sill + v * (top - sill), 0.137, 0.029, 0.095, trim, light * 0.8)
        spot(
          x + (v - 0.5) * r * 2,
          floor + story * 0.627,
          0.117,
          r * 0.077,
          0.029,
          trim,
          light * 0.88,
        )
      }
    }

  // Irregular, shaded clumps of evergreen foliage and flowering shrubs.
  const flowers = ['#e05e78', '#f5d9bf', '#b4639c', '#e5a64c'][Math.floor(rand() * 4)]
  function shrub(u: number, d: number, r: number, flowering: boolean) {
    const root = at(u, 0, d)
    if (nearest(root.x, root.z).edge < 2.5) return
    root.y = ground(root.x, root.z)
    const pos = new T.Vector3()
    const high = 0.65 + rand() * 0.68
    cloud.add(root, 0.92 * r, 0.13, r, color.set('#101509'), 0.75)
    for (let i = 0; i < 35; i++) {
      const t = rand() * Math.PI * 2,
        v = rand(),
        m = Math.sqrt(1 - v * v)
      const cx = root.x + r * m * Math.sin(t),
        cy = root.y + high * r * v,
        cz = root.z + r * m * Math.cos(t)
      const sun = 0.28 + 0.66 * v + 0.28 * Math.sin(t)
      const green = rand() < 0.5 ? '#708739' : '#46602e'
      cloud.add(
        pos.set(cx, cy, cz),
        0.185 * r,
        0.16 * r,
        0.185 * r,
        color.set('#283422').multiplyScalar(sun),
        0.98,
      )
      const bloom = flowering && v > 0.38 && rand() < 0.39
      for (let n = 0; n < 18; n++) {
        const size = (0.016 + rand() * 0.039) * r
        pos.set(
          cx + (rand() - 0.5) * r * 0.52,
          cy + (rand() - 0.32) * r * 0.45,
          cz + (rand() - 0.5) * r * 0.51,
        )
        const petal = bloom && n % 3 === 0
        cloud.add(
          pos,
          size,
          size * 0.66,
          size,
          color.set(petal ? flowers : green).multiplyScalar(sun * (0.38 + rand() * 2.14)),
          0.94,
        )
      }
    }
  }
  for (let u = 0.28; u < w; u += 1.32) {
    if (door >= 0 && Math.abs(u - (door + 0.5) * bay) < 1.45) continue
    shrub(u, 1.56 + rand(), 0.65 + rand() * 0.75, true)
    if (rand() < 0.56) shrub(u, 3 + rand(), 0.46 + rand() * 0.55, false)
  }
  if (door >= 0) {
    const d = Math.min(road.edge * 0.53, 9)
    for (let u = -0.5; u < w + 0.5; u += 0.92) {
      if (Math.abs(u - (door + 0.5) * bay) > 1.6)
        shrub(u, d + 0.48 * Math.sin(u), 0.52 + rand() * 0.58, true)
    }
  }
  // Climbing vines soften the exposed corners of some buildings.
  if (rand() < 0.65) {
    const h = story * levels * (0.52 + rand() * 0.46)
    for (let i = 0; i < h * 110; i++) {
      const y = rand() * h,
        u = rand() ** 2 * 1.1 + 0.22 * Math.sin(y * 3)
      spot(
        u,
        base + y,
        0.15 + rand() * 0.19,
        0.024 + rand() * 0.051,
        0.042,
        rand() < 0.4 ? '#6b802c' : '#374822',
        0.34 + rand() * 1.41,
      )
    }
  }
}

// A synthetic shoreline in fixed world coordinates east of the ride.
// Different depths give the foothills, towers and wooded shore distinct parallax.
export function shoreline(layer: GaussianLayer, water: number) {
  const rand = random(76421),
    p = new T.Vector3(),
    tint = new T.Color()
  for (let sector = -12; sector < 12; sector++) {
    const cloud = new Cloud()
    layer.clouds.set('shore' + sector, cloud)
    function add(
      x: number,
      y: number,
      z: number,
      width: number,
      height: number,
      c: string,
      gain = 1,
      opacity = 0.98,
    ) {
      cloud.add(
        p.set(x, water + y, z),
        width,
        height,
        width,
        tint.set(c).multiplyScalar(gain),
        opacity,
      )
    }
    for (let i = 0; i < 100; i++) {
      const z = 1350 + sector * 200 + i * 2
      for (let j = 0; j < 3; j++) {
        const x = [3080, 2470, 1870][j] + 42 * Math.sin(z * 0.008 + j)
        const rise = Math.max(0, 1 - Math.abs(z - 810) / 740)
        const ridge = (t: number) =>
          Math.sin(t * 0.011) +
          0.39 * Math.sin(t * 0.027) +
          0.18 * Math.sin(t * 0.072) +
          0.1 * Math.sin(t * 0.19)
        const h =
          [143 + 330 * rise ** 1.6, 93 + 65 * rise, 45][j] +
          [44, 26, 16][j] * ridge(z + j * 396) +
          rand() * 4
        const base = ['#8797ab', '#71869a', '#465e5c'][j]
        add(x, h * 0.32, z, 6, h * 0.22, base, 0.93)
        // Shorter samples near the silhouette keep the ridge in focus.
        for (let k = 0; k < 13; k++) {
          const v = k / 13,
            y = h * (1 - 0.74 * v)
          const crease = ridge(z + (y - h) * 0.43)
          const snow = j === 0 && y > 291 + crease * 56 + rand() * 41
          const shade =
            0.92 + 0.13 * Math.sin(z * 0.068 + y * 0.026) + 0.12 * crease + rand() * 0.12
          add(
            x - 12 - v * 41,
            y,
            z,
            2.4,
            Math.min(2.6 + k * 3, h * 0.047),
            snow ? '#f3e5d6' : base,
            shade,
          )
        }
      }
      const x = 1670 + Math.sin(z * 0.009) * 47
      const height = 10 + rand() * 13 + Math.sin(z * 0.02) * 6
      add(x, 7, z, 5, 9, '#3a514b')
      add(x, height * 0.54, z, 1.8, height * 0.29, '#344c48', 0.71 + rand() * 0.58)
      add(x - 5, height * 0.67, z, 1.25, height * 0.19, '#667955', 0.55 + rand() * 0.63)
      add(x - 7, height * 0.95, z, 1, 2.6, '#344c48', 0.93 + rand() * 0.29)
      if (rand() < 0.12) add(x - 14, 6, z, 2.3, 1.35, '#ffdfae', rand() * 0.38 + 0.32)
    }
    if (sector >= -1 && sector <= 1) {
      for (let b = 0; b < 7; b++) {
        const z = 1350 + sector * 200 + b * 29 + rand() * 10
        const h = (48 + rand() * 104) * Math.max(0.5, 1 - Math.abs(z - 1440) / 475)
        const width = 16 + rand() * 26
        const x = 1730 + rand() * 80
        const shade = rand() > 0.5 ? '#687c8c' : '#a5a79e'
        for (let floor = 0; floor < h; floor += 3.6)
          for (let col = 0; col < 7; col++) {
            add(
              x,
              19 + floor,
              z + (col * width) / 7,
              width / 10,
              2.22,
              shade,
              (col > 4 ? 1.32 : 0.76) * (0.76 + rand() * 0.32),
            )
            if (rand() < 0.085)
              add(x - 6, 19 + floor, z + (col * width) / 7, 1.1, 0.65, '#ffdda6', 0.86)
          }
      }
    }
  }
}
