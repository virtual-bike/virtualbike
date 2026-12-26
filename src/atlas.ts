import type { Course, Tile } from './world.ts'
import type { Pair, Terrain } from './geography.ts'

export const size = 256
export const credits =
  'OpenFreeMap · © OpenMapTiles · © OpenStreetMap contributors · Mapzen Terrain Tiles'
export type AtlasTile = Terrain & { cover: Uint8Array; missing: string[] }

// Only GPS tracks carry an origin. A published world already defines its
// own coordinate system and must never trigger online tile requests.
export function withScenery(c: Course, geographic: boolean): Course {
  if (!c.origin) return c
  if (!geographic) {
    const { environment: _, ...track } = c
    return { ...track, scenerySeed: Math.floor(Math.random() * 4294967296) }
  }
  if (c.points.some((p) => Math.abs(c.origin![1] - p.z / 111195) > 85))
    throw Error('Geographic scenery needs a route between 85° S and 85° N.')
  return {
    ...c,
    environment: {
      kind: 'geographic',
      waterLevelM: -12000,
      mappedWater: true,
      tiles: [],
      attribution: credits,
    },
  }
}

export function projection([lon, lat]: Pair) {
  const radians = Math.PI / 180
  const scale = 111195 * Math.cos(lat * radians)
  return {
    // Fractional XYZ tile coordinates and the inverse of geo() in world.ts.
    xyz(x: number, z: number, zoom: number): Pair {
      const n = 2 ** zoom
      const phi = (lat - z / 111195) * radians
      return [
        ((lon + x / scale + 180) * n) / 360,
        ((1 - Math.asinh(Math.tan(phi)) / Math.PI) * n) / 2,
      ]
    },
    local(u: number, v: number, zoom: number): Pair {
      const n = 2 ** zoom
      return [
        ((u * 360) / n - 180 - lon) * scale,
        (lat - Math.atan(Math.sinh(Math.PI * (1 - (2 * v) / n))) / radians) * 111195,
      ]
    },
  }
}

export function terrarium(bytes: Uint8ClampedArray, i: number) {
  return bytes[i] * 256 + bytes[i + 1] + bytes[i + 2] / 256 - 32768
}

export type AtlasJob = { id: number; x: number; z: number }
export type AtlasInit = { origin: Pair; anchors: [number, number, number][] }
export type AtlasResult = { id: number; tile?: AtlasTile }

export function liveTerrain(c: Course) {
  const worker = new Worker(new URL('./atlas.worker.ts', import.meta.url), { type: 'module' })
  const anchors: AtlasInit['anchors'] = []
  for (let i = 0; i < c.points.length; i++) {
    const a = c.points[i],
      b = c.points[i + 1]
    const count = b ? Math.ceil((b.s - a.s) / 64) : 1
    for (let j = 0; j < count; j++) {
      const f = j / count
      anchors.push(
        b ? [a.x + (b.x - a.x) * f, a.y + (b.y - a.y) * f, a.z + (b.z - a.z) * f] : [a.x, a.y, a.z],
      )
    }
  }
  worker.postMessage({ origin: c.origin!, anchors } satisfies AtlasInit)
  const waiting = new Map<number, (t?: AtlasTile) => void>()
  let id = 0,
    stopped = false
  worker.onmessage = ({ data }: { data: AtlasResult }) => {
    waiting.get(data.id)?.(data.tile)
    waiting.delete(data.id)
  }
  function stop() {
    stopped = true
    worker.terminate()
    waiting.forEach((resolve) => resolve())
    waiting.clear()
  }
  worker.onerror = stop
  // Retain tile identity while in range. Don't index an entire long route.
  let nearby = new Map<string, Tile>()
  let lastX = NaN,
    lastZ = NaN
  return {
    stop,
    around(x: number, z: number) {
      const a = Math.round(x / size),
        b = Math.round(z / size)
      if (a !== lastX || b !== lastZ) {
        const next = new Map<string, Tile>()
        for (let i = a - 2; i <= a + 2; i++)
          for (let j = b - 2; j <= b + 2; j++) {
            const path = i + '_' + j + '.json'
            next.set(
              path,
              nearby.get(path) ?? {
                path,
                positionM: [i * size, 0, j * size],
                radiusM: size / Math.SQRT2,
              },
            )
          }
        nearby = next
        lastX = a
        lastZ = b
      }
      return nearby.values()
    },
    load(tile: Tile) {
      return new Promise<AtlasTile>((resolve, reject) => {
        if (stopped) return reject(Error('Terrain worker stopped.'))
        const [cx, , cz] = tile.positionM
        waiting.set(++id, (t) => (t ? resolve(t) : reject(Error('Terrain tile unavailable.'))))
        worker.postMessage({ id, x: cx - size / 2, z: cz - size / 2 } satisfies AtlasJob)
      })
    },
  }
}
