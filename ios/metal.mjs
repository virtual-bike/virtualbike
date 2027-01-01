import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { execFileSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import project from '../package.json' with { type: 'json' }

export async function stageMetal(sdk, stage, work) {
  const load = (file) => import(pathToFileURL(join(sdk, file)).href)
  const { packageProject } = await load('cli/src/package.ts')
  const { shellConfig, entryDigest } = await load('cli/src/manifest.ts')
  const m = {
    name: 'VirtualBike',
    id: 'org.virtualbike.ios',
    version: project.version,
    build: 1,
    entry: 'native/main.ts',
    assets: 'assets',
    renderer: 'hybrid',
    resolution: 540,
    hybrid: { quality: 'low', effects: 'world', targetFps: 30 },
    input: { touch: { needs: ['input.touch'], controls: 'direct' } },
  }
  const base = resolve('.local/ios')
  const game = join(base, 'MetalGame')
  const page = join(base, 'MetalRuntime')
  await packageProject(stage, m, { out: game, release: true })
  const app = shellConfig(m)
  app.entryDigest = entryDigest(app, readFileSync(join(game, 'game.js')))
  // The mobile runtime builder only needs the manifest, module plan and entry.
  const stub = join(work, 'stub')
  mkdirSync(stub)
  writeFileSync(join(stub, 'app.json'), JSON.stringify(app))
  for (const f of ['game.js', 'files.json']) cpSync(join(game, f), join(stub, f))
  execFileSync(
    process.execPath,
    ['android/build.ts', '--js-only', '--app', stub, '--build-dir', work, '--release'],
    { cwd: sdk, stdio: 'inherit' },
  )
  rmSync(page, { recursive: true, force: true })
  for (const file of ['runtime.js', 'three-hybrid.js', 'pad.js', 'player.js', 'licenses'])
    cpSync(join(work, 'assets', file), join(page, file), { recursive: true })
  for (const file of ['LICENSE', 'THIRD_PARTY_NOTICES.md', 'node_modules/three/LICENSE'])
    cpSync(join(sdk, file), join(page, 'licenses/ThreeRT', file))
  cpSync(join(sdk, 'ios/Shell/threert.h'), join(base, 'threert.h'))
  if (process.platform === 'darwin' && !process.argv.includes('--assets-only')) {
    const { nativePage } = await load('iphone/native.ts')
    const device = !process.argv.includes('--simulator')
    await nativePage({ page, lib: join(base, 'lib', device ? 'device' : 'simulator'), device })
  }
  console.log('ThreeRT iOS assets:', game)
}
