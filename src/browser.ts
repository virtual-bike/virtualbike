import { start } from '../vendor/threert/start.ts'
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import type { WebGPURenderer } from 'three/webgpu'
import type { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { FrameBudget, qualitySetting } from './quality.ts'
import { liveTerrain } from './atlas.ts'
import { parseTerrain, type Terrain } from './geography.ts'
import type { Course, Tile } from './world.ts'
import type { Display } from './display.ts'

const textures = import.meta.glob('../native/art/*', {
  eager: true,
  query: '?url',
  import: 'default',
})
const trees = new Set(['aspen.glb', 'young-spruce.glb', 'silver-birch.glb', 'norway-spruce.glb'])

// A browser can share the actual Course and loader, without sending them to a
// process or network peer. Use the same scene and follow packets as the apps.
export function browserDisplay(canvas: HTMLCanvasElement): Display {
  let notify: Parameters<Display['listen']>[0] = () => {}
  let receive: Display['send'] = () => {}
  let course: Course
  let map: Map<Tile, Terrain>
  let atlas: ReturnType<typeof liveTerrain> | undefined
  let capture: (() => void) | undefined
  const budget = new FrameBudget(qualitySetting(localStorage.getItem('quality')))
  let shown = false,
    started = false
  const host = {
    canvas,
    url(file: string) {
      return String(
        textures['../native/art/' + file] ?? '/art/' + (trees.has(file) ? 'trees/' : '') + file,
      )
    },
    prepare(loader: GLTFLoader, renderer: WebGPURenderer) {
      const ktx = new KTX2Loader().setTranscoderPath('/basis/').detectSupport(renderer)
      loader.setKTX2Loader(ktx).setMeshoptDecoder(MeshoptDecoder)
      return () => ktx.dispose()
    },
    scale: () => budget.pixelRatio(innerWidth, innerHeight, devicePixelRatio),
    onMessage(fn: Display['send']) {
      receive = fn
    },
    post(value: string) {
      notify(value)
    },
    drawn() {
      if (!shown) {
        shown = true
        notify('rendered')
      }
      capture?.()
      capture = undefined
    },
    world() {
      const current = course,
        live = atlas
      return {
        course: current,
        around: live?.around,
        async load(tile: Tile) {
          const terrain = live
            ? await live.load(tile)
            : parseTerrain(JSON.parse(new TextDecoder().decode(await current.source!(tile.path))))
          if (current === course) map.set(tile, terrain)
          return terrain
        },
        prune(keep: Set<string>) {
          if (current === course)
            for (const tile of map.keys()) if (!keep.has(tile.path)) map.delete(tile)
        },
      }
    },
  }
  function failed(why: string, error?: unknown) {
    console.error('ThreeRT', why, error)
    notify('error')
  }
  return {
    listen(fn) {
      notify = fn
    },
    reset(next, geography) {
      atlas?.stop()
      course = next
      map = geography
      atlas = next.origin && next.environment ? liveTerrain(next) : undefined
    },
    start() {
      if (started) return location.reload()
      started = true
      notify('starting')
      void start({
        id: 'virtualbike',
        levels: [{ memory: 768 * 2 ** 20 }],
        async run() {
          Object.assign(globalThis, { bikeBrowser: host })
          await import('../native/main.ts')
        },
        instead: failed,
      }).catch((error) => failed('startup', error))
    },
    send(packet) {
      receive(packet)
    },
    photo() {
      return new Promise((resolve, reject) => {
        if (capture || !shown) return reject(Error('Photo unavailable.'))
        const timer = setTimeout(() => {
          capture = undefined
          reject(Error('Photo timed out.'))
        }, 4000)
        capture = () => {
          clearTimeout(timer)
          canvas.toBlob(
            (blob) => (blob ? resolve(blob) : reject(Error('Photo unavailable.'))),
            'image/jpeg',
            0.92,
          )
        }
      })
    },
  }
}
