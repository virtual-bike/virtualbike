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
  await click('tracks')
  await click('procedural')
  await page.locator('#file').setInputFiles({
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
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'platform', { value: 'Linux x86_64' })
  })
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

test('preview a geographic world without moving the ride or changing its start', async ({
  page,
}) => {
  const errors: string[] = []
  page.on('pageerror', (err) => errors.push(err.message))
  page.on('console', (m) => {
    if (m.text().includes('Shader Error')) errors.push(m.text())
  })
  const environment = {
    kind: 'geographic',
    waterLevelM: -2,
    attribution: '© OpenStreetMap contributors',
    bridges: [{ startM: 90, endM: 150 }],
    tiles: [{ path: 'terrain/test.json', positionM: [0, 0, -100], radiusM: 200 }],
    roadNames: [
      { startM: 0, name: 'Lakeside' },
      { startM: 80, name: 'Hill Street' },
    ],
  }
  const world = {
    formatVersion: '0.1',
    name: 'Map test',
    roads: 'roads.json',
    environment,
    routes: [{ id: 'a', name: 'Test route', steps: [{ edge: 'road', reverse: false }] }],
  }
  const roads = {
    nodes: { a: [0, 0, 0], b: [0, 4, -200] },
    edges: {
      road: {
        from: 'a',
        to: 'b',
        widthM: 7,
        samples: [
          [0, 0, 0, 0],
          [200, 0, 4, -200],
        ],
      },
    },
  }
  const terrain = {
    x: -160,
    z: -240,
    rows: 81,
    cols: 81,
    step: 4,
    heights: Array(81 * 81).fill(0),
    trees: [[18, -130, 12, 'conifer']],
    buildings: [
      {
        ring: [
          [10, -20],
          [20, -20],
          [20, -30],
          [10, -30],
        ],
        height: 5,
      },
    ],
  }
  const files: Record<string, unknown> = {
    'world.json': world,
    'roads.json': roads,
    'terrain/test.json': terrain,
  }
  await page.route('**/api/worlds', (route) =>
    route.fulfill({ json: [{ name: 'Local world', id: 'geo', geographic: true, count: 1 }] }),
  )
  await page.route('**/api/worlds/geo/**', (route) =>
    route.fulfill({ json: files[route.request().url().split('/geo/')[1]] }),
  )
  await page.goto('/')
  await page.locator('#routes').click()
  await page.click('#imported')
  const tile = page.waitForResponse('**/terrain/test.json')
  await page.getByText('Local world').click()
  await tile
  await expect(page.locator('#mapCredit')).toBeVisible()
  await expect(page.locator('#street')).toHaveText('Lakeside')
  await page.locator('#preview').fill('115')
  await expect(page.locator('#street')).toHaveText('Hill Street')
  await expect(page.locator('#done')).toContainText('Preview')
  await expect(page.locator('#distance')).toHaveText('0.00')
  await page.locator('#toggle').click()
  await expect(page.locator('#street')).toHaveText('Lakeside')
  await expect(page.locator('#preview')).toBeHidden()
  await page.locator('#toggle').click()
  await expect(page.locator('#preview')).toBeHidden()
  expect(errors).toEqual([])
})

test('graphics settings change render budgets and survive a reload', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  await page.goto('/')
  await page.setViewportSize({ width: 1340, height: 810 })
  const select = async (mode: string) => {
    await page.locator('#settings').click()
    await page.locator('#quality').selectOption(mode)
    await page.locator('#apply').click()
  }
  const size = () =>
    page.locator('#scene').evaluate((canvas: HTMLCanvasElement) => canvas.width * canvas.height)
  await select('eco')
  await expect.poll(size).toBeLessThanOrEqual(960000)
  await page.reload()
  await page.locator('#settings').click()
  await expect(page.locator('#quality')).toHaveValue('eco')
  await page.locator('#close').click()
  await select('high')
  await expect.poll(size).toBe(1340 * 810)
  await select('auto')
  await page.click('#tools summary')
  await page.locator('#camera').click()
  expect(errors).toEqual([])
})

test('camera filters work during a ThreeRT ride and persist', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  await page.goto('/')
  await page.locator('#toggle').click()
  for (const filter of ['Natural', 'Classic', 'Cinema']) {
    await page.keyboard.press('f')
    await expect(page.locator('#toast')).toHaveText(filter + ' filter')
    await expect(page.locator('#toggle')).toContainText('Pause')
  }
  await page.locator('#settings').click()
  await page.locator('#look').selectOption('Classic')
  await page.locator('#apply').click()
  await page.reload()
  await page.locator('#settings').click()
  await expect(page.locator('#look')).toHaveValue('Classic')
  await page.locator('#close').click()
  await page.keyboard.press('f')
  await expect(page.locator('#toast')).toHaveText('Cinema filter')
  expect(errors).toEqual([])
})

test('weather changes during a ride and persists separately from a link override', async ({
  page,
}) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  await page.goto('/')
  const weather = page.getByRole('combobox', { name: 'Weather' })
  await expect(weather).toHaveValue('clear')
  await page.locator('#toggle').click()
  await weather.selectOption('light-rain')
  await expect(page.locator('#conditions')).toHaveText('Light rain')
  await expect(page.locator('#time')).not.toHaveText('00:00', { timeout: 30000 })
  await page.keyboard.press('w')
  await expect(weather).toHaveValue('rain')
  await expect(page.locator('#toggle')).toContainText('Pause')
  await expect(page.locator('#watts')).toHaveText('180')
  await page.goto('/?weather=fog')
  await expect(weather).toHaveValue('fog')
  await page.goto('/')
  await expect(weather).toHaveValue('rain')
  await weather.selectOption('clear')
  await expect(page.locator('#conditions')).toHaveText('Clear')
  expect(errors).toEqual([])
})

test('sync selected Strava rides, compare on a GPS route, and control a pacer independently', async ({
  page,
}) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  const ride = {
    id: '17',
    name: 'Sunday <Ride>',
    distance: 480,
    seconds: 60,
    start: 1700000000000,
    gain: 3,
  }
  const streams = {
    time: [0, 30, 60],
    distance: [0, 240, 480],
    altitude: [64, 65, 67],
    latlng: [
      [47, -122],
      [47.002, -122],
      [47.004, -122],
    ],
    watts: [156, 159, 153],
    cadence: [81, 78, 80],
  }
  let reads = 0
  await page.route('**/api/status', (r) =>
    r.fulfill({ json: { configured: true, connected: true, canRead: true } }),
  )
  await page.route('**/api/strava/rides?*', (r) =>
    r.fulfill({ json: { rides: [ride], more: false } }),
  )
  await page.route('**/api/strava/streams?*', (r) => {
    reads++
    return r.fulfill({ json: { ride, streams } })
  })
  await page.goto('/')
  await page.click('#history')
  await page.click('#sync')
  await page.click('#syncNew')
  await expect(page.locator('#ride0')).toContainText(ride.name)
  await page.click('#sync')
  await page.click('#stravaRide0')
  expect(reads).toBe(1)
  await expect(page.locator('#upload')).toHaveCount(0)
  await page.click('#rideTrack')
  await expect(page.locator('#routeName')).toContainText(ride.name)
  await expect(page.locator('#ghostGap')).toContainText('Alongside')
  await page.keyboard.press('p')
  await page.locator('#pace').fill('215')
  await page.locator('#traffic').uncheck()
  await page.click('#join')
  await expect(page.locator('#paceGap')).toContainText('215 W')
  await page.click('#toggle')
  await expect(page.locator('#ghostGap')).toContainText('ahead', { timeout: 30000 })
  await page.click('#toggle')
  const gap = await page.locator('#ghostGap').innerText()
  await page.waitForTimeout(600)
  await expect(page.locator('#ghostGap')).toHaveText(gap)
  await page.reload()
  await page.click('#tools summary')
  await page.click('#partners')
  await expect(page.locator('#traffic')).not.toBeChecked()
  await expect(page.locator('#pace')).toHaveValue('215')
  await page.click('#close')
  await page.click('#history')
  await page.click('#ride0')
  page.once('dialog', (d) => d.accept())
  await page.click('#removeActivity')
  await expect(page.locator('#ride0')).toHaveCount(0)
  expect(errors).toEqual([])
})

test('import a TCX ride without GPS and a timed GPX into browser history', async ({ page }) => {
  await page.goto('/')
  await page.click('#history')
  const importXml = async (name: string, xml: string) =>
    page
      .locator('#activityFile')
      .setInputFiles({ name, mimeType: 'application/xml', buffer: Buffer.from(xml) })
  await importXml(
    'track.tcx',
    '<Activity xmlns="urn:tcx"><Track><Trackpoint><Time>2025-02-01T12:00:00Z</Time><DistanceMeters>0</DistanceMeters><Cadence>85</Cadence><Extensions><Watts>211</Watts></Extensions></Trackpoint><Trackpoint><Time>2025-02-01T12:01:00Z</Time><DistanceMeters>500</DistanceMeters></Trackpoint></Track></Activity>',
  )
  await expect(page.locator('#panel')).toContainText('211 W')
  await expect(page.locator('#rideTrack')).toHaveCount(0)
  await page.click('#close')
  await page.click('#history')
  await importXml(
    'lake.gpx',
    '<gpx><trk><trkseg><trkpt lat="47" lon="-122"><time>2025-02-01T12:00:00Z</time></trkpt><trkpt lat="47.001" lon="-122"><time>2025-02-01T12:00:30Z</time></trkpt></trkseg></trk></gpx>',
  )
  await expect(page.locator('#rideTrack')).toBeVisible()
  await expect(page.locator('#panel')).toContainText('0.11 km')
})

test('existing local rides survive the summary index upgrade', async ({ page }) => {
  await page.goto('/')
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('virtualbike', 1)
        req.onupgradeneeded = () =>
          req.result.createObjectStore('rides', { keyPath: 'id' }).put({
            id: 'legacy',
            name: 'Earlier ride',
            start: 1670000000000,
            avg: 172,
            gain: 48,
            points: [
              { t: 0, distance: 0 },
              { t: 60, distance: 463 },
            ],
          })
        req.onerror = () => reject(req.error)
        req.onsuccess = () => {
          req.result.close()
          resolve()
        }
      }),
  )
  await page.click('#history')
  await expect(page.locator('#ride0')).toContainText('Earlier ride')
  await page.click('#ride0')
  await expect(page.locator('#panel')).toContainText('172 W')
  await expect(page.locator('#fit')).toBeVisible()
})

test('an unfinished ride survives a reload and still exports a FIT file', async ({ page }) => {
  await page.goto('/')
  await page.click('#toggle')
  await expect(page.locator('#time')).toHaveText('00:12', { timeout: 40000 })
  // No pause and no Finish, as if the tab crashed.
  await page.reload()
  await page.click('#history')
  await page.locator('#panel').getByText('Lake Aurora').first().click()
  const download = page.waitForEvent('download')
  await page.click('#fit')
  expect((await download).suggestedFilename()).toMatch(/^virtualbike-.+\.fit$/)
})

test('FTP sets power zones and the live graph', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('#effort')).toBeHidden()
  await page.click('#settings')
  await page.fill('#ftp', '20')
  await page.click('#apply')
  await expect(page.locator('#error')).toContainText('Enter an FTP')
  await page.fill('#ftp', '200')
  await expect(page.locator('#zoneTable span').nth(3)).toContainText('179–208 W')
  await page.click('#apply')
  await page.click('#toggle')
  // The simulator rides at 180 W, which is 90% of FTP.
  await expect(page.locator('#zone')).toHaveText('Zone 4', { timeout: 15000 })
  await page.click('#toggle')
  await page.reload()
  await page.click('#settings')
  await expect(page.locator('#ftp')).toHaveValue('200')
})

test('frame paint tracks the selected preset and remembers a custom color', async ({ page }) => {
  await page.goto('/')
  await page.click('#settings')
  await expect(page.locator('[data-paint]')).toHaveCount(8)
  const lime = page.locator('[data-paint="#bcf234"]')
  await lime.click()
  await expect(lime).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('#bikeColor')).toHaveValue('#bcf234')
  await page.click('#apply')
  await page.click('#settings')
  await expect(lime).toHaveAttribute('aria-pressed', 'true')
  await page.fill('#bikeColor', '#391fbd')
  await expect(page.locator('#paintHex')).toHaveText('#391FBD')
  await expect(lime).toHaveAttribute('aria-pressed', 'false')
  await page.click('#apply')
  await page.reload()
  await page.click('#settings')
  await expect(page.locator('#bikeColor')).toHaveValue('#391fbd')
})
