// Explicit two-checkout contract test. No training data, browser or GPU required.
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'
import { openWorld } from '../../src/load.ts'
import { openRideSplat } from '../../src/ridesplat.ts'

const [repo = '../RideSplat', worldDir = 'examples/worlds/ridge'] = process.argv.slice(2)
const { exportCorridor } = await import(pathToFileURL(resolve(repo, 'tools/corridor.mjs')))
const tmp = await mkdtemp(join(tmpdir(), 'ridesplat-'))
try {
  const world = JSON.parse(await readFile(join(worldDir, 'world.json'), 'utf8'))
  const route = world.routes[0]
  const read = async (path) =>
    path === 'world.json'
      ? Buffer.from(JSON.stringify(world))
      : readFile(join(path.startsWith('ridesplat/') ? tmp : worldDir, path))
  const base = (await openWorld(read)).routes[0].load()
  const { length: lengthM, points } = base
  const loop = Math.hypot(...['x', 'y', 'z'].map((k) => points[0][k] - points.at(-1)[k])) <= 10
  const count = 257
  const data = Buffer.alloc(32 * count)
  for (let i = 0; i < count; i++) {
    data.writeFloatLE(i * 0.01, i * 32)
    for (let k = 3; k < 6; k++) data.writeFloatLE(0.02 + 0.001 * i, i * 32 + 4 * k)
    data.set([90, 120, 150, 255, 255, 128, 128, 128], i * 32 + 24)
  }
  await writeFile(join(tmp, 'points.bin'), data)
  await writeFile(join(tmp, 'street.json'), JSON.stringify({ count }))
  const spans = Array.from({ length: Math.ceil(lengthM / 100) }, (_, i) => ({
    endM: Math.min((i + 1) * 100, lengthM),
    ids: [0, i + 1],
  }))
  const pages = Array.from({ length: spans.length + 1 }, (_, i) => ({
    scene: '.',
    positionM: [0, 0, -i],
    rotation: [0, 0, 0, 1],
  }))
  const plan = join(tmp, 'plan.json')
  await writeFile(plan, JSON.stringify({ routeId: route.id, lengthM, loop, pages, spans }))
  const result = await exportCorridor(plan, tmp)
  route.rideSplat = result.rideSplat
  const course = (await openWorld(read)).routes[0].load()
  assert.deepEqual(course.points, base.points)
  const rs = await openRideSplat(course)
  for (const [i, span] of spans.entries()) {
    const { active, prefetch } = rs.at(i * 100)
    assert.deepEqual(active, span.ids)
    assert.deepEqual(prefetch, i + 1 < spans.length ? [i + 2] : loop && spans.length > 1 ? [1] : [])
  }
  for (let id = 0; id < pages.length; id++) {
    const page = await rs.read(id)
    assert.equal(page.count, count)
    const decoded = new Float32Array(page.points.buffer)
    for (let i = 0; i < count; i++) {
      assert(Math.abs(decoded[8 * i] - i * 0.01) < 0.00003)
      assert(Math.abs(decoded[8 * i + 3] / (0.02 + 0.001 * i) - 1) < 0.006)
      assert.deepEqual(
        page.points.subarray(32 * i + 24, 32 * i + 32),
        new Uint8Array(data.buffer, data.byteOffset + 32 * i + 24, 8),
      )
    }
  }
  console.log({ route: route.id, lengthM, loop, spans: spans.length, syntheticPages: pages.length })
} finally {
  await rm(tmp, { recursive: true, force: true })
}
