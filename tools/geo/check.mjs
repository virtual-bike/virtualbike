// Offline validation for the regular square grid emitted by the geo builders.
// Load through the same manifest, road and terrain parsers as the browser.
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { openWorld } from '../../src/load.ts'
import { gradeTerrain, parseTerrain, roadIndex } from '../../src/geography.ts'
import { direction, sample } from '../../src/world.ts'

const root = process.argv[2]
if (!root) throw Error('Usage: node tools/geo/check.mjs <world directory>')
const world = await openWorld((path) => readFile(join(root, path)))
for (const route of world.routes) await check(route.load())

async function check(course) {
  const env = course.environment
  if (!env) throw Error('Expected a geographic world')
  const nearest = roadIndex(course)
  const heights = new Map(),
    borders = new Map()
  let size,
    originX,
    originZ,
    shared = 0
  const features = { trees: 0, buildings: 0, streets: 0, water: 0 }
  for (const tile of env.tiles) {
    const raw = parseTerrain(JSON.parse(await course.source(tile.path)))
    if (env.mappedWater && !raw.cover) throw Error('Missing land cover in ' + tile.path)
    const t = gradeTerrain(raw, nearest, env)
    for (const key of Object.keys(features)) features[key] += t[key].length
    size ??= (t.cols - 1) * t.step
    originX ??= t.x
    originZ ??= t.z
    const col = (t.x - originX) / size,
      row = (t.z - originZ) / size
    const key = col + ',' + row
    if (
      t.cols !== t.rows ||
      (t.cols - 1) * t.step !== size ||
      !Number.isInteger(col) ||
      !Number.isInteger(row) ||
      heights.has(key)
    )
      throw Error('Invalid or duplicate terrain grid at ' + tile.path)
    // Keep only elevations after checking each tile, even for large worlds.
    heights.set(key, { x: t.x, z: t.z, n: t.cols, step: t.step, h: t.heights })
    function border(i, j) {
      const key = t.x + i * t.step + ',' + (t.z + j * t.step)
      const h = t.heights[i + t.cols * j]
      if (borders.has(key)) {
        shared++
        if (Math.abs(borders.get(key) - h) > 0.0001) throw Error('Terrain seam at ' + key)
      } else borders.set(key, h)
    }
    for (let i = 0; i < t.cols; i++) {
      border(i, 0)
      border(i, t.rows - 1)
      if (i && i < t.cols - 1) {
        border(0, i)
        border(t.cols - 1, i)
      }
    }
  }
  // Match the diagonal used to triangulate each cell in northwest.ts.
  function floor(x, z, s) {
    const tile = heights.get(
      Math.floor((x - originX) / size) + ',' + Math.floor((z - originZ) / size),
    )
    if (!tile) throw Error('Missing terrain at ' + s + ' m')
    const { n, step, h } = tile
    const u = (x - tile.x) / step,
      v = (z - tile.z) / step
    const i = Math.floor(v) * n + Math.floor(u),
      p = u % 1,
      q = v % 1
    return (
      (1 - Math.max(p, q)) * h[i] +
      Math.min(p, q) * h[i + n + 1] +
      Math.abs(p - q) * h[i + (p > q ? 1 : n)]
    )
  }
  for (let s = 0; s < course.length; s++) {
    const p = sample(course, s),
      a = direction(course, s, 3)
    const offset = Math.min(p.width * 0.225, 1.24)
    const ground = floor(p.x + offset * Math.cos(a), p.z + offset * Math.sin(a), s)
    if (!(p.y > Math.max(ground, env.waterLevelM)))
      throw Error('Terrain or water above rider at ' + s + ' m')
  }
  console.log(course.name, {
    distanceM: Math.round(course.length),
    gainM: Math.round(course.gain),
    tiles: heights.size,
    sharedSamples: shared,
    bridges: env.bridges?.length ?? 0,
    ...features,
  })
}
