import { clamp, pathOK, type Course, type Tile } from './world.ts'

export type Pair = [number, number]
export type Terrain = {
  x: number
  z: number
  step: number
  cols: number
  rows: number
  heights: number[]
  cover?: Uint8Array
  missing?: string[]
  water: Pair[][]
  streets: Pair[][]
  buildings: { ring: Pair[]; height: number; frontUV?: [number, number, number, number] }[]
  trees: [number, number, number, string?][]
}
export type Background =
  | { kind: 'panorama'; path: string; yawDeg?: number }
  | {
      kind: 'relief'
      path: string
      x: number
      z: number
      step: number
      baseM: number
      scaleM: number
      snowLineM?: number
      rangeM?: number
      inset?: { step: number; baseM: number; scaleM: number }
    }

export type Environment = {
  kind: 'geographic'
  waterLevelM: number
  mappedWater?: boolean
  background?: Background
  sidewalkM?: number
  tiles: (Tile & { background?: Background; facadeAtlas?: string })[]
  attribution: string
  bridges?: { startM: number; endM: number }[]
  roadNames?: { startM: number; name: string }[]
}

const finite = (n: unknown) =>
  typeof n === 'number' && Number.isFinite(n) && Math.abs(n) < 10_000_000
const pair = (p: unknown): p is Pair => Array.isArray(p) && p.length === 2 && p.every(finite)
function valid(ok: unknown): asserts ok {
  if (!ok) throw Error('Invalid geographic world data.')
}
function validateBackground(b?: Background) {
  if (b === undefined) return
  valid(pathOK(b?.path) && b.path.endsWith('.png'))
  if (b.kind === 'panorama') valid(b.yawDeg === undefined || finite(b.yawDeg))
  else
    valid(
      b.kind === 'relief' &&
        finite(b.x) &&
        finite(b.z) &&
        finite(b.step) &&
        b.step >= 1 &&
        b.step <= 1000 &&
        finite(b.baseM) &&
        finite(b.scaleM) &&
        b.scaleM > 0 &&
        b.scaleM <= 100 &&
        (b.snowLineM === undefined || finite(b.snowLineM)) &&
        (b.rangeM === undefined || (finite(b.rangeM) && b.rangeM >= 1000 && b.rangeM <= 150000)) &&
        (b.inset === undefined ||
          (finite(b.inset?.step) &&
            b.inset.step >= 1 &&
            b.inset.step < b.step &&
            finite(b.inset.baseM) &&
            finite(b.inset.scaleM) &&
            b.inset.scaleM > 0 &&
            b.inset.scaleM <= 100)),
    )
}

// Select by the rider's position, independent of tile fetch order or camera direction.
export function backgroundAt(env: Environment, x: number, z: number) {
  let nearest = Infinity,
    background = env.background
  for (const tile of env.tiles) {
    const d = (x - tile.positionM[0]) ** 2 + (z - tile.positionM[2]) ** 2
    if (d < nearest && d <= tile.radiusM ** 2) {
      nearest = d
      background = tile.background ?? env.background
    }
  }
  return background
}

export function parseEnvironment(value: unknown): Environment | undefined {
  if (value === undefined) return
  const env = value as Environment
  valid(
    env?.kind === 'geographic' && finite(env.waterLevelM) && typeof env.attribution === 'string',
  )
  validateBackground(env.background)
  valid(
    env.sidewalkM === undefined ||
      (finite(env.sidewalkM) && env.sidewalkM >= 0.6 && env.sidewalkM <= 6),
  )
  valid(env.mappedWater === undefined || typeof env.mappedWater === 'boolean')
  valid(Array.isArray(env.tiles) && env.tiles.length > 0 && env.tiles.length <= 10000)
  if (env.bridges !== undefined)
    valid(
      Array.isArray(env.bridges) &&
        env.bridges.length <= 10000 &&
        env.bridges.every(
          (span, i, list) =>
            finite(span?.startM) &&
            finite(span?.endM) &&
            span.startM >= 0 &&
            span.endM > span.startM &&
            (!i || list[i - 1].endM <= span.startM),
        ),
    )
  if (env.roadNames !== undefined)
    valid(
      Array.isArray(env.roadNames) &&
        env.roadNames.length <= 10000 &&
        env.roadNames.every(
          (r, i, a) =>
            finite(r?.startM) &&
            r.startM >= 0 &&
            (!i || a[i - 1].startM < r.startM) &&
            typeof r.name === 'string' &&
            r.name.length <= 150,
        ),
    )
  const names = new Set()
  for (const t of env.tiles) {
    valid(pathOK(t?.path) && t.path.endsWith('.json') && !names.has(t.path))
    valid(
      Array.isArray(t.positionM) &&
        t.positionM.length === 3 &&
        t.positionM.every(finite) &&
        finite(t.radiusM) &&
        t.radiusM > 0 &&
        t.radiusM < 5000,
    )
    validateBackground(t.background)
    valid(t.facadeAtlas === undefined || (pathOK(t.facadeAtlas) && t.facadeAtlas.endsWith('.png')))
    names.add(t.path)
  }
  return env
}

export function parseTerrain(value: unknown): Terrain {
  const t = value as Terrain
  valid(finite(t?.x) && finite(t.z) && finite(t.step) && t.step >= 0.25 && t.step <= 100)
  valid([t.rows, t.cols].every((n) => Number.isInteger(n) && n >= 2 && n <= 513))
  valid(Array.isArray(t.heights) && t.heights.length === t.cols * t.rows && t.heights.every(finite))
  if (t.cover !== undefined) {
    valid(
      Array.isArray(t.cover) &&
        t.cover.length === t.heights.length &&
        t.cover.every((code) => Number.isInteger(code) && code >= 0 && code <= 10),
    )
    t.cover = Uint8Array.from(t.cover)
  }
  t.streets ??= []
  t.water ??= []
  t.trees ??= []
  t.buildings ??= []
  valid(
    Array.isArray(t.trees) &&
      t.trees.length <= 15000 &&
      t.trees.every(
        (p) =>
          Array.isArray(p) &&
          finite(p[0]) &&
          finite(p[1]) &&
          finite(p[2]) &&
          p[2] > 0 &&
          p[2] <= 150 &&
          (p[3] === undefined || typeof p[3] === 'string'),
      ),
  )
  let total = 0
  const path = (p: Pair[], min: number) =>
    Array.isArray(p) && p.length >= min && (total += p.length) <= 60000 && p.every(pair)
  valid(Array.isArray(t.water) && t.water.every((r) => path(r, 3)))
  valid(Array.isArray(t.streets) && t.streets.every((r) => path(r, 2)))
  valid(
    Array.isArray(t.buildings) &&
      t.buildings.length <= 2000 &&
      t.buildings.every(
        (b) =>
          finite(b?.height) &&
          b.height > 0 &&
          b.height < 1000 &&
          path(b.ring, 3) &&
          b.ring.length <= 1024 &&
          (b.frontUV === undefined ||
            (b.ring.length === 4 &&
              Array.isArray(b.frontUV) &&
              b.frontUV.length === 4 &&
              b.frontUV.every((v) => finite(v) && v >= 0 && v <= 1) &&
              b.frontUV[0] < b.frontUV[2] &&
              b.frontUV[1] < b.frontUV[3])),
      ),
  )
  return t
}

export function elevation(t: Terrain, x: number, z: number) {
  const i = clamp((x - t.x) / t.step, 0, t.cols - 1),
    j = clamp((z - t.z) / t.step, 0, t.rows - 1)
  const col = Math.min(Math.floor(i), t.cols - 2),
    row = Math.min(Math.floor(j), t.rows - 2),
    offset = row * t.cols + col
  const f = i - col,
    g = j - row,
    h = t.heights
  return (
    (1 - g) * ((1 - f) * h[offset] + f * h[offset + 1]) +
    g * ((1 - f) * h[offset + t.cols] + f * h[offset + t.cols + 1])
  )
}

export function bridgeAt(env: Environment | undefined, s: number) {
  const spans = env?.bridges
  if (!spans) return
  let lo = 0,
    hi = spans.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (spans[mid].endM <= s) lo = mid + 1
    else hi = mid
  }
  if (lo < spans.length && spans[lo].startM <= s) return spans[lo]
}

// Index subsegments so both the terrain cut and roadside clearance use the
// same nearest position even where the road crosses a grid cell diagonally.
export function roadIndex(c: Course) {
  const grid = new Map<string, Set<number>>()
  const cells = 32
  const key = (x: number, z: number) => Math.floor(x / cells) + ',' + Math.floor(z / cells)
  let entries = 0
  for (let i = 1; i < c.points.length; i++) {
    const a = c.points[i - 1],
      b = c.points[i],
      n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 16))
    if ((entries += n) > 350000) throw Error('Road geometry exceeds the geographic index limit.')
    for (let j = 0; j <= n; j++) {
      const x = a.x + ((b.x - a.x) * j) / n,
        z = a.z + ((b.z - a.z) * j) / n
      for (let u = -1; u <= 1; u++)
        for (let v = -1; v <= 1; v++) {
          const k = key(x + u * cells, z + v * cells)
          if (!grid.has(k)) grid.set(k, new Set())
          grid.get(k)!.add(i)
        }
    }
  }
  return (x: number, z: number) => {
    let distance = Infinity,
      y = 0,
      halfWidth = 0,
      s = 0
    const indices = grid.get(key(x, z))
    if (indices)
      for (const i of indices) {
        const a = c.points[i - 1],
          b = c.points[i],
          dx = b.x - a.x,
          dz = b.z - a.z
        const f = clamp(((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1), 0, 1)
        const d = (x - a.x - f * dx) ** 2 + (z - a.z - f * dz) ** 2
        if (d < distance) {
          distance = d
          y = a.y + (b.y - a.y) * f
          halfWidth = a.width * 0.5
          s = a.s + (b.s - a.s) * f
        }
      }
    return { edge: Math.sqrt(distance) - halfWidth, y, s }
  }
}
export type RoadIndex = ReturnType<typeof roadIndex>

export function gradeTerrain(tile: Terrain, nearest: RoadIndex, env?: Environment): Terrain {
  const heights = tile.heights.map((h, i) => {
    const r = nearest(
      tile.x + (i % tile.cols) * tile.step,
      tile.z + Math.floor(i / tile.cols) * tile.step,
    )
    const f = clamp((r.edge - 1.05 * tile.step) / Math.max(5, tile.step * 1.5), 0, 1)
    if (f === 1) return h
    // Keep rivers and underpasses below the deck. A short transition
    // at the abutments joins the road bed to the native bank elevation.
    const bridge = bridgeAt(env, r.s)
    if (bridge && h < r.y - 0.16) {
      const u = clamp(Math.min(r.s - bridge.startM, bridge.endM - r.s) / 6, 0, 1)
      return h + (r.y - 0.16 - h) * (1 - u) * (1 - f * f * (3 - 2 * f))
    }
    // Blend the native terrain into a shallow bed below the ride surface.
    return r.y - 0.16 + (h - r.y + 0.16) * f * f * (3 - 2 * f)
  })
  return { ...tile, heights }
}
