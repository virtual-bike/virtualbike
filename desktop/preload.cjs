const { contextBridge, ipcRenderer } = require('electron')

const maps = process.argv.find((x) => x.startsWith('--vb-maps='))
if (process.isMainFrame && maps)
  contextBridge.exposeInMainWorld('desktopWorlds', maps.slice(10).split(','))
if (process.isMainFrame && process.argv.includes('--vb-display')) {
  contextBridge.exposeInMainWorld('rideDisplay', {
    autoStart: !process.argv.includes('--webgl'),
    resolution: (value) => ipcRenderer.send('display-resolution', value),
    present: (draw) =>
      ipcRenderer.on('display-pixels', (_, pixels, width, height) => {
        draw(pixels, width, height)
        ipcRenderer.send('display-presented')
      }),
    toggle: () => ipcRenderer.send('display-toggle'),
    send: (packet) => ipcRenderer.send('display-frame', packet),
    listen: (fn) => ipcRenderer.on('display-state', (_, state, height) => fn(state, height)),
  })
}

// Bluetooth names are untrusted. Keep the chooser in the isolated preload
// and return only the ID of a device explicitly selected by the rider.
let picker, list
ipcRenderer.on('devices', (_, devices) => {
  if (!devices) {
    picker?.remove()
    picker = undefined
    return
  }
  if (!picker) {
    const zh = document.documentElement.lang === 'zh-CN'
    picker = document.createElement('dialog')
    picker.style.cssText = 'padding:24px;max-height:75vh;overflow:auto;width:min(400px,90vw)'
    const title = document.createElement('h2')
    title.textContent = zh ? '正在搜索蓝牙设备…' : 'Scanning for Bluetooth devices…'
    list = document.createElement('div')
    list.style.cssText = 'display:grid;gap:8px;margin:18px 0'
    const cancel = document.createElement('button')
    cancel.textContent = zh ? '取消' : 'Cancel'
    cancel.onclick = () => picker.close()
    picker.onclose = () => ipcRenderer.send('device', '')
    picker.append(title, list, cancel)
    document.body.append(picker)
    picker.showModal()
  }
  const buttons = new Map(Array.from(list.children, (b) => [b.value, b]))
  for (const { deviceId, deviceName } of devices) {
    let b = buttons.get(deviceId)
    if (!b) {
      b = document.createElement('button')
      b.value = deviceId
      b.className = 'outline'
      b.onclick = () => ipcRenderer.send('device', deviceId)
      list.append(b)
    }
    b.textContent = (deviceName || 'Bluetooth') + ' · ' + deviceId.slice(-5)
    buttons.delete(deviceId)
  }
  buttons.forEach((b) => b.remove())
})
