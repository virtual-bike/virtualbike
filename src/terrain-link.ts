import type { Course } from './world.ts'
import type { Environment } from './geography.ts'

export type TerrainReply = { tile: number; data: string | null }

// The controller keeps the origin, credentials and file access. The renderer
// may request only numbered tiles in the active, validated world manifest.
export function displayEnvironment(course: Course): Environment | undefined {
  const env = course.environment
  if (!env || !course.source) return
  return {
    kind: 'geographic',
    waterLevelM: env.waterLevelM,
    mappedWater: env.mappedWater,
    bridges: env.bridges,
    sidewalkM: env.sidewalkM,
    attribution: env.attribution,
    tiles: env.tiles.map(({ positionM, radiusM }, i) => ({ positionM, radiusM, path: String(i) })),
  }
}

export async function readDisplayTile(course: Course, index: number): Promise<string | null> {
  const tile = course.environment?.tiles[index]
  if (!tile || !course.source) return null
  try {
    return new TextDecoder().decode(await course.source(tile.path))
  } catch {
    return null
  }
}

export class TerrainRequests {
  private serial = 0
  private waiting = new Map<number, (data: string | null) => void>()
  load(world: number, index: string, send: (request: string) => void) {
    return new Promise<string | null>((resolve) => {
      const id = ++this.serial
      this.waiting.set(id, resolve)
      send(`tile:${world}:${id}:${index}`)
    })
  }
  reply({ tile, data }: TerrainReply) {
    this.waiting.get(tile)?.(data)
    this.waiting.delete(tile)
  }
  reset() {
    for (const resolve of this.waiting.values()) resolve(null)
    this.waiting.clear()
  }
}
