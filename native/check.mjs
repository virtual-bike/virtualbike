// Exercise the packaged binary on the local GPU. Drive the actual key handler,
// leaving both the packaged script and its content-addressed assets untouched.
import { mkdtempSync, readFileSync, rmSync, writeFileSync, symlinkSync, mkdirSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'
import assert from 'node:assert/strict'
const dir = resolve(process.env.VB_APP ?? '.local/VirtualBike')
const temp = mkdtempSync(join(tmpdir(), 'virtualbike-'))
const preview = resolve('.local/previews/threert')
mkdirSync(preview, { recursive: true })
const binary = join(dir, 'threert-hybrid')
const source = readFileSync(join(dir, 'sample.js'), 'utf8')
const catalog = JSON.parse(readFileSync(join(dir, 'routes.json')))
function capture(name, keys = [], mode = 'hybrid') {
  const extra = keys.length
    ? `
 window.addEventListener('load',()=>{
 let frame=0
 const seq=${JSON.stringify(keys)}
 function drive(){
 if(++frame%5===0)window.dispatchEvent(new KeyboardEvent('keydown',{code:seq.shift()}))
 if(seq.length)requestAnimationFrame(drive)
 }
 requestAnimationFrame(drive)
 })
 `
    : ''
  const script = join(temp, 'check.js')
  if (extra) writeFileSync(script, source + extra)
  const shot = join(preview, name + '.png')
  const args = [
    '--mode',
    mode,
    '--frames',
    String(50 + keys.length * 5),
    '--size',
    '1280x720',
    '--shot',
    shot,
  ]
  if (extra) args.push('--script', script)
  const r = spawnSync(binary, args, {
    cwd: temp,
    encoding: 'utf8',
    timeout: 120000,
    maxBuffer: 4 * 1024 * 1024,
  })
  const log = r.stdout + r.stderr
  writeFileSync(join(preview, name + '.log'), log)
  console.log(
    log
      .split('\n')
      .filter((x) => x.includes('VirtualBike ready'))
      .join('\n'),
  )
  assert.equal(r.status, 0, String(r.error ?? log.slice(-800)))
  assert.doesNotMatch(log, /\[error\]|\[js\]|native entry failed/)
  assert.ok(log.includes('wrote ' + shot))
  const stats = log
    .split('\n')
    .filter((x) => x.includes('entry {'))
    .map((x) => JSON.parse(x.slice(x.indexOf('{'))))
    .at(-1)
  if (mode === 'hybrid' && process.env.VB_REQUIRE_RT === '1') {
    assert.equal(stats?.active, true, stats?.rasterReason)
    assert.ok(stats.blasReused > 0, 'Static ray acceleration structures should be cached')
    assert.ok(stats.deformedVertices > 0, 'Expected skinned rider')
  }
  console.log(name, stats?.active ? 'hybrid' : 'raster', stats?.triangles, stats?.blasReused)
  return log
}
try {
  symlinkSync(join(dir, '_assets'), join(temp, '_assets'))
  capture(catalog[0].id)
  for (let i = 1; i < catalog.length; i++) {
    const log = capture(catalog[i].id, [
      'Digit' + (i + 1),
      catalog[i].id === 'hurricane-ridge' ? 'End' : 'ArrowRight',
      'ArrowUp',
    ])
    assert.ok(log.includes('VirtualBike ready ' + catalog[i].id))
  }
  const loop = catalog.findIndex((item) => item.id === 'lake-washington-loop')
  const lowSun = capture('low-sun', [
    ...(loop >= 0 ? ['Digit' + (loop + 1)] : []),
    'ArrowRight',
    'KeyL',
  ])
  assert.ok(lowSun.includes('Lighting LOW SUN'))
  const cloud = capture('overcast', ['KeyL', 'KeyL'])
  assert.ok(cloud.includes('Lighting OVERCAST'))
  capture('raster', ['ArrowRight', 'KeyC'], 'raster')
} finally {
  rmSync(temp, { recursive: true, force: true })
}
