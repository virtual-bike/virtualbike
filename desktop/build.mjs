import { execFileSync } from 'node:child_process'
import {
  cpSync,
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { resolve, join } from 'node:path'
import { build } from 'esbuild'
import { buildRenderer } from './renderer.mjs'
import { packager } from '@electron/packager'
import tools from './package.json' with { type: 'json' }
import project from '../package.json' with { type: 'json' }
import { bundleWorlds } from '../tools/bundle-worlds.mjs'

const out = resolve('.local/desktop')
const [platform = process.platform, arch = process.arch] = process.argv.slice(2)
if (!['linux', 'darwin'].includes(platform) || !['arm64', 'x64'].includes(arch))
  throw Error('Expected linux|darwin x64|arm64')
mkdirSync(out, { recursive: true })
const dir = mkdtempSync(join(out, 'stage-'))
const copy = (source, dest = source) => cpSync(source, join(dir, dest), { recursive: true })
const json = (file) => JSON.parse(readFileSync(file, 'utf8'))
try {
  writeFileSync(
    join(dir, 'package.json'),
    JSON.stringify({
      name: 'virtualbike-desktop',
      productName: 'VirtualBike',
      type: 'module',
      version: project.version,
      main: 'build/main.mjs',
      license: project.license,
    }),
  )
  await build({
    entryPoints: ['desktop/main.mjs'],
    outfile: join(dir, 'build/main.mjs'),
    target: 'node22.18',
    platform: 'node',
    format: 'esm',
    bundle: true,
    packages: 'external',
  })
  copy('desktop/preload.cjs', 'build/preload.cjs')
  for (const path of [
    'dist',
    'build/licenses',
    'LICENSE',
    'LICENSE-ART',
    'docs/credits.md',
    'docs/landscape-credits.md',
    'docs/trees.md',
    'node_modules/ws',
    'node_modules/fflate',
    'server/ble.py',
    'server/requirements.txt',
    'server/cast.js',
  ])
    copy(path)

  bundleWorlds(join(dir, 'worlds'))
  const host = '.local/VirtualBike'
  const local =
    platform === process.platform && arch === process.arch && process.env.VB_WEBGL !== '1'
  if (local) execFileSync(process.execPath, ['native/build.mjs'], { stdio: 'inherit' })
  const info = local && existsSync(host + '/platform.json') && json(host + '/platform.json')
  if (info?.platform === platform && info.arch === arch && info.link === 1) {
    for (const file of [
      '_assets',
      'runtime.js',
      'sample.js',
      'hud.js',

      'licenses',
      'ThreeRT.version',
      'routes.json',
    ])
      copy(join(host, file), join('native', file))
    buildRenderer(join(dir, 'native/virtualbike-renderer'))
    console.log('Including ThreeRT as the default ride renderer')
  }
  const [folder] = await packager({
    dir,
    out,
    name: 'VirtualBike',
    platform,
    arch,
    appBundleId: 'org.virtualbike.desktop',
    electronVersion: tools.devDependencies.electron,
    overwrite: true,
    prune: false,
    asar: false,
    extendInfo: {
      NSBluetoothAlwaysUsageDescription:
        'Connect to your bike trainer, power meter, shifter or heart rate monitor.',
      NSBluetoothPeripheralUsageDescription: 'Connect to your cycling sensors.',
      NSLocalNetworkUsageDescription: 'Discover displays for AirPlay.',
      NSAppleEventsUsageDescription: 'Control Screen Mirroring when you select an AirPlay display.',
      NSBonjourServices: ['_airplay._tcp'],
    },
  })
  if (platform === 'darwin') {
    for (const notice of ['LICENSE', 'LICENSES.chromium.html']) {
      cpSync(join(folder, notice), join(folder, 'VirtualBike.app/Contents/Resources', notice))
    }
  }
  if (process.platform === 'darwin' && platform === 'darwin')
    execFileSync('codesign', ['--force', '--deep', '--sign', '-', join(folder, 'VirtualBike.app')])
  if (process.env.VB_NO_ARCHIVE !== '1') {
    const mac = platform === 'darwin'
    const archive = resolve(
      '.local',
      'VirtualBike-Desktop-' + platform + '-' + arch + (mac ? '.zip' : '.tar.gz'),
    )
    if (mac && process.platform === 'darwin')
      execFileSync('ditto', ['-c', '-k', '--keepParent', join(folder, 'VirtualBike.app'), archive])
    else if (mac)
      execFileSync('bsdtar', ['--format', 'zip', '-cf', archive, '-C', folder, 'VirtualBike.app'])
    else execFileSync('tar', ['-czf', archive, '-C', out, 'VirtualBike-' + platform + '-' + arch])
    console.log(archive)
  }
  console.log(folder)
} finally {
  rmSync(dir, { force: true, recursive: true })
}
