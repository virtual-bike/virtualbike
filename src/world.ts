import { parseEnvironment, type Environment } from './geography.ts'
export type Point = [number, number, number]
export type Tile = { path: string; positionM: Point; radiusM: number }
export type Source = (path: string) => Promise<Uint8Array>
export type Sample = {
  x: number
  y: number
  z: number
  s: number
  grade: number
  width: number
  gravel: boolean
}
export type Course = {
  name: string
  region: string
  points: Sample[]
  length: number
  gain: number
  tiles: Tile[]
  source?: Source
  rideSplat?: { routeId: string; index: string }
  theme?: string
  environment?: Environment
  origin?: [number, number]
  // Where a published geographic world sits. Unlike `origin`, this never
  // requests online scenery.
  place?: { lon: number; lat: number; turn: number }
  scenerySeed?: number
}
export type Choice = { name: string; routes: { name: string; load: () => Course }[] }
export const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x))
const check: (ok: unknown, msg?: string) => asserts ok = (ok, msg = 'Invalid road data.') => {
  if (!ok) throw Error(msg)
}
const point = (p: any) =>
  Array.isArray(p) && p.length === 3 && p.every((n) => Number.isFinite(n) && Math.abs(n) < 1e7)
const same = (p: Point, q: Point) => p.every((n, i) => n === q[i])

export function sample(c: Course, s: number): Sample {
  const p = c.points
  s = clamp(s, 0, c.length)
  let a = 0,
    b = p.length - 1
  while (b - a > 1) {
    const m = (a + b) >> 1
    if (p[m].s <= s) a = m
    else b = m
  }
  const u = p[a],
    v = p[b],
    t = (s - u.s) / (v.s - u.s)
  return { ...u, s, x: u.x + (v.x - u.x) * t, y: u.y + (v.y - u.y) * t, z: u.z + (v.z - u.z) * t }
}
// Longitude and latitude of a road position. Fictional worlds have none, so
// they share an empty stretch of the South Pacific, as Zwift's Watopia does.
const fictional: [number, number] = [-120, -15]
const radians = Math.PI / 180
export function locate(c: Course, { x, z }: { x: number; z: number }): [number, number] {
  let lon, lat
  if (c.place) {
    // Rotate grid north to true north, then use WGS84 metres per degree.
    const { place } = c,
      sin = Math.sin(place.turn),
      cos = Math.cos(place.turn)
    const east = x * cos - z * sin,
      north = -x * sin - z * cos
    const phi = place.lat * radians
    lat = place.lat + north / (111132.95 - 559.85 * Math.cos(2 * phi))
    lat -= (east ** 2 * Math.tan(phi)) / (2 * 6378137 * 111195)
    lon = place.lon + east / (111412.88 * Math.cos(lat * radians) - 93.5 * Math.cos(3 * phi))
  } else {
    // The inverse of geo() below.
    const [lon0, lat0] = c.origin ?? fictional
    lat = lat0 - z / 111195
    lon = lon0 + x / (111195 * Math.cos(lat0 * radians))
  }
  return [((((lon + 180) % 360) + 360) % 360) - 180, clamp(lat, -90, 90)]
}
export function direction(c: Course, s: number, r = 5) {
  const a = sample(c, s - r),
    b = sample(c, s + r)
  return Math.atan2(b.x - a.x, a.z - b.z)
}

type Segment = { p: Point; run: number; width?: number; gravel?: boolean }
function course(name: string, region: string, list: Segment[]): Course {
  check(list.length >= 2 && list.length <= 150000, 'Expected 2–150,000 distinct route points.')
  let length = 0,
    gain = 0
  const points: Sample[] = []
  for (let i = 0; i < list.length; i++) {
    const {
        p: [x, y, z],
      } = list[i],
      next = list[i + 1]
    const width = next?.width ?? 7,
      gravel = !!next?.gravel
    const rise = next ? next.p[1] - y : 0
    const grade = next ? (100 * rise) / next.run : 0
    check(
      Number.isFinite(grade) && Math.abs(grade) <= 100,
      'Invalid grade. Check the elevation profile.',
    )
    points.push({ x, y, z, s: length, grade, width, gravel })
    if (next) {
      length += Math.hypot(next.run, rise)
      gain += Math.max(rise, 0)
    }
  }
  check(length >= 10 && length <= 2e6, 'Route must be between 10 m and 2,000 km.')
  return { name, region, points, length, gain, tiles: [] }
}

export function alpine() {
  const list: Segment[] = []
  let x = 0,
    z = 0
  for (let s = 0; s <= 12800; s += 5) {
    const heading =
      0.55 * Math.sin(s / 72 - 0.48) + 0.5 * Math.sin(s / 380) + 0.23 * Math.sin(s / 41)
    x += 5 * Math.sin(heading)
    z -= 5 * Math.cos(heading)
    // Keep both summits above the alpine cliff line (185 m). Offset the
    // smaller hills so their descents no longer stack with the long grades.
    const y =
      56 +
      10 * Math.sin(s / 490) +
      4 * Math.sin(s / 185 - 0.7) +
      58 * (1 - Math.cos(s / 1020)) +
      9 * (1 - Math.cos(s / 360 + 1))
    list.push({ p: [x, y, z], run: 5, width: 7.6 })
  }
  return { ...course('Lake Aurora', 'Alpine Lakes', list), theme: 'alpine' }
}

export function coast() {
  const list: Segment[] = []
  let x = 0,
    z = 0
  for (let s = 0; s <= 5040; s += 5) {
    const heading = 0.44 * Math.sin(s / 176) + 0.19 * Math.sin(s / 58)
    x += 5 * Math.sin(heading)
    z -= 5 * Math.cos(heading)
    const headland = Math.max(0, 1 - ((s - 2570) / 1010) ** 2)
    const y = 4.3 + 1.25 * Math.sin(s / 122) + 53 * headland ** 2
    list.push({ p: [x, y, z], run: 5, width: 8 })
  }
  return { ...course('Harbor Coast', 'Seaside', list), theme: 'coast' }
}

export function geo(name: string, raw: (number | null)[][], region: string) {
  check(Array.isArray(raw) && raw.length > 1 && raw.length <= 150000, 'Missing or oversized track.')
  const list: Segment[] = [],
    dist: number[] = []
  const [lon, lat] = raw[0] as number[]
  let s = 0
  for (const [lng, latitude, elev] of raw) {
    check(
      lng != null &&
        latitude != null &&
        Number.isFinite(lng) &&
        Number.isFinite(latitude) &&
        Math.abs(latitude) <= 90 &&
        Math.abs(lng) <= 180,
      'Invalid GPS coordinates.',
    )
    check(elev == null || Number.isFinite(elev), 'Invalid elevation.')
    const p: Point = [
      (lng - lon) * 111195 * Math.cos((lat * Math.PI) / 180),
      elev ?? NaN,
      (lat - latitude) * 111195,
    ]
    const prev = list.at(-1)?.p
    const run = prev ? Math.hypot(prev[0] - p[0], prev[2] - p[2]) : 0
    if (prev && run < 1) continue
    check(run < 3000, 'Track has a gap over 3 km. Use a continuous track.')
    dist.push((s += run))
    list.push({ p, run })
  }
  // Interpolate gaps, then suppress GPS spikes over a distance window.
  let last = -1
  for (let i = 0; i <= list.length; i++) {
    if (i < list.length && !Number.isFinite(list[i].p[1])) continue
    const a = list[last]?.p[1] ?? list[i]?.p[1] ?? 0,
      b = list[i]?.p[1] ?? a
    for (let j = last + 1; j < i; j++)
      list[j].p[1] = a === b ? a : a + ((b - a) * (dist[j] - dist[last])) / (dist[i] - dist[last])
    last = i
  }
  const heights = list.map(({ p }, i) => {
    let sum = p[1],
      weight = 1
    for (const delta of [-1, 1])
      for (let j = i + delta; j >= 0 && j < list.length; j += delta) {
        const w = 1 - Math.abs(dist[j] - dist[i]) / 28
        if (w <= 0) break
        sum += w * list[j].p[1]
        weight += w
      }
    return sum / weight
  })
  // Bound slopes of short, noisy samples in both directions.
  for (let i = 1; i < list.length; i++)
    heights[i] = clamp(
      heights[i],
      heights[i - 1] - list[i].run * 0.28,
      heights[i - 1] + list[i].run * 0.28,
    )
  for (let i = list.length - 1; i >= 0; i--) list[i].p[1] = heights[i]
  return { ...course(name.slice(0, 100), region, list), origin: [lon, lat] as [number, number] }
}

export function parseGPX(xml: string, name: string, region = 'GPX import') {
  check(!/<!DOCTYPE/i.test(xml), 'XML document types are unsupported.')
  const doc = new DOMParser().parseFromString(xml, 'application/xml')
  check(!doc.querySelector('parsererror'), 'Invalid GPX file.')
  const tracks = doc.querySelectorAll('trkpt')
  const points = Array.from(tracks.length ? tracks : doc.querySelectorAll('rtept'), (p) => {
    const e = p.querySelector('ele')?.textContent
    return [
      Number(p.getAttribute('lon') ?? NaN),
      Number(p.getAttribute('lat') ?? NaN),
      e ? Number(e) : null,
    ]
  })
  return geo(
    doc.querySelector('trk > name, rte > name, metadata > name')?.textContent || name,
    points,
    region,
  )
}
export function pathOK(path: string) {
  return (
    typeof path === 'string' &&
    path.length < 512 &&
    path.split('/').every((n) => /^[\w-][\w. -]*$/.test(n))
  )
}
export function manifest(w: any, roads: any, source: Source): Choice {
  check(w.formatVersion === '0.1', 'Unsupported world format. Expected 0.1.')
  check(
    typeof w.name === 'string' &&
      Array.isArray(w.routes) &&
      w.routes.length > 0 &&
      w.routes.length <= 500,
  )
  const { nodes, edges } = roads
  const environment = parseEnvironment(w.environment)
  check(nodes && edges)
  const tiles: Tile[] = w.tiles ?? []
  check(
    Array.isArray(tiles) &&
      tiles.length <= 10000 &&
      tiles.every(
        (t) =>
          pathOK(t.path) &&
          t.path.endsWith('.glb') &&
          point(t.positionM) &&
          Number.isFinite(t.radiusM) &&
          t.radiusM > 0,
      ),
    'Invalid scenery tiles.',
  )
  const { longitudeDeg: lon, latitudeDeg: lat, verticalDatum } = w.origin ?? {}
  // Seattle builds use the UTM zone 10 grid, which leans away from true north.
  // The other builds are centred on their origin and need no rotation.
  const turn = verticalDatum === 'NAVD88' ? (lon + 123) * radians * Math.sin(lat * radians) : 0
  const place =
    Number.isFinite(lon) && Math.abs(lon) <= 180 && Number.isFinite(lat) && Math.abs(lat) < 85
      ? { lon, lat, turn }
      : undefined
  const ids = new Set()
  return {
    name: w.name,
    routes: w.routes.map((route: any) => {
      check(
        typeof route.name === 'string' &&
          typeof route.id === 'string' &&
          !ids.has(route.id) &&
          Array.isArray(route.steps),
      )
      ids.add(route.id)
      return {
        name: route.name,
        load: () => {
          let node: string | undefined
          const list: Segment[] = []
          for (const step of route.steps) {
            const e = edges[step.edge],
              rev = step.reverse
            check(
              e && typeof rev === 'boolean' && (!rev || e.bidirectional === true),
              'Invalid road direction.',
            )
            const from = rev ? e.to : e.from,
              to = rev ? e.from : e.to
            check(node === undefined || from === node, 'Route steps do not connect.')
            node = to
            check(
              point(nodes[from]) &&
                point(nodes[to]) &&
                Array.isArray(e.samples) &&
                e.samples.length >= 2 &&
                e.samples[0][0] === 0,
            )
            check(Number.isFinite(e.widthM) && e.widthM >= 1 && e.widthM <= 40)
            let prev = 0
            for (let k = 0; k < e.samples.length; k++) {
              const [m, ...xyz] = e.samples[rev ? e.samples.length - 1 - k : k],
                p = xyz as Point
              const run = rev ? prev - m : m - prev
              check(Number.isFinite(m) && point(p) && (k === 0 || run > 0))
              if (k === 0) check(same(p, nodes[from]))
              if (k === e.samples.length - 1) check(same(p, nodes[to]))
              if (k || !list.length)
                list.push({ p, run, width: e.widthM, gravel: e.surface === 'gravel' })
              check(list.length <= 150000)
              prev = m
            }
          }
          const result = course(route.name, w.name, list)
          // Optional scenery must never block loading the road or trainer profile.
          if (pathOK(route.rideSplat) && route.rideSplat.endsWith('.json'))
            result.rideSplat = { routeId: route.id, index: route.rideSplat }
          return { ...result, tiles, source, environment, place }
        },
      }
    }),
  }
}
