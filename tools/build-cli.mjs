import { build } from 'esbuild'
import { copyFileSync, mkdirSync, readdirSync } from 'node:fs'
import lock from '../package-lock.json' with { type: 'json' }

// npm installs packages under node_modules, where Node won't directly load .ts.
await build({
  entryPoints: ['server/cli.mjs'],
  outfile: 'build/cli.mjs',
  target: 'node22.18',
  platform: 'node',
  format: 'esm',
  bundle: true,
  packages: 'external',
})

// Retain notices for libraries and fonts compiled into the browser bundle.
mkdirSync('build/licenses', { recursive: true })
for (const name of [
  '@fontsource-variable/inter',
  '@fontsource/barlow-condensed',
  '@mapbox/point-geometry',
  '@mapbox/vector-tile',
  'base64-js',
  'buffer',
  'fit-file-parser',
  'ieee754',
  'lucide',
  'meshoptimizer',
  'pbf',
  'three',
]) {
  const dir = 'node_modules/' + name
  const license = readdirSync(dir).find((f) => /^license(\.|$)/i.test(f))
  copyFileSync(
    dir + '/' + license,
    'build/licenses/' + name.replace('/', '-') + '-' + lock.packages[dir].version + '.txt',
  )
}
copyFileSync(
  'node_modules/three/examples/jsm/libs/basis/README.md',
  'build/licenses/basis-universal.md',
)
copyFileSync('vendor/threert/LICENSE', 'build/licenses/ThreeRT-browser.txt')
