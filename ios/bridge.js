// Loaded before the web bundle. Only the signed app installs the reply handler.
;(() => {
  const handler = window.webkit?.messageHandlers?.bike
  if (!handler || window.top !== window) return
  const call = (op, args = {}) => handler.postMessage({ op, ...args })
  const uuid = (value) =>
    typeof value === 'number' ? value.toString(16).padStart(4, '0') : value.toLowerCase()
  const view = (bytes) => new DataView(Uint8Array.from(bytes).buffer)
  const devices = new Map()
  const key = (id, chr) => ({ id, chr })
  class Characteristic extends EventTarget {
    constructor(id, chr) {
      super()
      this.address = key(id, chr)
    }
    async startNotifications() {
      await call('notify', this.address)
      return this
    }
    async readValue() {
      return (this.value = view(await call('read', this.address)))
    }
    write(op, data) {
      const bytes = ArrayBuffer.isView(data)
        ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
        : new Uint8Array(data)
      return call(op, { ...this.address, bytes: Array.from(bytes) })
    }
    writeValueWithResponse(data) {
      return this.write('write', data)
    }
    writeValueWithoutResponse(data) {
      return this.write('command', data)
    }
  }

  async function requestDevice(options) {
    const service = uuid(options.filters[0].services[0])
    const { id, name } = await call('scan', { service })
    const chars = new Map()
    const device = Object.assign(new EventTarget(), { id, name })
    device.gatt = {
      connected: false,
      async connect() {
        devices.set(id, { device, chars })
        try {
          const ids = await call('connect', { id, service })
          if (devices.get(id)?.device !== device) throw Error('Disconnected')
          for (const chr of ids) chars.set(chr, new Characteristic(id, chr))
          this.connected = true
          return this
        } catch (e) {
          if (devices.get(id)?.device === device) devices.delete(id)
          throw e
        }
      },
      async getPrimaryService(value) {
        if (!this.connected || uuid(value) !== service) throw Error('Service unavailable')
        return {
          async getCharacteristic(value) {
            const c = chars.get(uuid(value))
            if (!c) throw Error('Characteristic unavailable')
            return c
          },
        }
      },
      disconnect() {
        if (devices.get(id)?.device !== device) return
        devices.delete(id)
        this.connected = false
        void call('disconnect', { id }).catch(() => {})
      },
    }
    return device
  }
  Object.defineProperty(navigator, 'bluetooth', { value: { requestDevice } })
  let state = () => {}
  function displayState(value) {
    // A change in ray tracing availability doesn't hide an already presented layer.
    if (value.startsWith('tile:')) return state(value)
    if (value !== 'hybrid' && value !== 'raster')
      document.documentElement.classList.toggle('metal', value === 'rendered')
    state(value, 540)
  }
  window.rideDisplay = {
    start: () => call('startMetal').catch(() => displayState('error')),
    async photo() {
      const jpeg = atob(await call('photo'))
      return new Blob([Uint8Array.from(jpeg, (c) => c.charCodeAt(0))], { type: 'image/jpeg' })
    },
    listen: (fn) => (state = fn),
    send: (packet) => call('frame', { packet }).catch(() => displayState('error')),
  }
  window.bikeEvent = (event) => {
    if (event.state) {
      displayState(event.state)
      return
    }
    const entry = devices.get(event.id)
    if (!entry) return
    if (event.disconnected) {
      devices.delete(event.id)
      entry.device.gatt.connected = false
      entry.device.dispatchEvent(new Event('gattserverdisconnected'))
    } else {
      const c = entry.chars.get(event.chr)
      if (!c) return
      c.value = view(event.bytes)
      c.dispatchEvent(new Event('characteristicvaluechanged'))
    }
  }
  window.bikeIOS = {
    async share(blob, name) {
      const data = await new Promise((resolve, reject) => {
        const reader = new FileReader()
        reader.onerror = () => reject(reader.error)
        reader.onload = () => resolve(reader.result.split(',')[1])
        reader.readAsDataURL(blob)
      })
      await call('share', { name, data })
    },
  }
  document.documentElement.classList.add('ios')
  if (!localStorage.getItem('quality')) localStorage.setItem('quality', 'eco')
})()
