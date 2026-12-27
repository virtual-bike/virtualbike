import { clamp } from './world.ts'
import { localStream } from './localBle.ts'
import { Pulse } from './heart.ts'
import type { Balance } from './ride.ts'

export function decodeBike(d: DataView) {
  const flags = d.getUint16(0, true)
  let i = 2
  if (!(flags & 1)) i += 2
  if (flags & 2) i += 2
  let cadence, power
  if (flags & 4) {
    cadence = d.getUint16(i, true) / 2
    i += 2
  }
  if (flags & 8) i += 2
  if (flags & 16) i += 3
  if (flags & 32) i += 2
  if (flags & 64) power = d.getInt16(i, true)
  if (flags & 512) {
    i += (flags & 64 ? 2 : 0) + (flags & 128 ? 2 : 0) + (flags & 256 ? 5 : 0)
    if (i < d.byteLength) return { cadence, power, bpm: d.getUint8(i) }
  }
  return { cadence, power }
}
// Cycling Power Measurement (0x2A63). Both crank counters roll over at 16 bits.
export class CyclingPower {
  private last?: { turns: number; tick: number; seen: number }
  read(d: DataView, now: number) {
    const flags = d.getUint16(0, true)
    const power = d.getInt16(2, true)
    let cadence: number | undefined
    const i = 4 + (flags & 1 ? 1 : 0) + (flags & 4 ? 2 : 0) + (flags & 16 ? 6 : 0)
    if (flags & 32 && d.byteLength >= i + 4) {
      const turns = d.getUint16(i, true),
        tick = d.getUint16(i + 2, true)
      const prev = this.last
      if (!prev || turns !== prev.turns) {
        this.last = { turns, tick, seen: now }
        if (prev && now - prev.seen < 64000) {
          const dt = (tick - prev.tick) & 0xffff
          if (dt) cadence = (((turns - prev.turns) & 0xffff) * 60 * 1024) / dt
        }
      } else if (now - prev.seen >= 3000) cadence = 0
    }
    // Sent in half percents. Flag 2 marks the share as the left pedal's.
    const share = flags & 1 && d.byteLength > 4 ? d.getUint8(4) / 2 : 255
    if (share > 100) return { power, cadence }
    const left = !!(flags & 2)
    const balance: Balance = { percent: left ? 100 - share : share, right: left }
    return { power, cadence, balance }
  }
}

export function simulation(percent: number) {
  const cmd = new Uint8Array([0x11, 0, 0, 0, 0, 40, 51])
  new DataView(cmd.buffer).setInt16(3, Math.round(clamp(percent, -6, 8) * 100), true)
  return cmd
}
export function targetPower(watts: number) {
  const cmd = new Uint8Array([5, 0, 0])
  new DataView(cmd.buffer).setInt16(1, clamp(Math.round(watts), 0, 1000), true)
  return cmd
}
export type Control = 'slope' | 'erg'
export class Trainer {
  pulse = new Pulse()
  device?: BluetoothDevice
  cp?: Pick<BluetoothRemoteGATTCharacteristic, 'writeValueWithResponse'>
  private local?: AbortController
  localName = ''
  warning = ''
  private cps = new CyclingPower()
  private ftmsCadenceAt = -Infinity
  mode?: Control
  canSlope = false
  canErg = false
  power = 0
  cadence = 0
  last = 0
  grade = 0
  // Last ERG target accepted by the trainer. Zero before the first one.
  target = 0
  busy = false
  private reply?: (v?: DataView) => void
  lost: (reason?: string) => void
  constructor(lost: (reason?: string) => void) {
    this.lost = lost
  }
  get active() {
    return !!this.mode
  }
  get connected() {
    return !!this.localName || !!this.device?.gatt?.connected
  }
  private read(packet: DataView, cps = false) {
    const now = performance.now()
    let power, cadence
    try {
      const reading = cps ? this.cps.read(packet, now) : decodeBike(packet)
      if ('bpm' in reading && typeof reading.bpm === 'number') this.pulse.record(reading.bpm)
      ;({ power, cadence } = reading)
    } catch (e) {
      if (e instanceof RangeError) return
      throw e
    }
    if (power != null && power >= -500 && power <= 4000) {
      this.power = Math.max(0, power)
      this.last = now
    }
    if (cadence != null && cadence < 260) {
      if (!cps) this.ftmsCadenceAt = now
      if (!cps || now - this.ftmsCadenceAt > 2500) this.cadence = cadence
    }
  }
  async localConnect(id: string, name: string) {
    const controller = new AbortController()
    this.local = controller
    try {
      await localStream(
        'trainer',
        id,
        controller,
        (msg, send) => {
          if (msg.cps) this.read(new DataView(Uint8Array.from(msg.cps).buffer), true)
          if (msg.data) this.read(new DataView(Uint8Array.from(msg.data).buffer))
          if (msg.reply) this.reply?.(new DataView(Uint8Array.from(msg.reply).buffer))
          if (msg.ready) {
            this.localName = name
            this.warning = msg.warning || ''
            this.canSlope = !!msg.control
            this.canErg = !!msg.erg
            if (msg.control || msg.erg) this.cp = { writeValueWithResponse: send }
          }
        },
        (reason) => {
          if (this.local !== controller) return
          this.clear()
          this.lost(reason)
        },
      )
    } catch (err) {
      if (this.local === controller) this.clear()
      throw err
    }
  }
  async connect(monitor?: BluetoothDevice, meter?: BluetoothDevice) {
    if (!navigator.bluetooth)
      throw Error(
        'Web Bluetooth is unavailable. Use Chrome on a supported Bluetooth device at localhost.',
      )
    const device = await navigator.bluetooth.requestDevice({ filters: [{ services: [0x1826] }] })
    if (device.id === monitor?.id) throw Error('Select a separate heart rate monitor.')
    if (device.id === meter?.id)
      throw Error('This device is paired as your power meter. Disconnect it first.')
    this.device = device
    device.addEventListener(
      'gattserverdisconnected',
      () => {
        if (this.device !== device) return
        this.clear()
        this.lost()
      },
      { once: true },
    )
    try {
      const server = await device.gatt!.connect()
      const service = await server.getPrimaryService(0x1826)
      const data = await service.getCharacteristic(0x2ad2)
      data.addEventListener('characteristicvaluechanged', () => {
        if (this.device !== device) return
        try {
          this.read(data.value!)
        } catch {
          /* Ignore malformed packets. */
        }
      })
      await data.startNotifications()
      try {
        const features = await (await service.getCharacteristic(0x2acc)).readValue()
        const settings = features.getUint32(4, true)
        const slope = !!(settings & (1 << 13)),
          erg = !!(settings & (1 << 3))
        if (slope || erg) {
          const cp = await service.getCharacteristic(0x2ad9)
          cp.addEventListener('characteristicvaluechanged', () => {
            if (this.device === device) this.reply?.(cp.value!)
          })
          await cp.startNotifications()
          this.cp = cp
          this.canSlope = slope
          this.canErg = erg
        }
      } catch {
        /* Power-only mode remains available. */
      }
    } catch (e) {
      this.disconnect()
      throw e
    }
  }
  private async command(cmd: Uint8Array) {
    const cp = this.cp
    if (!cp || this.reply) throw Error('Trainer control unavailable.')
    return new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => this.reply?.(), 3000)
      this.reply = (d) => {
        if (d && d.byteLength >= 3 && d.getUint8(1) !== cmd[0]) return
        clearTimeout(timer)
        this.reply = undefined
        if (d && d.byteLength >= 3 && d.getUint8(0) === 128 && d.getUint8(2) === 1) resolve()
        else
          reject(Error('Trainer did not accept control. Close other training apps and reconnect.'))
      }
      cp.writeValueWithResponse(cmd.slice()).catch(() => this.reply?.())
    })
  }
  async enable(mode: Control = 'slope') {
    this.busy = true
    try {
      await this.command(Uint8Array.of(0))
      await this.command(Uint8Array.of(7))
      if (mode === 'slope') await this.command(simulation(0))
      this.mode = mode
      this.grade = this.target = 0
    } finally {
      this.busy = false
    }
  }
  async setGrade(target: number) {
    if (this.mode !== 'slope' || this.busy) return
    const next = this.grade + clamp(clamp(target, -6, 8) - this.grade, -1, 1)
    if (Math.abs(next - this.grade) < 0.05) return
    this.busy = true
    try {
      await this.command(simulation(next))
      this.grade = next
    } finally {
      this.busy = false
    }
  }
  // The trainer holds the target itself, adding torque as cadence falls. Start
  // near the current effort so that enabling ERG never grabs the pedals.
  async setPower(target: number) {
    if (this.mode !== 'erg' || this.busy) return
    const from = this.target || Math.max(50, Math.round(this.power / 5) * 5)
    const next = from + clamp(target - from, -25, 25)
    if (next === this.target) return
    this.busy = true
    try {
      await this.command(targetPower(next))
      this.target = next
    } finally {
      this.busy = false
    }
  }
  async disable() {
    if (!this.mode) return
    const flat = this.mode === 'slope' || this.canSlope
    this.mode = undefined
    while (this.busy) await new Promise((r) => setTimeout(r, 50))
    this.busy = true
    try {
      if (flat) await this.command(simulation(0))
      await this.command(Uint8Array.of(8, 1))
      this.grade = this.target = 0
    } finally {
      this.busy = false
    }
  }
  private clear() {
    this.pulse.record()
    this.local?.abort()
    this.local = undefined
    this.localName = ''
    this.warning = ''
    this.cps = new CyclingPower()
    this.ftmsCadenceAt = -Infinity
    this.mode = undefined
    this.canSlope = this.canErg = false
    this.cp = undefined
    this.device = undefined
    this.grade = this.target = this.power = this.cadence = this.last = 0
    this.reply?.()
  }
  disconnect() {
    const device = this.device
    this.clear()
    device?.gatt?.disconnect()
  }
}
