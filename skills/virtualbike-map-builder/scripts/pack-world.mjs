// Run from the VirtualBike checkout using Node 22.18+ and its installed dependencies.
import { execFileSync } from 'node:child_process'
import { readFile, realpath, stat, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

async function pack(folder, archive) {
  if (process.argv.length !== 4 || !archive?.endsWith('.vbike'))
    throw Error(
      'Usage: node skills/virtualbike-map-builder/scripts/pack-world.mjs WORLD_DIR OUTPUT.vbike',
    )
  const { openWorld, localWorld } = await import(pathToFileURL(resolve('src/load.ts')))
  const { pathOK } = await import(pathToFileURL(resolve('src/world.ts')))
  const { zipSync } = createRequire(resolve('package.json'))('fflate')
  const root = await realpath(folder)
  const mb = 1024 * 1024
  const files = Object.create(null)
  let total = 0,
    count = 0
  async function read(path) {
    if (!pathOK(path) || !/\.(json|glb|png)$/.test(path))
      throw Error('Unsafe or unsupported asset path')
    if (files[path]) return files[path]
    const file = resolve(root, path)
    if ((await realpath(file)) !== file) throw Error('Remove symbolic links before packaging')
    const info = await stat(file)
    if (!info.isFile() || info.size > 24 * mb) throw Error('Invalid or oversized asset: ' + path)
    total += info.size
    if (++count > 5000 || total > 150 * mb)
      throw Error('World exceeds archive limits. Use folder import.')
    return (files[path] = await readFile(file))
  }

  // Follow only the manifest. Source GPX, caches and unrelated files must stay out.
  const world = await openWorld(read)
  for (const route of world.routes) route.load()
  const manifest = JSON.parse(files['world.json'].toString('utf8'))
  for (const tile of [...(manifest.tiles ?? []), ...(manifest.environment?.tiles ?? [])])
    await read(tile.path)
  const env = manifest.environment
  if (env) {
    for (const tile of env.tiles) if (tile.facadeAtlas) await read(tile.facadeAtlas)
    for (const ref of [env, ...env.tiles]) if (ref.background) await read(ref.background.path)
  }
  if (env) execFileSync(process.execPath, ['tools/geo/check.mjs', root], { stdio: 'inherit' })

  const bytes = zipSync(files, { level: 6, mtime: new Date(2000, 0, 1) })
  if (bytes.byteLength > 100 * mb) throw Error('Archive exceeds 100 MiB. Use folder import.')
  // Reopen the archive through the same code used by the route picker.
  const check = await localWorld([new File([bytes], 'preview.vbike')])
  for (const route of check.routes) route.load()
  await writeFile(archive, bytes, { flag: 'wx', mode: 0o600 })
  console.log('Packed', count, 'files,', bytes.length, 'bytes into', archive)
}

pack(process.argv[2], process.argv[3]).catch((error) => {
  console.error(error.message)
  process.exitCode = 1
})
