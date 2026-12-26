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
