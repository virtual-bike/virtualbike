import { test, expect } from '@playwright/test'
test('ride, pause, export FIT, recover history and switch worlds', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/')
  const click = async (id: string) => page.locator('#' + id).click()
  await click('plus')
  await expect(page.locator('#watts')).toHaveText('190')
  await click('toggle')
  await expect(page.locator('#time')).not.toHaveText('00:00', { timeout: 30000 })
  await click('toggle')
  await expect(page.locator('#toggle')).toContainText('Resume')
  await click('end')
  const download = page.waitForEvent('download')
  await click('fit')
  expect((await download).suggestedFilename()).toMatch(/\.fit$/)
  await click('close')
  await click('history')
  await expect(page.locator('#ride0')).toContainText('Lake Aurora')
  await click('close')
  await click('routes')
  await click('ridge')
  await click('r1')
  await expect(page.locator('#routeName')).toContainText('观景台')
  await click('routes')
  await page
    .locator('#file')
    .setInputFiles({
      name: 'loop.gpx',
      mimeType: 'application/gpx+xml',
      buffer: Buffer.from(
        '<gpx><trk><name>Coastal ride</name><trkseg><trkpt lat="0" lon="0"><ele>0</ele></trkpt><trkpt lat="0.001" lon="0"><ele>4</ele></trkpt></trkseg></trk></gpx>',
      ),
    })
  await expect(page.locator('#routeName')).toContainText('Coastal ride')
  await expect(page.locator('#grade')).toHaveText('3.6%')
  expect(errors).toEqual([])
})
test('local bridge displays power without activating trainer control', async ({ page }) => {
  await page.route('**/api/ble/scan', (route) =>
    route.fulfill({ json: { devices: [{ id: 'test', name: 'Test KICKR' }] } }),
  )
  await page.route('**/api/ble/ride?*', (route) =>
    route.fulfill({
      body: '{"id":"test"}\n{"ready":true,"control":false}\n{"data":[68,0,0,0,180,0,212,0]}\n',
      contentType: 'application/x-ndjson',
    }),
  )
  await page.goto('/')
  await page.locator('#trainer').click()
  await page.locator('#linux').click()
  await expect(page.locator('#dev0')).toContainText('Test KICKR')
  // A closed stream must drop the connection and return to the simulator.
  await page.locator('#dev0').click()
  await expect(page.locator('#mode')).toHaveText('Simulator')
})
