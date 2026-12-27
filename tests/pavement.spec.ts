import { expect, test } from '@playwright/test'

test('asphalt loads shared surface maps by default and supports a lightweight fallback', async ({
  page,
}) => {
  const errors: string[] = []
  const maps: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  page.on('response', (res) => {
    const name = new URL(res.url()).pathname.split('/').pop()!
    if (res.ok() && name.startsWith('asphalt_01_')) maps.push(name)
  })
  await page.goto('/')
  await expect.poll(() => [...maps].sort()).toEqual(['asphalt_01_arm.jpg', 'asphalt_01_nor_gl.jpg'])
  await page.fill('#preview', '241')
  await page.selectOption('#weather', 'light-rain')
  await page.locator('#scene').screenshot()
  expect(errors).toEqual([])
  maps.length = 0
  await page.goto('/?pavement=off')
  await page.locator('#scene').screenshot()
  expect(maps).toEqual([])
  expect(errors).toEqual([])
})
