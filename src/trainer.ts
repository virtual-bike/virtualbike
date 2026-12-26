import { clamp } from './world.ts'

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
  return { cadence, power }
}
export function simulation(percent: number) {
  const cmd = new Uint8Array([0x11, 0, 0, 0, 0, 40, 51])
  new DataView(cmd.buffer).setInt16(3, Math.round(clamp(percent, -6, 8) * 100), true)
  return cmd
}
export class Trainer {
  device?: BluetoothDevice
  cp?: Pick<BluetoothRemoteGATTCharacteristic, 'writeValueWithResponse'>
  private local?: AbortController
  localName = ''
  active = false
  power = 0
  cadence = 0
  last = 0
  grade = 0
  busy = false
  private reply?: (v?: DataView) => void
  lost: () => void
  constructor(lost: () => void) {
    this.lost = lost
  }
  get connected() {
    return !!this.localName || !!this.device?.gatt?.connected
  }
  private read(packet: DataView) {
    const { power, cadence } = decodeBike(packet)
    if (power != null && power >= -500 && power <= 4000) {
      this.power = Math.max(0, power)
      this.last = performance.now()
    }
    if (cadence != null && cadence < 260) this.cadence = cadence
  }
  async localConnect(id: string, name: string) {
    const controller = new AbortController()
    this.local = controller
    const headers = { 'X-VirtualBike': '1' }
    const response = await fetch('/api/ble/ride?id=' + id, {
      method: 'POST',
      signal: controller.signal,
      headers,
    })
    if (!response.ok || !response.body) throw Error('Trainer unavailable. Try scanning again.')
    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
    let session = '',
      buffer = '',
      paired = false
    const send = async (cmd?: BufferSource) => {
      const data = cmd ? Array.from(cmd as Uint8Array).join(',') : ''
      const r = await fetch('/api/ble/send?id=' + session + '&cmd=' + data, {
        headers,
        method: 'POST',
        signal: controller.signal,
      })
      if (!r.ok) throw Error('Trainer session ended.')
    }
    const heartbeat = setInterval(() => {
      if (session) send().catch(() => controller.abort())
    }, 2400)
    const consume = async () => {
      try {
        while (true) {
          const { done, value } = await reader.read()
          if (done) throw Error('Bluetooth stream closed.')
          buffer += value
          const messages = buffer.split('\n')
          buffer = messages.pop()!
          for (const line of messages) {
            const msg = JSON.parse(line)
            if (msg.id) session = msg.id
            if (msg.error) throw Error(msg.error)
            if (msg.data) this.read(new DataView(Uint8Array.from(msg.data).buffer))
            if (msg.reply) this.reply?.(new DataView(Uint8Array.from(msg.reply).buffer))
            if (msg.ready) {
              paired = true
              this.localName = name
              if (msg.control) this.cp = { writeValueWithResponse: send }
            }
          }
          if (paired) return
        }
      } catch (e) {
        clearInterval(heartbeat)
        controller.abort()
        throw e
      }
    }
    await consume()
    const loop = async () => {
      try {
        while (!controller.signal.aborted) await consume()
      } catch {
        if (this.local === controller) {
          this.clear()
          this.lost()
        }
      } finally {
        clearInterval(heartbeat)
      }
    }
    void loop()
  }
  async connect() {
    if (!navigator.bluetooth)
      throw Error(
        'Web Bluetooth is unavailable. Use Chrome on a supported Bluetooth device at localhost.',
      )
    const device = await navigator.bluetooth.requestDevice({ filters: [{ services: [0x1826] }] })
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
        if (features.getUint32(4, true) & (1 << 13)) {
          const cp = await service.getCharacteristic(0x2ad9)
          cp.addEventListener('characteristicvaluechanged', () => {
            if (this.device === device) this.reply?.(cp.value!)
          })
          await cp.startNotifications()
          this.cp = cp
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
        else reject(Error('Trainer did not accept control. Close other training apps and reconnect.'))
      }
      cp.writeValueWithResponse(cmd.slice()).catch(() => this.reply?.())
    })
  }
  async enable() {
    this.busy = true
    try {
      await this.command(Uint8Array.of(0))
      await this.command(Uint8Array.of(7))
      await this.command(simulation(0))
      this.active = true
      this.grade = 0
    } finally {
      this.busy = false
    }
  }
  async setGrade(target: number) {
    if (!this.active || this.busy) return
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
  async disable() {
    if (!this.active) return
    this.active = false
    while (this.busy) await new Promise((r) => setTimeout(r, 50))
    this.busy = true
    try {
      await this.command(simulation(0))
      await this.command(Uint8Array.of(8, 1))
      this.grade = 0
    } finally {
      this.busy = false
    }
  }
  private clear() {
    this.local?.abort()
    this.local = undefined
    this.localName = ''
    this.active = false
    this.cp = undefined
    this.device = undefined
    this.grade = this.power = this.cadence = this.last = 0
    this.reply?.()
  }
  disconnect() {
    const device = this.device
    this.clear()
    device?.gatt?.disconnect()
  }
}
