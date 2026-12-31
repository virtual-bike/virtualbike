// Build a standalone variant, preserving the source world's roads and credits.
import { mkdir, readFile, writeFile, copyFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { pathOK } from '../../src/world.ts'
import { openWorld } from '../../src/load.ts'
import { openRideSplat } from '../../src/ridesplat.ts'

const [source, training, dest, repo = '../RideSplat'] = process.argv.slice(2)
if (!dest) throw Error('Usage: horizon-world.mjs WORLD TRAINING NEW_DIRECTORY [RIDESPLAT_REPO]')
const { exportCorridor } = await import(pathToFileURL(resolve(repo, 'tools/corridor.mjs')))
const w = JSON.parse(await readFile(join(source, 'world.json'), 'utf8'))
if (!['lake-washington-loop', 'hurricane-ridge'].includes(w.id)) throw Error('Unsupported survey')
const plan = JSON.parse(await readFile(join(training, 'plan.json'), 'utf8'))
if (plan.layer !== 'horizon' || plan.routeId !== w.routes[0].id)
  throw Error('Expected a terrain horizon')
await mkdir(dest)
const exported = await exportCorridor(join(training, 'plan.json'), dest)
w.routes[0].rideSplat = exported.rideSplat
w.id += '-ridesplat'
w.name += ' · RideSplat'
w.environment.attribution += ' · Mapzen Terrain Tiles · USGS 3DEP'
const files = new Set([
  w.roads,
  ...w.tiles.map((t) => t.path),
  ...w.environment.tiles.map((t) => t.path),
])
if (w.environment.background) files.add(w.environment.background.path)
for (const file of files) {
  if (!pathOK(file)) throw Error('Invalid asset path')
  await mkdir(resolve(dest, file, '..'), { recursive: true })
  await copyFile(join(source, file), join(dest, file))
}
w.credits.push({
  files: ['ridesplat/*'],
  author: 'VirtualBike and RideSplat · USGS 3DEP · Mapzen Terrain Tiles',
  source: 'https://registry.opendata.aws/terrain-tiles/',
  license:
    'See original terrain source credits and https://github.com/tilezen/joerd/blob/master/docs/attribution.md',
  method: 'Synthetic topography and colours, fitted with gsplat. No photographic supervision.',
})
const text = JSON.stringify(w)
const course = (
  await openWorld(async (p) => (p === 'world.json' ? Buffer.from(text) : readFile(join(dest, p))))
).routes[0].load()
const reader = await openRideSplat(course)
const page = await reader.read(0)
console.log({ name: w.name, metres: course.length, points: page.count, bytes: exported.bytes })
await writeFile(join(dest, 'world.json'), text)
