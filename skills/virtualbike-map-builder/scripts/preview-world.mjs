// Inspect the first route through the actual browser importer in a fresh profile.
import { mkdir, mkdtemp, stat } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'

const [file, ...args] = process.argv.slice(2)
const distances = [...new Set([0, ...args.map(Number)])]
if (!file || distances.some((d) => !Number.isSafeInteger(d) || d < 0))
  throw Error('Usage: node preview-world.mjs WORLD_DIR_OR_ARCHIVE [METRES ...]')
const directory = (await stat(file)).isDirectory()
if (!directory && !file.endsWith('.vbike')) throw Error('Select a world folder or .vbike archive.')
const { chromium } = createRequire(resolve('package.json'))('@playwright/test')
const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] })
try {
  const page = await browser.newPage({ locale: 'en-US', viewport: { width: 1280, height: 768 } })
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text().slice(0, 240))
  })
  await page.goto('http://127.0.0.1:5173/', { waitUntil: 'domcontentloaded' })
  await page.click('#routes')
  await page.click('#imported')
  await page.locator(directory ? '#folder' : '#archive').setInputFiles(resolve(file))
  await page.waitForFunction(
    () =>
      document.querySelector('#r0') ||
      !document.querySelector('#modal').open ||
      document.querySelector('#error')?.textContent,
  )
  if (await page.locator('#r0').count()) await page.click('#r0')
  if (await page.locator('#modal').isVisible())
    throw Error(await page.locator('#panel').innerText())
  if ((await page.locator('#sceneryMode').textContent()) !== 'Imported world')
    throw Error('World import did not complete')
  const max = Number(await page.getAttribute('#preview', 'max'))
  if (distances.some((d) => d > max)) throw Error('Preview distance exceeds ' + max + ' m')
  await mkdir('.local/previews', { recursive: true })
  const out = await mkdtemp('.local/previews/world-')
  console.log(
    out,
    await page.locator('#routeName').innerText(),
    await page.locator('#length').innerText(),
    await page.locator('#ascent').innerText(),
  )
  for (const distance of distances) {
    await page.fill('#preview', String(distance))
    await page.locator('#preview').blur()
    // Allow local scenery and tree LODs to settle after a large seek.
    await page.waitForTimeout(2500)
    if (await page.locator('#toast').isVisible())
      errors.push(await page.locator('#toast').innerText())
    const path = join(out, distance + 'm.jpg')
    await page.screenshot({ path, quality: 90 })
    console.log(
      path,
      await page.locator('#grade').innerText(),
      await page.locator('#street').textContent(),
    )
  }
  if (errors.length) throw Error([...new Set(errors)].join('\n'))
} finally {
  await browser.close()
}
