import { bikeColor, bikeColors, effortRatio } from './cycling.ts'
import { connectDisplay, savedResolution } from './display.ts'
import { raceClient } from './race.ts'
import './style.css'
import { withScenery } from './atlas.ts'
import { bindLabels, language, message, preferredLanguage, setLanguage, t } from './i18n.ts'
import {
  createIcons,
  Activity,
  Airplay,
  Bike,
  Ellipsis,
  Flag,
  Bluetooth,
  Camera,
  SwitchCamera,
  Heart,
  Check,
  Sun,
  Cloud,
  CloudDrizzle,
  CloudRain,
  CloudFog,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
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
  Users,
  X,
  Zap,
} from 'lucide'
import { alpine, clamp, coast, geo, parseGPX, sample, type Choice, type Course } from './world.ts'
import { desktopResolutions, qualitySetting } from './quality.ts'
import { conditions, forecasts, readWeather, type Weather } from './weather.ts'
import { looks, readLook } from './film.ts'
import { createScene } from './presentation.ts'
import { api, hub, localWorld, ridge, installed, library } from './load.ts'
import { listRides, saveRide, deleteRide, getRide, type RideSummary } from './history.ts'
import { RideGroup, paceIndex, replayIndex } from './group.ts'
import { fromStrava, importFile, type StravaRide } from './activities.ts'
import { encodeFit } from './fit.ts'
import {
  Ride,
  gearGrade,
  gears,
  neutralGear,
  type Activity as Session,
  type Balance,
} from './ride.ts'
import { Trainer, type Control } from './trainer.ts'
import { Clicker, PowerMeter } from './sensors.ts'
import { HeartMonitor } from './heart.ts'
import { RidePhotos, download, gallery } from './photos.ts'
import { effort, powerZone, zones, zoneWatts } from './zones.ts'
import { Coach, PowerMatch, cue, drawCues, type Cue } from './coach.ts'
import {
  checkWorkout,
  deleteWorkout,
  duration,
  newWorkout,
  powerLabel,
  savedWorkouts,
  storeWorkout,
  workoutAt,
  workoutEditor,
  type Workout,
} from './workout.ts'
import { statsTable } from './summary.ts'
import { tvDisplay } from './tv.ts'
import { profile, map } from './charts.ts'

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
const selectedLanguage = () =>
  preferredLanguage(localStorage.getItem('language'), navigator.language)
setLanguage(selectedLanguage())
const refreshLabels = bindLabels(document.body)
const icons = () =>
  createIcons({
    icons: {
      Activity,
      Airplay,
      Bike,
      Ellipsis,
      Flag,
      Bluetooth,
      Camera,
      SwitchCamera,
      Heart,
      Check,
      Sun,
      Cloud,
      CloudDrizzle,
      CloudRain,
      CloudFog,
      ChevronDown,
      ChevronRight,
      Copy,
      Download,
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
      Users,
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
  text('toast', t(message))
  $('toast').hidden = false
  notice = window.setTimeout(() => ($('toast').hidden = true), 4300)
}
function error(e: unknown) {
  const msg = e instanceof Error ? e.message : String(e)
  if (modal.open) {
    text('error', message(msg))
    $('error').scrollIntoView({ block: 'nearest' })
  } else toast(message(msg))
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
  `<button class="entry" id="${id}"><i data-lucide="${icon}"></i><span translate="no">${escape(title)}<small>${escape(t(detail))}</small></span><i data-lucide="chevron-right"></i></button>`
let popup = 0
let clearGallery: (() => void) | undefined
function resetPanel() {
  clearGallery?.()
  clearGallery = undefined
  popup++
}
function panel(title: string, html: string, userTitle = false) {
  resetPanel()
  modal.querySelector('h2')!.textContent = userTitle ? title : t(title)
  $('panel').innerHTML = html + '<p id="error" role="alert"></p>'
  const refresh = bindLabels($('panel'))
  icons()
  if (!modal.open) modal.showModal()
  return refresh
}
on('close', () => modal.close())
modal.onclose = () => {
  if (!modal.open) resetPanel()
}
modal.onclick = (e) => {
  if (e.target === modal && e.clientX < modal.getBoundingClientRect().left) modal.close()
}
const weather = $<HTMLSelectElement>('weather')
const initialWeather = readWeather(
  new URLSearchParams(location.search).get('weather') ?? localStorage.getItem('weather'),
)
const scene = createScene($('scene'), initialWeather)
let photos = new RidePhotos(scene.photograph)
let autoPhotos = localStorage.getItem('autoPhotos') !== 'off'
const heart = new HeartMonitor()
for (const key of conditions) weather.add(new Option(t(forecasts[key].label), key))
function showWeather(name: Weather) {
  weather.value = name
  const { label, icon } = forecasts[name]
  text('conditions', t(label))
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
  paint = bikeColor(localStorage.getItem('bikeColor')),
  zoom = 1,
  kg = Number(localStorage.getItem('kg')) || 75,
  // Zero until the rider sets it. Zones need a real value.
  ftp = Number(localStorage.getItem('ftp')) || 0
let group = new RideGroup(course)
group.count = localStorage.getItem('traffic') === 'off' ? 0 : 3
const savedPace = Number(localStorage.getItem('pace'))
group.pace = savedPace >= 50 && savedPace <= 600 ? savedPace : 0
let controlBusy = false
const trainer = new Trainer((reason) => {
  pause()
  status()
  if (race.active) {
    race.close('Power source changed. You left the race.')
    return
  }
  if (modal.open && ($('live') || $('detach'))) devices()
  error(
    message(reason || 'Trainer disconnected.') +
      (ride.id ? ' ' + t('Ride paused. Reconnect to resume.') : ''),
  )
})
// A paired power meter replaces the trainer's readings. The trainer keeps
// control of resistance and fills in cadence when the meter has none.
const meter = new PowerMeter(() => {
  match.reset()
  pause()
  status()
  error(
    message('Power meter disconnected.') +
      (ride.id ? ' ' + t('Ride paused. Reconnect to resume.') : ''),
  )
})
const clicker = new Clicker(
  (step) => shift(step),
  () => toast('Zwift Click is asleep. Press one of its buttons to reconnect.'),
)
const measured = () => meter.connected || trainer.connected
// A silent sensor means nobody is pedaling. Never replay its last reading.
const rpm = () => {
  if (measured() && !fresh()) return 0
  if (meter.connected && meter.cadence !== undefined) return meter.cadence
  if (trainer.connected) return trainer.cadence
  if (meter.connected) return 0
  return running && watts ? Math.round(clamp(68 + watts / 10, 60, 115)) : 0
}
const input = () => {
  if (!measured()) return watts
  return fresh() ? (meter.connected ? meter : trainer).power : 0
}
// Started, but standing still. The timer waits for the rider.
const waiting = () => running && !solo && !ride.speed
const extra = () => ({
  balance: meter.connected ? meter.balance : undefined,
  target: trainer.mode === 'erg' && trainer.target ? ergTarget : undefined,
})
let gear = neutralGear
const fixedTarget = () => {
  const saved = Number(localStorage.getItem('ergTarget'))
  return saved >= 50 && saved <= 600 ? saved : 150
}
let ergTarget = fixedTarget()
// Optional cadence to hold in ERG mode. Zero turns the prompts off.
const savedCadence = Number(localStorage.getItem('ergCadence'))
let ergCadence = savedCadence >= 40 && savedCadence <= 130 ? savedCadence : 0
const coach = new Coach()
let cues: Cue[] = []
let cued = 0
const match = new PowerMatch()
// What the trainer is told, so that the pedals read `ergTarget`.
const command = () => (meter.connected ? match.target(ergTarget) : ergTarget)
// Time only advances while ERG is running. `bias` holds the rider's − / + changes.
let session: { plan: Workout; time: number; index: number; bias: number } | undefined
let guided = 0
function endWorkout() {
  session = undefined
  ergTarget = fixedTarget()
  status()
}
// Move the ERG target along the workout. Returns the segment being ridden.
function follow(now: number) {
  if (!session) return
  session.time += Math.min(1, (now - guided) / 1000)
  const at = workoutAt(session.plan, session.time)
  if (!at) {
    endWorkout()
    void release()
    toast('Workout complete. ERG mode is off.')
    return
  }
  if (session.index !== at.index) {
    session.index = at.index
    coach.restart(now)
  }
  const target = clamp(at.target + session.bias, 50, 600)
  if (target !== ergTarget) {
    ergTarget = target
    status()
  }
  return at
}
function segmentCue(at: NonNullable<ReturnType<typeof workoutAt>>): Cue {
  const { segments } = session!.plan
  const next = segments[at.index + 1]
  return {
    label: t('Segment {0} of {1}', at.index + 1, segments.length),
    value: t('{0} left', fmt(Math.ceil(at.left))),
    hint: next ? t('Next {0}', powerLabel(next)) : t('Last segment'),
    zone: 'info',
  }
}
function guide() {
  const now = performance.now()
  const riding = trainer.mode === 'erg' && running && fresh() && !waiting()
  const at = riding ? follow(now) : undefined
  guided = now
  // Finishing a workout above turns ERG off.
  if (!riding || trainer.mode !== 'erg') {
    coach.restart(now)
    cues = waiting()
      ? [
          {
            label: t('Timer paused'),
            value: fmt(ride.time),
            hint: t('Start pedaling'),
            zone: 'info',
          },
        ]
      : []
  } else {
    coach.record(now, input(), rpm())
    if (meter.connected && live(trainer)) match.record(now, meter.power, trainer.power)
    // Ramps move 5 W at a time. Only a real jump needs settling time.
    if (Math.abs(trainer.target - command()) > 5) coach.adjusting(now)
    // Refresh once a second, so that the numbers stay readable.
    if (cues.length && now - cued < 990) return
    cued = now
    const rpmTarget = at ? at.segment.rpm : ergCadence
    cues = at ? [segmentCue(at)] : []
    cues.push(cue('power', ergTarget, coach.power(ergTarget, now)))
    if (rpmTarget) cues.push(cue('cadence', rpmTarget, coach.cadence(rpmTarget, now)))
  }
  drawCues($('coach'), cues)
}
const bpm = () => heart.bpm ?? trainer.pulse.bpm
const linuxHeart =
  /Linux/i.test(navigator.platform) &&
  ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname) &&
  location.port === '5173'
let heartBusy = false
const heartControls = `
  <p id="heartStatus"></p>
  <button class="outline" id="heartPair"></button>
  <button class="outline" id="heartLinux">Scan via Linux Bluetooth</button>
  <div id="heartList"></div>
  <details id="heartHelp">
    <summary>Chest straps and watches</summary>
    <small>Wear your Bluetooth chest strap to wake it up.</small>
    <small>Garmin · Enable Broadcast Heart Rate on a Bluetooth-compatible watch. ANT+ alone is unsupported.</small>
    <small>Apple Watch · Start a Bluetooth heart rate broadcast using an iPhone app such as HeartCast. Select the app’s broadcast when pairing.</small>
  </details>
  <small>Recorded heart rate is included in FIT exports and Strava uploads.</small>`
function pulse() {
  const monitor = heart.bpm,
    fallback = trainer.pulse.bpm,
    rate = monitor ?? fallback
  const value = rate ? rate + ' bpm' : heart.name ? '— bpm' : t('Connect')
  if ($('bpm').textContent !== value) text('bpm', value)
  $('pulse').classList.toggle('live', !!rate)
  if (!$('heartStatus')) return
  const status = []
  if (heart.name)
    status.push(heart.name + ' · ' + (monitor ? monitor + ' bpm' : t('Waiting for signal')))
  if (!monitor && fallback) status.push(t('Trainer heart rate · {0} bpm', fallback))
  text(
    'heartStatus',
    status.join(' / ') ||
      t('Pair a Bluetooth heart rate monitor or use heart rate from your trainer.'),
  )
  const pair = $<HTMLButtonElement>('heartPair'),
    scan = $<HTMLButtonElement>('heartLinux')
  text('heartPair', t(heart.name ? 'Disconnect monitor' : 'Pair heart rate monitor'))
  pair.hidden = !heart.name && linuxHeart && !navigator.bluetooth
  scan.hidden = !linuxHeart || !!heart.name
  pair.disabled = scan.disabled = heartBusy
}
function bindHeart() {
  const list = $('heartList')
  const action = async (work: () => Promise<void>) => {
    if (heartBusy) return
    heartBusy = true
    text('error', '')
    list.replaceChildren()
    pulse()
    try {
      await work()
    } finally {
      heartBusy = false
      pulse()
    }
  }
  on('heartPair', () =>
    action(async () => {
      if (heart.name) heart.disconnect()
      else await heart.pair(trainer.device, () => toast('Heart rate monitor disconnected.'))
    }),
  )
  on('heartLinux', () =>
    action(async () => {
      list.textContent = t('Scanning for heart rate monitors…')
      try {
        const { devices } = await api('ble/scan?sensor=heart')
        if (!list.isConnected || !modal.open) return
        list.replaceChildren()
        if (!devices.length)
          list.textContent = t('No monitors found. Check Bluetooth broadcasting and scan again.')
        for (const device of devices) {
          const button = document.createElement('button')
          button.className = 'entry'
          button.textContent = device.name
          button.onclick = () =>
            action(async () => {
              list.textContent = t('Connecting to {0}…', device.name)
              try {
                await heart.localConnect(device.id, device.name, error)
              } finally {
                list.replaceChildren()
              }
            }).catch(error)
          list.append(button)
        }
      } catch (e) {
        list.replaceChildren()
        throw e
      }
    }),
  )
  pulse()
}
on('pulse', () => {
  panel('Heart rate', heartControls)
  $<HTMLDetailsElement>('heartHelp').open = !heart.name
  bindHeart()
})
const live = ({ last }: { last: number }) => last > 0 && performance.now() - last < 5000
const fresh = () => live(meter.connected ? meter : trainer)
const signalLost = () =>
  meter.connected
    ? 'Ride paused. Check the power meter signal and resume.'
    : 'Ride paused. Check the trainer signal and resume.'
function status() {
  const el = $('trainer')
  el.querySelector('span')!.textContent = t(
    trainer.connected ? 'Trainer paired' : 'Connect trainer',
  )
  el.classList.toggle('connected', trainer.connected)
  $('controls').hidden = measured() && !trainer.active
  text(
    'startHint',
    t(
      trainer.connected
        ? 'Trainer paired'
        : meter.connected
          ? 'Power meter paired'
          : 'Try it without a trainer',
    ),
  )
  const { mode } = trainer
  text(
    'mode',
    t(
      mode === 'erg'
        ? 'ERG mode'
        : mode === 'slope'
          ? 'Slope control'
          : trainer.connected
            ? 'Trainer'
            : meter.connected
              ? 'Power meter'
              : 'Simulator',
    ),
  )
  text(
    'controlLabel',
    mode === 'erg'
      ? t('ERG {0} W', ergTarget)
      : mode === 'slope'
        ? t('Gear {0}', gear)
        : t('Sim power'),
  )
  $('minus').ariaLabel = t(mode === 'slope' ? 'Easier gear' : 'Decrease power')
  $('plus').ariaLabel = t(mode === 'slope' ? 'Harder gear' : 'Increase power')
}
const preview = $<HTMLInputElement>('preview')
let at = 0
function position() {
  return ride.id ? ride.distance : at
}
let lastRevision = 0
let drawn = ''
function zoneGraph() {
  const { points } = ride
  $('effort').hidden = points.length < 2
  const key = ride.id + points.length + ':' + ftp
  if (points.length < 2 || key === drawn) return
  drawn = key
  effort($('effort').querySelector('canvas')!, points, ftp)
  const recent = points.slice(-3)
  const now = powerZone(recent.reduce((n, p) => n + p.watts, 0) / recent.length, ftp || 1)
  text('zone', ftp ? t('Zone {0}', now + 1) : t('Set your FTP in Settings to see zones'))
  $('zone').style.color = ftp ? zones[now].color : ''
}
function hud() {
  const s = position()
  const gap = (i: number) => {
    const r = group.riders[i]
    if (!r.active) return t('Finished')
    const d = r.distance - ride.distance,
      abs = Math.abs(d)
    return abs < 1
      ? t('Alongside')
      : t(d > 0 ? '{0} ahead' : '{0} behind', abs < 1000 ? Math.round(abs) + ' m' : km(abs))
  }
  $('partners').classList.toggle('active', !!(group.pace || group.replay))
  $('gaps').hidden = !!at || (!group.pace && !group.replay)
  $('paceGap').hidden = !group.pace
  $('ghostGap').hidden = !group.replay
  if (group.pace) text('paceGap', t('{0} W pacer', group.pace) + ' · ' + gap(paceIndex))
  if (group.replay) text('ghostGap', t('Replay') + ' · ' + gap(replayIndex))
  const street = course.environment?.roadNames?.findLast((r) => r.startM <= s)?.name
  $('street').hidden = !street
  text('street', street ?? '')
  $('backStart').hidden = !at
  text('watts', Math.round(input()))
  text('avg', ride.time >= 1 ? ride.avg + ' W' : '—')
  text('speed', (ride.speed * 3.6).toFixed(1))
  text('cadence', Math.round(rpm()))
  text('distance', (ride.distance / 1000).toFixed(2))
  text('gain', Math.round(ride.gain))
  text('time', fmt(ride.time))
  const grade = sample(course, s).grade.toFixed(1) + '%'
  text('done', at ? t('Preview') + ' · ' + km(s) + ' · ' + grade : km(s))
  text('remaining', !ride.id && !at ? t('Click to preview') : t('{0} left', km(course.length - s)))
  text('grade', grade)
  profile($('profile'), course, s)
  zoneGraph()
  map($('map'), course, s, zoom, scene.geography.values(), group.riders)
  tv.update()
}
function seek(metres: number) {
  if (ride.id || running) return
  at = clamp(metres, 0, course.length)
  group.reset(course, at)
  scene.invalidate()
  preview.value = String(at)
  hud()
}
preview.oninput = () => seek(preview.valueAsNumber)
on('backStart', () => seek(0))
function buttons() {
  document.querySelector('main')!.classList.toggle('ready', !ride.id && !running)
  for (const id of ['routes', 'partners', 'trainer', 'history', 'settings', 'race', 'workouts']) {
    $<HTMLButtonElement>(id).disabled = !!solo
  }
  preview.hidden = !!ride.id || running
  $('toggle').innerHTML =
    `<i data-lucide="${running ? 'pause' : 'play'}"></i>${t(running ? 'Pause' : ride.id ? 'Resume' : 'Start ride')}`
  $('end').hidden = !ride.id && !running
  $('photo').hidden = !ride.id
  tv.update()
  icons()
}
function updateSceneryLabel() {
  const live = course.environment && course.origin
  $('sceneryMode').hidden = !course.origin && !course.source
  text(
    'sceneryMode',
    t(
      live
        ? [...scene.geography.values()].some(tile => tile.missing?.length)
          ? 'Geographic · partial'
          : scene.geography.size ? 'Geographic' : 'Procedural'
        : course.source
          ? 'Imported world'
          : 'Procedural',
    ),
  )
}
function setCourse(c: Course, reuse = false) {
  scene.reset(c)
  course = c
  if (!reuse) {
    group.replay = undefined
    at = 0
  }
  group.reset(c, at)
  updateSceneryLabel()
  $('vectorCredit').hidden = !c.environment?.attribution.includes('OpenFreeMap')
  $('mapzenCredit').hidden = !c.environment?.attribution.includes('Mapzen')
  $('tileCredit').hidden = $('vectorCredit').hidden && $('mapzenCredit').hidden
  $('mapCredit').hidden = !c.environment?.attribution.includes('OpenStreetMap')
  $('tileCredit').title = c.environment?.attribution ?? ''
  preview.max = String(Math.ceil(course.length))
  preview.value = String(at)
  ride = new Ride(c)
  running = false
  text('routeName', c.name)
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
// Keep the unfinished ride in History, so that a closed tab, crash or empty
// battery loses seconds, not the ride. Finishing replaces it under the same id.
let kept = 0
async function keep() {
  if (!ride.id || ride.time < 5) return
  kept = performance.now()
  try {
    await saveRide(ride.snapshot())
  } catch (e) {
    // Finishing reports storage problems. Never interrupt a ride for a backup.
    console.warn('Could not back up the ride.', e)
  }
}
function pause() {
  running = false
  ride.speed = 0
  void keep()
  buttons()
  hud()
  void release()
}
function toggle() {
  if (race.dialogOpen) return
  if (running) return pause()
  if (solo && measured() && !fresh())
    return toast(
      meter.connected
        ? 'Pedal until the power meter reports power.'
        : 'Pedal until the trainer reports power.',
    )
  if (controlBusy || trainer.busy) return toast('Wait for the trainer to finish pairing.')
  if (!ride.id) seek(0)
  running = true
  if (!ride.id) {
    ride.tick(0, input(), rpm(), kg, bpm(), extra())
    hud()
  }
  lastTick = performance.now()
  group.tickDuration = 0
  buttons()
  if (session && trainer.canErg && trainer.mode !== 'erg') void resumeWorkout()
}
function adjust(step: 1 | -1) {
  if (trainer.mode === 'erg' && session) session.bias += 5 * step
  else if (trainer.mode === 'erg') setTarget(ergTarget + 5 * step)
  else if (trainer.mode === 'slope') shift(step)
  else if (!measured()) {
    watts = clamp(watts + 10 * step, 0, 1200)
    hud()
  }
}
function setTarget(value: number) {
  ergTarget = clamp(value, 50, 600)
  localStorage.setItem('ergTarget', String(ergTarget))
  status()
}
function shift(step: 1 | -1) {
  // The remote's buttons change the ERG target when gears do not apply.
  if (trainer.mode === 'erg') return adjust(step)
  if (trainer.mode !== 'slope') return toast('Enable ERG mode or slope control to use the remote.')
  gear = clamp(gear + step, 1, gears)
  status()
  void steer()
}
// Send the current resistance goal. A busy trainer picks it up a second later.
async function steer() {
  if (!trainer.active || !running) return
  try {
    // Ease off for a rider who stopped, then build back up as they set off.
    if (trainer.mode === 'erg')
      await trainer.setPower(waiting() || (!solo && ride.idle > 3) ? 50 : command())
    else if (fresh())
      await trainer.setGrade(gearGrade(sample(course, ride.distance), ride.speed, kg, gear))
  } catch (e) {
    pause()
    error(e)
  }
}
on('toggle', toggle)
on('photo', async () => {
  if (!ride.id) return toast('Start a ride to take photos.')
  const roll = photos
  const shot = await roll.take('current', ride.time, ride.distance)
  if (roll === photos)
    toast(shot ? t('Photo saved') + ' · ' + km(shot.distance) : 'Could not capture this view.')
})
on('minus', () => adjust(-1))
on('plus', () => adjust(1))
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
const display = connectDisplay($<HTMLButtonElement>('threeRT'), () => {
  if (running || trainer.active) pause()
  toast(language === 'zh-CN' ? 'ThreeRT 不可用，请在更多菜单中重试' : 'ThreeRT unavailable. Retry from More.')
})
let cameraMode = 0
on('camera', () =>
  toast(['Chase camera', 'First person', 'Wide camera', 'Side camera'][(cameraMode = scene.camera())]),
)
const tv = tvDisplay(
  $<HTMLCanvasElement>('scene'),
  () => ({
    status: running ? 'Riding' : ride.id ? 'Paused' : at ? 'Preview' : 'Ready',
    watts: $('watts').textContent!,
    speed: $('speed').textContent!,
    cadence: $('cadence').textContent!,
    grade: $('grade').textContent!,
    time: $('time').textContent!,
    distance: (position() / 1000).toFixed(2),
    progress: clamp(position() / course.length, 0, 1),
    credit: course.environment?.attribution ?? '',
    cues,
  }),
  () => scene.invalidate(),
  toggle,
  toast,
)
function refreshLanguage() {
  const value = selectedLanguage()
  if (language === value) return
  setLanguage(value)
  refreshLabels()
  updateSceneryLabel()
  $('toast').hidden = true
  for (const option of weather.options) option.text = t(forecasts[readWeather(option.value)].label)
  showWeather(readWeather(weather.value))
  status()
  pulse()
  hud()
  buttons()
}
window.addEventListener('languagechange', () => {
  // Let an open dialog finish in its original language.
  if (modal.open) modal.addEventListener('close', refreshLanguage, { once: true })
  else refreshLanguage()
})
async function scanAirplay(previous = $<HTMLSelectElement>('castTarget').value) {
  const results = $('airplayResults')
  const display = $<HTMLSelectElement>('castTarget')
  const retry = $<HTMLButtonElement>('scanAirplay')
  retry.disabled = true
  results.textContent = t('Searching for AirPlay displays…')
  const castButton = $<HTMLButtonElement>('castTV')
  castButton.disabled = true
  display.disabled = true
  display.querySelectorAll('[data-receiver]').forEach((el) => el.remove())
  try {
    const { displays } = await api('airplay')
    if (!displays.length) {
      results.textContent = t(
        'No displays found. Check Wi-Fi and AirPlay, or try Screen Mirroring directly.',
      )
      return
    }
    results.textContent = ''
    const receivers = displays.map((name: string) => {
      const option = new Option(name + ' · AirPlay', 'airplay:' + name)
      option.dataset.receiver = ''
      return option
    })
    display.prepend(...receivers)
    // Re-scanning must never silently switch a selected receiver to a different TV.
    if (previous.startsWith('airplay:')) {
      display.value = displays.includes(previous.slice('airplay:'.length)) ? previous : 'airplay'
    } else if (previous === 'airplay' && receivers.length === 1) {
      display.value = receivers[0].value
    }
  } catch {
    results.textContent = t('Search unavailable. Use Screen Mirroring in Control Center.')
  } finally {
    display.disabled = castButton.disabled = retry.disabled = false
  }
}

async function castDirectly() {
  const choice = $<HTMLSelectElement>('castTarget').value
  const chrome = choice === 'chrome'
  const params = new URLSearchParams({ mode: chrome ? 'chrome' : 'airplay' })
  if (choice.startsWith('airplay:')) params.set('display', choice.slice('airplay:'.length))
  modal.close()
  // Changing macOS Spaces for fullscreen can dismiss the system picker.
  if (!tv.active) tv.open(false, false)
  const signal = tv.signal!
  let status: string
  try {
    const result = await api('cast?' + params, new Blob(), signal)
    status = result.status
  } catch {
    status = 'unavailable'
  }
  if (signal.aborted) return
  if (status === 'requested' || status === 'picker') {
    toast(
      chrome
        ? 'Choose your TV in Chrome. Stop casting in Chrome before leaving TV mode.'
        : 'Finish sharing on your Mac. Stop AirPlay in Control Center before leaving TV mode.',
    )
    return
  }
  if (tv.mirrored) tv.close()
  if (modal.open) return
  television(choice)
  error(
    status === 'permission'
      ? 'Allow the app running VirtualBike in System Settings → Privacy & Security → Accessibility, then try again. You can also cast manually.'
      : chrome
        ? 'Keep VirtualBike active in Chrome and try again, or use View → Cast.'
        : 'Could not start AirPlay. Search again or use Control Center → Screen Mirroring.',
  )
}

function television(previous = '') {
  if (tv.mirrored) return tv.close()
  if (window.bikeIOS) {
    tv.open(false,false)
    return
  }
  const discover =
    /^Mac/.test(navigator.platform) && ['127.0.0.1', 'localhost'].includes(location.hostname)
  const chrome =
    !tv.active && /Chrome\//.test(navigator.userAgent) && !/Edg\//.test(navigator.userAgent)
  const search = discover
    ? `<div class="title"><b>Cast destination</b><button class="outline" id="scanAirplay">Search again</button></div>
       <select id="castTarget" aria-label="Cast destination">
         <option value="airplay">AirPlay…</option>
         ${chrome ? '<option value="chrome">Google Cast…</option>' : ''}
       </select>
       <small id="airplayResults" role="status" translate="no"></small>
       <small id="castHint"></small>
       <button class="primary" id="castTV"><i data-lucide="airplay"></i>Cast directly to TV</button>`
    : ''
  const controls = tv.active
    ? `<p>Share VirtualBike TV from Control Center → Screen Mirroring on your Mac, or move it to an extended display. Keep this ride visible on your Mac.</p>
        <button class="primary" id="showTV">Show TV window</button>
        <button class="outline" id="stopTV">Close TV window</button>
        <small>Stop AirPlay separately in Control Center.</small>`
    : `${discover ? '' : '<label>AirPlay from a Mac</label><p>Connect your Mac and TV to the same Wi-Fi. In Control Center → Screen Mirroring, select your Apple TV or AirPlay TV.</p>'}
        ${tv.supportsWindow ? entry('openTV', 'airplay', t('Open TV window'), 'Share only VirtualBike TV or drag it to an extended display. Keep this ride visible on your Mac.') : ''}
        ${entry('mirrorTV', 'maximize', t('Mirror this window'), 'Choose screen mirroring on your Mac. Press T to leave the TV layout.')}
        <small>Stop sharing in Control Center or Chrome. Your trainer stays connected to this browser.</small>`
  panel('TV display', search + controls)
  if (discover) {
    const target = $<HTMLSelectElement>('castTarget')
    const hint = () =>
      text(
        'castHint',
        t(
          target.value === 'chrome'
            ? 'Choose a TV in Chrome to cast this tab. Stop casting in Chrome.'
            : 'AirPlay may share your entire screen, including notifications. Confirm any prompts on your Mac.',
        ),
      )
    if (previous === 'chrome' && chrome) target.value = previous
    target.onchange = hint
    hint()
    on('castTV', castDirectly)
    on('scanAirplay', scanAirplay)
    void scanAirplay(previous || target.value)
  }
  if (tv.active) {
    on('showTV', () => {
      modal.close()
      tv.open(true)
    })
    on('stopTV', () => {
      tv.close()
      modal.close()
    })
  } else {
    if (tv.supportsWindow)
      on('openTV', () => {
        tv.open(true)
        modal.close()
      })
    on('mirrorTV', () => {
      modal.close()
      tv.open(false)
    })
  }
}
on('tv', television)
function partners() {
  if (race.active) return
  if (running) pause()
  panel(
    'Ride partners',
    `
    <div class="line"><label for="traffic">Other cyclists</label><input type="checkbox" id="traffic" ${group.count ? 'checked' : ''}></div>
    <small>Meet riders at different speeds. Pass them or catch their wheel.</small>
    <hr><div class="line"><label for="pacemaker">Pace rider</label><input type="checkbox" id="pacemaker" ${group.pace ? 'checked' : ''}></div>
    <div class="line">Target power (W)<input type="number" id="pace" aria-label="Pacer power" min="50" max="600" step="5" value="${group.pace || 180}"></div>
    <small>The lime jersey rides at constant power using your weight. Your trainer stays under your control.</small>
    <hr>${group.replay ? '<p>' + t('Blue jersey') + ' · ' + escape(group.replay.name) + '</p><button class="outline" id="unreplay">Remove replay</button>' : '<button class="outline" id="past">Ride with a past activity</button>'}
    <button id="join" class="primary">Apply</button>
    ${ride.id ? '<button class="outline" id="regroup">Bring riders back to me</button>' : ''}`,
  )
  const enabled = $<HTMLInputElement>('pacemaker'),
    power = $<HTMLInputElement>('pace')
  power.oninput = () => {
    enabled.checked = true
  }
  const apply = (regroup: boolean) => {
    if (enabled.checked && (!power.checkValidity() || !power.value))
      throw Error('Choose 50–600 W in 5 W steps.')
    const count = $<HTMLInputElement>('traffic').checked ? 3 : 0,
      pace = enabled.checked ? power.valueAsNumber : 0
    group.configure(count, pace, course, position(), ride.speed, regroup)
    localStorage.setItem('traffic', count ? 'on' : 'off')
    localStorage.setItem('pace', String(pace))
    scene.invalidate()
    hud()
    modal.close()
  }
  on('join', () => apply(false))
  if (ride.id) on('regroup', () => apply(true))
  if (group.replay)
    on('unreplay', () => {
      group.setReplay(undefined, course, ride.time)
      scene.invalidate()
      hud()
      partners()
    })
  else on('past', historyPanel)
}
on('partners', partners)
const tools = $<HTMLDetailsElement>('tools')
document.addEventListener('click', (event) => {
  if (tools.open && !tools.querySelector('summary')!.contains(event.target as Node))
    tools.open = false
})
tools.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && tools.open) {
    tools.open = false
    tools.querySelector('summary')!.focus()
  }
})
window.addEventListener('keydown', (e) => {
  if (modal.open || race.dialogOpen || e.altKey || e.metaKey || e.ctrlKey) return
  if (e.code === 'KeyW' && !e.repeat) {
    changeWeather(conditions[(weather.selectedIndex + 1) % conditions.length])
    toast(weather.selectedOptions[0].text)
  }
  if (e.target === weather) return
  if (
    e.code === 'Space' &&
    e.target instanceof HTMLElement &&
    e.target.matches('summary, .tool-list button')
  )
    return
  if (e.code === 'Space') {
    e.preventDefault()
    if (!e.repeat) toggle()
  }
  if (e.code === 'ArrowUp') adjust(1)
  if (e.code === 'ArrowDown') adjust(-1)
  if (e.code === 'KeyP' && !e.repeat) partners()
  if (e.code === 'KeyT' && !e.repeat) television()
  if (e.code === 'KeyC') $('camera').click()
  if (e.code === 'KeyS' && !e.repeat) $('photo').click()
  if (e.code === 'KeyF' && !e.repeat) {
    scene.setLook(looks[(looks.indexOf(scene.look) + 1) % looks.length])
    toast(t('{0} filter', t(scene.look)))
  }
})
if (window.bikeIOS) window.addEventListener('bikePause', () => {
  if (running || trainer.active) pause()
})
document.addEventListener('visibilitychange', () => {
  if (document.hidden && (running || trainer.active)) pause()
})
window.addEventListener('pagehide', () => {
  heart.disconnect()
  meter.disconnect()
  clicker.disconnect()
  trainer.disconnect()
})

function choose(w: Choice) {
  if (w.routes.length === 1) return setCourse(w.routes[0].load())
  panel(
    w.name,
    w.routes.map((r, i) => entry('r' + i, 'route', r.name, 'Follow this route')).join(''),
    true,
  )
  w.routes.forEach((r, i) => on('r' + i, () => setCourse(r.load())))
}
async function load(task: () => Promise<Choice | Course>, previewM = 0) {
  const section = $('panel').querySelector('.scenery-options button[aria-pressed="true"]')?.id
  panel('Loading route', '<p>Reading the road network and elevation…</p>')
  const id = popup
  try {
    const result = await task()
    if (!modal.open || id !== popup) return
    if ('routes' in result) {
      choose(result)
      if (result.routes.length === 1 && Number.isFinite(previewM) && previewM > 0) seek(previewM)
    } else setCourse(result)
  } catch (e) {
    if (modal.open && id === popup) {
      routes()
      if (section) $(section)?.click()
      error(e)
    }
  }
}
function rwgps(value: string, geographic: boolean) {
  const match =
    /^(?:(?:https?:\/\/)?(?:www\.)?ridewithgps\.com\/routes\/)?(\d{1,12})\/?(?:[?#].*)?$/i.exec(
      value.trim(),
    )
  if (!match) throw Error('Enter a route ID or ridewithgps.com/routes/ link.')
  return load(async () => {
    const data = await api('route?id=' + match[1])
    return withScenery(geo(data.name, data.points, 'Ride with GPS'), geographic)
  })
}
type StravaRouteRequest = { geographic: boolean; privateRoutes: boolean; id?: string }
function openStravaRoute(geographic: boolean, id: string, name = 'Strava ' + id) {
  return load(async () => {
    const { gpx } = await api('strava/route?id=' + id)
    return withScenery(parseGPX(gpx, name, 'Strava'), geographic)
  })
}
async function chooseStravaRoute(request: StravaRouteRequest, page = 1) {
  if (request.id) return openStravaRoute(request.geographic, request.id)
  panel('My Strava routes', '<p>Loading your routes…</p>')
  const token = popup
  const data: { routes: { id: string; name: string; distance: number }[]; more: boolean } =
    await api('strava/routes?page=' + page + (request.privateRoutes ? '&private=1' : ''))
  if (popup !== token || !modal.open) return
  const items = data.routes.map((r, i) =>
    entry('sr' + i, 'route', r.name, r.distance ? km(r.distance) : 'Follow this route'),
  )
  panel(
    'My Strava routes',
    (items.join('') || '<p>No routes found on this page.</p>') +
      `<div class="line">${page > 1 ? '<button class="outline" id="prevRoutes">Previous</button>' : ''}
    <button class="outline" id="backRoutes">Routes</button>
    ${data.more ? '<button class="outline" id="nextRoutes">Next</button>' : ''}</div>`,
  )
  data.routes.forEach((r, i) =>
    on('sr' + i, () => openStravaRoute(request.geographic, r.id, r.name)),
  )
  on('backRoutes', routes)
  if (page > 1) on('prevRoutes', () => chooseStravaRoute(request, page - 1))
  if (data.more) on('nextRoutes', () => chooseStravaRoute(request, page + 1))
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
      if (confirm(t('Discard this ride without saving?'))) {
        setCourse(course)
        queueMicrotask(routes)
      }
    })
    return
  }
  const offline = (id: string) => window.desktopWorlds?.includes(id)
  panel(
    'Routes',
    `<div class="scenery-options" role="group" aria-label="Routes">
      <button id="featured">Ride now</button><button id="tracks">Import route</button><button id="imported">Import world</button>
    </div>
    <div id="readyRoutes">` +
      entry('alpine', 'mountain', 'Lake Aurora', '12.8 km · Alpine lakeside · Offline') +
      entry('coast', 'route', 'Harbor Coast', '5.0 km · City, beach and cliffs · Offline') +
      entry('washington', 'route', 'Lake Washington Loop', offline('lake-washington-loop') ? '77.4 km · Real terrain · Offline' : '77.8 km · Real terrain · Online') +
      entry('hurricane', 'mountain', 'Hurricane Ridge', offline('hurricane-ridge') ? '30.9 km · Real terrain · Offline' : '30.9 km · 1,614 m climb · Online') +
      entry('ridge', 'map', 'Pine Ridge', '3 short routes · Offline') +
      `</div>
    <div id="trackSources" hidden>
      <div class="scenery-options" role="group" aria-label="Scenery">
        <button id="procedural">Procedural</button><button id="geographic">Geographic</button>
      </div>
      <small id="modeInfo"></small>
      <button class="outline" id="reuseTrack">Use current GPS track</button>
      <label for="rw">Ride with GPS</label><div class="field"><input id="rw" placeholder="Route URL or ID"><button id="rwLoad">Import</button></div>
      <div class="line route-source"><label for="stravaRoute">Strava</label><button id="myRoutes">My routes</button></div>
      <div class="field"><input id="stravaRoute" placeholder="Route URL or ID"><button id="stravaLoad">Import</button></div>
      <label class="private-routes"><input type="checkbox" id="privateRoutes">Include my private Strava routes</label>
      <button class="outline" id="open">Open GPX file</button>
      <input type="file" accept=".gpx" hidden id="file">
      ` +
      entry('lake', 'route', 'Lake Washington Loop', '77.6 km · Ride with GPS') +
      `</div><div id="worldSources" hidden>
      <label for="hf">Hugging Face dataset</label><div class="field"><input id="hf" placeholder="owner/world or dataset URL"><button id="hfLoad">Load</button></div>
      <div class="line"><button class="outline" id="archiveButton">.vbike</button><button class="outline" id="dir">World folder</button></div>
      <input type="file" accept=".vbike" hidden id="archive"><input type="file" webkitdirectory multiple hidden id="folder">
      <div id="installed"></div></div>` +
      (course.environment
        ? '<small>' + t('Current map') + ' · ' + escape(course.environment.attribution) + '</small>'
        : ''),
  )
  let geographic = !!(course.origin && course.environment)
  const sections = { featured: 'readyRoutes', tracks: 'trackSources', imported: 'worldSources' }
  function showSection(active: string) {
    for (const [button, section] of Object.entries(sections)) {
      $(button).setAttribute('aria-pressed', String(button === active))
      $(section).hidden = button !== active
    }
    text('error', '')
  }
  for (const id of Object.keys(sections)) on(id, () => showSection(id))
  showSection('featured')
  function setScenery(local: boolean) {
    geographic = local
    $('procedural').setAttribute('aria-pressed', String(!local))
    $('geographic').setAttribute('aria-pressed', String(local))
    text(
      'modeInfo',
      t(
        local
          ? 'Use local terrain, water, vegetation and buildings. OpenFreeMap and AWS receive nearby tile coordinates as you ride or preview.'
          : 'Use the route profile to generate scenery offline. Buildings and vegetation are simulated.',
      ),
    )
  }
  on('procedural', () => setScenery(false))
  on('geographic', () => setScenery(true))
  setScenery(geographic)
  $('reuseTrack').hidden = !course.origin
  on('reuseTrack', () => setCourse(withScenery(course, geographic), true))
  $('readyRoutes').before($('error'))
  function featuredRide(id: string, repo: string, error: string) {
    on(id, () =>
      load(async () => {
        try {
          if (offline(repo)) return await installed(repo)
          return await hub('virtualbike/' + repo)
        } catch {
          throw Error(error)
        }
      }),
    )
  }
  featuredRide(
    'washington',
    'lake-washington-loop',
    'Could not load Lake Washington. Check your internet connection or choose an offline route.',
  )
  featuredRide(
    'hurricane',
    'hurricane-ridge',
    'Could not load Hurricane Ridge. Check your internet connection or choose an offline route.',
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
  on('coast', () => setCourse(coast()))
  on('lake', () => rwgps('42329875', geographic))
  on('ridge', () => load(ridge))
  on('rwLoad', () => rwgps($<HTMLInputElement>('rw').value, geographic))
  const privateRoutes = $<HTMLInputElement>('privateRoutes')
  on('myRoutes', () => connectStrava({ geographic, privateRoutes: privateRoutes.checked }))
  on('stravaLoad', () => {
    const value = $<HTMLInputElement>('stravaRoute').value.trim()
    const match =
      /^(?:(?:https?:\/\/)?(?:www\.)?strava\.com\/routes\/)?([1-9]\d{0,18})\/?(?:[?#].*)?$/i.exec(
        value,
      )
    if (!match)
      throw Error('Enter a Strava route URL or ID. For activities, use History → Sync Strava.')
    return connectStrava({ geographic, privateRoutes: privateRoutes.checked, id: match[1] })
  })
  for (const [field, button] of [
    ['stravaRoute', 'stravaLoad'],
    ['rw', 'rwLoad'],
  ]) {
    $(field).onkeydown = (event) => {
      if (event.key === 'Enter' && !event.isComposing) $(button).click()
    }
  }
  on('hfLoad', () => {
    const val = $<HTMLInputElement>('hf').value
    return load(() => hub(val))
  })
  on('open', () => $('file').click())
  on('archiveButton', () => $('archive').click())
  on('dir', () => $('folder').click())
  for (const id of ['file', 'archive', 'folder']) {
    const input = $<HTMLInputElement>(id)
    input.onchange = () => {
      const files = Array.from(input.files || []),
        f = files[0]
      if (!f) return
      void load(async () => {
        if (id === 'file' && /\.gpx$/i.test(f.name)) {
          if (f.size > 20e6) throw Error('GPX exceeds 20 MB.')
          return withScenery(parseGPX(await f.text(), f.name.slice(0, -4)), geographic)
        }
        return localWorld(files)
      })
    }
  }
}
on('routes', routes)

const sensorControls = `
  <section id="sensors">
    <h3>Other sensors</h3>
    <div class="line">
      <span>Power meter<small id="meterStatus"></small></span>
      <button class="outline" id="meterPair" aria-label="Power meter"></button>
    </div>
    <div class="line">
      <span>Zwift Click v2<small id="clickStatus"></small></span>
      <button class="outline" id="clickPair" aria-label="Zwift Click v2"></button>
    </div>
  </section>`
// Name the sides only when the meter does.
const split = (b?: Balance) =>
  !b
    ? ''
    : b.right
      ? ` · L ${Math.round(100 - b.percent)} / R ${Math.round(b.percent)}`
      : ` · ${Math.round(b.percent)} / ${Math.round(100 - b.percent)}`
let sensorBusy = false
function sensors() {
  if (!$('sensors')) return
  const reading = live(meter)
    ? Math.round(meter.power) +
      ' W' +
      (meter.cadence === undefined ? '' : ' · ' + Math.round(meter.cadence) + ' rpm') +
      split(meter.balance)
    : t('Waiting for signal')
  text(
    'meterStatus',
    meter.connected
      ? (meter.name || t('Power meter')) + ' · ' + reading
      : t('Pedals or cranks. Replaces trainer power and cadence.'),
  )
  text(
    'clickStatus',
    clicker.connected
      ? t('Connected. + is harder, − or B is easier.')
      : clicker.device && !sensorBusy
        ? t('Asleep. Press a button to reconnect.')
        : t('Changes gears or the ERG target. Press a button to wake it.'),
  )
  text('meterPair', t(meter.connected ? 'Disconnect' : 'Pair'))
  text('clickPair', t(clicker.device && !sensorBusy ? 'Disconnect' : 'Pair'))
  for (const id of ['meterPair', 'clickPair']) $<HTMLButtonElement>(id).disabled = sensorBusy
}
function bindSensors() {
  $('sensors').hidden = !navigator.bluetooth
  const action = async (work: () => unknown) => {
    if (sensorBusy) return
    sensorBusy = true
    text('error', '')
    sensors()
    try {
      await work()
    } catch (e) {
      // Closing the browser's device picker is not a failure.
      if (!(e instanceof DOMException && e.name === 'NotFoundError')) throw e
    } finally {
      sensorBusy = false
      status()
      sensors()
    }
  }
  on('meterPair', () => {
    // Never swap the power source in the middle of a moving ride.
    if (running) pause()
    match.reset()
    return action(() =>
      meter.connected ? meter.disconnect() : meter.pair(trainer.device, heart.device),
    )
  })
  on('clickPair', () => action(() => (clicker.device ? clicker.disconnect() : clicker.pair())))
  sensors()
}
// Pausing releases the trainer. Resuming a workout takes control again.
async function resumeWorkout() {
  controlBusy = true
  try {
    if (trainer.active) await release()
    await trainer.enable('erg')
    if (!running) await release()
    status()
  } catch (e) {
    pause()
    error(e)
  } finally {
    controlBusy = false
  }
}
async function startWorkout(plan: Workout) {
  if (!trainer.canErg) throw Error('Connect a trainer with ERG mode first.')
  if (controlBusy || trainer.busy) throw Error('Wait for the trainer to finish pairing.')
  session = { plan, time: 0, index: -1, bias: 0 }
  ergTarget = plan.segments[0].from
  modal.close()
  if (!running) toggle()
  else if (trainer.mode !== 'erg') await resumeWorkout()
}
function workouts() {
  const saved = savedWorkouts()
  const at = session && workoutAt(session.plan, session.time)
  panel(
    'Workouts',
    `${
      at
        ? `<p>${escape(session!.plan.name)} · ${t('Segment {0} of {1}', at.index + 1, session!.plan.segments.length)}</p>
    <div class="line"><button class="outline" id="skipSegment">Skip segment</button><button class="outline" id="endWorkout">End workout</button></div><hr>`
        : ''
    }
    ${saved.map((w, i) => entry('workout' + i, 'timer', w.name, fmt(duration(w)) + ' · ' + t('{0} segments', w.segments.length))).join('')}
    <button class="primary" id="newWorkout">New workout</button>
    <small>Workouts are saved in this browser. They need a trainer with ERG mode.</small>`,
  )
  saved.forEach((w, i) => on('workout' + i, () => editWorkout(w, true)))
  on('newWorkout', () => editWorkout(newWorkout(), false))
  if (!at) return
  on('skipSegment', () => {
    if (session) session.time += workoutAt(session.plan, session.time)?.left ?? 0
    modal.close()
  })
  on('endWorkout', async () => {
    endWorkout()
    modal.close()
    await release()
  })
}
function editWorkout(plan: Workout, saved: boolean) {
  panel(
    'Workout',
    `<div id="editor"></div>
    <button class="primary" id="startWorkout">Start workout</button>
    <div class="line"><button class="outline" id="saveWorkout">Save</button>
    ${saved ? '<button class="outline" id="deleteWorkout">Delete</button>' : ''}</div>`,
  )
  workoutEditor($('editor'), plan, icons)
  const save = () => {
    checkWorkout(plan)
    storeWorkout(plan)
  }
  on('startWorkout', () => {
    save()
    return startWorkout(plan)
  })
  on('saveWorkout', () => {
    save()
    workouts()
  })
  if (saved)
    on('deleteWorkout', () => {
      if (!confirm(t('Delete this workout?'))) return
      deleteWorkout(plan.id)
      workouts()
    })
}
on('workouts', workouts)
async function control(mode: Control) {
  if (controlBusy || trainer.busy) return
  if (!trainer.active && !fresh()) throw Error('Start pedaling before enabling control.')
  controlBusy = true
  try {
    const stop = trainer.mode === mode
    if (session) endWorkout()
    if (trainer.active) await release()
    if (!stop) {
      gear = neutralGear
      await trainer.enable(mode)
    }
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
}
function telemetry() {
  if (!trainer.last) return t('Waiting for the first power reading…')
  if (!live(trainer)) return t('Power signal stalled. Pedal or reconnect.')
  const reading = Math.round(trainer.power) + ' W · ' + Math.round(trainer.cadence) + ' rpm'
  return trainer.mode === 'erg' && trainer.target
    ? reading + ' · ' + t('ERG set to {0} W', trainer.target)
    : reading
}
function devices() {
  if (!trainer.connected) {
    panel(
      'Connect trainer',
      `<p>Pedal a few turns to wake your trainer. Close any other app using it.</p>
 <button class="primary" id="pair">Choose trainer</button>
 <button class="outline" id="linux">Scan via Linux Bluetooth</button>
 <p id="scan" role="status"></p>
 <button id="skipTrainer" class="outline">Continue without a trainer</button>${sensorControls}`,
    )
    bindSensors()
    const linux = linuxHeart
    $('pair').hidden = !navigator.bluetooth
    $('linux').hidden = !linux
    if (!navigator.bluetooth && linux) $('linux').className = 'primary'
    if (!navigator.bluetooth && !linux)
      text('scan', t('Bluetooth is unavailable here. Try Chrome on a computer with Bluetooth.'))
    on('skipTrainer', () => modal.close())
    on('linux', async () => {
      const current = popup
      $<HTMLButtonElement>('linux').disabled = true
      text('scan', t('Looking for your trainer…'))
      try {
        const { devices: list } = await api('ble/scan')
        if (!modal.open || popup !== current) return
        if (!list.length) {
          text('scan', t('No trainers found. Pedal to wake up your KICKR and try again.'))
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
            panel('Connecting', '<p>' + escape(t('Connecting to {0}…', d.name)) + '</p>')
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
        await trainer.connect(heart.device, meter.device)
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
 <button id="pairedDone" class="primary">Done</button>
 <p>${trainer.canSlope ? 'Slope control sends the current grade to the trainer, limited to −6% through +8%. Pausing turns it off.' : escape(message(trainer.warning || (trainer.canErg ? '' : 'Power and cadence are connected. Adjust resistance on your trainer.')))}</p>
 ${trainer.canSlope ? '<button class="outline" id="sim">' + (trainer.mode === 'slope' ? 'Disable slope control' : 'Enable slope control') + '</button>' : ''}
 ${
   trainer.canErg
     ? `<p>ERG mode holds your target power by adjusting resistance to your cadence. The gradient does not affect resistance or speed. With a power meter paired, the trainer is corrected to match it. Pausing turns it off.</p>
 <div class="line"><label for="ergTarget">Target power (W)</label><input type="number" id="ergTarget" min="50" max="600" step="5" value="${ergTarget}" ${session ? 'disabled' : ''}></div>
 <div class="line"><label for="ergCadence">Target cadence (rpm)</label><input type="number" id="ergCadence" min="40" max="130" placeholder="Off" value="${ergCadence || ''}" ${session ? 'disabled' : ''}></div>
 <button class="outline" id="erg">${trainer.mode === 'erg' ? 'Disable ERG mode' : 'Enable ERG mode'}</button>
 <button class="outline" id="openWorkouts">Workouts</button>`
     : ''
 }
 <button class="outline" id="detach">Disconnect</button>${sensorControls}`,
  )
  on('pairedDone', () => modal.close())
  bindSensors()
  if (trainer.canSlope) on('sim', () => control('slope'))
  if (trainer.canErg) {
    const field = $<HTMLInputElement>('ergTarget'),
      spin = $<HTMLInputElement>('ergCadence')
    const apply = () => {
      if (!field.value || !field.checkValidity()) throw Error('Choose 50–600 W in 5 W steps.')
      if (!spin.checkValidity()) throw Error('Choose 40–130 rpm, or leave cadence empty.')
      setTarget(field.valueAsNumber)
      ergCadence = Number(spin.value)
      localStorage.setItem('ergCadence', String(ergCadence))
    }
    field.onchange = spin.onchange = () => {
      text('error', '')
      try {
        apply()
      } catch (e) {
        error(e)
      }
    }
    on('openWorkouts', workouts)
    on('erg', () => {
      if (trainer.mode !== 'erg') apply()
      return control('erg')
    })
  }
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
  const refresh = panel(
    'Settings',
    `<div class="line"><label for="locale">Language</label>
    <select id="locale"><option value="system">Follow system</option>
    <option lang="en" value="en" translate="no">English</option>
    <option lang="zh-CN" value="zh-CN" translate="no">简体中文</option></select></div>
    <div class="line"><label for="weight">Rider weight (kg)</label><input aria-label="Rider weight" id="weight" type="number" min="30" max="220" value="${kg}"></div>
    <div class="line"><label for="ftp">FTP (W)</label><input id="ftp" type="number" min="50" max="600" placeholder="Not set" value="${ftp || ''}"></div>
    <div id="zoneTable" hidden></div>
    <div class="bike-paint" role="group" aria-labelledby="paintLabel">
      <div class="line"><span id="paintLabel">Frame color</span>
        <label class="custom-paint" for="bikeColor"><span>Custom</span>
          <output id="paintHex" for="bikeColor" translate="no"></output>
          <input type="color" id="bikeColor" aria-label="Custom frame color" value="${paint}">
        </label>
      </div>
      <div class="paint-options">
        ${bikeColors.map(([name, color]) => `<button type="button" aria-label="${name}" title="${name}" data-paint="${color}" style="--paint:${color}"></button>`).join('')}
      </div>
    </div>
 <div class="line"><label for="quality">Graphics</label><select id="quality">
 <option value="auto">Adaptive</option><option value="eco">Power saver</option><option value="high">High detail</option>
 </select></div>
 ${window.rideDisplay?.resolution ? `<div class="line"><label for="threeRTResolution">ThreeRT resolution</label>
 <select id="threeRTResolution" translate="no">
 ${desktopResolutions.map(({width,height})=>`<option value="${height}">${width} × ${height}</option>`).join('')}
 </select></div>` : ''}
 <div class="line"><label for="look">Camera filter</label><select id="look">
 ${looks.map((name) => `<option value="${name}">${name}</option>`).join('')}
 </select></div>
 <div class="line"><label for="autoPhotos">Automatic ride photos</label><input type="checkbox" id="autoPhotos" ${autoPhotos ? 'checked' : ''}></div>
 <details class="fold"><summary>Heart rate</summary>${heartControls}</details>
 <details class="fold"><summary>Keyboard</summary><p>Space · Start or pause<br>↑ / ↓ · Change simulator power, ERG target or gear<br>P · Ride partners<br>T · TV display<br>C · Cycle camera views<br>F · Cycle camera filters<br>W · Change weather</p></details>
 <button class="outline" id="strava">Strava connection</button><button class="primary" id="apply">Save settings</button>`,
  )
  const locale = $<HTMLSelectElement>('locale')
  const saved = localStorage.getItem('language')
  locale.value = saved === 'en' || saved === 'zh-CN' ? saved : 'system'
  locale.onchange = () => {
    if (locale.value === 'system') localStorage.removeItem('language')
    else localStorage.setItem('language', locale.value)
    refreshLanguage()
    modal.querySelector('h2')!.textContent = t('Settings')
    refresh()
    text('error', '')
  }
  const paintInput = $<HTMLInputElement>('bikeColor')
  const swatches = document.querySelectorAll<HTMLButtonElement>('[data-paint]')
  function previewPaint(value: string) {
    paintInput.value = value
    text('paintHex', value.toUpperCase())
    for (const swatch of swatches)
      swatch.setAttribute('aria-pressed', String(swatch.dataset.paint === value))
  }
  for (const swatch of swatches) swatch.onclick = () => previewPaint(swatch.dataset.paint!)
  paintInput.oninput = () => previewPaint(paintInput.value)
  previewPaint(paint)
  const ftpField = $<HTMLInputElement>('ftp')
  const ftpValid = () => ftpField.valueAsNumber >= 50 && ftpField.valueAsNumber <= 600
  ftpField.oninput = () => {
    const table = $('zoneTable')
    table.hidden = !ftpValid()
    if (table.hidden) return
    table.innerHTML = zoneWatts(ftpField.valueAsNumber)
      .map(
        ([from, to], i) =>
          `<span style="--zone:${zones[i].color}">Z${i + 1}<small>${to === Infinity ? from + '+' : from + '–' + to} W</small></span>`,
      )
      .join('')
  }
  ftpField.dispatchEvent(new Event('input'))
  const quality = $<HTMLSelectElement>('quality')
  bindHeart()
  quality.closest<HTMLElement>('.line')!.hidden = import.meta.env.MODE === 'app'
  quality.value = scene.budget.quality
  const resolution = document.querySelector<HTMLSelectElement>('#threeRTResolution')
  if (resolution) resolution.value = savedResolution()
  const look = $<HTMLSelectElement>('look')
  look.closest<HTMLElement>('.line')!.hidden = !!window.bikeIOS
  look.value = scene.look
  on('apply', () => {
    const value = $<HTMLInputElement>('weight').valueAsNumber
    if (!(value >= 30 && value <= 220)) throw Error('Enter a weight from 30 to 220 kg.')
    if ((ftpField.value || !ftpField.validity.valid) && !ftpValid())
      throw Error('Enter an FTP from 50 to 600 W, or leave it empty.')
    kg = value
    paint = bikeColor(paintInput.value)
    localStorage.setItem('bikeColor', paint)
    ftp = Math.round(ftpField.valueAsNumber) || 0
    localStorage.setItem('ftp', String(ftp))
    autoPhotos = $<HTMLInputElement>('autoPhotos').checked
    localStorage.setItem('autoPhotos', autoPhotos ? 'on' : 'off')
    localStorage.setItem('kg', String(kg))
    scene.quality(qualitySetting(quality.value))
    scene.setLook(readLook(look.value))
    hud()
    localStorage.setItem('quality', scene.budget.quality)
    if (resolution && resolution.value !== savedResolution()) {
      localStorage.setItem('threeRTResolution', resolution.value)
      window.rideDisplay?.resolution?.(resolution.value)
    }
    modal.close()
  })
  on('strava', connectStrava)
}
on('settings', settings)
async function connectStrava(
  mode: 'sync' | 'upload' | 'settings' | StravaRouteRequest = 'settings',
  activity?: Session,
) {
  const previous = popup
  const state = await api('status')
  if (previous !== popup || !modal.open) return
  if (!state.configured) {
    panel(
      'Connect Strava',
      `<p>Set STRAVA_CLIENT_ID and STRAVA_CLIENT_SECRET in ~/.env.local or the project .env.local.</p>
    <a class="outline" href="https://www.strava.com/settings/api" target="_blank" rel="noopener noreferrer">Strava API settings</a>
    <p>${t('Callback domain')} · ${escape(location.hostname)}</p><button id="retryAuth" class="primary">Check credentials</button>`,
    )
    on('retryAuth', () => connectStrava(mode, activity))
    return
  }
  const upload = mode === 'upload'
  const route = typeof mode === 'object' ? mode : undefined
  const permission = route
    ? route.privateRoutes
      ? 'canPrivateRoutes'
      : 'canRoutes'
    : upload
      ? 'canUpload'
      : 'canRead'
  if (route && state[permission]) return chooseStravaRoute(route)
  if (mode === 'sync' && state.canRead) return stravaList()
  if (mode === 'settings' && state.connected) {
    panel(
      'Strava connected',
      `<button id="browse" class="primary">${state.canRead ? 'Sync rides' : 'Enable ride sync'}</button>
    <p>Upload individual virtual rides from History. Disconnecting clears this session. Imported rides remain in this browser until you delete them.</p>
    <button class="outline" id="forget">Disconnect</button>`,
    )
    on('browse', () => connectStrava('sync'))
    on('forget', async () => {
      await api('strava/disconnect', new Blob())
      settings()
    })
    return
  }
  const action = route
    ? route.privateRoutes
      ? 'privateRoutes'
      : 'routes'
    : upload
      ? 'upload'
      : 'sync'
  const data = await api('strava/connect?mode=' + action + '&lang=' + language)
  if (previous !== popup || !modal.open) return
  const prompt = route
    ? route.privateRoutes
      ? 'Strava read_all allows access to your private routes, segments and events. VirtualBike only requests routes.'
      : 'Allow access to public Strava routes. Your route will open after authorization.'
    : upload
      ? 'Authorize uploads, then confirm Upload to Strava in your ride summary.'
      : 'Allow access to rides shared with everyone or followers. Select rides to save locally, including available GPS tracks.'
  panel(
    'Connect Strava',
    `<p>${prompt}</p>
   <button class="primary" id="oauth">Authorize Strava</button><small id="authStatus">Strava opens in a new tab.</small>`,
  )
  const token = popup
  on('oauth', () => {
    window.open(data.url, '_blank', 'noopener,noreferrer')
    $<HTMLButtonElement>('oauth').disabled = true
    text('authStatus', t('Waiting for authorization…'))
    const poll = async () => {
      if (!modal.open || popup !== token) return
      try {
        const status = await api('status')
        if (!modal.open || popup !== token) return
        if (status[permission]) {
          if (route) return await chooseStravaRoute(route)
          if (upload) {
            if (activity) details(activity)
            toast('Connected. Choose Upload to Strava to confirm.')
          } else await stravaList()
          return
        }
        if (Date.now() - since < 600000) window.setTimeout(poll, 1500)
        else text('authStatus', t('Authorization expired. Close and retry.'))
      } catch (e) {
        error(e)
      }
    }
    const since = Date.now()
    window.setTimeout(poll, 1200)
  })
}

async function stravaList(page = 1) {
  panel('Strava rides', '<p>Reading activity list…</p>')
  const token = popup
  const existing = new globalThis.Map((await listRides()).map((a) => [a.id, a]))
  const { rides, more }: { rides: StravaRide[]; more: boolean } = await api(
    'strava/rides?page=' + page,
  )
  if (!modal.open || popup !== token) return
  const fresh = rides.filter((a) => !existing.has('strava-' + a.id))
  panel(
    'Strava rides',
    `<small>${t('Page {0} · Select a ride to import its samples and available GPS track into this browser.', page)}</small>
    ${fresh.length ? '<button class="outline" id="syncNew">' + t('Sync {0} new on this page', fresh.length) + '</button>' : ''}
    ${
      rides
        .map((r, i) =>
          entry(
            'stravaRide' + i,
            existing.has('strava-' + r.id) ? 'check' : 'download',
            r.name,
            new Date(r.start).toLocaleDateString(language) +
              ' · ' +
              km(r.distance) +
              ' · ' +
              fmt(r.seconds),
          ),
        )
        .join('') || '<p>No recorded rides on this page.</p>'
    }
    <div class="line">${page > 1 ? '<button id="newer" class="outline">Newer</button>' : ''}
    ${more ? '<button id="older" class="outline">Older</button>' : ''}
    <button class="outline" id="toHistory">History</button></div>`,
  )
  const sync = async (list: StravaRide[], single: boolean) => {
    panel(
      'Syncing rides',
      '<p id="progress"></p><small>Close to stop after the current ride.</small>',
    )
    const task = popup
    let saved = 0
    let failed = 0
    for (const r of list) {
      if (!modal.open || task !== popup) return
      text('progress', saved + failed + 1 + ' / ' + list.length + ' · ' + r.name)
      try {
        const record = fromStrava(await api('strava/streams?id=' + r.id))
        await saveRide(record)
        saved++
        if (single && modal.open && task === popup) return details(record)
      } catch (e) {
        if (single) throw e
        failed++
        if (e instanceof Error && /request limit|Reconnect Strava|Connect Strava/.test(e.message))
          break
      }
    }
    if (modal.open && task === popup) {
      await historyPanel()
      text(
        'error',
        t('{0} imported', saved) +
          (saved < list.length ? ' · ' + t('{0} skipped or unavailable', list.length - saved) : ''),
      )
    }
  }
  rides.forEach((r, i) =>
    on('stravaRide' + i, () => {
      const saved = existing.get('strava-' + r.id)
      return saved ? getRide(saved.id).then(details) : sync([r], true)
    }),
  )
  if (fresh.length) on('syncNew', () => sync(fresh, false))
  if (more) on('older', () => stravaList(page + 1))
  if (page > 1) on('newer', () => stravaList(page - 1))
  on('toHistory', historyPanel)
}

function summary(a: Session | RideSummary) {
  const p = 'points' in a ? a.points.at(-1)! : a
  return km(p.distance) + ' · ' + fmt(p.t) + (a.hasPower === false ? '' : ' · ' + a.avg + ' W')
}
function raceResult(result: Exclude<Session['race'], undefined>) {
  if (!result) return t('Race · Did not finish')
  const fraction = String(Math.floor(result.seconds * 100) % 100).padStart(2, '0')
  return t(
    'Place {0} of {1} · {2}',
    result.place,
    result.total,
    fmt(result.seconds) + '.' + fraction,
  )
}
function details(a: Session) {
  const p = a.points.at(-1)!
  const uploaded = /^\d+$/.test(a.stravaId || '')
  panel(
    'Ride summary',
    `<h3 translate="no">${escape(a.name)}</h3>
    ${a.race === undefined ? '' : '<p id="raceResult">' + escape(raceResult(a.race)) + '</p>'}
    <div class="ride-totals">
      <div><label>Distance</label>${km(p.distance)}</div>
      <div><label>Time</label>${fmt(p.t)}</div>
      <div><label>Ascent</label>${Math.round(a.gain)} m</div>
    </div>
    <div class="ride-record"><div>${statsTable(a)}
    ${
      a.source
        ? '<small>' + escape(a.source) + ' · ' + t('Saved locally in this browser') + '</small>'
        : `
      <div class="line exports">
        <button class="outline" id="fit"><i data-lucide="download"></i>Download FIT</button>
        ${uploaded ? '<a class="outline" id="stravaActivity" target="_blank" rel="noopener noreferrer" href="https://www.strava.com/activities/' + a.stravaId + '">Open on Strava ↗</a>' : '<button class="outline" id="upload">Upload to Strava</button>'}
      </div>
      <small id="uploadStatus" role="status">${uploaded ? t('Saved to Strava.') + ' ' : ''}${t('FIT includes GPS, elevation and sensor readings. Photos are excluded.')}</small>`
    }
    </div>
    ${a.photos?.length ? '<section id="photos" aria-label="Ride photos"></section>' : ''}
    </div>
    <hr><button class="outline" id="replay">Race on current route</button>
    <small>${escape(t('Compare distance at equal elapsed time on {0}. The blue rider follows the recording until it ends.', course.name))}</small>
    ${a.track && !ride.id ? '<button class="primary" id="rideTrack">Ride recorded GPS route</button><small>Generated scenery. Uses the available GPS track and starts a new comparison.</small>' : ''}
    ${a.source ? '<hr><button class="outline" id="removeActivity">Delete imported ride</button>' : ''}`,
  )
  if (a.photos?.length)
    clearGallery = gallery(
      $('photos'),
      a.photos,
      (shot) =>
        fmt(shot.time) +
        ' · ' +
        km(shot.distance) +
        ' · ' +
        t(shot.view === 'current' ? 'Manual' : 'Auto'),
      error,
    )
  const replay = () => {
    if (!ride.id) seek(0)
    group.setReplay(a, course, ride.time)
    scene.invalidate()
    hud()
    modal.close()
    toast(t('Blue jersey') + ' · ' + a.name)
  }
  on('replay', replay)
  if (a.track && !ride.id)
    on('rideTrack', () => {
      setCourse(geo(a.name, a.track!, a.source!))
      replay()
    })
  if (a.source) {
    on('removeActivity', async () => {
      if (!confirm(t('Delete this activity from this browser?'))) return
      await deleteRide(a.id)
      if (group.replay?.id === a.id) {
        group.setReplay(undefined, course, ride.time)
        scene.invalidate()
        hud()
      }
      await historyPanel()
    })
    return
  }
  const file = () => new Blob([encodeFit(a)], { type: 'application/octet-stream' })
  on('fit', () => download(file(), 'virtualbike-' + a.id + '.fit'))
  if (uploaded) return
  on('upload', async () => {
    const id = popup,
      button = $<HTMLButtonElement>('upload')
    button.disabled = true
    try {
      if (!(await api('status')).canUpload) return await connectStrava('upload', a)
      text('uploadStatus', t('Uploading virtual ride…'))
      const upload = await api(
        'strava/upload?ride=' + a.id + '&name=' + encodeURIComponent(a.name),
        file(),
      )
      for (let n = 0; n < 30; n++) {
        await new Promise((r) => setTimeout(r, 2000))
        if (id !== popup || !modal.open) return
        const result = await api('strava/progress?id=' + upload.id)
        if (result.failed)
          throw Error('Strava could not process this activity. Check for duplicates.')
        if (result.activity && /^\d+$/.test(String(result.activity))) {
          a.stravaId = String(result.activity)
          if (modal.open && id === popup) details(a)
          try {
            await saveRide(a)
          } catch {
            error('Uploaded. Could not save the Strava link locally.')
          }
          return
        }
      }
      text('uploadStatus', t('Still processing. Check Strava before retrying.'))
    } catch (e) {
      button.disabled = false
      throw e
    }
  })
}
async function finish() {
  pause()
  if (session) endWorkout()
  const roll = photos
  if (autoPhotos) roll.automatic(ride.time, ride.distance, course.length, true)
  photos = new RidePhotos(scene.photograph)
  const activity = ride.finish()
  if (solo) {
    activity.race = result
    restoreSolo()
  } else {
    ride = new Ride(course)
    group.reset(course)
    scene.reset(course)
    buttons()
    hud()
  }
  const token = popup
  const pictures = await roll.collect()
  if (pictures.length) activity.photos = pictures
  if (token === popup && !ride.id) details(activity)
  try {
    await saveRide(activity)
  } catch {
    // Photo storage is optional. Preserve the activity if the browser is low on space.
    if (pictures.length) {
      try {
        await saveRide({ ...activity, photos: undefined })
        error('Ride saved without photos. Download the photos now.')
        return
      } catch {
        /* Report the failure below. */
      }
    }
    error('Could not save to browser history. Download the FIT now.')
  }
}
on('end', () => {
  if (!race.active) return finish()
  pause()
  if (confirm(t('Leave the race and save a partial ride?'))) race.close()
})
async function historyPanel() {
  if (running) pause()
  const all = (await listRides()).sort((a, b) => b.start - a.start)
  panel(
    'History',
    `<div class="line"><button class="outline" id="sync">Sync Strava</button>
     <button class="outline" id="import">Import file</button></div>
     <input type="file" accept=".fit,.gpx,.tcx" id="activityFile" hidden>
     <small>FIT, GPX or TCX with timestamps. Select an activity to race your past ride.</small><hr>` +
      (all.length
        ? all
            .map((a, i) =>
              entry(
                'ride' + i,
                'bike',
                (a.source ? a.source + ' · ' : '') + a.name,
                new Date(a.start).toLocaleDateString(language) + ' · ' + summary(a),
              ),
            )
            .join('')
        : '<p>Finish a ride to see it here. Rides are saved in this browser.</p>'),
  )
  on('sync', () => connectStrava('sync'))
  const input = $<HTMLInputElement>('activityFile')
  on('import', () => input.click())
  input.onchange = async () => {
    const file = input.files?.[0]
    if (!file) return
    input.value = ''
    const token = popup
    try {
      const a = await importFile(file)
      if (!modal.open || popup !== token) return
      await saveRide(a)
      if (modal.open && popup === token) details(a)
    } catch (e) {
      error(e)
    }
  }
  all.forEach((a, i) => on('ride' + i, () => getRide(a.id).then(details)))
}
on('history', historyPanel)
let solo: { group: RideGroup; course: Course; at: number } | undefined
let result: Session['race']
const race = raceClient({
  pair: (resume) => {
    devices()
    modal.addEventListener('close', resume, { once: true })
  },
  profile: () => ({ kg, trainer: measured() }),
  reading: (countdown) => {
    const paused = (!countdown && !running) || document.hidden || (measured() && !fresh())
    return {
      watts: paused ? 0 : clamp(input(), 0, 4000),
      rpm: paused ? 0 : clamp(rpm(), 0, 260),
      paused,
    }
  },
  prepare: (route) => {
    solo = { group, course, at }
    group = new RideGroup(route)
    group.count = 0
    setCourse(route)
    result = null
  },
  update: (me, state) => {
    const starting = !ride.id
    if (starting) running = !document.hidden && (!measured() || fresh())
    const time = state.elapsed!
    lastTick = performance.now()
    ride.syncRace(me, time, bpm(), extra())
    group.syncRace(course, time, me, state.riders)
    if (starting) {
      buttons()
      hud()
      if (!running) {
        void release()
        toast(signalLost())
      }
    }
    if (me.finish !== null) {
      result = {
        place: state.riders.indexOf(me) + 1,
        total: state.riders.length,
        seconds: me.finish,
      }
      race.close()
    }
  },
  stop: (reason) => {
    if (ride.id) void finish()
    else restoreSolo()
    if (reason) toast(reason)
  },
  time: fmt,
})
function restoreSolo() {
  if (!solo) return
  const previous = solo
  solo = undefined
  result = undefined
  group = previous.group
  at = previous.at
  setCourse(previous.course, true)
}
function openRace() {
  if (ride.id) return toast('Finish your current ride first.')
  if (controlBusy || trainer.busy) return toast('Wait for the trainer to finish pairing.')
  race.open()
}
on('race', openRace)

status()
setCourse(course)
const requested = new URLSearchParams(location.search).get('world')
if (/^#race=[A-Z2-9]{6}$/i.test(location.hash)) openRace()
else if (requested)
  void load(() => installed(requested), Number(new URLSearchParams(location.search).get('previewM')))
let lastTick = performance.now()
// Use a monotonic clock and fixed substeps even when the renderer drops frames.
setInterval(() => {
  const now = performance.now(),
    elapsed = (now - lastTick) / 1000
  if (!solo) lastTick = now
  if (!running) return
  if (elapsed > 4 || (solo && measured() && !fresh())) {
    const reason = signalLost()
    pause()
    toast(reason)
    return
  }
  if (solo) return
  ride.tick(elapsed, input(), rpm(), kg, bpm(), extra(), trainer.mode === 'erg')
  group.advance(course, ride.time, ride.distance, kg)
  if (waiting()) group.tickDuration = 0
  if (ride.distance >= course.length) void finish()
}, 50)
let nextFrame = 0
function frame(now: number) {
  requestAnimationFrame(frame)
  if (now < nextFrame - 1) return
  const interval = 1000 / scene.budget.fps
  nextFrame = Math.max(nextFrame + interval, now + interval * 0.5)
  // Interpolate the whole pack on the same clock between physics ticks.
  // The trainer, HUD and activity log continue to use measured ride distance.
  const blend =
    (running || solo) && group.tickDuration
      ? clamp((now - lastTick) / (group.tickDuration * 1000), 0, 1)
      : 1
  const s = group.previousPlayer + (position() - group.previousPlayer) * blend
  const power = input()
  display?.(
    now, course, group, blend, s, ride.speed, power, running ? rpm() : 0,
    running, cameraMode, weather.value, paint, effortRatio(power, ftp, kg),
  )
  if (running && now - kept > 10000) void keep()
  if (running && autoPhotos) photos.automatic(ride.time, s, course.length)
}
requestAnimationFrame(frame)
setInterval(() => {
  const changed = lastRevision !== scene.geography.size
  if (changed) {
    updateSceneryLabel()
    lastRevision = scene.geography.size
  }
  guide()
  if (running || solo || measured()) hud()
  else if (course.environment && changed) {
    map($('map'), course, position(), zoom, scene.geography.values(), group.riders)
  }
  if ($('live')) text('live', telemetry())
  pulse()
  sensors()
}, 200)
setInterval(steer, 1000)
