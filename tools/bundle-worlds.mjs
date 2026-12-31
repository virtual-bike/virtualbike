import { cpSync, existsSync, realpathSync, readFileSync } from 'node:fs'
import { join, resolve, sep } from 'node:path'
import { pathOK } from '../src/world.ts'

export function bundleWorlds(dest) {
  const result = []
  for (const id of ['lake-washington', 'lake-washington-loop', 'hurricane-ridge']) {
    const base = resolve('.local/worlds', id)
    if (!existsSync(join(base, 'world.json'))) continue
    const world = JSON.parse(readFileSync(join(base, 'world.json'), 'utf8'))
    result.push({
      id,
      name: world.name,
      geographic: world.environment?.kind === 'geographic',
      count: world.routes.length,
    })
    const assets = [
      world.roads,
      ...(world.tiles ?? []).map((t) => t.path),
      ...(world.environment?.tiles ?? []).map((t) => t.path),
    ]
    const relief = world.environment?.background
    if (relief?.kind === 'relief') assets.push(relief.path)
    for (const file of ['world.json', ...assets]) {
      if (!pathOK(file) || !realpathSync(join(base, file)).startsWith(base + sep))
        throw Error('Invalid world asset ' + file)
      cpSync(realpathSync(join(base, file)), join(dest, id, file))
    }
  }
  return result
}
