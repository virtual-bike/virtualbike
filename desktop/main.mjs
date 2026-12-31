import { app, BrowserWindow, dialog, ipcMain, Menu, shell } from 'electron'
import { existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { once } from 'node:events'
import { createLocalServer } from '../server/local.mjs'
import { desktopResolution } from '../src/quality.ts'
import { openDisplay } from './display.mjs'

// A stable origin keeps IndexedDB, local storage and OAuth callbacks intact.
const port = process.env.VB_DESKTOP_PROFILE && process.env.VB_DESKTOP_TEST === '1' ? 25187 : 5187
const origin = 'http://127.0.0.1:' + port
const root = app.getAppPath()
const native = join(root, 'native')
const available = existsSync(join(native, 'virtualbike-renderer'))
if (process.env.VB_DESKTOP_PROFILE) app.setPath('userData', process.env.VB_DESKTOP_PROFILE)
const profile = app.getPath('userData')
const worlds = join(profile, '.local/worlds')
if (process.platform === 'linux') app.commandLine.appendSwitch('enable-features', 'WebBluetooth')
if (!app.requestSingleInstanceLock()) app.quit()
else
  start().catch((error) => {
    dialog.showErrorBox(
      'VirtualBike',
      error.code === 'EADDRINUSE' ? origin + ' is already in use.' : error.message,
    )
    app.quit()
  })

async function start() {
  mkdirSync(worlds, { recursive: true })
  process.chdir(profile)
  const server = createLocalServer(port, {
    root: join(root, 'dist'),
    bundledWorlds: join(root, 'worlds'),
  })
  server.listen(port, '127.0.0.1')
  await once(server, 'listening')
  await app.whenReady()
  const maps = ['lake-washington-loop', 'hurricane-ridge'].filter(
    (id) =>
      existsSync(join(worlds, id, 'world.json')) ||
      existsSync(join(root, 'worlds', id, 'world.json')),
  )
  const zh = app.getLocale().startsWith('zh')
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 760,
    minHeight: 550,
    backgroundColor: '#101a1b',
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(root, 'build/preload.cjs'),
      sandbox: true,
      nodeIntegration: false,
      contextIsolation: true,
      backgroundThrottling: false,
      additionalArguments: [
        '--vb-maps=' + maps.join(','),
        ...(available ? ['--vb-display'] : []),
        ...(process.argv.includes('--webgl') ? ['--webgl'] : []),
      ],
    },
  })
  const web = win.webContents
  const trusted = (event) =>
    !web.isDestroyed() &&
    event.sender === web &&
    event.senderFrame === web.mainFrame &&
    web.getURL().startsWith(origin + '/')
  app.on('second-instance', () => {
    win.restore()
    win.focus()
  })
  let resolution = desktopResolution(null)
  let display
  function toggle() {
    if (display) return display.close()
    if (!available) return
    display = openDisplay(
      native,
      resolution,
      (state) => {
        if (state === 'error' || state === 'closed') display = undefined
        if (!web.isDestroyed()) web.send('display-state', state, resolution.height)
      },
      (pixels, width, height) => {
        if (!web.isDestroyed()) web.send('display-pixels', pixels, width, height)
      },
    )
  }
  ipcMain.on('display-resolution', (e, value) => {
    if (!trusted(e)) return
    const next = desktopResolution(value)
    if (resolution === next) return
    resolution = next
    // The offscreen target is allocated at launch. Keep the controller and
    // sensor connections alive while replacing only the ThreeRT process.
    if (display) {
      display.close()
      toggle()
    }
  })
  ipcMain.on('display-presented', (e) => {
    if (trusted(e)) display?.presented()
  })
  ipcMain.on('display-toggle', (e) => {
    if (trusted(e)) toggle()
  })
  ipcMain.on('display-frame', (e, packet) => {
    if (trusted(e) && packet && typeof packet === 'object') display?.send(packet)
  })
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      ...(process.platform === 'darwin' ? [{ role: 'appMenu' }] : []),
      {
        label: 'VirtualBike',
        submenu: [
          ...(available
            ? [{ label: 'ThreeRT', accelerator: 'CmdOrCtrl+Shift+R', click: toggle }]
            : []),
          {
            label: zh ? '打开地图文件夹' : 'Open worlds folder',
            click: () => shell.openPath(worlds),
          },
          {
            label: zh ? '打开数据文件夹' : 'Open data folder',
            click: () => shell.openPath(profile),
          },
          { type: 'separator' },
          { role: 'togglefullscreen' },
          { role: 'quit' },
        ],
      },
      { role: 'editMenu' },
      { role: 'windowMenu' },
    ]),
  )
  const externalSites = new Set([
    'https://www.strava.com',
    'https://railway.com',
    'https://www.openstreetmap.org',
    'https://github.com',
    'https://openmaptiles.org',
    'https://openfreemap.org',
  ])
  const televisions = new Set()
  // Only the existing blank, same-origin TV popup needs access to the opener.
  web.setWindowOpenHandler(({ url }) => {
    if (url === 'about:blank')
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          autoHideMenuBar: true,
          webPreferences: {
            sandbox: true,
            contextIsolation: true,
            nodeIntegration: false,
            backgroundThrottling: false,
          },
        },
      }
    if (URL.canParse(url) && externalSites.has(new URL(url).origin)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  web.on('did-create-window', (child) => {
    const popup = child.webContents
    televisions.add(popup)
    child.once('closed', () => televisions.delete(popup))
    child.webContents.on('will-navigate', (e) => e.preventDefault())
    child.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  })
  web.on('will-navigate', (e, url) => {
    if (new URL(url).origin !== origin) e.preventDefault()
  })
  web.session.setPermissionRequestHandler((wc, permission, allow) => {
    if (televisions.has(wc)) return allow(permission === 'fullscreen')
    allow(
      wc === web &&
        wc.getURL().startsWith(origin + '/') &&
        ['fullscreen', 'clipboard-sanitized-write', 'bluetooth', 'local-network-access'].includes(
          permission,
        ),
    )
  })
  let selection,
    timer,
    devices = []
  function choose(id = '') {
    if (!selection) return
    const callback = selection
    selection = undefined
    clearTimeout(timer)
    if (!web.isDestroyed()) web.send('devices', null)
    callback(devices.some((d) => d.deviceId === id) ? id : '')
  }
  web.on('select-bluetooth-device', (event, items, callback) => {
    event.preventDefault()
    if (!web.getURL().startsWith(origin + '/')) return callback('')
    if (!selection) timer = setTimeout(() => choose(), 60000)
    selection = callback
    devices = items
    web.send('devices', items)
  })
  ipcMain.on('device', (event, id) => {
    if (trusted(event)) choose(id)
  })
  function stop() {
    choose()
    display?.close()
  }
  web.on('did-start-navigation', (_e, _url, inPlace, main) => {
    if (main && !inPlace) stop()
  })
  web.on('render-process-gone', stop)
  win.on('closed', () => {
    stop()
    server.close()
    app.quit()
  })
  await win.loadURL(origin + '/')
}
