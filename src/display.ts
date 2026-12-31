import { desktopResolution } from './quality.ts'
import type { RideGroup } from './group.ts'
import type { Course } from './world.ts'

// One ride owns physics, clocks, sensor input and recording. Only send geometry
// on route changes, never asset URLs, API tokens or activity records.
export type Road = Pick<Course, 'name' | 'region' | 'length' | 'gain' | 'points' | 'theme'>
export type Frame = {
  distance: number
  speed: number
  watts: number
  rpm: number
  running: boolean
  camera: number
  weather?: string
  riders: { index: number; distance: number; offset: number; rpm: number }[]
}
interface Display {
  autoStart?: boolean
  resolution?(value: string): void
  present?(draw: (pixels: Uint8Array, width: number, height: number) => void): void
  toggle(): void
  listen(fn: (status: string, height?: number) => void): void
  send(packet: { road: Road } | Frame): void
}

declare global {
  interface Window {
    desktopWorlds?: string[]
    bikeIOS?: { share: (file: Blob, name: string) => Promise<void> }
    rideDisplay?: Display
  }
}

export function savedResolution() {
  return String(desktopResolution(localStorage.getItem('threeRTResolution')).height)
}

export function connectDisplay(button: HTMLButtonElement, failed: () => void) {
  const link = window.rideDisplay
  if (!link) return
  let last: Course | undefined,
    active = false,
    next = 0,
    still = '',
    steady = 0
  button.hidden = false
  button.onclick = () => link.toggle()
  const badge = button.ownerDocument?.getElementById('rendererMode')
  let mode = ''
  function report(height?: number) {
    if (!badge || !link?.present) return
    const state = button.dataset.state
    badge.hidden = false
    badge.textContent =
      state === 'rendered' && mode
        ? 'ThreeRT · ' +
          (mode === 'hybrid' ? 'Hybrid RT' : 'Raster') +
          (height ? ' · ' + height + 'p' : '')
        : state === 'closed' || state === 'error'
          ? 'WebGL'
          : 'ThreeRT …'
  }
  link.listen((status, height) => {
    if (status === 'hybrid' || status === 'raster') {
      button.dataset.renderer = mode = status
      report(height)
      return
    }
    if (status !== 'rendered') {
      mode = ''
      delete button.dataset.renderer
    }
    button.dataset.state = status
    report(height)
    if (status === 'rendered') return
    active = status === 'ready'
    last = undefined
    still = ''
    steady = 0
    button.ariaPressed = String(active || status === 'starting')
    if (status === 'error') failed()
  })
  link.resolution?.(savedResolution())
  if (link.autoStart) link.toggle()
  else if (link.present) {
    button.dataset.state = 'closed'
    report()
  }
  return (
    now: number,
    route: Course,
    group: RideGroup,
    blend: number,
    distance: number,
    speed: number,
    watts: number,
    rpm: number,
    running: boolean,
    camera: number,
    weather = 'clear',
  ) => {
    if (!active || (now < next && last === route)) return
    // Keep sending a heartbeat when idle, including after the ray pipeline warms up.
    const pose = running ? '' : [distance, camera, weather].join('/')
    steady = pose && pose === still && last === route ? steady + 1 : 0
    still = pose
    next = now + (link.present && steady > 36 ? 250 : 30)
    if (last !== route) {
      const { name, region, length, gain, points, theme } = route
      link.send({ road: { name, region, length, gain, points, theme } })
      last = route
    }
    const riders = []
    for (const r of group.riders) {
      if (!r.active) continue
      const s = r.previous + (r.distance - r.previous) * blend
      if (s < 0 || s < distance - 12 || s > distance + 85) continue
      riders.push({
        index: r.index,
        distance: s,
        rpm: running ? r.rpm : 0,
        offset: r.previousOffset + (r.offset - r.previousOffset) * blend,
      })
    }
    link.send({ distance, speed, watts: Math.round(watts), rpm, running, camera, weather, riders })
  }
}
