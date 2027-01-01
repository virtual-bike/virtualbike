import { resolve } from 'node:path'
import { spawn } from 'node:child_process'
import { pathToFileURL } from 'node:url'
const name =
  process.platform === 'darwin' ? 'VirtualBike.app/Contents/MacOS/VirtualBike' : 'VirtualBike'
export const binary = resolve(
  '.local/desktop/VirtualBike-' + process.platform + '-' + process.arch,
  name,
)
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const proc = spawn(binary, [], {
    stdio: 'inherit',
  })
  proc.on('error', (e) => {
    console.error(e.message + ' — run npm run desktop:package first.')
    process.exitCode = 1
  })
  proc.on('exit', (code) => {
    process.exitCode = code ?? 1
  })
}
