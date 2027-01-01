import { createServer } from 'node:http'
import { once } from 'node:events'
import { resolve } from 'node:path'
import { mkdirSync, readFileSync, existsSync } from 'node:fs'
import { staticHandler } from '../server/race-server.mjs'
import { chromium, webkit, expect } from '@playwright/test'

const folder = resolve('.local/ios')
const serve = staticHandler(folder + '/Web')
const shots = resolve('.local/previews/ios')
mkdirSync(shots, { recursive: true })
const server = createServer((req, res) => {
  if (req.url === '/api/worlds') req.url = '/worlds.json'
  serve(req, res)
})
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const engine = process.env.VB_CHROMIUM ? chromium : webkit
let browser
try {
  browser = await engine.launch(
    engine === chromium
      ? {
          args: [
            '--use-gl=angle',
            '--use-angle=vulkan',
            '--enable-features=Vulkan',
            '--ignore-gpu-blocklist',
          ],
        }
      : {},
  )
  const page = await browser.newPage({
    viewport: { width: 1024, height: 740 },
    hasTouch: true,
    isMobile: true,
    locale: 'en-US',
  })
  const errors = []
  page.on('pageerror', (e) => {
    console.log(e.message)
    errors.push(e.message)
  })
  page.on('console', (m) => {
    if (m.type() === 'error') console.log(m.text().slice(0, 230))
  })
  page.setDefaultTimeout(25000)
  // Mock only WKScriptMessageHandler. Exercise the real iOS transport and web GATT decoders.
  await page.addInitScript(() => {
    const routes = {
      1826: ['2ad2', '2acc', '2ad9'],
      1818: ['2a63'],
      '180d': ['2a37'],
      fc82: [2, 3, 4].map((n) => '0000000' + n + '-19ca-4651-86e5-fa29dcdd09d1'),
    }
    window.writes = []
    let turns = 0
    window.metalPackets = []
    let active = false
    const send = (id, chr, bytes) => window.bikeEvent({ id, chr, bytes })
    const bike = {
      postMessage: async ({ op, id, service, chr, bytes, name, data, packet }) => {
        if (op === 'toggleMetal') {
          active = !active
          window.bikeEvent({ state: active ? 'starting' : 'closed' })
          if (active) window.bikeEvent({ state: 'ready' })
        }
        if (op === 'frame') window.metalPackets.push(packet)
        if (op === 'scan') return { id: service, name: 'Sensor ' + service }
        if (op === 'connect') return routes[service]
        if (op === 'read') return [3, 64, 0, 0, 12, 96, 0, 0]
        if (op === 'notify' && chr === '2ad2')
          setInterval(() => send(id, chr, [68, 0, 0, 0, 160, 0, 150, 0]), 200)
        if (op === 'notify' && chr === '2a37') setInterval(() => send(id, chr, [0, 139]), 300)
        if (op === 'notify' && chr === '2a63')
          setInterval(() => {
            const tick = ++turns * 683
            send(id, chr, [
              35,
              0,
              205,
              0,
              96,
              turns & 255,
              turns >> 8,
              tick & 255,
              (tick >> 8) & 255,
            ])
          }, 200)
        if (op === 'command' || op === 'write') window.writes.push(bytes)
        if (op === 'write') setTimeout(() => send(id, chr, [128, bytes[0], 1]), 10)
        if (op === 'share') window.shared = [name, atob(data).slice(8, 12)]
        return true
      },
    }
    Object.defineProperty(window, 'webkit', {
      value: { messageHandlers: { bike } },
      configurable: true,
    })
    localStorage.setItem('autoPhotos', 'off')
  })
  const click = (id) => page.locator('#' + id).click()
  const check = (selector, text) =>
    expect(page.locator('#' + selector)).toContainText(text, { timeout: 15000 })
  await page.goto('http://127.0.0.1:' + server.address().port + '/')
  await page.waitForFunction(() => document.documentElement.classList.contains('ios'))
  const metal = await page.evaluate(() => window.bikeMetal)
  if (metal) {
    const state = (state) => page.evaluate((state) => window.bikeEvent({ state }), state)
    const scene = page.locator('#scene')
    await page.waitForFunction(() => window.metalPackets.length >= 2)
    expect(await page.evaluate(() => window.metalPackets[0].road.name)).toBe('Lake Aurora')
    await expect(scene).toBeVisible()
    await state('raster')
    await state('rendered')
    await expect(scene).toBeHidden()
    await check('rendererMode', 'ThreeRT · Raster · 540p')
    await state('hybrid')
    await expect(scene).toBeHidden()
    await check('rendererMode', 'ThreeRT · Hybrid RT · 540p')
    await page.locator('#threeRT').evaluate((el) => el.click())
    await check('rendererMode', 'WebGL')
    await expect(scene).toBeVisible()
    await page.evaluate(() => {
      window.metalPackets.length = 0
      document.getElementById('threeRT').click()
    })
    await page.waitForFunction(() => window.metalPackets[0]?.road)
    await state('rendered')
    await state('error')
    await check('rendererMode', 'WebGL')
    await expect(scene).toBeVisible()
    console.log('Metal bridge, mode changes, restart and fallback passed')
  } else await expect(page.locator('#threeRT')).toBeHidden()
  await page.waitForTimeout(1500)
  await page.screenshot({ path: shots + '/ipad.jpg' })
  await click('pulse')
  await click('heartPair')
  await check('bpm', '139')
  if (await page.locator('#close').isVisible()) await click('close')
  await click('trainer')
  await click('pair')
  await check('live', '150 W · 80 rpm')
  await click('meterPair')
  await check('meterStatus', '205 W · 90 rpm')
  await click('clickPair')
  await check('clickStatus', 'Connected')
  expect(await page.evaluate(() => window.writes[0])).toEqual([82, 105, 100, 101, 79, 110, 2, 3])
  await page.fill('#ergTarget', '160')
  await click('erg')
  await check('mode', 'ERG mode')
  await click('toggle')
  await expect
    .poll(() => page.evaluate(() => window.writes.some((c) => c[0] === 5)), { timeout: 12000 })
    .toBe(true)
  await page.waitForTimeout(1600)
  await page.evaluate(() => window.dispatchEvent(new Event('bikePause')))
  await check('toggle', 'Resume')
  await click('end')
  await click('fit')
  await expect.poll(() => page.evaluate(() => window.shared?.[1])).toBe('.FIT')
  await click('close')
  await page.reload()
  await click('history')
  await check('ride0', 'Lake Aurora')
  await click('close')
  await page.setViewportSize({ width: 390, height: 760 })
  await page.waitForTimeout(1500)
  await page.screenshot({ path: shots + '/iphone.jpg' })
  if (await page.evaluate(() => window.desktopWorlds.includes('lake-washington-loop'))) {
    await click('routes')
    await check('washington', 'Offline')
    await click('washington')
    await check('routeName', 'Lake Washington Loop')
    await page.waitForTimeout(900)
    await page.screenshot({ path: shots + '/lake.jpg' })
  }
  if (metal) {
    const plan = JSON.parse(readFileSync(folder + '/MetalGame/files.json'))
    expect(plan.renderer).toBe('hybrid')
    for (const f of Object.keys(plan.files))
      expect(existsSync(folder + '/MetalGame/' + f)).toBe(true)
  }
  expect(errors).toEqual([])
  console.log(
    engine.name(),
    'iOS UI, cycling sensors, ERG, interruption, FIT sharing and history passed',
  )
} finally {
  await browser?.close()
  server.close()
}
