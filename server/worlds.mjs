// Only publish JSON, PNG, GLB and RSP files beneath explicit, locally generated world directories.
import { readdir, readFile, realpath, stat } from 'node:fs/promises'
import { resolve, sep } from 'node:path'
import { createReadStream, existsSync } from 'node:fs'
import { pipeline } from 'node:stream/promises'

const validId = /^[a-zA-Z0-9_-]{1,96}$/
async function fileIn(root, id, file) {
  // macOS aliases /var to /private/var. Canonicalize only the library root
  // so an individual world cannot redirect the containment check.
  const base = resolve(await realpath(root), id)
  const target = await realpath(resolve(base, file))
  if (!target.startsWith(base + sep)) throw Error('Invalid local world path')
  return target
}
export function localWorlds(root = resolve('.local/worlds'), bundled) {
  return async (path, res, send, fail) => {
    if (path === '/api/worlds') {
      const worlds = []
      for (const dir of [root, bundled].filter(Boolean)) {
        let entries
        try {
          entries = await readdir(dir, { withFileTypes: true })
        } catch (e) {
          if (e.code === 'ENOENT') continue
          return fail('Local world directory unavailable.')
        }
        for (const entry of entries) {
          if (!entry.isDirectory() || !validId.test(entry.name)) continue
          try {
            if (dir !== root && existsSync(resolve(root, entry.name))) continue
            const file = await fileIn(dir, entry.name, 'world.json')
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
      }
      return send(200, worlds)
    }
    const [, , , id, ...parts] = path.split('/')
    if (
      !validId.test(id) ||
      !parts.length ||
      !parts.every((p) => /^[\w-][\w. -]*$/.test(p)) ||
      !/\.(glb|json|png|rsp)$/.test(parts.at(-1))
    )
      return fail('Invalid local world path.')
    try {
      const dir = bundled && !existsSync(resolve(root, id)) ? bundled : root
      const file = await fileIn(dir, id, parts.join('/'))
      const info = await stat(file)
      if (!info.isFile() || info.size > 24 * 1024 * 1024) return fail('Invalid world file.')
      res.writeHead(200, {
        'Content-Type': file.endsWith('.png')
          ? 'image/png'
          : file.endsWith('.glb')
            ? 'model/gltf-binary'
            : file.endsWith('.rsp')
              ? 'application/octet-stream'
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
