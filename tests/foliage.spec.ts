import { expect, test } from '@playwright/test'

test('forest preview toggles crown and ground shading on a geographic tile', async ({ page }) => {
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
  await page.addInitScript(() => {
    const gl = WebGL2RenderingContext.prototype
    const compile = gl.shaderSource
    gl.shaderSource = function (shader, source) {
      if (source.includes('canopyShade') && source.includes('soilMap'))
        document.documentElement.dataset.floor = 'yes'
      if (source.includes('groundVisibility') && source.includes('#define PHOTO'))
        document.documentElement.dataset.photo = 'yes'
      if (source.includes('thinLeaf')) document.documentElement.dataset.leaves = 'yes'
      return compile.call(this, shader, source)
    }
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
  for (const mode of ['flora=on', 'photoreal=on', 'flora=off']) {
    assets.length = 0
    await page.goto('/?world=forest-test&' + mode)
    await expect(page.locator('#routeName')).toHaveText('Forest')
    const root = page.locator('html')
    if (mode !== 'flora=off') {
      await expect(root).toHaveAttribute('data-floor', 'yes')
      await expect(root).toHaveAttribute('data-leaves', 'yes')
    }
    await page.selectOption('#weather', 'light-rain')
    await page.locator('#scene').screenshot()
    if (mode === 'photoreal=on') {
      await expect(root).toHaveAttribute('data-photo', 'yes')
      await expect
        .poll(() => [...assets].sort())
        .toEqual([
          'kloofendal_48d_partly_cloudy_puresky_2k.hdr',
          'norway-spruce.glb',
          'silver-birch.glb',
        ])
      await page.locator('#scene').screenshot()
    } else {
      expect(assets).toEqual([])
      expect(await root.getAttribute('data-photo')).toBeNull()
    }
    if (mode === 'flora=off') {
      expect(await root.getAttribute('data-floor')).toBeNull()
      expect(await root.getAttribute('data-leaves')).toBeNull()
    }
    expect(errors).toEqual([])
  }
})
