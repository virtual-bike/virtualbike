import { expect, test } from '@playwright/test'

test('ThreeRT loads forest assets and draws a geographic tile using WebGPU', async ({ page }) => {
  const errors: string[] = []
  const assets: string[] = []
  page.on('response', (response) => {
    const name = new URL(response.url()).pathname.split('/').pop()!
    if (response.ok() && /(^silver-birch.glb$|^norway-spruce.glb$|\.hdr$)/.test(name))
      assets.push(name)
  })
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text())
  })
  const files: Record<string, unknown> = {
    'world.json': {
      formatVersion: '0.1',
      name: 'Forest',
      roads: 'roads.json',
      routes: [{ id: 'ride', name: 'Forest', steps: [{ edge: 'r', reverse: false }] }],
      environment: {
        kind: 'geographic',
        waterLevelM: -20,
        attribution: 'Fixture',
        tiles: [{ path: 'terrain.json', positionM: [0, 0, -20], radiusM: 80 }],
      },
    },
    'roads.json': {
      nodes: { a: [0, 0, 0], b: [0, 0, -110] },
      edges: {
        r: {
          from: 'a',
          to: 'b',
          widthM: 7,
          samples: [
            [0, 0, 0, 0],
            [110, 0, 0, -110],
          ],
        },
      },
    },
    'terrain.json': {
      x: -40,
      z: -64,
      step: 4,
      rows: 21,
      cols: 21,
      heights: Array(441).fill(0),
      trees: [
        [7, -9, 10, 'conifer'],
        [-8, -35, 8, 'conifer'],
        [24, -50, 16, 'conifer'],
      ],
    },
  }
  await page.route('**/api/worlds/forest-test/*', (route) =>
    route.fulfill({ json: files[route.request().url().split('/').pop()!] }),
  )
  await page.goto('/?world=forest-test')
  await expect(page.locator('#routeName')).toHaveText('Forest')
  await expect(page.locator('#threeRT')).toHaveAttribute('data-state', 'rendered', {
    timeout: 30000,
  })
  await expect(page.locator('#threeRT')).toHaveAttribute('data-renderer', 'raster')
  expect(await page.evaluate(() => (window as any).ThreeRT.host.id)).toBe('browser')
  expect(assets).toEqual(
    expect.arrayContaining([
      'silver-birch.glb',
      'norway-spruce.glb',
      'kloofendal_48d_partly_cloudy_puresky_2k.hdr',
    ]),
  )
  expect(
    await page.locator('#scene').evaluate((c: HTMLCanvasElement) => !!c.getContext('webgpu')),
  ).toBe(true)
  await page.selectOption('#weather', 'light-rain')
  await page.locator('#scene').screenshot()
  expect(errors).toEqual([])
})

test('missing WebGPU leaves an actionable message without requesting WebGL', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'gpu', { value: undefined })
    const old = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function (
      this: HTMLCanvasElement,
      name: string,
      ...args: unknown[]
    ) {
      if (name.includes('webgl')) document.documentElement.dataset.webgl = name
      return Reflect.apply(old, this, [name, ...args])
    } as typeof old
  })
  await page.goto('/')
  await expect(page.locator('#gpuError')).toContainText('WebGPU')
  await expect(page.locator('#threeRT')).toHaveAttribute('data-state', 'error')
  expect(await page.locator('html').getAttribute('data-webgl')).toBeNull()
})
