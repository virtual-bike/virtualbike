import { test, expect } from '@playwright/test'

test('TV window receives video and live ride data without the private UI', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (err) => errors.push(err.message))
  await page.goto('/')
  await page.click('#tools summary')
  await page.locator('#tv').click()
  const popup = page.waitForEvent('popup')
  await page.locator('#openTV').click()
  const tv = await popup
  tv.on('pageerror', (err) => errors.push(err.message))
  await expect(tv).toHaveTitle('VirtualBike TV')
  const video = tv.locator('video')
  await expect
    .poll(() => video.evaluate((el: HTMLVideoElement) => el.videoWidth), { timeout: 20000 })
    .toBeGreaterThan(0)
  await expect(tv.locator('canvas, #modal, #history, #trainer')).toHaveCount(0)
  const stat = (name: string) => tv.locator('[data-stat="' + name + '"]')
  await expect(stat('status')).toHaveText('Ready')
  await page.locator('#plus').click()
  await expect(stat('watts')).toHaveText('190')
  await page.locator('#toggle').click()
  await expect(stat('status')).toHaveText('Riding')
  await expect(stat('speed')).not.toHaveText('0.0', { timeout: 15000 })
  await page.locator('#toggle').click()
  await expect(stat('status')).toHaveText('Paused')
  await expect(stat('time')).toHaveText(await page.locator('#time').innerText())
  await page.locator('#toggle').click()
  await tv.close()
  await expect(page.locator('#tv')).not.toHaveClass(/active/)
  await expect(page.locator('#toggle')).toHaveText('Pause')
  await page.keyboard.press('t')
  const again = page.waitForEvent('popup')
  await page.locator('#openTV').click()
  const second = await again
  await page.click('#tools summary')
  await page.locator('#tv').click()
  const closed = second.waitForEvent('close')
  await page.locator('#stopTV').click()
  await closed
  await expect(page.locator('#tv')).not.toHaveClass(/active/)
  expect(errors).toEqual([])
})

test('blocked TV window offers a same-window layout that preserves the ride', async ({ page }) => {
  await page.addInitScript(() => {
    window.open = () => null
  })
  await page.goto('/')
  await page.keyboard.press('t')
  await page.locator('#openTV').click()
  await expect(page.locator('#error')).toContainText('Allow pop-ups')
  await page.locator('#mirrorTV').click()
  await expect(page.locator('header')).toBeHidden()
  await expect(page.locator('.tv-view')).toBeVisible()
  await page.locator('#tvRide').click()
  await expect(page.locator('#tvRide')).toHaveText('Pause')
  await page.keyboard.press('ArrowUp')
  await expect(page.locator('[data-stat="watts"]')).toHaveText('190')
  await page.keyboard.press('t')
  await expect(page.locator('.tv-view')).toHaveCount(0)
  await expect(page.locator('header')).toBeVisible()
  await expect(page.locator('#toggle')).toHaveText('Pause')
  await expect(page.locator('#watts')).toHaveText('190')
  await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(false)
})

test('local Mac TV menu searches automatically, safely displays names and supports retry', async ({
  page,
}) => {
  await page.addInitScript(() =>
    Object.defineProperty(navigator, 'platform', { value: 'MacIntel' }),
  )
  let scans = 0
  await page.route('**/api/airplay', (route) => {
    expect(route.request().headers()['x-virtualbike']).toBe('1')
    scans++
    if (scans === 3) return route.abort()
    return route.fulfill({ json: { displays: scans === 1 ? ['Living Room', '<img src=x>'] : [] } })
  })
  await page.goto('/')
  await page.keyboard.press('t')
  const results = page.locator('#airplayResults')
  await expect(page.locator('#castTarget [data-receiver]')).toHaveText([
    'Living Room · AirPlay',
    '<img src=x> · AirPlay',
  ])
  await expect(page.locator('#modal img')).toHaveCount(0)
  await page.selectOption('#castTarget', 'airplay:Living Room')
  await page.click('#scanAirplay')
  await expect(results).toContainText('No displays found')
  await expect(page.locator('#castTarget')).toHaveValue('airplay')
  await page.click('#scanAirplay')
  await expect(results).toContainText('Search unavailable')
  await page.click('#mirrorTV')
  await expect(page.locator('.tv-view')).toBeVisible()
})

test.describe('direct cast from a local Mac', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() =>
      Object.defineProperty(navigator, 'platform', { value: 'MacIntel' }),
    )
    await page.route('**/api/airplay', (route) =>
      route.fulfill({ json: { displays: ['Den & TV'] } }),
    )
  })

  test('AirPlay only starts on click, preserves the ride and waits for OS confirmation', async ({
    page,
  }) => {
    const requests: string[] = []
    await page.route('**/api/cast?*', (route) => {
      expect(route.request().method()).toBe('POST')
      requests.push(new URL(route.request().url()).search)
      return route.fulfill({ json: { status: 'requested' } })
    })
    await page.goto('/')
    await page.click('#toggle')
    await page.keyboard.press('t')
    await expect(page.locator('#castTarget')).toHaveValue('airplay:Den & TV')
    expect(requests).toEqual([])
    await page.click('#castTV')
    await expect(page.locator('#toast')).toContainText('Finish sharing')
    expect(requests).toEqual(['?mode=airplay&display=Den+%26+TV'])
    await expect(page.locator('.tv-view')).toBeVisible()
    await expect(page.locator('#tvRide')).toHaveText('Pause')
    await page.keyboard.press('t')
    await expect(page.locator('#toggle')).toHaveText('Pause')
  })

  test('Chrome picker works after permission failure and retry', async ({ page }) => {
    let attempts = 0
    await page.route('**/api/cast?*', (route) => {
      expect(new URL(route.request().url()).search).toBe('?mode=chrome')
      return route.fulfill({ json: { status: ++attempts === 1 ? 'permission' : 'picker' } })
    })
    await page.goto('/')
    await page.keyboard.press('t')
    await page.selectOption('#castTarget', 'chrome')
    await page.click('#castTV')
    await expect(page.locator('#error')).toContainText('Accessibility')
    await expect(page.locator('.tv-view')).toHaveCount(0)
    await expect(page.locator('#castTarget')).toHaveValue('chrome')
    await page.click('#castTV')
    await expect(page.locator('#toast')).toContainText('Choose your TV in Chrome')
    await expect(page.locator('.tv-view')).toBeVisible()
  })

  test('exiting the TV layout cancels a pending request', async ({ page }) => {
    let finish!: () => void
    const pending = new Promise<void>((resolve) => {
      finish = resolve
    })
    await page.route('**/api/cast?*', async (route) => {
      await pending
      await route.fulfill({ json: { status: 'unavailable' } })
    })
    await page.goto('/')
    await page.keyboard.press('t')
    const request = page.waitForRequest('**/api/cast?*')
    await page.click('#castTV')
    await request
    const cancelled = page.waitForEvent('requestfailed', (req) => req.url().includes('/api/cast?'))
    await page.keyboard.press('t')
    await cancelled
    finish()
    await expect(page.locator('.tv-view')).toHaveCount(0)
    await expect(page.locator('#modal')).toBeHidden()
  })
})
