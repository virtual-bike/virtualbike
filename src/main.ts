import './style.css'
import {
  createIcons,
  Activity,
  Bike,
  Bluetooth,
  Camera,
  Check,
  Sun,
  Cloud,
  CloudDrizzle,
  CloudRain,
  CloudFog,
  ChevronDown,
  ChevronRight,
  Download,
  Flag,
  Gauge,
  History,
  Map,
  Maximize,
  Minus,
  Mountain,
  MoveUp,
  Pause,
  Play,
  Plus,
  Route,
  Settings,
  Timer,
  TrendingUp,
  X,
  Zap,
} from 'lucide'
import { alpine, clamp, geo, parseGPX, sample, type Choice, type Course } from './world.ts'
import { qualitySetting } from './quality.ts'
import { conditions, forecasts, readWeather, type Weather } from './weather.ts'
import { looks, readLook } from './film.ts'
import { createScene } from './scene.ts'
import { api, hub, localWorld, ridge, installed, library } from './load.ts'
import { Ride, encodeFit, type Activity as Session } from './ride.ts'
import { Trainer } from './trainer.ts'
import { profile, map } from './charts.ts'

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
const icons = () =>
  createIcons({
    icons: {
      Activity,
      Bike,
      Bluetooth,
      Camera,
      Check,
      Sun,
      Cloud,
      CloudDrizzle,
      CloudRain,
      CloudFog,
      ChevronDown,
      ChevronRight,
      Download,
      Flag,
      Gauge,
      History,
      Map,
      Maximize,
      Minus,
      Mountain,
      MoveUp,
      Pause,
      Play,
      Plus,
      Route,
      Settings,
      Timer,
      TrendingUp,
      X,
      Zap,
    },
  })
const text = (id: string, t: string | number) => {
  $(id).textContent = String(t)
}
const escape = (s: string) =>
  s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
const fmt = (seconds: number) =>
  [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, Math.floor(seconds) % 60]
    .slice(seconds < 3600 ? 1 : 0)
    .map((n) => String(n).padStart(2, '0'))
    .join(':')
const km = (s: number) => (s / 1000).toFixed(s >= 1000 ? 1 : 2) + ' km'
const modal = $<HTMLDialogElement>('modal')
let notice = 0
function toast(message: string) {
  clearTimeout(notice)
  text('toast', message)
  $('toast').hidden = false
  notice = window.setTimeout(() => ($('toast').hidden = true), 4300)
}
function error(e: unknown) {
  const msg = e instanceof Error ? e.message : String(e)
  if (modal.open) text('error', msg)
  else toast(msg)
}
const on = (id: string, action: () => unknown) => {
  $(id).onclick = () => {
    try {
      Promise.resolve(action()).catch(error)
    } catch (e) {
      error(e)
    }
  }
}
const entry = (id: string, icon: string, title: string, detail: string) =>
  `<button class="entry" id="${id}"><i data-lucide="${icon}"></i><span>${escape(title)}<small>${escape(detail)}</small></span><i data-lucide="chevron-right"></i></button>`
let popup = 0
function panel(title: string, html: string) {
  popup++
  modal.querySelector('h2')!.textContent = title
  $('panel').innerHTML = html + '<p id="error" role="alert"></p>'
  icons()
  if (!modal.open) modal.showModal()
}
on('close', () => modal.close())
modal.onclose = () => {
  popup++
}
modal.onclick = (e) => {
  if (e.target === modal && e.clientX < modal.getBoundingClientRect().left) modal.close()
}
const weather = $<HTMLSelectElement>('weather')
const initialWeather = readWeather(
  new URLSearchParams(location.search).get('weather') ?? localStorage.getItem('weather'),
)
const scene = createScene($('scene'), toast, initialWeather)
for (const key of conditions) weather.add(new Option(forecasts[key].label, key))
function showWeather(name: Weather) {
  weather.value = name
  const { label, icon } = forecasts[name]
  text('conditions', label)
  $('weatherIcon').innerHTML = `<i data-lucide="${icon}"></i>`
  icons()
}
showWeather(initialWeather)
function changeWeather(name: Weather) {
  showWeather(name)
  scene.setWeather(name)
  localStorage.setItem('weather', name)
}
weather.onchange = () => {
  changeWeather(readWeather(weather.value))
  weather.blur()
}
let course: Course = alpine(),
  ride = new Ride(course),
  running = false,
  watts = 180,
  zoom = 1,
  kg = Number(localStorage.getItem('kg')) || 75
let controlBusy = false
const trainer = new Trainer((reason) => {
  pause()
  status()
  if (modal.open && ($('live') || $('detach'))) devices()
  error((reason || 'Trainer disconnected.') + (ride.id ? ' Ride paused. Reconnect to resume.' : ''))
})
const rpm = () =>
  trainer.connected
    ? trainer.cadence
    : running && watts
      ? Math.round(clamp(68 + watts / 10, 60, 115))
      : 0
const input = () => (trainer.connected ? trainer.power : watts)
const fresh = () => trainer.last > 0 && performance.now() - trainer.last < 5000
function status() {
  const el = $('trainer')
  el.querySelector('span')!.textContent = trainer.connected ? 'Trainer paired' : 'Connect trainer'
  el.classList.toggle('connected', trainer.connected)
  $('controls').hidden = trainer.connected
  text('mode', trainer.active ? 'Slope control' : trainer.connected ? 'Trainer' : 'Simulator')
}
const preview = $<HTMLInputElement>('preview')
let at = 0
function position() {
  return ride.id ? ride.distance : at
}
let lastRevision = 0
function hud() {
  const s = position()
  const street = course.environment?.roadNames?.findLast((r) => r.startM <= s)?.name
  $('street').hidden = !street
  text('street', street ?? '')
  $('backStart').hidden = !at
  text('watts', input())
  text('speed', (ride.speed * 3.6).toFixed(1))
  text('cadence', Math.round(rpm()))
  text('distance', (ride.distance / 1000).toFixed(2))
  text('gain', Math.round(ride.gain))
  text('time', fmt(ride.time))
  text('done', (at ? 'Preview · ' : '') + km(s))
  text('remaining', !ride.id && !at ? 'Click to preview' : km(course.length - s) + ' left')
  text('grade', sample(course, s).grade.toFixed(1) + '%')
  profile($('profile'), course, s)
  map($('map'), course, s, zoom, scene.geography.values())
}
function seek(metres: number) {
  if (ride.id || running) return
  at = clamp(metres, 0, course.length)
  preview.value = String(at)
  hud()
}
preview.oninput = () => seek(preview.valueAsNumber)
on('backStart', () => seek(0))
function buttons() {
  preview.hidden = !!ride.id || running
  $('toggle').innerHTML =
    `<i data-lucide="${running ? 'pause' : 'play'}"></i>${running ? 'Pause' : ride.id ? 'Resume' : 'Start ride'}`
  $('end').hidden = !ride.id && !running
  icons()
}
function setCourse(c: Course) {
  scene.reset(c)
  course = c
  $('mapCredit').hidden = !c.environment?.attribution.includes('OpenStreetMap')
  at = 0
  preview.max = String(Math.ceil(course.length))
  preview.value = '0'
  ride = new Ride(c)
  running = false
  $('routeName').querySelector('span')!.textContent = c.name
  text('length', km(c.length))
  text('ascent', Math.round(c.gain) + ' m')
  hud()
  buttons()
  modal.close()
}
async function release() {
  if (!trainer.active) return
  try {
    await trainer.disable()
  } catch {
    trainer.disconnect()
    error('Could not confirm trainer reset. Check resistance before resuming.')
  }
  status()
}
function pause() {
  running = false
  ride.speed = 0
  buttons()
  hud()
  void release()
}
function toggle() {
  if (running) return pause()
  if (trainer.connected && !fresh()) return toast('Pedal until the trainer reports power.')
  if (controlBusy || trainer.busy) return toast('Wait for the trainer to finish pairing.')
  if (!ride.id) {
    seek(0)
    ride.tick(0, input(), rpm(), kg)
    hud()
  }
  lastTick = performance.now()
  running = true
  buttons()
}
function adjust(delta: number) {
  if (!trainer.connected) {
    watts = clamp(watts + delta, 0, 1200)
    hud()
  }
}
on('toggle', toggle)
on('minus', () => adjust(-10))
on('plus', () => adjust(10))
on('zin', () => {
  zoom = Math.min(6, zoom * 1.5)
  hud()
})
on('zout', () => {
  zoom = Math.max(0.15, zoom / 1.5)
  hud()
})
on('full', () =>
  document.fullscreenElement
    ? document.exitFullscreen()
    : document.documentElement.requestFullscreen(),
)
on('camera', () =>
  toast(['Chase camera', 'First person', 'Wide camera', 'Side camera'][scene.camera()]),
)
on('rideNav', () => modal.close())
window.addEventListener('keydown', (e) => {
  if (modal.open || e.altKey || e.metaKey || e.ctrlKey) return
  if (e.code === 'KeyW' && !e.repeat) {
    changeWeather(conditions[(weather.selectedIndex + 1) % conditions.length])
    toast(weather.selectedOptions[0].text)
  }
  if (e.target === weather) return
  if (e.code === 'Space') {
    e.preventDefault()
    if (!e.repeat) toggle()
  }
  if (e.code === 'ArrowUp') adjust(10)
  if (e.code === 'ArrowDown') adjust(-10)
  if (e.code === 'KeyC') $('camera').click()
  if (e.code === 'KeyF' && !e.repeat) {
    scene.setLook(looks[(looks.indexOf(scene.look) + 1) % looks.length])
    toast(scene.look + ' filter')
  }
})
document.addEventListener('visibilitychange', () => {
  if (document.hidden && (running || trainer.active)) pause()
})
window.addEventListener('pagehide', () => trainer.disconnect())

function choose(w: Choice) {
  if (w.routes.length === 1) return setCourse(w.routes[0].load())
  panel(
    w.name,
    w.routes.map((r, i) => entry('r' + i, 'route', r.name, 'Follow this route')).join(''),
  )
  w.routes.forEach((r, i) => on('r' + i, () => setCourse(r.load())))
}
async function load(task: () => Promise<Choice | Course>) {
  panel('Loading route', '<p>Reading the road network and elevation…</p>')
  const id = popup
  try {
    const result = await task()
    if (!modal.open || id !== popup) return
    if ('routes' in result) choose(result)
    else setCourse(result)
  } catch (e) {
    if (modal.open && id === popup) {
      routes()
      error(e)
    }
  }
}
function rwgps(value: string) {
  const match = /^(?:https?:\/\/(?:www\.)?ridewithgps\.com\/routes\/)?(\d+)(?:[/?#].*)?$/.exec(
    value.trim(),
  )
  if (!match) throw Error('Enter a route ID or ridewithgps.com/routes/ link.')
  return load(async () => {
    const data = await api('route?id=' + match[1])
    return geo(data.name, data.points, 'Ride with GPS')
  })
}
function routes() {
  if (running) pause()
  if (ride.id) {
    panel(
      'Ride in progress',
      '<p>Finish this ride before changing routes.</p><button class="primary" id="save">Finish and save</button><button class="outline" id="discard">Discard ride</button>',
    )
    on('save', finish)
    on('discard', () => {
      if (confirm('Discard this ride without saving?')) {
        setCourse(course)
        queueMicrotask(routes)
      }
    })
    return
  }
  panel(
    'Routes',
    '<div id="installed"></div>' +
      entry('alpine', 'mountain', 'Lake Aurora', '12.8 km · Fictional alpine coast') +
      entry(
        'lake',
        'route',
        'Lake Washington Loop',
        '77.6 km · Ride with GPS · Generated scenery',
      ) +
      entry('ridge', 'map', 'Pine Ridge', '3 routes · Sample world') +
      `<hr><label for="rw">Ride with GPS</label><div class="field"><input id="rw" placeholder="Route URL or ID"><button id="rwLoad">Import</button></div>
 <label for="hf">Hugging Face dataset</label><div class="field"><input id="hf" placeholder="owner/world or dataset URL"><button id="hfLoad">Load</button></div>
 <div class="line"><button class="outline" id="open">GPX / .vbike</button><button class="outline" id="dir">World folder</button></div>
 <input type="file" accept=".gpx,.vbike" hidden id="file"><input type="file" webkitdirectory multiple hidden id="folder">
 <small>GPX and Ride with GPS imports use the route geometry with generated scenery. Local files stay on this device.</small>` +
      (course.environment
        ? '<small>Current map · ' + escape(course.environment.attribution) + '</small>'
        : ''),
  )
  const list = $('installed')
  void library()
    .then((items) => {
      if (!list.isConnected) return
      items.sort(
        (a, b) => Number(b.id === 'lake-washington-loop') - Number(a.id === 'lake-washington-loop'),
      )
      list.innerHTML = items
        .map((item, i) =>
          entry(
            'world' + i,
            'map',
            item.name,
            item.id === 'lake-washington-loop'
              ? 'Full loop · Local 3D terrain'
              : item.geographic
                ? 'Local · 3D terrain'
                : 'Local world',
          ),
        )
        .join('')
      items.forEach((item, i) => on('world' + i, () => load(() => installed(item.id))))
      icons()
    })
    .catch(() => {
      /* Static sites can use folder import instead. */
    })
  on('alpine', () => setCourse(alpine()))
  on('lake', () => rwgps('42329875'))
  on('ridge', () => load(ridge))
  on('rwLoad', () => rwgps($<HTMLInputElement>('rw').value))
  on('hfLoad', () => {
    const val = $<HTMLInputElement>('hf').value
    return load(() => hub(val))
  })
  on('open', () => $('file').click())
  on('dir', () => $('folder').click())
  for (const id of ['file', 'folder']) {
    const input = $<HTMLInputElement>(id)
    input.onchange = () => {
      const files = Array.from(input.files || []),
        f = files[0]
      if (!f) return
      void load(async () => {
        if (id === 'file' && /\.gpx$/i.test(f.name)) {
          if (f.size > 20e6) throw Error('GPX exceeds 20 MB.')
          return parseGPX(await f.text(), f.name.slice(0, -4))
        }
        return localWorld(files)
      })
    }
  }
}
on('routes', routes)
on('routeName', routes)

function telemetry() {
  if (!trainer.last) return 'Waiting for the first power reading…'
  if (!fresh()) return 'Power signal stalled. Pedal or reconnect.'
  return Math.round(trainer.power) + ' W · ' + Math.round(trainer.cadence) + ' rpm'
}
function devices() {
  if (!trainer.connected) {
    panel(
      'Connect trainer',
      `<p>Wake up your KICKR and close any other apps controlling it. On Linux, scan via the local Bluetooth service.</p>
 <button class="primary" id="pair">Choose trainer</button>
 <button class="outline" id="linux">Scan via Linux Bluetooth</button>
 <p id="scan"></p>
 <small>Pairing reads power and cadence only. Slope control is optional. The Linux option also works without Web Bluetooth.</small>`,
    )
    if (!navigator.bluetooth) {
      $('pair').hidden = true
      $('linux').className = 'primary'
    }
    if (!/Linux/i.test(navigator.platform)) $('linux').hidden = true
    on('linux', async () => {
      const current = popup
      $<HTMLButtonElement>('linux').disabled = true
      text('scan', 'Scanning nearby FTMS trainers…')
      try {
        const { devices: list } = await api('ble/scan')
        if (!modal.open || popup !== current) return
        if (!list.length) {
          text('scan', 'No trainers found. Pedal to wake up your KICKR and try again.')
          return
        }
        panel(
          'Select trainer',
          list
            .map((d: any, i: number) =>
              entry('dev' + i, 'bluetooth', d.name, 'Linux Bluetooth · Read power and cadence'),
            )
            .join(''),
        )
        list.forEach((d: any, i: number) =>
          on('dev' + i, async () => {
            if (running) pause()
            panel('Connecting', '<p>Connecting to ' + escape(d.name) + '…</p>')
            const active = popup
            try {
              await trainer.localConnect(d.id, d.name)
            } catch (e) {
              if (modal.open && popup === active) {
                devices()
                error(e)
              }
              return
            }
            if (!modal.open || popup !== active) {
              trainer.disconnect()
              return
            }
            status()
            devices()
          }),
        )
      } finally {
        if ($('linux')) $<HTMLButtonElement>('linux').disabled = false
      }
    })
    on('pair', async () => {
      if (running) pause()
      $<HTMLButtonElement>('pair').disabled = true
      try {
        await trainer.connect()
        status()
        devices()
      } finally {
        if ($('pair')) $<HTMLButtonElement>('pair').disabled = false
      }
    })
    return
  }
  panel(
    'Trainer',
    `<p>${escape(trainer.device?.name || trainer.localName || 'Bluetooth FTMS')} · <span id="live">${telemetry()}</span></p>
 <p>${trainer.cp ? 'Slope control sends the current grade to the trainer, limited to −6% through +8%. Pausing turns it off.' : escape(trainer.warning || 'Power and cadence only. No FTMS slope control was reported.')}</p>
 ${trainer.cp ? '<button class="primary" id="sim">' + (trainer.active ? 'Disable slope control' : 'Enable slope control') + '</button>' : ''}
 <button class="outline" id="detach">Disconnect</button>`,
  )
  if (trainer.cp)
    on('sim', async () => {
      if (controlBusy || trainer.busy) return
      if (!trainer.active && !fresh()) throw Error('Start pedaling before enabling control.')
      controlBusy = true
      try {
        if (trainer.active) await release()
        else await trainer.enable()
        if (document.hidden) await release()
        status()
        modal.close()
      } catch (e) {
        trainer.disconnect()
        pause()
        status()
        devices()
        throw e
      } finally {
        controlBusy = false
      }
    })
  on('detach', async () => {
    if (controlBusy) return
    running = false
    await release()
    trainer.disconnect()
    pause()
    status()
    modal.close()
  })
}
on('trainer', devices)
function settings() {
  if (running) pause()
  panel(
    'Settings',
    `<div class="line">Rider weight (kg)<input aria-label="Rider weight" id="weight" type="number" min="30" max="220" value="${kg}"></div>
 <small>Bike weight is fixed at 9 kg. Changes apply on your next pedal stroke.</small>
 <hr><div class="line"><label for="quality">Graphics</label><select id="quality">
 <option value="auto">Adaptive</option><option value="eco">Power saver</option><option value="high">High detail</option>
 </select></div>
 <small>Adaptive adjusts resolution while riding. Power saver limits rendering to 30 fps and skips extra lighting effects.</small>
 <div class="line"><label for="look">Camera filter</label><select id="look">
 ${looks.map((name) => `<option>${name}</option>`).join('')}
 </select></div>
 <small>Press F on the road to compare filters without pausing.</small>
 <hr><label>Keyboard</label><p>Space · Start or pause<br>↑ / ↓ · Change simulator power by 10 W<br>C · Cycle camera views<br>F · Cycle camera filters<br>W · Change weather</p><hr>
 <button class="outline" id="strava">Strava connection</button><button class="primary" id="apply">Save settings</button>`,
  )
  const quality = $<HTMLSelectElement>('quality')
  quality.value = scene.budget.quality
  const look = $<HTMLSelectElement>('look')
  look.value = scene.look
  on('apply', () => {
    const value = $<HTMLInputElement>('weight').valueAsNumber
    if (!(value >= 30 && value <= 220)) throw Error('Enter a weight from 30 to 220 kg.')
    kg = value
    localStorage.setItem('kg', String(kg))
    scene.quality(qualitySetting(quality.value))
    scene.setLook(readLook(look.value))
    localStorage.setItem('quality', scene.budget.quality)
    modal.close()
  })
  on('strava', connectStrava)
}
on('settings', settings)
async function connectStrava() {
  const state = await api('status')
  if (!state.configured)
    throw Error(
      'Add STRAVA_CLIENT_ID and STRAVA_CLIENT_SECRET to .env.local and restart the server.',
    )
  if (state.connected) {
    panel(
      'Strava connected',
      '<p>Export individual rides from History. Disconnect to clear the local session.</p><button class="outline" id="forget">Disconnect</button>',
    )
    on('forget', async () => {
      await api('strava/disconnect', new Blob())
      settings()
    })
  } else {
    const data = await api('strava/connect')
    panel(
      'Connect Strava',
      '<p>Authorize VirtualBike in another tab. Then return here and choose Upload from a saved ride.</p><button class="primary" id="oauth">Authorize Strava</button>',
    )
    on('oauth', () => window.open(data.url, '_blank', 'noopener,noreferrer'))
  }
}

function store(a?: Session): Promise<Session[]> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('virtualbike', 1)
    open.onupgradeneeded = () => open.result.createObjectStore('rides', { keyPath: 'id' })
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const db = open.result,
        tx = db.transaction('rides', a ? 'readwrite' : 'readonly'),
        table = tx.objectStore('rides')
      if (a) table.put(a)
      const all = a ? null : table.getAll()
      tx.oncomplete = () => {
        db.close()
        resolve(all?.result || [])
      }
      tx.onabort = () => reject(tx.error)
    }
  })
}
function summary(a: Session) {
  const p = a.points.at(-1)!
  return km(p.distance) + ' · ' + fmt(p.t) + ' · ' + a.avg + ' W'
}
function details(a: Session) {
  panel(
    'Ride summary',
    `<h3>${escape(a.name)}</h3><p>${summary(a)} · ${Math.round(a.gain)} m ascent</p>
 <button class="primary" id="fit"><i data-lucide="download"></i>Download FIT</button>
 <button class="outline" id="upload">Upload to Strava</button><p id="uploadStatus"></p>
 <small>FIT files contain virtual distance, elevation, power and cadence. They omit GPS coordinates.</small>`,
  )
  const file = () => new Blob([encodeFit(a)], { type: 'application/octet-stream' })
  on('fit', () => {
    const link = document.createElement('a')
    link.href = URL.createObjectURL(file())
    link.download = 'virtualbike-' + a.id + '.fit'
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 30000)
  })
  on('upload', async () => {
    const id = popup,
      button = $<HTMLButtonElement>('upload')
    button.disabled = true
    try {
      if (!(await api('status')).connected) return await connectStrava()
      text('uploadStatus', 'Uploading virtual ride…')
      const upload = await api(
        'strava/upload?ride=' + a.id + '&name=' + encodeURIComponent(a.name),
        file(),
      )
      for (let n = 0; n < 30; n++) {
        await new Promise((r) => setTimeout(r, 2000))
        if (id !== popup) return
        const result = await api('strava/progress?id=' + upload.id)
        if (result.failed)
          throw Error('Strava could not process this activity. Check for duplicates.')
        if (result.activity) {
          text('uploadStatus', 'Saved to Strava.')
          return
        }
      }
      text('uploadStatus', 'Still processing. Check Strava before retrying.')
    } catch (e) {
      button.disabled = false
      throw e
    }
  })
}
async function finish() {
  pause()
  const activity = ride.finish()
  ride = new Ride(course)
  scene.reset(course)
  buttons()
  hud()
  details(activity)
  try {
    await store(activity)
  } catch {
    error('Could not save to browser history. Download the FIT now.')
  }
}
on('end', finish)
on('history', async () => {
  if (running) pause()
  const all = (await store()).sort((a, b) => b.start - a.start)
  panel(
    'History',
    all.length
      ? all
          .map((a, i) =>
            entry(
              'ride' + i,
              'bike',
              a.name,
              new Date(a.start).toLocaleDateString() + ' · ' + summary(a),
            ),
          )
          .join('')
      : '<p>Finish a ride to see it here. Rides are saved in this browser.</p>',
  )
  all.forEach((a, i) => on('ride' + i, () => details(a)))
})

setCourse(course)
const requested = new URLSearchParams(location.search).get('world')
if (requested) void load(() => installed(requested))
let last = performance.now(),
  lastTick = last
// Use a monotonic clock and fixed substeps even when the renderer drops frames.
setInterval(() => {
  const now = performance.now(),
    elapsed = (now - lastTick) / 1000
  lastTick = now
  if (!running) return
  if (elapsed > 4 || (trainer.connected && !fresh())) {
    pause()
    toast('Ride paused. Check the trainer signal and resume.')
    return
  }
  ride.tick(elapsed, input(), rpm(), kg)
  if (ride.distance >= course.length) void finish()
}, 50)
let nextFrame = 0
function frame(now: number) {
  requestAnimationFrame(frame)
  if (now < nextFrame - 1) return
  const interval = 1000 / scene.budget.fps
  nextFrame = Math.max(nextFrame + interval, now + interval * 0.5)
  const dt = clamp((now - last) / 1000, 0, 0.3)
  last = now
  if (running) scene.adapt(dt)
  scene.update(position(), dt, running ? rpm() : 0)
}
requestAnimationFrame(frame)
setInterval(() => {
  if (running || trainer.connected) hud()
  else if (course.environment && lastRevision !== scene.mapRevision) {
    lastRevision = scene.mapRevision
    map($('map'), course, position(), zoom, scene.geography.values())
  }
  if ($('live')) text('live', telemetry())
}, 200)
setInterval(async () => {
  if (!trainer.active || !running || !fresh()) return
  try {
    await trainer.setGrade(sample(course, ride.distance).grade)
  } catch (e) {
    pause()
    error(e)
  }
}, 1000)
