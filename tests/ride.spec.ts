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
  await page.locator('#camera').click()
  expect(errors).toEqual([])
})

test('camera filters work during a ride and persist without float render targets', async ({
  page,
}) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  await page.addInitScript(() => {
    const proto = WebGL2RenderingContext.prototype
    const getExtension = proto.getExtension
    proto.getExtension = function (name: string) {
      return name === 'EXT_color_buffer_float' ? null : getExtension.call(this, name)
    }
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
