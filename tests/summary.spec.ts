import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { unzipSync } from 'fflate'

test('ride photos and heart rate survive History, upload only FIT and retain the activity link', async ({
  page,
}) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  let uploads = 0
  await page.route('**/api/status', (r) =>
    r.fulfill({ json: { configured: true, canUpload: true } }),
  )
  await page.route('**/api/strava/upload?*', (r) => {
    const body = r.request().postDataBuffer()!
    expect(body.subarray(8, 12).toString()).toBe('.FIT')
    expect(body.byteLength).toBeLessThan(10000)
    uploads++
    return r.fulfill({ json: { id: 123 } })
  })
  await page.route('**/api/strava/progress?*', (r) => r.fulfill({ json: { activity: '789' } }))
  await page.addInitScript(() => {
    const data = Object.assign(new EventTarget(), {
      value: new DataView(Uint8Array.of(6, 143).buffer),
      async startNotifications() {
        this.dispatchEvent(new Event('characteristicvaluechanged'))
      },
    })
    const sensor = Object.assign(new EventTarget(), {
      id: 'bpm',
      name: 'Test HR',
      gatt: {
        connect: async () => ({
          getPrimaryService: async () => ({ getCharacteristic: async () => data }),
        }),
        disconnect() {},
      },
    })
    Object.defineProperty(navigator, 'bluetooth', { value: { requestDevice: async () => sensor } })
  })
  await page.goto('/')
  await page.click('#settings')
  await page.locator('.fold > summary').filter({ hasText: 'Heart rate' }).click()
  await page.click('#heartPair')
  await expect(page.locator('#heartStatus')).toContainText('143 bpm')
  await page.click('#apply')
  await page.click('#toggle')
  await page.keyboard.press('s')
  await page.click('#photo')
  await page.click('#end')
  await expect(page.locator('.ride-stats')).toContainText('143 bpm')
  await expect(page.locator('.ride-stats')).toContainText('86 rpm')
  await expect(page.locator('#photos')).toContainText('1 / 2')
  await page.getByRole('button', { name: 'Next photo' }).click()
  await expect(page.locator('#photos')).toContainText('2 / 2')
  const file = page.waitForEvent('download')
  await page.click('#zip')
  const zip = unzipSync(await readFile(await (await file).path()))
  expect(Object.keys(zip)).toHaveLength(2)
  for (const image of Object.values(zip)) expect([...image.slice(0, 2)]).toEqual([255, 216])
  await page.reload()
  await page.click('#history')
  await page.click('#ride0')
  await expect(page.locator('#photos')).toContainText('1 / 2')
  await expect(page.locator('.ride-stats')).toContainText('143 bpm')
  expect(uploads).toBe(0)
  await page.click('#upload')
  await expect(page.locator('#stravaActivity')).toHaveAttribute(
    'href',
    'https://www.strava.com/activities/789',
    { timeout: 15000 },
  )
  await page.click('#close')
  await page.click('#history')
  await page.click('#ride0')
  await expect(page.locator('#stravaActivity')).toBeVisible()
  await expect(page.locator('#upload')).toHaveCount(0)
  expect(uploads).toBe(1)
  expect(errors).toEqual([])
})

test('automatic photos can be disabled and absent heart rate stays missing', async ({ page }) => {
  await page.goto('/')
  await page.click('#settings')
  await page.uncheck('#autoPhotos')
  await page.click('#apply')
  await page.reload()
  await page.click('#toggle')
  await expect(page.locator('#time')).not.toHaveText('00:00', { timeout: 30000 })
  await page.click('#end')
  await expect(page.locator('.ride-stats')).toContainText('180 W')
  await expect(page.locator('#panel')).toContainText('No heart rate recorded')
  await expect(page.locator('#photos')).toHaveCount(0)
})

test('heart rate stays on the left and pairs a watch during a ride', async ({ page }) => {
  await page.addInitScript(() => {
    const sample = Object.assign(new EventTarget(), {
      value: new DataView(Uint8Array.of(1, 158, 0).buffer),
      async startNotifications() {
        this.dispatchEvent(new Event('characteristicvaluechanged'))
      },
    })
    const watch = Object.assign(new EventTarget(), {
      id: 'watch',
      name: 'Garmin',
      gatt: {
        connect: async () => ({
          getPrimaryService: async (id: number) => {
            if (id !== 0x180d) throw Error('Wrong service')
            return { getCharacteristic: async (id: number) => id === 0x2a37 && sample }
          },
        }),
        disconnect() {},
      },
    })
    Object.defineProperty(navigator, 'bluetooth', { value: { requestDevice: async () => watch } })
  })
  await page.goto('/')
  await expect(page.locator('.stats #pulse')).toContainText('Connect')
  await page.click('#toggle')
  await page.click('#pulse')
  await expect(page.locator('#heartHelp')).toContainText('Apple Watch')
  await page.click('#heartPair')
  await expect(page.locator('#heartStatus')).toHaveText('Garmin · 158 bpm')
  await page.click('#close')
  await expect(page.locator('#bpm')).toHaveText('158 bpm')
  await expect(page.locator('#toggle')).toHaveText('Pause')
  await expect(page.locator('#pulse')).toContainText('Heart rate')
  await page.click('#pulse')
  await page.click('#heartPair')
  await expect(page.locator('#bpm')).toHaveText('Connect')
  await page.click('#close')
  await expect(page.locator('#toggle')).toHaveText('Pause')
})

test('Linux monitor discovery works without Web Bluetooth', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'bluetooth', { value: undefined })
    Object.defineProperty(navigator, 'platform', { value: 'Linux x86_64' })
  })
  await page.route('**/api/ble/scan?sensor=heart', (route) =>
    route.fulfill({ json: { devices: [{ id: 'chest', name: 'Chest strap' }] } }),
  )
  await page.goto('/')
  await page.click('#pulse')
  await expect(page.locator('#heartPair')).toBeHidden()
  await page.click('#heartLinux')
  await expect(page.locator('#heartList button')).toHaveText('Chest strap')
})
