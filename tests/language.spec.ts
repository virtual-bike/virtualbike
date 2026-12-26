import { test, expect } from '@playwright/test'

test('change languages on a live ride and the TV without resetting the ride', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('autoPhotos', 'off'))
  await page.goto('/')
  await page.selectOption('#weather', 'light-rain')
  await page.click('#plus')
  await page.click('#tv')
  const opening = page.waitForEvent('popup')
  await page.click('#openTV')
  const tv = await opening
  await page.click('#toggle')
  await page.click('#language')
  await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN')
  await expect(page.locator('#toggle')).toHaveText('暂停')
  await expect(page.locator('#watts')).toHaveText('190')
  await expect(page.locator('#weather')).toHaveValue('light-rain')
  await expect(page.locator('#conditions')).toHaveText('小雨')
  await expect(page.locator('#weather option:checked')).toHaveText('小雨')
  await expect(page.locator('#camera')).toHaveAccessibleName('切换视角')
  await expect(tv.locator('.tv-stats')).toContainText('功率')
  await expect(tv.locator('[data-stat="status"]')).toHaveText('骑行中')
  await page.click('#language')
  await expect(page.locator('#toggle')).toHaveText('Pause')
  await expect(tv.locator('.tv-stats')).toContainText('Power')
  await tv.close()
  await page.click('#language')
  await page.click('#photo')
  await page.click('#end')
  await expect(page.locator('#modal h2')).toHaveText('骑行总结')
  await expect(page.locator('.ride-stats')).toContainText('平均值')
  await expect(page.locator('#photos')).toContainText('保存 JPEG')
  await page.reload()
  await expect(page.locator('#history')).toHaveText('历史记录')
  await page.click('#history')
  await page.click('#ride0')
  await expect(page.locator('#upload')).toHaveText('上传至 Strava')
  await expect(page.locator('#photos')).toContainText('手动')
})

test.describe('Chinese browser', () => {
  test.use({ locale: 'zh-CN' })
  test('follow browser language, preserve user names and settings, remember English override', async ({
    page,
  }) => {
    await page.goto('/')
    await expect(page).toHaveTitle('VirtualBike — 骑行')
    await page.click('#routes')
    await expect(page.locator('#rw')).toHaveAttribute('placeholder', '路线链接或 ID')
    await page.click('#rwLoad')
    await expect(page.locator('#error')).toContainText('请输入路线 ID')
    await page
      .locator('#file')
      .setInputFiles({
        name: 'route.gpx',
        mimeType: 'application/gpx+xml',
        buffer: Buffer.from(
          '<gpx><trk><name>History</name><trkseg><trkpt lat="0" lon="0"/><trkpt lat="0.001" lon="0"/></trkseg></trk></gpx>',
        ),
      })
    await expect(page.locator('#routeName')).toHaveText('History')
    await page.click('#settings')
    await page.fill('#weight', '65')
    await page.selectOption('#quality', 'eco')
    await page.selectOption('#look', 'Classic')
    await page.selectOption('#locale', 'en')
    await expect(page.locator('#apply')).toHaveText('Save settings')
    await expect(page.locator('#weight')).toHaveValue('65')
    await expect(page.locator('#quality')).toHaveValue('eco')
    await expect(page.locator('#look option:checked')).toHaveText('Classic')
    await page.click('#apply')
    await expect(page.locator('#routeName')).toHaveText('History')
    await page.reload()
    await expect(page.locator('#toggle')).toHaveText('Start ride')
    await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  })
})
