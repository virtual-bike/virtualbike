import { CyclingPower } from './trainer.ts'
import type { Balance } from './ride.ts'

// Accessories that pair next to the trainer. Each owns its Bluetooth link, so
// losing one never drops the trainer or its resistance control.
abstract class Accessory {
  device?: BluetoothDevice
  connected = false
  protected abstract subscribe(server: BluetoothRemoteGATTServer): Promise<void>
  protected abstract dropped(device: BluetoothDevice): void
  get name() {
    return this.device?.name || ''
  }
  protected async choose(
    options: RequestDeviceOptions,
    used: (BluetoothDevice | undefined)[],
    conflict: string,
  ) {
    if (!navigator.bluetooth)
      throw Error('Bluetooth is unavailable here. Try Chrome on a computer with Bluetooth.')
    const device = await navigator.bluetooth.requestDevice(options)
    if (used.some((other) => other?.id === device.id)) throw Error(conflict)
    this.device = device
    device.addEventListener('gattserverdisconnected', () => {
      if (this.device !== device || !this.connected) return
      this.connected = false
      this.dropped(device)
    })
    try {
      await this.attach(device)
    } catch (e) {
      if (this.device === device) this.disconnect()
      throw e
    }
  }
  protected async attach(device: BluetoothDevice) {
    const server = await device.gatt!.connect()
    if (this.device === device) await this.subscribe(server)
    // The rider may disconnect while a slow connection is still settling.
    if (this.device !== device) return device.gatt!.disconnect()
    if (!device.gatt!.connected) throw Error('Sensor disconnected while pairing. Try again.')
    this.connected = true
  }
  disconnect() {
    const device = this.device
    this.device = undefined
    this.connected = false
    device?.gatt?.disconnect()
  }
}

// Pedals, cranks and other Cycling Power sensors. Read-only.
export class PowerMeter extends Accessory {
  power = 0
  // Undefined until the meter reports crank revolutions.
  cadence?: number
  balance?: Balance
  last = 0
  private cps = new CyclingPower()
  private lost: () => void
  constructor(lost: () => void) {
    super()
    this.lost = lost
  }
  pair(...used: (BluetoothDevice | undefined)[]) {
    // Smart trainers also broadcast Cycling Power. Older browsers ignore the
    // exclusion and fall back to the conflict check.
    const options = {
      filters: [{ services: [0x1818] }],
      exclusionFilters: [{ services: [0x1826] }],
    }
    return this.choose(options, used, 'Select your power meter, not the trainer.')
  }
  protected async subscribe(server: BluetoothRemoteGATTServer) {
    const device = this.device
    this.reset()
    const service = await server.getPrimaryService(0x1818)
    const data = await service.getCharacteristic(0x2a63)
    data.addEventListener('characteristicvaluechanged', () => {
      if (this.device === device && data.value) this.read(data.value, performance.now())
    })
    await data.startNotifications()
  }
  read(packet: DataView, now: number) {
    if (packet.byteLength < 4) return
    const { power, cadence, balance } = this.cps.read(packet, now)
    if (power < -500 || power > 4000) return
    this.power = Math.max(0, power)
    this.last = now
    // Coasting has no meaningful split.
    this.balance = power > 0 ? balance : undefined
    if (cadence != null && cadence < 260) this.cadence = cadence
    // Crank data without a rate yet: show zero, never the trainer's cadence.
    else if (packet.getUint16(0, true) & 32) this.cadence ??= 0
  }
  private reset() {
    this.cps = new CyclingPower()
    this.power = this.last = 0
    this.cadence = this.balance = undefined
  }
  protected dropped() {
    this.disconnect()
    this.lost()
  }
  disconnect() {
    super.disconnect()
    this.reset()
  }
}

// Zwift publishes no specification for the Click v2. The service, greeting and
// button bits follow the MIT-licensed incyclist/devices implementation.
const zwift = (id: number) => `0000000${id}-19ca-4651-86e5-fa29dcdd09d1`
const greeting = Uint8Array.of(0x52, 0x69, 0x64, 0x65, 0x4f, 0x6e, 2, 3) // "RideOn", 2, 3
const buttons = { b: 0x20, minus: 0x100, plus: 0x1000 }

// Returns pressed buttons as set bits, or undefined for other message types.
export function decodeButtons(d: DataView) {
  if (d.byteLength < 3 || d.getUint8(0) !== 0x23 || d.getUint8(1) !== 8) return
  let released = 0
  for (let i = 0; i < 5 && i + 2 < d.byteLength; i++) {
    const byte = d.getUint8(i + 2)
    released |= (byte & 127) << (7 * i)
    if (byte < 128) return ~released
  }
}

export class Clicker extends Accessory {
  private held = 0
  private shift: (step: 1 | -1) => void
  private asleep: () => void
  constructor(shift: (step: 1 | -1) => void, asleep: () => void) {
    super()
    this.shift = shift
    this.asleep = asleep
  }
  pair() {
    return this.choose({ filters: [{ services: [0xfc82] }] }, [], '')
  }
  protected async subscribe(server: BluetoothRemoteGATTServer) {
    const device = this.device
    this.held = 0
    const service = await server.getPrimaryService(0xfc82)
    const events = await service.getCharacteristic(zwift(2))
    const replies = await service.getCharacteristic(zwift(4))
    const requests = await service.getCharacteristic(zwift(3))
    events.addEventListener('characteristicvaluechanged', () => {
      if (this.device === device && events.value) this.read(events.value)
    })
    await events.startNotifications()
    await replies.startNotifications()
    await requests.writeValueWithoutResponse(greeting)
  }
  read(packet: DataView) {
    const now = decodeButtons(packet)
    if (now === undefined) return
    // Held buttons repeat. Shift once, when the button goes down.
    const pressed = now & ~this.held
    this.held = now
    if (pressed & buttons.plus) this.shift(1)
    // The right remote works without the left one, so its B button shifts down too.
    if (pressed & (buttons.minus | buttons.b)) this.shift(-1)
  }
  protected dropped(device: BluetoothDevice) {
    this.asleep()
    void this.recover(device)
  }
  // The remotes sleep between shifts. Keep trying until a button wakes them.
  private async recover(device: BluetoothDevice) {
    while (this.device === device && !this.connected) {
      try {
        await this.attach(device)
      } catch {
        await new Promise((r) => setTimeout(r, 2000))
      }
    }
  }
}
