// Local KITTI 0039 regression check against the full decoded scene.
// Run with the Vite dev server and the generated world installed.
import assert from 'node:assert/strict'
import { chromium } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { PerspectiveCamera } from 'three'
import { reconstruction } from '../../src/splats/reconstruction.ts'
import { openWorld } from '../../src/load.ts'
import { openRideSplat } from '../../src/ridesplat.ts'
const dir = '.local/worlds/karlsruhe-roadside/'
const read = (path) => readFile(dir + path)
const c = (await openWorld(read)).routes[0].load()
const rs = await openRideSplat(c)
const { pages, spans } = JSON.parse(await read(c.rideSplat.index))
const all = await Promise.all(
  pages.map(async (_, i) => {
    const p = await rs.read(i)
    const layer = reconstruction(p.points, 'roadside')
    layer.mesh.position.fromArray(p.positionM)
    layer.mesh.quaternion.fromArray(p.rotation)
    return layer
  }),
)
const browser = await chromium.launch(
  process.env.VBIKE_VULKAN
    ? {
        args: [
          '--use-gl=angle',
          '--use-angle=vulkan',
          '--enable-features=Vulkan',
          '--ignore-gpu-blocklist',
          '--disable-dev-shm-usage',
        ],
      }
    : {},
)
try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 850 },
  })
  const requests = [],
    errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('response', (r) => {
    if (r.url().endsWith('.rsp')) requests.push([r.url().split('/').at(-1), r.status()])
  })
  await page.goto(
    new URL('/?world=karlsruhe-roadside', process.env.VBIKE_URL ?? 'http://127.0.0.1:5173').href,
  )
  await page.waitForFunction(() => Number(document.querySelector('#preview')?.max) === 136)
  await page.waitForFunction(
    () =>
      performance.getEntriesByType('resource').filter((e) => e.name.endsWith('.rsp')).length >= 5,
  )
  await page.evaluate(async () => {
    const src = performance
      .getEntriesByType('resource')
      .map((e) => e.name)
      .find((n) => n.includes('/deps/three.js'))
    if (!src) throw Error('Three.js Vite module missing')
    const { Mesh } = await import(src)
    const orig = Mesh.prototype.onBeforeRender
    Mesh.prototype.onBeforeRender = function (renderer, scene, camera, ...args) {
      if (this.name.endsWith('.rsp')) {
        window.pose = {
          pos: camera.position.toArray(),
          q: camera.quaternion.toArray(),
          f: camera.fov,
          a: camera.aspect,
          active: scene.children.filter((obj) => obj.name.endsWith('.rsp')).map((obj) => obj.name),
        }
      }
      return orig.call(this, renderer, scene, camera, ...args)
    }
  })
  for (let mode = 0; mode < 4; mode++) {
    const frames = await page.evaluate(
      async ({ mode, length, ends }) => {
        const slider = document.querySelector('#preview')
        slider.step = 'any'
        if (mode) document.querySelector('#camera').click()
        const frames = []
        const stops = Array.from({ length: Math.ceil(length) }, (_, i) => i)
          .concat(
            ends.map((t) => t - 0.01),
            length,
          )
          .sort((a, b) => a - b)
        for (const s of stops) {
          window.pose = null
          slider.value = String(s)
          slider.dispatchEvent(new Event('input'))
          if (s === 0) await new Promise((resolve) => setTimeout(resolve, 600))
          await new Promise(requestAnimationFrame)
          if (!window.pose) await new Promise(requestAnimationFrame)
          if (!window.pose) throw Error('No camera at ' + s)
          frames.push({ s, ...window.pose })
        }
        return frames
      },
      { mode, length: c.length, ends: spans.map((row) => row.endM) },
    )
    let unplanned = 0,
      unloaded = 0,
      missingFrames = 0,
      peak = 0,
      total = 0
    for (const { s, pos, q, f, a, active } of frames) {
      const camera = new PerspectiveCamera(f, a, 0.08, 3400)
      camera.position.fromArray(pos)
      camera.quaternion.fromArray(q)
      const plan = rs.at(s).active
      peak = Math.max(peak, active.length)
      let missing = 0
      all.forEach((layer, i) => {
        const count = layer.update(camera, { width: 1440, height: 850 }, false)
        total += count
        if (!plan.includes(i)) unplanned += count
        if (!active.includes(pages[i].path)) missing += count
      })
      unloaded += missing
      if (missing) missingFrames++
    }
    console.log({
      mode,
      frames: frames.length,
      unplanned,
      unloaded,
      missingFrames,
      peak,
      total,
      requests: requests.length,
    })
    assert.equal(unplanned, 0)
    assert.equal(unloaded, 0)
    assert.ok(total > 0 && peak <= 6)
    assert.deepEqual(errors, [])
    assert.ok(requests.every(([, status]) => status === 200 || status === 304))
    requests.length = 0
  }
} finally {
  await browser.close()
}
