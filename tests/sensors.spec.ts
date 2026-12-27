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

test('pedals replace trainer readings, ERG holds a target, and Click shifts only on slopes', async ({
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
  await page.click('#erg')
  await expect(page.locator('#mode')).toHaveText('ERG mode')
  await expect(page.locator('#watts')).toHaveText('205')
  await expect(page.locator('#cadence')).toHaveText('90')
  await page.click('#toggle')
  await expect.poll(async () => (await commands(page)).at(-1)).toEqual([5, 160, 0])
  await page.click('#plus')
  await expect(page.locator('#controlLabel')).toHaveText('ERG 165 W')
  await expect.poll(async () => (await commands(page)).at(-1)).toEqual([5, 165, 0])
  await press(page, 255, 0xdf)
  await expect(page.locator('#toast')).toHaveText('Gears are off in ERG mode.')

  await page.click('#trainer')
  await page.click('#sim')
  await expect(page.locator('#controlLabel')).toHaveText('Gear 12')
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
