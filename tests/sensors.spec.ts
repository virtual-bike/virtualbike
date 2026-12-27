import { expect, test, type Page } from '@playwright/test'

// Simulated GATT devices for a KICKR, power pedals and a Zwift Click v2.
async function hardware(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem('autoPhotos', 'off')
    const characteristic = (extra = {}) =>
      Object.assign(new EventTarget(), {
        value: undefined as DataView | undefined,
        async startNotifications() {},
        send(...bytes: number[]) {
          this.value = new DataView(Uint8Array.from(bytes).buffer)
          this.dispatchEvent(new Event('characteristicvaluechanged'))
        },
        ...extra,
      })
    const peripheral = (name: string, services: Record<string, Record<string, any>>) => {
      const device = Object.assign(new EventTarget(), {
        id: name,
        name,
        gatt: {
          connected: false,
          async connect() {
            this.connected = true
            return {
              getPrimaryService: async (id: number) => {
                if (!services[id]) throw Error('Wrong service')
                return { getCharacteristic: async (c: number) => services[id][c] }
              },
            }
          },
          disconnect() {
            if (!this.connected) return
            this.connected = false
            device.dispatchEvent(new Event('gattserverdisconnected'))
          },
        },
      })
      return device
    }
    const commands: number[][] = []
    const greetings: number[][] = []
    const bike = characteristic(),
      watts = characteristic(),
      keys = characteristic()
    const cp: any = characteristic({
      async writeValueWithResponse(cmd: Uint8Array) {
        commands.push([...cmd])
        setTimeout(() => cp.send(128, cmd[0], 1), 5)
      },
    })
    const features = {
      readValue: async () => new DataView(Uint8Array.of(3, 64, 0, 0, 12, 96, 0, 0).buffer),
    }
    const zwift = (n: number) => `0000000${n}-19ca-4651-86e5-fa29dcdd09d1`
    const devices: Record<number, any> = {
      0x1826: peripheral('KICKR CORE', {
        0x1826: { 0x2ad2: bike, 0x2acc: features, 0x2ad9: cp },
      }),
      0x1818: peripheral('ASSIOMA', { 0x1818: { 0x2a63: watts } }),
      0xfc82: peripheral('Zwift Click', {
        0xfc82: {
          [zwift(2)]: keys,
          [zwift(3)]: {
            writeValueWithoutResponse: async (d: Uint8Array) => greetings.push([...d]),
          },
          [zwift(4)]: characteristic(),
        },
      }),
    }
    let turns = 0
    setInterval(() => {
      if ((window as any).lab.still) {
        bike.send(68, 0, 0, 0, 0, 0, 0, 0)
        return watts.send(35, 0, 0, 0, 0, turns & 255, turns >> 8, 0, 0)
      }
      bike.send(68, 0, 0, 0, 160, 0, 150, 0) // 80 rpm, 150 W
      turns++
      const tick = (turns * 683) & 0xffff // 90 rpm
      watts.send(35, 0, 205, 0, 96, turns & 255, turns >> 8, tick & 255, tick >> 8)
    }, 200)
    Object.assign(window, { lab: { commands, greetings, keys, devices } })
    Object.defineProperty(navigator, 'bluetooth', {
      value: {
        requestDevice: async (o: RequestDeviceOptions & { filters: any[] }) =>
          devices[o.filters[0].services[0]],
      },
    })
  })
  await page.goto('/')
}
const commands = (page: Page) => page.evaluate(() => (window as any).lab.commands as number[][])
const press = (page: Page, low: number, high: number) =>
  page.evaluate(
    ([a, b]) => {
      const { keys } = (window as any).lab
      keys.send(0x23, 8, a, b, 255, 255, 15)
      keys.send(0x23, 8, 255, 255, 255, 255, 15)
    },
    [low, high],
  )

test('pedals replace trainer readings, ERG holds a target, and Click changes watts or gears', async ({
  page,
}) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await hardware(page)
  await page.click('#trainer')
  await page.click('#pair')
  await expect(page.locator('#live')).toHaveText('150 W · 80 rpm')
  await page.click('#meterPair')
  await expect(page.locator('#meterStatus')).toHaveText('ASSIOMA · 205 W · 90 rpm · L 48 / R 52')
  await page.click('#clickPair')
  await expect(page.locator('#clickStatus')).toContainText('Connected')
  expect(await page.evaluate(() => (window as any).lab.greetings)).toEqual([
    [82, 105, 100, 101, 79, 110, 2, 3],
  ])
  expect(await commands(page)).toEqual([])

  await page.fill('#ergTarget', '160')
  await page.fill('#ergCadence', '100')
  await page.click('#erg')
  await expect(page.locator('#mode')).toHaveText('ERG mode')
  await expect(page.locator('#watts')).toHaveText('205')
  await expect(page.locator('#cadence')).toHaveText('90')
  await page.click('#toggle')
  await expect.poll(async () => (await commands(page)).at(-1)).toEqual([5, 160, 0])
  // The pedals report 205 W at 90 rpm. Both prompts follow once settled.
  const cues = page.locator('#coach em')
  await expect(cues.nth(1)).toHaveText('Spin faster', { timeout: 10000 })
  await expect(cues.nth(0)).toHaveText('Ease off', { timeout: 15000 })
  await page.click('#trainer')
  await page.fill('#ergCadence', '95')
  await page.locator('#ergCadence').blur()
  await page.click('#pairedDone')
  await expect(cues.nth(1)).toHaveText('On target')
  await page.click('#plus')
  await expect(page.locator('#controlLabel')).toHaveText('ERG 165 W')
  // The pedals read 55 W more than the trainer, so its target drops by the 30% limit.
  await expect
    .poll(async () => (await commands(page)).at(-1), { timeout: 15000 })
    .toEqual([5, 116, 0])
  await expect(page.locator('#avg')).toHaveText('205 W')
  await press(page, 255, 0xdf)
  await expect(page.locator('#controlLabel')).toHaveText('ERG 170 W')
  await press(page, 255, 0xfd)
  await expect(page.locator('#controlLabel')).toHaveText('ERG 165 W')

  await page.click('#trainer')
  await page.click('#sim')
  await expect(page.locator('#controlLabel')).toHaveText('Gear 12')
  await expect(page.locator('#coach')).toBeHidden()
  await press(page, 255, 0xdf)
  await press(page, 255, 0xdf)
  await expect(page.locator('#controlLabel')).toHaveText('Gear 14')
  await press(page, 255, 0xfd)
  await expect(page.locator('#controlLabel')).toHaveText('Gear 13')
  await press(page, 0xdf, 255)
  await expect(page.locator('#controlLabel')).toHaveText('Gear 12')

  // A sleeping remote reconnects without interrupting the ride.
  await page.evaluate(() => (window as any).lab.devices[0xfc82].gatt.disconnect())
  await expect
    .poll(() => page.evaluate(() => (window as any).lab.greetings.length), { timeout: 10000 })
    .toBe(2)
  await press(page, 255, 0xdf)
  await expect(page.locator('#controlLabel')).toHaveText('Gear 13')
  await expect(page.locator('#toggle')).toHaveText('Pause')

  // Losing the pedals pauses, releases resistance and returns to trainer power.
  await page.evaluate(() => (window as any).lab.devices[0x1818].gatt.disconnect())
  await expect(page.locator('#toast')).toContainText('Power meter disconnected.')
  await expect(page.locator('#toggle')).toHaveText('Resume')
  await expect(page.locator('#watts')).toHaveText('150')
  await expect.poll(async () => (await commands(page)).at(-1)).toEqual([8, 1])
  expect(errors).toEqual([])
})

test('a custom workout ramps, changes segment, survives a pause and finishes', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await hardware(page)
  await page.click('#tools summary')
  await page.click('#workouts')
  await page.click('#newWorkout')
  await page.fill('#workoutName', 'Short test')
  const field = (row: number, key: string) =>
    page.locator('.segment-list .segments').nth(row).locator(`[data-key="${key}"]`)
  // A 15 s ramp, a steady segment with cadence, then a cool-down without one.
  await field(0, 'minutes').fill('0.25')
  await field(0, 'to').fill('162')
  await field(0, 'to').blur()
  await expect(field(0, 'to')).toHaveValue('160')
  await field(1, 'minutes').fill('5')
  await field(1, 'rpm').fill('110')
  await field(2, 'minutes').fill('0.25')
  await page.click('#startWorkout')
  await expect(page.locator('#error')).toHaveText('Connect a trainer with ERG mode first.')
  await page.click('#close')
  await page.click('#trainer')
  await page.click('#pair')
  await page.click('#meterPair')
  await expect(page.locator('#meterStatus')).toContainText('205 W')
  await page.click('#openWorkouts')
  await page.click('#workout0')
  await expect(field(1, 'to')).toHaveValue('')
  await page.click('#startWorkout')

  const rows = page.locator('#coach > div')
  await expect(rows).toHaveCount(2)
  await expect(rows.nth(0)).toContainText('Segment 1 of 3')
  await expect(rows.nth(0)).toContainText('Next 200 W')
  const targets = async () =>
    (await commands(page)).filter((c) => c[0] === 5).map((c) => c[1] + 256 * c[2])
  // The rider's target climbs in 5 W steps.
  const label = async () =>
    Number((await page.locator('#controlLabel').innerText()).match(/\d+/)![0])
  const seen: number[] = []
  await expect
    .poll(async () => seen.push(await label()) && seen.at(-1), {
      timeout: 14000,
      intervals: [200],
    })
    .toBeGreaterThanOrEqual(150)
  expect(seen).toEqual([...seen].sort((a, b) => a - b))
  expect(seen.filter((w) => w % 5)).toEqual([])
  expect(new Set(seen).size).toBeGreaterThan(5)

  await expect(rows.nth(0)).toContainText('Segment 2 of 3', { timeout: 20000 })
  await expect(rows).toHaveCount(3)
  await expect(rows.nth(2)).toContainText('/ 110 rpm')
  await expect(rows.nth(2)).toContainText('Spin faster')
  // 200 W, less the 55 W gap between the pedals and the trainer.
  await expect.poll(async () => (await targets()).at(-1), { timeout: 15000 }).toBe(145)
  await page.keyboard.press('ArrowUp')
  await expect(page.locator('#controlLabel')).toHaveText('ERG 205 W')
  await expect.poll(async () => (await targets()).at(-1)).toBe(150)

  await page.click('#toggle')
  await expect(page.locator('#coach')).toBeHidden()
  await expect.poll(async () => (await commands(page)).at(-1)).toEqual([8, 1])
  await page.click('#toggle')
  await expect(rows.nth(0)).toContainText('Segment 2 of 3')
  await expect(page.locator('#mode')).toHaveText('ERG mode')

  await page.click('#tools summary')
  await page.click('#workouts')
  await page.click('#skipSegment')
  await expect(rows.nth(0)).toContainText('Last segment')
  await expect(rows).toHaveCount(2)
  await expect(page.locator('#toast')).toHaveText('Workout complete. ERG mode is off.', {
    timeout: 25000,
  })
  await expect(page.locator('#coach')).toBeHidden()
  await expect(page.locator('#toggle')).toHaveText('Pause')
  await expect.poll(async () => (await commands(page)).at(-1)).toEqual([8, 1])
  expect(errors).toEqual([])
})

test('the timer starts with the first pedal stroke and waits at a standstill', async ({ page }) => {
  await hardware(page)
  const still = (on: boolean) => page.evaluate((v) => ((window as any).lab.still = v), on)
  const time = () => page.locator('#time').innerText()
  await still(true)
  await page.click('#trainer')
  await page.click('#pair')
  await page.click('#meterPair')
  await expect(page.locator('#meterStatus')).toContainText('0 W')
  await page.click('#erg')
  await page.click('#toggle')
  await expect(page.locator('#coach')).toContainText('Start pedaling')
  await page.waitForTimeout(2500)
  expect(await time()).toBe('00:00')

  await still(false)
  await expect(page.locator('#time')).toHaveText('00:06', { timeout: 15000 })
  await expect(page.locator('#coach')).toContainText('Power, 3 s average')

  await still(true)
  await expect(page.locator('#coach')).toContainText('Timer paused', { timeout: 20000 })
  const stopped = await time()
  await expect
    .poll(async () => (await commands(page)).at(-1), { timeout: 8000 })
    .toEqual([5, 50, 0])
  expect(await time()).toBe(stopped)
  // No Resume press. ERG and the timer continue by themselves.
  await expect(page.locator('#toggle')).toHaveText('Pause')
  await still(false)
  await expect(page.locator('#time')).not.toHaveText(stopped)
  await expect.poll(async () => (await commands(page)).at(-1)![1]).toBeGreaterThan(100)
})
