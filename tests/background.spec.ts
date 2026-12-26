import { expect, test } from '@playwright/test'
import { zipSync, strToU8 } from 'fflate'

test('an offline world changes panoramas by tile and restores the shared sky on return', async ({
  page,
}) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  await page.goto('/')
  const images = await page.evaluate(() => {
    const c = document.createElement('canvas')
    c.width = 32
    c.height = 16
    const g = c.getContext('2d')!
    return ['#ff0000', '#0000ff'].map((color) => {
      g.fillStyle = color
      g.fillRect(0, 0, c.width, c.height)
      return c.toDataURL().split(',')[1]
    })
  })
  const world = {
    formatVersion: '0.1',
    name: 'Sky',
    roads: 'roads.json',
    routes: [{ id: 'a', name: 'Sky ride', steps: [{ edge: 'road', reverse: false }] }],
    environment: {
      kind: 'geographic',
      waterLevelM: -1000,
      attribution: 'Test',
      background: { kind: 'panorama', path: 'red.png' },
      tiles: [
        {
          path: 'north.json',
          positionM: [0, 0, -200],
          radiusM: 145,
          background: { kind: 'panorama', path: 'blue.png' },
        },
        { path: 'south.json', positionM: [0, 0, 0], radiusM: 145 },
      ],
    },
  }
  const roads = {
    nodes: { a: [0, 0, 0], b: [0, 0, -200] },
    edges: {
      road: {
        from: 'a',
        to: 'b',
        widthM: 7,
        samples: [
          [0, 0, 0, 0],
          [200, 0, 0, -200],
        ],
      },
    },
  }
  const json = (data: unknown) => strToU8(JSON.stringify(data))
  const tile = (z: number) =>
    json({ x: -100, z, cols: 3, rows: 3, step: 100, heights: Array(9).fill(0) })
  const buffer = Buffer.from(
    zipSync({
      'world.json': json(world),
      'roads.json': json(roads),
      'red.png': Buffer.from(images[0], 'base64'),
      'blue.png': Buffer.from(images[1], 'base64'),
      'north.json': tile(-300),
      'south.json': tile(-100),
    }),
  )
  await page.click('#routes')
  await page.click('#imported')
  await page
    .locator('#archive')
    .setInputFiles({ name: 'sky.vbike', mimeType: 'application/zip', buffer })
  await expect(page.locator('#routeName')).toHaveText('Sky ride')
  async function sky() {
    const png = await page.screenshot({ clip: { x: 440, y: 95, width: 8, height: 8 } })
    return page.evaluate(async (data) => {
      const bitmap = await createImageBitmap(
        new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], { type: 'image/png' }),
      )
      const g = document.createElement('canvas').getContext('2d')!
      g.drawImage(bitmap, 0, 0)
      const [r, , b] = g.getImageData(4, 4, 1, 1).data
      return r - b
    }, png.toString('base64'))
  }
  await expect.poll(sky, { timeout: 15000 }).toBeGreaterThan(70)
  await page.fill('#preview', '180')
  await expect.poll(sky, { timeout: 15000 }).toBeLessThan(-70)
  await page.fill('#preview', '0')
  await expect.poll(sky, { timeout: 15000 }).toBeGreaterThan(70)
  expect(errors).toEqual([])
})
