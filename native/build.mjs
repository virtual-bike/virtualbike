import { execFileSync } from 'node:child_process'
import {
  existsSync,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
  rmSync,
  renameSync,
  realpathSync,
} from 'node:fs'
import { resolve, join, dirname, basename, sep } from 'node:path'
import { createRequire } from 'node:module'
import { prepareModels } from './assets.mjs'
import { manifest, pathOK } from '../src/world.ts'
import { washingtonRelief } from '../src/washington.ts'

const pin = '5a0fa8e94d2bc350d9e447fed499ad8b5a880c72'
const sdk = resolve(process.env.THREERT_ROOT ?? '.local/ThreeRT')
const run = (command, args, cwd = sdk) => execFileSync(command, args, { cwd, stdio: 'inherit' })
const ios = process.argv.includes('--ios')
const setup = process.argv.includes('--setup')
mkdirSync('.local', { recursive: true })
if (setup && !existsSync(sdk)) {
  mkdirSync(sdk, { recursive: true })
  run('git', ['init'])
  run('git', ['remote', 'add', 'origin', 'https://github.com/meshy-dev/ThreeRT.git'])
  run('git', ['fetch', '--depth=1', '--filter=blob:none', 'origin', pin])
  run('git', [
    'sparse-checkout',
    'set',
    '--cone',
    'cli',
    'contracts',
    'gpu',
    'hosts',
    'packages',
    'path',
    'presets',
    'raster',
    'renderer',
    'runtime',
    'tools',
    'webgpu',
    'templates',
    'scripts',
    'android/catalog',
  ])
  run('git', ['checkout', '--detach', pin])
}
if (
  !existsSync(sdk) ||
  execFileSync('git', ['rev-parse', 'HEAD'], { cwd: sdk, encoding: 'utf8' }).trim() !== pin
)
  throw Error('Run npm run native:setup with a fresh THREERT_ROOT for ThreeRT ' + pin)
if (setup) {
  run('npm', ['ci', '--ignore-scripts', '--no-audit', '--no-fund'])
  if (ios) {
    if (existsSync(join(sdk, '.git/info/sparse-checkout')))
      run('git', [
        'sparse-checkout',
        'add',
        'android/native',
        'android/runtime',
        'android/tools',
        'android/bench',
        'iphone',
        'ios',
      ])
    run('npm', ['ci', '--prefix', 'android', '--ignore-scripts', '--no-audit', '--no-fund'])
  }
  process.exit(0)
}
if (!['linux', 'darwin'].includes(process.platform)) throw Error('Build on Linux or macOS.')
const dest = resolve('.local/VirtualBike')
const copy = (from, to) => {
  mkdirSync(dirname(to), { recursive: true })
  copyFileSync(from, to)
}
const json = (file, data) => writeFileSync(file, JSON.stringify(data))
const worlds = ['lake-washington', 'hurricane-ridge', 'lake-washington-loop']
const select = process.env.VB_WORLD
const start = Number(process.env.VB_START ?? 0)
if (!Number.isFinite(start) || start < 0) throw Error('VB_START must be a distance in metres')
const stage = mkdtempSync(join(sdk, '.vb-'))
const out = mkdtempSync(resolve('.local/VirtualBike-'))
const assets = join(stage, 'assets')
function packWorld(id) {
  const dir = realpathSync('.local/worlds/' + id)
  function file(path) {
    if (!pathOK(path)) throw Error('Invalid world asset path')
    const resolved = realpathSync(join(dir, path))
    if (!resolved.startsWith(dir + sep)) throw Error('World asset escaped its directory')
    return resolved
  }
  const w = JSON.parse(readFileSync(file('world.json')))
  const roads = JSON.parse(readFileSync(file(w.roads)))
  const washington = washingtonRelief(w)
  const background = washington ?? w.environment?.background
  const c = manifest(w, roads, async () => new Uint8Array()).routes[0].load()
  for (const path of ['world.json', w.roads, ...(c.environment?.tiles ?? []).map((t) => t.path)])
    copy(file(path), join(assets, id, path))
  if (background?.kind === 'relief') {
    const { PNG } = createRequire(join(sdk, 'package.json'))('pngjs')
    const dem = PNG.sync.read(
      readFileSync(washington ? 'public/' + background.path : file(background.path)),
    )
    const rg = Buffer.alloc(dem.width * dem.height * 2)
    for (let i = 0; i < rg.length; i++) rg[i] = dem.data[4 * (i >> 1) + (i & 1)]
    writeFileSync(join(assets, id, 'relief.bin'), rg)
    return {
      id,
      start,
      name: c.name,
      relief: { ...background, width: dem.width, height: dem.height },
    }
  }
  return { id, start, name: c.name }
}
try {
  mkdirSync(assets)
  for (const name of [
    'main',
    'session',
    'scenery',
    'hud',
    'district',
    'biome',
    'lighting',
    'shore',
  ])
    copy('native/' + name + '.ts', join(stage, 'native', name + '.ts'))
  for (const name of [
    'display',
    'world',
    'ride',
    'geography',
    'corners',
    'road-section',
    'cyclist-rig',
    'cycling',
    'landform',
    'terrain-link',
    'kit',
    'helmet',
    'surface',
    'buildings',
    'planting',
  ])
    copy('src/' + name + '.ts', join(stage, 'src', name + '.ts'))
  for (const path of [
    'asphalt_01.jpg',
    'asphalt_01_nor_gl.jpg',
    'grass_ground.jpg',
    'fine_grained_wood.jpg',
    'asphalt_01_arm.jpg',
    'canopy.webp',
    'kloofendal_48d_partly_cloudy_puresky_2k.hdr',
  ])
    copy('public/art/' + path, join(assets, basename(path)))
  for (const file of [
    'brick_wall_001_diffuse',
    'brick_wall_001_nor_gl',
    'concrete_floor_02_diff',
    'concrete_floor_02_nor_gl',
    'grass_ground_nor_gl',
  ])
    copy('native/art/' + file + '.jpg', join(assets, file + '.jpg'))
  for (const file of ['evening_road_01_puresky.hdr', 'kloofendal_overcast_puresky.hdr'])
    copy('native/art/' + file, join(assets, file))
  const catalog = worlds
    .filter((id) => (!select || select === id) && existsSync('.local/worlds/' + id + '/world.json'))
    .map(packWorld)
  if (!catalog.length) {
    if (select && select !== 'alpine') throw Error('Missing or unsupported VB_WORLD ' + select)
    catalog.push({ id: 'alpine', start })
  }
  console.log(
    'Bundling routes',
    catalog.map((c) => c.id),
  )
  json(join(assets, 'catalog.json'), catalog)
  json(join(out, 'routes.json'), catalog)
  json(join(out, 'platform.json'), { platform: process.platform, arch: process.arch, link: 1 })
  await prepareModels(sdk, assets)
  if (ios) {
    const { stageMetal } = await import('../ios/metal.mjs')
    await stageMetal(sdk, stage, out)
  } else {
    run(process.execPath, [
      'tools/build.ts',
      '--renderer',
      'hybrid',
      '--entry',
      join(stage, 'native/main.ts'),
      '--bundler',
      'esbuild',
      '--assets',
      assets,
      '--base',
      stage,
      '--out',
      out,
      '--render-scale',
      '1',
      '--quality',
      'medium',
      '--ray-scale',
      '0.5',
      '--effects',
      'world',
    ])
    for (const path of ['native/README.md', 'native/README.zh-CN.md'])
      copy(path, join(out, basename(path)))
    for (const path of [
      'LICENSE',
      'LICENSE-ART',
      'docs/credits.md',
      'docs/landscape-credits.md',
      'docs/trees.md',
      'node_modules/three/LICENSE',
    ])
      copy(path, join(out, 'licenses', path))
    for (const path of ['LICENSE', 'THIRD_PARTY_NOTICES.md', 'node_modules/three/LICENSE'])
      copy(join(sdk, path), join(out, 'licenses/ThreeRT', path))
    for (const id of catalog.map((item) => item.id))
      if (id !== 'alpine') copy(join(assets, id, 'world.json'), join(out, 'licenses', id + '.json'))
    writeFileSync(
      join(out, 'VirtualBike'),
      '#!/bin/sh\nexec "$(dirname "$0")/threert-hybrid" "$@" --size 1280x720\n',
      { mode: 0o755 },
    )
    writeFileSync(join(out, 'ThreeRT.version'), pin + '\n')
    if (existsSync(dest)) {
      if (!existsSync(join(dest, 'ThreeRT.version')))
        throw Error('Refusing to replace unknown ' + dest)
      rmSync(dest, { recursive: true })
    }
    renameSync(out, dest)
    if (process.argv.includes('--package'))
      run('tar', [
        '-czf',
        dest + '-' + process.platform + '-' + process.arch + '.tar.gz',
        '-C',
        dirname(dest),
        'VirtualBike',
      ])
    console.log('Ready:', join(dest, 'VirtualBike'))
  }
} finally {
  rmSync(stage, { recursive: true, force: true })
  rmSync(out, { recursive: true, force: true })
}
