// Exercise the installed tarball outside the repository, without a registry or build tools.
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import metadata from '../package.json' with { type: 'json' }

const tarball = resolve(process.argv[2] || `virtualbike-${metadata.version}.tgz`)
const cwd = mkdtempSync(join(tmpdir(), 'virtualbike-install-'))
const env = {
  ...process.env,
  HOME: cwd,
  USERPROFILE: cwd,
  npm_config_cache: join(cwd, 'cache'),
  npm_config_offline: 'true',
}
const options = { cwd, env, encoding: 'utf8' }
const installed = join(cwd, 'node_modules', 'virtualbike')
const cli = join(installed, metadata.bin.virtualbike)

async function checkServer(shared) {
  const probe = createServer()
  probe.listen(0, '127.0.0.1')
  await once(probe, 'listening')
  const port = probe.address().port
  await new Promise((resolve) => probe.close(resolve))
  const url = 'http://127.0.0.1:' + port + '/'
  const args = shared ? ['server'] : ['--port', String(port), '--no-open']
  const child = spawn(process.execPath, [cli, ...args], {
    cwd,
    env: { ...env, HOST: shared ? '127.0.0.1' : 'invalid.local', PORT: String(port) },
  })
  const done = once(child, 'exit')
  try {
    const [text] = await Promise.race([
      once(child.stdout, 'data', { signal: AbortSignal.timeout(10000) }),
      done.then(() => {
        throw Error('CLI exited before listening: ' + child.stderr.read())
      }),
    ])
    assert.ok(String(text).includes(url))
    const info = await (await fetch(url + 'healthz')).json()
    assert.equal(info.version, metadata.version)
    const html = await (await fetch(url)).text()
    const script = html.match(/src="\/(assets\/index-[^"]+\.js)"/)[1]
    assert.ok((await fetch(url + script)).ok)
    const response = await fetch(url + 'api/worlds', { headers: { 'X-VirtualBike': '1' } })
    assert.equal(response.status, shared ? 404 : 200)
    if (!shared) assert.deepEqual(await response.json(), [])
    for (const path of [
      '.env.local',
      'server/ble.py',
      'server/cast.js',
      'build/cli.mjs',
      'package.json',
    ])
      assert.equal((await fetch(url + path)).status, 404)
  } finally {
    child.kill()
    await done
  }
}

try {
  const npm = process.env.npm_execpath
  writeFileSync(join(cwd, 'package.json'), '{"private":true}')
  execFileSync(
    process.execPath,
    [npm, 'install', '--no-audit', '--no-fund', '--ignore-scripts', tarball],
    options,
  )
  const version = execFileSync(
    process.execPath,
    [npm, 'exec', '--offline', '--', 'virtualbike', '--version'],
    options,
  )
  assert.equal(version.trim(), metadata.version)
  assert.ok(existsSync(join(installed, 'server/ble.py')))
  assert.ok(existsSync(join(installed, 'server/cast.js')))
  assert.ok(!existsSync(join(installed, '.env.local')))
  assert.ok(!existsSync(join(installed, 'src')))
  assert.match(readFileSync(cli, 'utf8'), /^#!\/usr\/bin\/env node/)
  await checkServer(false)
  await checkServer(true)
  console.log('Offline install, executable, personal app and race server passed.')
} finally {
  rmSync(cwd, { recursive: true, force: true })
}
