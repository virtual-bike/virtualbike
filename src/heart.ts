import { localStream } from './localBle.ts'

// Both FTMS and the FIT record field reserve 255 for missing data.
export function validBpm(n: unknown): n is number {
  return typeof n === 'number' && Number.isInteger(n) && n > 0 && n < 255
}

export function decodeHeart(data: DataView) {
  if (data.byteLength < 2) return
  const flags = data.getUint8(0)
  if ((flags & 6) === 4) return // Contact supported, but the sensor is off the rider.
  if (flags & 1 && data.byteLength < 3) return
  const n = flags & 1 ? data.getUint16(1, true) : data.getUint8(1)
  return validBpm(n) ? n : undefined
}

export class Pulse {
  private value?: number
  private seen = -Infinity
  record(bpm?: number) {
    this.value = validBpm(bpm) ? bpm : undefined
    this.seen = performance.now()
  }
  get bpm() {
    return performance.now() - this.seen < 5000 ? this.value : undefined
  }
}

// A separate sensor is optional and never owns the trainer connection.
export class HeartMonitor extends Pulse {
  device?: BluetoothDevice
  private local?: AbortController
  private localName = ''
  get name() {
    return this.device ? this.device.name || 'Heart rate monitor' : this.localName
  }
  async localConnect(id: string, name: string, lost: (reason: string) => void) {
    const controller = new AbortController()
    this.local = controller
    try {
      await localStream(
        'heart',
        id,
        controller,
        (msg) => {
          if (msg.heart) this.record(decodeHeart(new DataView(Uint8Array.from(msg.heart).buffer)))
          if (msg.ready) this.localName = name
        },
        (reason) => {
          if (this.local !== controller) return
          this.disconnect()
          lost(reason)
        },
      )
    } catch (e) {
      if (this.local === controller) this.disconnect()
      throw e
    }
  }
  async pair(trainer?: BluetoothDevice, lost?: () => void) {
    if (!navigator.bluetooth)
      throw Error('Use a browser with Web Bluetooth to pair a heart rate monitor.')
    const device = await navigator.bluetooth.requestDevice({ filters: [{ services: [0x180d] }] })
    if (device.id === trainer?.id) throw Error('Select a separate heart rate monitor.')
    this.device = device
    device.addEventListener(
      'gattserverdisconnected',
      () => {
        if (this.device === device) {
          this.device = undefined
          this.record()
          lost?.()
        }
      },
      { once: true },
    )
    try {
      const server = await device.gatt!.connect()
      const service = await server.getPrimaryService(0x180d)
      const data = await service.getCharacteristic(0x2a37)
      data.addEventListener('characteristicvaluechanged', () => {
        if (this.device === device && data.value) this.record(decodeHeart(data.value))
      })
      await data.startNotifications()
    } catch (e) {
      this.disconnect()
      throw e
    }
  }
  disconnect() {
    this.local?.abort()
    this.local = undefined
    this.localName = ''
    const device = this.device
    this.device = undefined
    this.record()
    device?.gatt?.disconnect()
  }
}
