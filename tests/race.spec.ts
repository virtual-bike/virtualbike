import { test, expect } from '@playwright/test'

test('friends share a room, race on one clock and save independent results', async ({
  page,
  browser,
  baseURL,
}) => {
  const friend = await browser.newPage({ locale: 'zh-CN', viewport: { width: 900, height: 600 } })
  const errors: string[] = []
  for (const p of [page, friend]) {
    p.on('pageerror', (e) => errors.push(e.message))
    await p.addInitScript(() => {
      localStorage.setItem('autoPhotos', 'off')
      localStorage.setItem('quality', 'eco')
    })
  }
  try {
    await page.goto(process.env.RACE_APP || baseURL!)
    await page.click('#tools summary')
    await page.click('#race')
    await page.fill('#raceName', 'Kit')
    if (process.env.RACE_SERVER) {
      await page.locator('#raceOptions summary').click()
      await page.fill('#raceServer', process.env.RACE_SERVER)
    }
    await page.click('#createRace')
    await expect(page.locator('#roomCode')).toHaveText(/^[A-Z2-9]{6}$/)
    await expect(page.locator('#readyRace')).toBeHidden()
    await expect(page.locator('#startRace')).toBeDisabled()
    await friend.goto(await page.inputValue('#invite'))
    await expect(friend.locator('#joinRace')).toHaveText('加入比赛')
    await expect(friend.locator('#raceCourse')).toBeHidden()
    await expect(friend.locator('#createRace')).toBeHidden()
    await expect(friend.locator('#joinCode')).toBeHidden()
    await friend.fill('#raceName', 'Lee <3')
    await friend.click('#joinRace')
    await expect(friend.locator('#startRace')).toBeHidden()
    await friend.click('#readyRace')
    await expect(page.locator('#roster')).toContainText('Lee <3')
    await expect(friend.locator('#raceCourse')).toBeHidden()
    await expect(page.locator('#startRace')).toBeEnabled()
    await page.selectOption('#raceCourse', 'climb')
    await expect(friend.locator('#roomCourse')).toContainText('2 km')
    await expect(page.locator('#startRace')).toBeDisabled()
    await expect(friend.locator('#readyRace')).toHaveText('准备就绪')
    await page.selectOption('#raceCourse', 'sprint')
    await expect(friend.locator('#roomCourse')).toContainText('250 m')
    await friend.click('#readyRace')
    await expect(page.locator('#readyRace')).toBeHidden()
    await page.click('#startRace')
    await expect(friend.locator('#countdown')).toBeVisible()
    await expect(page.locator('#raceBoard')).toContainText('Lee <3', { timeout: 15000 })
    await page.evaluate(() => {
      for (let i = 0; i < 36; i++) document.getElementById('plus')!.click()
    })
    await expect(friend.locator('#raceBoard .racer').first()).toContainText('Kit')
    await expect(page.locator('#time')).not.toHaveText('00:00')
    if (process.env.RACE_SHOT) await page.screenshot({ path: process.env.RACE_SHOT })
    await expect(page.locator('#raceResult')).toContainText('Place 1 of 2', { timeout: 65000 })
    await expect(friend.locator('#raceResult')).toContainText('第 2 名', { timeout: 55000 })
    await page.click('#close')
    await page.click('#history')
    await page.click('#ride0')
    await expect(page.locator('#raceResult')).toContainText('Place 1 of 2')
    expect(errors).toEqual([])
  } finally {
    await friend.close()
  }
})

test('a different server release gets no profile, even on a valid invitation', async ({ page }) => {
  const sent: unknown[] = []
  await page.routeWebSocket('**/race', (socket) => {
    socket.onMessage((message) => sent.push(message))
    socket.send(JSON.stringify({ version: '99.99.99' }))
  })
  await page.goto('/#race=ABCDEF')
  await expect(page.locator('#raceHosting')).toBeHidden()
  await page.click('#joinRace')
  await expect(page.locator('#raceError')).toContainText('Version mismatch')
  await expect(page.locator('#raceError')).toContainText('99.99.99')
  expect(sent).toEqual([])
  await page.click('#raceClose')
  await page.click('#toggle')
  await expect(page.locator('#toggle')).toHaveText('Pause')
})

test('the host picks a timed course before creating, and guests can paste the full invitation', async ({
  page,
  browser,
}) => {
  const guest = await browser.newPage()
  try {
    await page.goto('/')
    await page.click('#tools summary')
    await page.click('#race')
    await expect(page.locator('#localHost a')).toHaveAttribute(
      'href',
      'https://railway.com/new/template/5SKtpA',
    )
    await expect(page.locator('#localHost')).toBeVisible()
    await page.locator('#raceOptions summary').click()
    await page.fill('#raceServer', 'https://ride.example.org')
    await expect(page.locator('#localHost')).toBeHidden()
    await page.fill('#raceServer', new URL(page.url()).origin)
    await page.locator('#raceOptions summary').click()
    await page.selectOption('#initialCourse', 'climb')
    await page.selectOption('#raceDuration', '120')
    await page.click('#createRace')
    await expect(page.locator('#raceCourse')).toHaveValue('climb')
    await expect(page.locator('#rosterTitle')).toContainText('1 / 10')
    await guest.goto(page.url())
    await guest.click('#tools summary')
    await guest.click('#race')
    await guest.click('#guestMode')
    await guest.fill('#joinCode', await page.inputValue('#invite'))
    await guest.fill('#raceName', 'Guest')
    await guest.press('#raceName', 'Enter')
    await expect(guest.locator('#roomCourse')).toContainText('2 km')
    await expect(guest.locator('#raceCourse')).toBeHidden()
    await expect(page.locator('#rosterTitle')).toContainText('2 / 10')
  } finally {
    await guest.close()
  }
})
