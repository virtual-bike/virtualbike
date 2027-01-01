import { displayEnvironment, readDisplayTile, type TerrainReply } from './terrain-link.ts'
import { desktopResolution } from './quality.ts'
import type { RideGroup } from './group.ts'
import type { Terrain } from './geography.ts'
import type { Course, Tile } from './world.ts'

// One ride owns physics, clocks, sensor input and recording. Only send geometry
// on route changes, never asset URLs, API tokens or activity records.
export type Road = Pick<
  Course,
  'name' | 'region' | 'length' | 'gain' | 'points' | 'theme' | 'environment'
> & { world?: number }
export type Frame = {
  distance: number
  speed: number
  watts: number
  rpm: number
  running: boolean
  camera: number
  weather?: string
  bikeColor?: string
  effort?: number
  riders: { index: number; distance: number; offset: number; rpm: number }[]
}
export interface Display {
  budget?: import('./quality.ts').FrameBudget
  reset?(course: Course, geography: Map<Tile, Terrain>): void
  photo?(): Promise<Blob>
  resolution?(value: string): void
  present?(draw: (pixels: Uint8Array, width: number, height: number) => void): void
  start(): void
  listen(fn: (status: string, height?: number) => void): void
  send(packet: { road: Road } | Frame | TerrainReply): void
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
  button.onclick = () => link.start()
  const badge = button.ownerDocument?.getElementById('rendererMode')
  let world = 0
  let mode = ''
  function report(height?: number) {
    if (!badge) return
    const state = button.dataset.state
    badge.hidden = false
    badge.textContent =
      state === 'rendered' && mode
        ? 'ThreeRT · ' +
          (mode === 'hybrid' ? 'Hybrid RT' : 'Raster') +
          (height ? ' · ' + height + 'p' : '')
        : state === 'closed' || state === 'error'
          ? 'ThreeRT ×'
          : 'ThreeRT …'
  }
  link.listen((status, height) => {
    const tile = /^tile:(\d+):(\d+):(\d+)$/.exec(status)
    if (tile) {
      const current = last
      if (current && Number(tile[1]) === world) {
        void readDisplayTile(current, Number(tile[3])).then((data) => {
          if (current === last && Number(tile[1]) === world)
            link.send({ tile: Number(tile[2]), data })
        })
      }
      return
    }
    if (status === 'hybrid' || status === 'raster') {
      button.dataset.renderer = mode = status
      report(height)
      return
    }
    if (status !== 'rendered') {
      mode = ''
      delete button.dataset.renderer
    }
    button.hidden = status !== 'error'
    button.dataset.state = status
    report(height)
    if (status === 'rendered') return
    active = status === 'ready'
    last = undefined
    still = ''
    steady = 0
    if (status === 'error') failed()
  })
  link.resolution?.(savedResolution())
  link.start()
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
    bikeColor?: string,
    effort?: number,
  ) => {
    if (!active || (now < next && last === route)) return
    // Keep sending a heartbeat when idle, including after the ray pipeline warms up.
    const pose = running ? '' : [distance, camera, weather, bikeColor].join('/')
    steady = pose && pose === still && last === route ? steady + 1 : 0
    still = pose
    next = now + (link.present && steady > 36 ? 250 : 30)
    if (last !== route) {
      const { name, region, length, gain, points, theme } = route
      const environment = link.reset ? undefined : displayEnvironment(route)
      last = route
      link.send({
        road: { name, region, length, gain, points, theme, environment, world: ++world },
      })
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
    link.send({
      distance,
      speed,
      watts: Math.round(watts),
      rpm,
      running,
      camera,
      weather,
      bikeColor,
      effort,
      riders,
    })
  }
}
