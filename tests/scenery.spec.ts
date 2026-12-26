import { test, expect } from '@playwright/test'
import Pbf from 'pbf'

const file = {
  name: 'ride.gpx',
  mimeType: 'application/gpx+xml',
  buffer: Buffer.from(
    '<gpx><trk><name>Track</name><trkseg><trkpt lon="0" lat="0"><ele>15</ele></trkpt><trkpt lon="0" lat="0.001"><ele>19</ele></trkpt></trkseg></trk></gpx>',
  ),
}

test('geographic worker decodes real tile formats and switching a track preserves grade', async ({
  page,
  context,
}) => {
  const requests: string[] = []
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/')
  const png = Buffer.from(
    await page.evaluate(() => {
      const c = document.createElement('canvas')
      c.width = c.height = 256
      const ctx = c.getContext('2d')!
      ctx.fillStyle = 'rgb(128,15,0)'
      ctx.fillRect(0, 0, 256, 256)
      return c.toDataURL().split(',')[1]
    }),
    'base64',
  )
  // A square water polygon in the SE quadrant of the origin tile.
  const mvt = new Pbf()
  mvt.writeMessage(
    3,
    (_, layer) => {
      layer.writeVarintField(15, 2)
      layer.writeStringField(1, 'water')
      layer.writeVarintField(5, 4096)
      layer.writeMessage(
        2,
        (_, feature) => {
          feature.writeVarintField(3, 3)
          feature.writePackedVarint(4, [9, 40, 40, 26, 300, 0, 0, 300, 299, 0, 15])
        },
        null,
      )
    },
    null,
  )
  const data = Buffer.from(mvt.finish())
  const headers = { 'access-control-allow-origin': '*' }
  await context.route('https://tiles.openfreemap.org/**', (r) => {
    const url = r.request().url()
    requests.push(url)
    return url.endsWith('planet')
      ? r.fulfill({
          headers,
          json: { tiles: ['https://tiles.openfreemap.org/planet/test/{z}/{x}/{y}.pbf'] },
        })
      : r.fulfill({ headers, body: data })
  })
  await context.route('https://s3.amazonaws.com/**', (r) => {
    requests.push(r.request().url())
    return r.fulfill({ headers, body: png, contentType: 'image/png' })
  })
  await page.click('#routes')
  await page.click('#tracks')
  await expect(page.locator('#procedural')).toHaveAttribute('aria-pressed', 'true')
  await page.locator('#file').setInputFiles(file)
  await expect(page.locator('#routeName')).toHaveText('Track')
  await expect(page.locator('#grade')).toHaveText('3.6%')
  await page.fill('#preview', '60')
  expect(requests).toEqual([])
  await page.click('#routes')
  await page.click('#tracks')
  await page.click('#geographic')
  await expect(page.locator('#modeInfo')).toContainText('OpenFreeMap')
  await page.click('#reuseTrack')
  await expect(page.locator('#sceneryMode')).toHaveText('Geographic', { timeout: 20000 })
  await expect(page.locator('#tileCredit')).toBeVisible()
  await expect(page.locator('#preview')).toHaveValue('60')
  await expect(page.locator('#grade')).toHaveText('3.6%')
  await expect
    .poll(() =>
      page.locator('#map').evaluate((canvas: HTMLCanvasElement) => {
        const pixels = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data
        let n = 0
        for (let i = 0; i < pixels.length; i += 4)
          if (pixels[i] === 42 && pixels[i + 1] === 97 && pixels[i + 2] === 120) n++
        return n
      }),
    )
    .toBeGreaterThan(100)
  expect(requests.some((url) => url.endsWith('/14/8192/8192.pbf'))).toBeTruthy()
  expect(requests.some((url) => url.endsWith('/13/4096/4096.png'))).toBeTruthy()
  await page.click('#routes')
  await page.click('#tracks')
  await page.click('#procedural')
  await page.click('#reuseTrack')
  await expect(page.locator('#sceneryMode')).toHaveText('Procedural')
  await expect(page.locator('#tileCredit')).toBeHidden()
  await expect(page.locator('#grade')).toHaveText('3.6%')
  expect(errors).toEqual([])
})

test('missing map sources leave a rideable track with a clear warning', async ({
  page,
  context,
}) => {
  await context.route('https://tiles.openfreemap.org/**', (r) => r.abort())
  await context.route('https://s3.amazonaws.com/**', (r) => r.abort())
  await page.goto('/')
  await page.click('#routes')
  await page.click('#tracks')
  await page.click('#geographic')
  await page.locator('#file').setInputFiles(file)
  await expect(page.locator('#sceneryMode')).toHaveText('Geographic · partial', { timeout: 20000 })
  await page.click('#toggle')
  await expect(page.locator('#toggle')).toHaveText('Pause')
})

test('importing a Hugging Face world uses a pinned revision without contacting geography services', async ({
  page,
  context,
}) => {
  const revision = 'f'.repeat(40)
  const requests: string[] = []
  await context.route('https://**/*', (r) => {
    const url = r.request().url()
    requests.push(url)
    const headers = { 'access-control-allow-origin': '*' }
    if (url.endsWith('/api/datasets/sample/world'))
      return r.fulfill({ headers, json: { sha: revision } })
    if (url.endsWith('/' + revision + '/world.json'))
      return r.fulfill({
        headers,
        json: {
          formatVersion: '0.1',
          name: 'Imported',
          roads: 'roads.json',
          routes: [{ id: 'r', name: 'River', steps: [{ edge: 'a', reverse: false }] }],
        },
      })
    if (url.endsWith('/' + revision + '/roads.json'))
      return r.fulfill({
        headers,
        json: {
          nodes: { a: [0, 0, 0], b: [0, 0, -100] },
          edges: {
            a: {
              from: 'a',
              to: 'b',
              widthM: 6,
              samples: [
                [0, 0, 0, 0],
                [100, 0, 0, -100],
              ],
            },
          },
        },
      })
    return r.abort()
  })
  await page.goto('/')
  await page.click('#routes')
  await page.click('#imported')
  await expect(page.locator('#rw')).toBeHidden()
  await page.fill('#hf', 'sample/world')
  await page.click('#hfLoad')
  await expect(page.locator('#routeName')).toHaveText('River')
  await expect(page.locator('#sceneryMode')).toHaveText('Imported world')
  expect(requests).toHaveLength(3)
})
