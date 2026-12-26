// Network requests, MVT decoding and raster sampling run off the render thread.
import { VectorTile, classifyRings } from '@mapbox/vector-tile'
import Pbf from 'pbf'
import {
  projection,
  size,
  terrarium,
  type AtlasInit,
  type AtlasJob,
  type AtlasTile,
} from './atlas.ts'
import type { Pair } from './geography.ts'

const vectorZoom = 14,
  demZoom = 13,
  step = 4,
  cols = size / step + 1
let project: ReturnType<typeof projection>
let latitude = 0
const anchors = new Map<string, AtlasInit['anchors']>()
type Feature = {
  kind: string
  rings: Pair[][]
  height: number
  left: number
  right: number
  top: number
  bottom: number
}
const request = async (url: string) => {
  const response = await fetch(url, {
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    signal: AbortSignal.timeout(8500),
  })
  if (!response.ok) throw Error('Tile unavailable')
  return response
}
// Share requests across adjacent chunks. Cache failures briefly to avoid
// repeated retries when the rider loses connectivity.
function cache<T>(load: (i: number, j: number) => Promise<T>) {
  const records = new Map<string, { value: Promise<T | null>; expires: number }>()
  return (i: number, j: number) => {
    const key = i + ',' + j,
      previous = records.get(key)
    if (previous && previous.expires > Date.now()) return previous.value
    const entry = {
      value: load(i, j).catch(() => {
        entry.expires = Date.now() + 60000
        return null
      }),
      expires: Infinity,
    }
    records.set(key, entry)
    if (records.size > 16) records.delete(records.keys().next().value!)
    return entry.value
  }
}

let template: Promise<string> | undefined
async function vectorTemplate() {
  const data = await (await request('https://tiles.openfreemap.org/planet')).json()
  const path = data.tiles?.[0]
  if (
    typeof path !== 'string' ||
    !path.startsWith('https://tiles.openfreemap.org/planet/') ||
    !path.endsWith('/{z}/{x}/{y}.pbf')
  )
    throw Error('Unknown tile source')
  return path
}
function wrap(i: number, z: number) {
  const n = 2 ** z
  return ((i % n) + n) % n
}
const vectors = cache(async (i, j) => {
  template ??= vectorTemplate().catch((e) => {
    template = undefined
    throw e
  })
  const url = (await template)
    .replace('{z}', String(vectorZoom))
    .replace('{x}', String(wrap(i, vectorZoom)))
    .replace('{y}', String(j))
  const buffer = await (await request(url)).arrayBuffer()
  if (buffer.byteLength > 12000000) throw Error('Oversized tile')
  const { layers } = new VectorTile(new Pbf(new Uint8Array(buffer)))
  const result: Feature[] = []
  for (const layer of ['landuse', 'landcover', 'water', 'transportation', 'building']) {
    const l = layers[layer]
    if (!l) continue
    for (let k = 0; k < Math.min(l.length, 35000); k++) {
      const f = l.feature(k),
        p = f.properties
      const kind = layer === 'landcover' || layer === 'landuse' ? String(p.class) : layer
      if (layer === 'transportation') {
        if (
          f.type !== 2 ||
          p.brunnel === 'tunnel' ||
          ![
            'motorway',
            'trunk',
            'primary',
            'secondary',
            'tertiary',
            'minor',
            'service',
            'street',
            'residential',
          ].includes(String(p.class))
        )
          continue
      } else if (
        f.type !== 3 ||
        ![
          'water',
          'building',
          'wood',
          'forest',
          'grass',
          'park',
          'farmland',
          'residential',
          'industrial',
          'commercial',
          'sand',
          'beach',
          'bare_rock',
          'ice',
        ].includes(kind)
      )
        continue
      const geometry = f.loadGeometry()
      for (const paths of f.type === 3 ? classifyRings(geometry) : [geometry]) {
        let left = Infinity,
          right = -Infinity,
          top = Infinity,
          bottom = -Infinity
        const rings = paths.map((line) =>
          line.map((point) => {
            const q = project.local(i + point.x / f.extent, j + point.y / f.extent, vectorZoom)
            left = Math.min(left, q[0])
            right = Math.max(right, q[0])
            top = Math.min(top, q[1])
            bottom = Math.max(bottom, q[1])
            return q
          }),
        )
        // Buffered tile edges duplicate buildings. Keep the centre owner's copy.
        const [u, v] = project.xyz((left + right) / 2, (top + bottom) / 2, vectorZoom)
        if (kind === 'building' && (Math.floor(u) !== i || Math.floor(v) !== j)) continue
        const height = Math.max(3, Math.min(300, Number(p.render_height) || 7))
        result.push({ kind, rings, height, left, right, top, bottom })
      }
    }
  }
  return result
})
const dem = cache(async (i, j) => {
  const r = await request(
    'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/' +
      demZoom +
      '/' +
      wrap(i, demZoom) +
      '/' +
      j +
      '.png',
  )
  const bitmap = await createImageBitmap(await r.blob(), { colorSpaceConversion: 'none' })
  try {
    if (bitmap.width !== 256 || bitmap.height !== 256) throw Error('Unexpected DEM dimensions')
    const ctx = new OffscreenCanvas(256, 256).getContext('2d')!
    ctx.drawImage(bitmap, 0, 0)
    const values = ctx.getImageData(0, 0, 256, 256).data
    return Float32Array.from({ length: 65536 }, (_, n) => terrarium(values, 4 * n))
  } finally {
    bitmap.close()
  }
})

async function area<T>(
  x: number,
  z: number,
  zoom: number,
  margin: number,
  load: (u: number, v: number) => Promise<T | null>,
) {
  const [left, top] = project.xyz(x - margin, z - margin, zoom),
    [right, bottom] = project.xyz(x + size + margin, z + size + margin, zoom)
  const tiles = new Map<string, T>()
  const jobs: Promise<void>[] = []
  for (let i = Math.floor(left); i <= right; i++)
    for (let j = Math.floor(top); j <= bottom; j++) {
      const key = i + ',' + j
      jobs.push(
        load(i, j).then((tile) => {
          if (tile) tiles.set(key, tile)
        }),
      )
    }
  await Promise.all(jobs)
  return { tiles, missing: tiles.size !== jobs.length }
}

function surface(grid: Map<string, Float32Array>, x: number, z: number) {
  const [u, v] = project.xyz(x, z, demZoom)
  const px = u * 256 - 0.5,
    py = v * 256 - 0.5
  const a = Math.floor(px),
    b = Math.floor(py),
    fx = px - a,
    fy = py - b
  let h = 0,
    w = 0
  for (let i = 0; i <= 1; i++)
    for (let j = 0; j <= 1; j++) {
      const col = a + i,
        row = b + j
      const data = grid.get(Math.floor(col / 256) + ',' + Math.floor(row / 256))
      if (!data) continue
      const f = (i ? fx : 1 - fx) * (j ? fy : 1 - fy)
      h += f * data[(row & 255) * 256 + (col & 255)]
      w += f
    }
  return w ? h / w : undefined
}

// Fit the DEM to the recorded road, including GPS vertical datum differences.
// A coarse lattice keeps the fit continuous across chunk boundaries.
function heights(t: AtlasTile, grid: Map<string, Float32Array>) {
  const offsets: number[] = []
  for (let j = 0; j <= 4; j++)
    for (let i = 0; i <= 4; i++) {
      const x = t.x + i * 64,
        z = t.z + j * 64
      let sum = 0,
        weight = 0
      const a = Math.floor(x / 256),
        b = Math.floor(z / 256)
      for (let u = a - 2; u <= a + 2; u++)
        for (let v = b - 2; v <= b + 2; v++) {
          for (const [ax, y, az] of anchors.get(u + ',' + v) ?? []) {
            const d = (ax - x) ** 2 + (az - z) ** 2
            if (d > 512 ** 2) continue
            const w = 1 / (d + 625) ** 2
            const h = surface(grid, ax, az)
            sum += w * (y - (h ?? 0))
            weight += w
          }
        }
      offsets.push(weight ? sum / weight : 0)
    }
  for (let j = 0; j < cols; j++)
    for (let i = 0; i < cols; i++) {
      const u = Math.min(3, Math.floor(i / 16)),
        v = Math.min(3, Math.floor(j / 16))
      const f = i / 16 - u,
        g = j / 16 - v,
        k = v * 5 + u
      const offset =
        (1 - g) * ((1 - f) * offsets[k] + f * offsets[k + 1]) +
        g * ((1 - f) * offsets[k + 5] + f * offsets[k + 6])
      t.heights.push((surface(grid, t.x + i * step, t.z + j * step) ?? 0) + offset)
    }
}

// Rasterize each polygon with even-odd filling, so islands and courtyards
// stay clear. Adjacent terrains sample identical world positions at seams.
function fill(t: AtlasTile, f: Feature, code: number) {
  const cover = t.cover
  for (let row = Math.max(0, Math.ceil((f.top - t.z) / step)); row < cols; row++) {
    const z = t.z + row * step
    if (z > f.bottom) break
    const hits: number[] = []
    for (const ring of f.rings)
      for (let a = 0, b = ring.length - 1; a < ring.length; b = a++) {
        const [x1, z1] = ring[a],
          [x2, z2] = ring[b]
        if (z1 > z !== z2 > z) hits.push(x1 + ((x2 - x1) * (z - z1)) / (z2 - z1))
      }
    hits.sort((a, b) => a - b)
    for (let k = 1; k < hits.length; k += 2) {
      const start = Math.max(0, Math.ceil((hits[k - 1] - t.x) / step))
      const end = Math.min(cols, Math.ceil((hits[k] - t.x) / step))
      for (let i = start; i < end; i++) {
        const index = row * cols + i
        cover[index] = Math.max(code, cover[index])
      }
    }
  }
}
const classes: Record<string, number> = {
  residential: 1,
  industrial: 1,
  commercial: 1,
  grass: 2,
  park: 2,
  farmland: 3,
  wood: 4,
  forest: 4,
  sand: 5,
  beach: 5,
  bare_rock: 6,
  ice: 7,
  water: 8,
  building: 9,
}

function populate(t: AtlasTile, features: Map<string, Feature[]>) {
  const { x, z, cover } = t
  const owns = (a: number, b: number) => a >= x && a < x + size && b >= z && b < z + size
  const lines = new Set<string>()
  for (const collection of features.values())
    for (const f of collection) {
      if (f.right < x || f.left > x + size || f.bottom < z || f.top > z + size) continue
      if (f.kind === 'transportation') {
        for (const line of f.rings)
          for (let k = 1; k < line.length; k++) {
            const a = line[k - 1],
              b = line[k]
            // Keep only the section inside this terrain cell.
            let low = 0,
              high = 1
            for (const axis of [0, 1]) {
              const start = axis ? z : x,
                d = b[axis] - a[axis]
              if (!d) {
                if (a[axis] < start || a[axis] >= start + size) high = -1
                continue
              }
              const p = (start - a[axis]) / d,
                q = (start + size - a[axis]) / d
              low = Math.max(low, Math.min(p, q))
              high = Math.min(high, Math.max(p, q))
            }
            if (high <= low) continue
            const at = (r: number): Pair => [a[0] + (b[0] - a[0]) * r, a[1] + (b[1] - a[1]) * r]
            const start = at(low),
              end = at(high)
            const key = [...start, ...end].map(Math.round).join(',')
            if (lines.has(key)) continue
            lines.add(key)
            if (t.streets.length < 1800) t.streets.push([start, end])
            const n = Math.ceil(Math.hypot(end[0] - start[0], end[1] - start[1]) / 2)
            for (let i = 0; i < n; i++) {
              const [u, v] = at(low + ((high - low) * i) / n)
              const idx = Math.round((u - x) / step) + cols * Math.round((v - z) / step)
              if (cover[idx] !== 8) cover[idx] = 10
            }
          }
        continue
      }
      fill(t, f, classes[f.kind])
      if (
        f.kind === 'building' &&
        owns((f.left + f.right) / 2, (f.top + f.bottom) / 2) &&
        t.buildings.length < 400 &&
        f.rings[0].length <= 512
      )
        t.buildings.push({ ring: f.rings[0], height: f.height })
    }
  let seed = Math.imul(x, 191) + Math.imul(z, 7937) + 1337
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) | 0) >>> 0) / 4294967296
  for (let row = 0; row < cols - 1; row++)
    for (let col = 0; col < cols - 1; col++) {
      const i = row * cols + col,
        code = cover[i]
      const u = x + col * step,
        v = z + row * step
      if (code === 8) {
        // Compact horizontal runs for the minimap.
        if (col && cover[i - 1] === 8) continue
        let end = col + 1
        while (end < cols - 1 && cover[row * cols + end] === 8) end++
        const right = x + end * step
        t.water.push([
          [u, v],
          [right, v],
          [right, v + step],
          [u, v + step],
        ])
        continue
      }
      // Approximate species and tree line where detailed vegetation data
      // is unavailable. Mapped woodland takes precedence over this heuristic.
      const cold = Math.abs(latitude - v / 111195) + Math.max(0, t.heights[i]) / 90
      const chance = code !== 4 && cold > 72 ? 0 : ([0.014, 0.006, 0.018, 0.002, 0.29][code] ?? 0)
      if (random() >= chance || [1, cols, cols + 1].some((n) => cover[i + n] >= 8)) continue
      const height = code === 4 ? 7 + random() * 14 : 4 + random() * 8
      t.trees.push([
        u + random() * step,
        v + random() * step,
        height,
        random() < Math.min(0.92, Math.max(0, (cold - 27) / 48) * (code === 4 ? 1 : 0.4))
          ? 'conifer'
          : 'leaf',
      ])
    }
}
async function build({ x, z }: AtlasJob) {
  const [land, elevation] = await Promise.all([
    area(x, z, vectorZoom, 0, vectors),
    area(x, z, demZoom, 536, dem),
  ])
  const tile: AtlasTile = {
    x,
    z,
    cols,
    rows: cols,
    step,
    heights: [],
    streets: [],
    trees: [],
    buildings: [],
    water: [],
    cover: new Uint8Array(cols * cols),
    missing: [],
  }
  if (land.missing) tile.missing.push('OpenFreeMap')
  if (elevation.missing) {
    tile.missing.push('Mapzen')
    elevation.tiles.clear()
  }
  heights(tile, elevation.tiles)
  populate(tile, land.tiles)
  return tile
}
self.onmessage = ({ data }: { data: AtlasInit | AtlasJob }) => {
  if ('origin' in data) {
    project = projection(data.origin)
    latitude = data.origin[1]
    for (const p of data.anchors) {
      const k = Math.floor(p[0] / 256) + ',' + Math.floor(p[2] / 256)
      if (!anchors.has(k)) anchors.set(k, [])
      anchors.get(k)!.push(p)
    }
  } else {
    const id = data.id
    build(data)
      .then((tile) => self.postMessage({ id, tile }))
      .catch(() => self.postMessage({ id }))
  }
}
