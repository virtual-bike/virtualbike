// Only publish JSON, PNG and GLB files beneath explicit, locally generated world directories.
import { readdir, readFile, realpath, stat } from 'node:fs/promises'
import { resolve, sep } from 'node:path'
import { createReadStream } from 'node:fs'
import { pipeline } from 'node:stream/promises'

const validId = /^[a-zA-Z0-9_-]{1,96}$/
async function fileIn(root, id, file) {
  const base = resolve(root, id)
  const target = await realpath(resolve(base, file))
  if (!target.startsWith(base + sep)) throw Error('Invalid local world path')
  return target
}
export function localWorlds(root = resolve('.local/worlds')) {
  return async (path, res, send, fail) => {
    if (path === '/api/worlds') {
      let entries
      try {
        entries = await readdir(root, { withFileTypes: true })
      } catch (e) {
        return e.code === 'ENOENT' ? send(200, []) : fail('Local world directory unavailable.')
      }
      const worlds = []
      for (const entry of entries) {
        if (!entry.isDirectory() || !validId.test(entry.name)) continue
        try {
          const file = await fileIn(root, entry.name, 'world.json')
          if ((await stat(file)).size > 2_000_000) continue
          const w = JSON.parse(await readFile(file, 'utf8'))
          if (w.formatVersion === '0.1' && typeof w.name === 'string' && w.routes?.length)
            worlds.push({
              id: entry.name,
              name: w.name.slice(0, 96),
              geographic: w.environment?.kind === 'geographic',
              count: w.routes.length,
            })
        } catch {
          /* A directory may still be building. */
        }
      }
      return send(200, worlds)
    }
    const [, , , id, ...parts] = path.split('/')
    if (
      !validId.test(id) ||
      !parts.length ||
      !parts.every((p) => /^[\w-][\w. -]*$/.test(p)) ||
      !/\.(glb|json|png)$/.test(parts.at(-1))
    )
      return fail('Invalid local world path.')
    try {
      const file = await fileIn(root, id, parts.join('/'))
      const info = await stat(file)
      if (!info.isFile() || info.size > 24 * 1024 * 1024) return fail('Invalid world file.')
      res.writeHead(200, {
        'Content-Type': file.endsWith('.png')
          ? 'image/png'
          : file.endsWith('.glb')
            ? 'model/gltf-binary'
            : 'application/json',
        'Content-Length': info.size,
        'Cache-Control': 'no-store',
      })
      await pipeline(createReadStream(file), res)
    } catch {
      if (!res.headersSent) return fail('Local world file unavailable.', 404)
    }
  }
}
