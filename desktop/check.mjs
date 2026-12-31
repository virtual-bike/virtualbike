import { _electron as electron, expect } from '@playwright/test'
import { mkdirSync, mkdtempSync, rmSync, existsSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { binary } from './run.mjs'

const raster = process.env.THREERT_HWRT === '0'
const shots = '.local/previews/desktop' + (raster ? '/raster' : '')
mkdirSync(shots, { recursive: true })
const profile = mkdtempSync(join(tmpdir(), 'vb-check-'))
const env = {
  ...process.env,
  VB_DESKTOP_PROFILE: profile,
  VB_DESKTOP_TEST: '1',
  LANG: 'en_US.UTF-8',
}
const launch = (webgl = false) =>
  electron.launch({
    executablePath: binary,
    args: ['--lang=en-US', ...(webgl ? ['--webgl'] : [])],
    env,
    timeout: 20000,
  })
let app
try {
  app = await launch()
  const errors = []
  const page = await app.firstWindow()
  page.setDefaultTimeout(15000)
  page.on('pageerror', (e) => {
    errors.push(e.message)
    console.error(e.message)
  })
  page.on('console', (m) => {
    if (m.type() === 'error') console.error(m.text().slice(0, 160))
  })
  const click = (id) => page.locator('#' + id).click()
  await expect(page.locator('#routeName')).toHaveText('Lake Aurora', { timeout: 25000 })
  console.log(
    'Loaded',
    page.url(),
    await page.evaluate(() => ({ bluetooth: !!navigator.bluetooth, node: typeof process })),
  )
  const worlds = await page.evaluate(async () =>
    (await fetch('/api/worlds', { headers: { 'X-VirtualBike': '1' } })).json(),
  )
  console.log(
    'Maps',
    worlds.map((w) => w.id),
  )
  const linked = await page.evaluate(() => !!window.rideDisplay)
  const mode = page.locator('#threeRT')
  const canvas = page.locator('#scene')
  async function expectSize(width, height) {
    await expect(canvas).toHaveAttribute('data-resolution', width + 'x' + height, {
      timeout: 45000,
    })
    await expect(mode).toHaveAttribute('data-state', 'rendered', { timeout: 10000 })
    await expect(page.locator('#rendererMode')).toContainText(height + 'p')
    if (process.env.VB_REQUIRE_RT)
      await expect(mode).toHaveAttribute('data-renderer', 'hybrid', { timeout: 15000 })
    const output = await canvas.evaluate((el) => [
      el.width,
      el.height,
      el.clientWidth,
      el.clientHeight,
      devicePixelRatio,
    ])
    const ratio = Math.min(output[4], width / output[2], height / output[3])
    expect(Math.abs(output[0] - output[2] * ratio)).toBeLessThan(2)
    expect(Math.abs(output[1] - output[3] * ratio)).toBeLessThan(2)
    console.log('ThreeRT input', width, height, 'canvas', ...output.slice(0, 2))
  }
  async function setSize(width, height) {
    await click('settings')
    await page.selectOption('#threeRTResolution', String(height))
    await click('apply')
    await expectSize(width, height)
  }
  if (process.env.VB_REQUIRE_RT) expect(linked).toBe(true)
  if (linked) {
    await expect(mode).toHaveAttribute('data-state', 'rendered', { timeout: 45000 })
    if (process.env.VB_REQUIRE_RT)
      await expect(mode).toHaveAttribute('data-renderer', 'hybrid', { timeout: 15000 })
    if (raster) await expect(mode).toHaveAttribute('data-renderer', 'raster')
    expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(1)
    console.log('Lake Aurora default renderer', await page.locator('#rendererMode').textContent())
    await expectSize(1920, 1080)
    await page.waitForTimeout(900)
    await page.screenshot({ path: shots + '/aurora.jpg', scale: 'css' })
    if (process.env.VB_TEST_RESOLUTIONS) {
      await setSize(1280, 720)
      await setSize(3840, 2160)
      await page.screenshot({ path: shots + '/4k.jpg' })
      await setSize(1920, 1080)
    }
  }
  if (worlds.some((w) => w.id === 'hurricane-ridge')) {
    await click('routes')
    await expect(page.locator('#hurricane')).toContainText('Offline')
    await click('hurricane')
    await expect(page.locator('#routeName')).toContainText('Hurricane Ridge', { timeout: 20000 })
  }
  if (linked) {
    await app.evaluate(({ ipcMain }) => {
      globalThis.frameCount = 0
      ipcMain.on('display-presented', () => {
        globalThis.frameCount++
      })
    })
    await expect
      .poll(() => app.evaluate(() => globalThis.frameCount), { timeout: 15000 })
      .toBeGreaterThan(5)
    await page.waitForTimeout(1000)
    await page.screenshot({ path: shots + '/course.jpg', scale: 'css' })
  }
  // Exercise the real native chooser without requesting access to hardware.
  await app.evaluate(({ BrowserWindow }) => {
    const web = BrowserWindow.getAllWindows()[0].webContents
    globalThis.selectedBike = null
    web.emit(
      'select-bluetooth-device',
      { preventDefault() {} },
      [
        { deviceId: 'one', deviceName: 'Trainer A' },
        { deviceId: 'two', deviceName: 'Trainer B' },
      ],
      (id) => {
        globalThis.selectedBike = id
      },
    )
  })
  await page.getByRole('button', { name: /Trainer B/ }).click()
  await expect.poll(() => app.evaluate(() => globalThis.selectedBike)).toBe('two')
  await click('plus')
  await expect(page.locator('#watts')).toHaveText('190')
  await click('toggle')
  await expect(page.locator('#time')).not.toHaveText('00:00', { timeout: 25000 })
  if (linked) {
    await expect(page.locator('#threeRT')).toHaveAttribute('data-state', 'rendered', {
      timeout: 30000,
    })
    console.log(
      'ThreeRT after startup',
      await page.locator('#threeRT').getAttribute('aria-pressed'),
    )
    await expect(page.locator('#threeRT')).toHaveAttribute('aria-pressed', 'true')
    await click('settings')
    await expect(page.locator('#threeRTResolution')).toHaveValue('1080')
    await page.selectOption('#threeRTResolution', '1440')
    await page.selectOption('#locale', 'zh-CN')
    await expect(page.locator('label[for="threeRTResolution"]')).toHaveText('ThreeRT 分辨率')
    await page.screenshot({ path: shots + '/resolution.jpg', scale: 'css' })
    await page.selectOption('#locale', 'en')
    await expect(page.locator('#threeRTResolution')).toHaveValue('1440')
    const time = await page.locator('#time').textContent()
    await click('apply')
    await expectSize(2560, 1440)
    await expect(page.locator('#time')).toHaveText(time)
    await expect(page.locator('#watts')).toHaveText('190')
    await click('toggle')
    await expect(page.locator('#time')).not.toHaveText(time, { timeout: 10000 })
    await click('tools summary')
    await click('threeRT')
    await expect(page.locator('#threeRT')).toHaveAttribute('aria-pressed', 'false')
    await expect(page.locator('#rendererMode')).toHaveText('WebGL')
  }
  await expect(page.locator('#toggle')).toContainText('Pause')
  await click('toggle')
  await click('end')
  const fit = join(profile, 'export.fit')
  await app.evaluate(({ session }, file) => {
    session.defaultSession.once('will-download', (_event, item) => item.setSavePath(file))
  }, fit)
  await click('fit')
  await expect.poll(() => existsSync(fit), { timeout: 10000 }).toBe(true)
  expect(readFileSync(fit).toString('ascii', 8, 12)).toBe('.FIT')
  await click('close')
  await click('tools summary')
  await click('tv')
  const popup = page.waitForEvent('popup')
  await click('openTV')
  const tv = await popup
  await expect(tv.locator('.tv-view')).toBeVisible()
  await tv.close()
  await app.close()
  app = await launch(true)
  const again = await app.firstWindow()
  if (linked) await expect(again.locator('#threeRT')).toHaveAttribute('aria-pressed', 'false')
  if (linked) {
    await again.click('#settings')
    await expect(again.locator('#threeRTResolution')).toHaveValue('1440')
    await again.click('#close')
  }
  await again.click('#history', { timeout: 20000 })
  await expect(again.locator('#ride0')).toBeVisible()
  await again.click('#close')
  await again.click('#tools summary')
  await again.click('#race')
  await again.click('#createRace')
  await expect(again.locator('#rosterTitle')).toContainText('1 / 10')
  expect(errors).toEqual([])
  console.log('Bluetooth chooser, ride, FIT, TV, history and race room OK')
} finally {
  await app?.close()
  rmSync(profile, { force: true, recursive: true })
}
