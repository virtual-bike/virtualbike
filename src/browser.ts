import { start } from '../vendor/threert/start.ts'
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import { readPng } from './png.ts'
import {
  Texture,
  EquirectangularReflectionMapping,
  SRGBColorSpace,
  type WebGPURenderer,
} from 'three/webgpu'
import type { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { FrameBudget, qualitySetting } from './quality.ts'
import { liveTerrain } from './atlas.ts'
import { backgroundAt, parseTerrain, type Background, type Terrain } from './geography.ts'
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
function browserDisplay(canvas: HTMLCanvasElement): Display {
  let notify: Parameters<Display['listen']>[0] = () => {}
  let receive: Display['send'] = () => {}
  let course: Course
  let map: Map<Tile, Terrain>
  let atlas: ReturnType<typeof liveTerrain> | undefined
  const captures = new Set<() => void>()
  let unavailable = false
  const budget = new FrameBudget(qualitySetting(localStorage.getItem('quality')))
  let shown = false,
    started = false
  let previous = 0
  let selected: Background | undefined
  let panorama: Texture | undefined
  function clearSky() {
    selected = undefined
    panorama?.image.close()
    panorama?.dispose()
    panorama = undefined
  }
  const host = {
    pavement: new URLSearchParams(location.search).get('pavement') !== 'off',
    sky(x: number, z: number) {
      const env = course.environment
      const target = env && backgroundAt(env, x, z)
      if (target !== selected) {
        clearSky()
        selected = target
        if (target?.kind === 'panorama' && course.source) {
          void readPng(target.path, course.source)
            .then((image) => {
              if (selected !== target) return image.close()
              panorama = new Texture(image)
              panorama.mapping = EquirectangularReflectionMapping
              panorama.colorSpace = SRGBColorSpace
              panorama.needsUpdate = true
            })
            .catch((error) => console.warn('Panorama unavailable', error))
        }
      }
      if (panorama && selected?.kind === 'panorama')
        return { texture: panorama, yaw: ((selected.yawDeg ?? 0) * Math.PI) / 180 }
    },
    tick(now: number) {
      const dt = now - previous
      if (!captures.size && dt < 1000 / budget.fps - 1) return false
      previous = now
      budget.observe(dt / 1000)
      return true
    },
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
      const capture = captures.values().next().value
      if (capture) {
        captures.delete(capture)
        capture()
      }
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
    unavailable = true
    console.warn('ThreeRT', why, error)
    const notice = document.createElement('p')
    notice.id = 'gpuError'
    notice.setAttribute('role', 'alert')
    notice.style.cssText =
      'position:fixed;top:44%;left:50%;transform:translateX(-50%);max-width:80vw;padding:1rem;background:#122126ef;color:white;text-align:center;border-radius:.75rem;pointer-events:none'
    const zh = document.documentElement.lang.startsWith('zh')
    notice.textContent =
      why === 'webgpu'
        ? zh
          ? 'ThreeRT 需要 WebGPU。请启用浏览器硬件加速，通过 HTTPS 或 localhost 打开。'
          : 'ThreeRT needs WebGPU. Enable hardware acceleration and open this page over HTTPS or localhost.'
        : zh
          ? 'ThreeRT 无法渲染。请在“更多”中重试。'
          : 'ThreeRT could not render. Retry from More.'
    document.getElementById('gpuError')?.remove()
    canvas.after(notice)
    notify('error')
  }
  return {
    budget,
    listen(fn) {
      notify = fn
    },
    reset(next, geography) {
      clearSky()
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
        if (unavailable) return reject(Error('Photo unavailable.'))
        const timer = setTimeout(() => {
          captures.delete(capture)
          reject(Error('Photo timed out.'))
        }, 4000)
        const capture = () => {
          clearTimeout(timer)
          const image = document.createElement('canvas')
          image.width = canvas.width
          image.height = canvas.height
          const output = image.getContext('2d', { alpha: false })!
          output.filter = canvas.style.filter
          output.drawImage(canvas, 0, 0)
          image.toBlob(
            (blob) => (blob ? resolve(blob) : reject(Error('Photo unavailable.'))),
            'image/jpeg',
            0.92,
          )
        }
        captures.add(capture)
      })
    },
  }
}

window.rideDisplay = browserDisplay(document.querySelector<HTMLCanvasElement>('#scene')!)
