import { expect, test } from '@playwright/test'

const routeId = '3291145589988776655'
const gpx =
  '<gpx><trk><name>Valley</name><trkseg><trkpt lat="47" lon="-122"><ele>30</ele></trkpt><trkpt lat="47.001" lon="-122"><ele>34</ele></trkpt></trkseg></trk></gpx>'

test('Ride with GPS and a Strava route link load rideable elevation in one session', async ({
  page,
}) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.route('**/api/route?id=42329875', (r) =>
    r.fulfill({
      json: {
        name: 'Lake Loop',
        points: [
          [-122, 47, 20],
          [-122, 47.001, 16],
        ],
      },
    }),
  )
  let authorized = false
  await page.route('**/api/status', (r) =>
    r.fulfill({ json: { configured: true, canRoutes: authorized } }),
  )
  await page.route('**/api/strava/connect?mode=routes&lang=en', (r) =>
    r.fulfill({ json: { url: 'about:blank' } }),
  )
  await page.route('**/api/strava/route?id=' + routeId, (r) => r.fulfill({ json: { gpx } }))
  await page.goto('/')
  await page.click('#routes')
  await page.click('#tracks')
  await page.fill('#rw', 'https://ridewithgps.com/routes/42329875?foo=1')
  await page.click('#rwLoad')
  await expect(page.locator('#routeName')).toHaveText('Lake Loop')
  await expect(page.locator('#grade')).toHaveText('-3.6%')
  await page.click('#routes')
  await page.click('#tracks')
  await page.fill('#stravaRoute', 'https://www.strava.com/activities/123')
  await page.click('#stravaLoad')
  await expect(page.locator('#error')).toContainText('History → Sync Strava')
  await expect(page.locator('#error')).toBeInViewport()
  await page.fill('#stravaRoute', 'https://www.strava.com/routes/' + routeId + '?share=true')
  await page.press('#stravaRoute', 'Enter')
  await expect(page.locator('#panel')).toContainText('public Strava routes')
  authorized = true
  await page.click('#oauth')
  await expect(page.locator('#routeName')).toHaveText('Valley', { timeout: 15000 })
  await expect(page.locator('#grade')).toHaveText('3.6%')
  await page.fill('#preview', '50')
  await expect(page.locator('#done')).toContainText('Preview')
  await page.click('#toggle')
  await expect(page.locator('#toggle')).toHaveText('Pause')
  expect(errors).toEqual([])
})

test('pick a private route from Strava in Chinese, then load a numeric route ID', async ({
  page,
}) => {
  await page.route('**/api/status', (r) =>
    r.fulfill({ json: { configured: true, canRoutes: true, canPrivateRoutes: true } }),
  )
  await page.route('**/api/strava/routes?page=1&private=1', (r) =>
    r.fulfill({
      json: { routes: [{ id: routeId, name: 'Lake <ridge>', distance: 111 }], more: false },
    }),
  )
  await page.route('**/api/strava/route?id=' + routeId, (r) =>
    r.fulfill({ json: { gpx: gpx.replace('<name>Valley</name>', '') } }),
  )
  await page.route('**/api/strava/route?id=456', (r) => r.fulfill({ json: { gpx } }))
  await page.goto('/')
  await page.click('#settings')
  await page.selectOption('#locale', 'zh-CN')
  await page.click('#apply')
  await page.click('#routes')
  await page.click('#tracks')
  await page.check('#privateRoutes')
  await page.click('#myRoutes')
  await expect(page.locator('#modal h2')).toHaveText('我的 Strava 路线')
  await page.click('#sr0')
  await expect(page.locator('#routeName')).toHaveText('Lake <ridge>')
  await page.click('#routes')
  await page.click('#tracks')
  await page.fill('#stravaRoute', '456')
  await page.click('#stravaLoad')
  await expect(page.locator('#routeName')).toHaveText('Valley')
})

test('the first screen offers offline and public rides without a login', async ({ page }) => {
  let requests = 0
  let ridgeRequests = 0
  await page.route('https://huggingface.co/api/datasets/virtualbike/hurricane-ridge', (route) => {
    ridgeRequests++
    return route.abort()
  })
  await page.route(
    'https://huggingface.co/api/datasets/virtualbike/lake-washington-loop',
    (route) => {
      requests++
      return route.abort()
    },
  )
  await page.goto('/')
  await expect(page.locator('#startHint')).toBeVisible()
  await expect(page.locator('#time')).toBeHidden()
  await expect(page.locator('#pulse')).toBeVisible()
  await page.click('#routes')
  await expect(page.locator('#alpine')).toBeVisible()
  await expect(page.locator('#washington')).toBeVisible()
  await expect(page.locator('#coast')).toContainText('Harbor Coast')
  await expect(page.locator('#hurricane')).toContainText('Hurricane Ridge')
  await expect(page.locator('#trackSources')).toBeHidden()
  expect(requests).toBe(0)
  await page.click('#washington')
  await expect(page.locator('#error')).toContainText('choose an offline route')
  expect(requests).toBe(1)
  expect(ridgeRequests).toBe(0)
  await page.click('#hurricane')
  await expect(page.locator('#error')).toContainText('Could not load Hurricane Ridge')
  expect(ridgeRequests).toBe(1)
  await page.click('#alpine')
  await page.click('#toggle')
  await expect(page.locator('#time')).toBeVisible()
  await expect(page.locator('#end')).toBeVisible()
  await expect(page.locator('#startHint')).toBeHidden()
})
