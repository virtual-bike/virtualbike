import { clone } from 'three/addons/utils/SkeletonUtils.js'
import { TerrainRequests, type TerrainReply } from '../src/terrain-link.ts'
import type { Frame, Road } from '../src/display.ts'
import * as T from 'three/webgpu'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js'
import { alpine, manifest, direction, sample } from '../src/world.ts'
import { bikeColors } from '../src/cycling.ts'
import { rigCyclist, framePaint } from '../src/cyclist-rig.ts'
import { section } from '../src/road-section.ts'
import { Session } from './session.ts'
import { scenery, materials, type Relief } from './scenery.ts'
import { daylight, presets } from './lighting.ts'
import { hud } from './hud.ts'

type Browser = {
  canvas: HTMLCanvasElement
  url(file: string): string
  prepare(loader: GLTFLoader, renderer: T.WebGPURenderer): () => void
  pavement: boolean
  sky(x: number, z: number): { texture: T.Texture; yaw: number } | undefined
  tick(now: number): boolean
  scale(): number
  world(): NonNullable<Parameters<typeof scenery>[5]> & { course: import('../src/world.ts').Course }
  drawn(): void
}
const browser = (globalThis as { bikeBrowser?: Browser & MobileHost }).bikeBrowser
const renderer = new T.WebGPURenderer({
  antialias: true,
  ...(browser && { canvas: browser.canvas }),
})
if (browser) Object.assign(renderer, { _getFallback: null })
else document.body.appendChild(renderer.domElement)
await renderer.init()
document.title = 'VirtualBike'
const scene = new T.Scene()
const camera = new T.PerspectiveCamera(56, 1, 0.12, 24000)
function resize() {
  if (browser) renderer.setPixelRatio(browser.scale())
  renderer.setSize(innerWidth, innerHeight, !browser)
  camera.aspect = innerWidth / innerHeight
  camera.updateProjectionMatrix()
}
resize()
window.addEventListener('resize', resize)
renderer.toneMapping = T.ACESFilmicToneMapping
renderer.toneMappingExposure = 1
const url = browser?.url ?? ((path: string) => new URL('/assets/' + path, location.href).href)
async function read(path: string) {
  const response = await fetch(url(path))
  if (!response.ok) throw Error('Could not load ' + path)
  return response
}
const catalog: { id: string; name?: string; start: number; relief?: Relief }[] = browser
  ? []
  : await (await read('catalog.json')).json()
const loader = new GLTFLoader()
const release = browser?.prepare(loader, renderer)
const glb = async (name: string) => (await loader.loadAsync(url(name + '.glb'))).scene
const [skies, model, bike, aspen, spruce, birch, evergreen] = await Promise.all([
  Promise.all(presets.map((p) => new HDRLoader().loadAsync(url(p.file)))),
  glb('racer'),
  glb('road-bicycle'),
  glb('aspen'),
  glb('young-spruce'),
  glb('silver-birch'),
  glb('norway-spruce'),
])
release?.()
const lighting = daylight(scene, skies)
let lightName = '',
  lightUntil = 0
renderer.shadowMap.enabled = true
const address = (globalThis as { rideSocket?: string }).rideSocket
function cyclist(jersey: number) {
  const rider = new T.Group()
  scene.add(rider)
  const pose = rigCyclist(rider, clone(model) as T.Group, bike.clone(), '#ff470e')
  // Translate the WebGL kit shader into a stock material for the hybrid pass.
  rider.traverse((node) => {
    if (!(node instanceof T.Mesh)) return
    if (node.material.isShaderMaterial) node.visible = false
    if (node.name !== 'cyclist') return
    node.geometry = node.geometry.clone()
    const fit = node.geometry.getAttribute('fit')
    const colors = []
    for (let i = 0; i < fit.count; i++) {
      const part = Math.round(fit.getW(i))
      const skin = part <= 2
      const color =
        part === 5
          ? jersey
          : part === 4 || (part === 2 && fit.getY(i) < -1.2)
            ? 0xffffff
            : skin
              ? 0xd79a77
              : 0x162235
      colors.push(...new T.Color(color).toArray())
    }
    node.geometry.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
    node.material = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.71 })
  })

  return { rider, pose, angle: 0 }
}
const { rider, pose } = cyclist(0xfa3b0d)
const paint = framePaint(rider)
let paintIndex = 0
const others = new Map<number, ReturnType<typeof cyclist>>()
const jerseys = [
  0x20d8bd, 0xffbb25, 0xbb84ff, 0xc8ff41, 0x42caff, 0xff7399, 0xff8641, 0x6795ff, 0xfbf5d7,
]
const shared = await materials(url, [aspen, spruce, birch, evergreen], browser?.pavement)
type Packet = Frame | { road: Road } | TerrainReply
const terrain = new TerrainRequests()
type MobileHost = { post(value: string): void; onMessage(fn: (packet: Packet) => void): void }
const host = (globalThis as { ThreeRT?: { host?: MobileHost } }).ThreeRT?.host
const mobile = browser ?? (!address && host?.onMessage ? host : undefined)
const overlay = mobile || address ? undefined : hud()
let session: Session
let active: ReturnType<typeof scenery>
let preparing: typeof active | undefined
let selected = 0,
  loading = false
async function select(index: number, remote?: Road, at = 0) {
  if (loading || (!catalog[index] && !remote)) return
  loading = true
  try {
    const { id, start, relief } = catalog[index] ?? { id: 'custom', start: 0, relief: undefined }
    const load = (file: string) => read(id + '/' + file)
    const source = async (file: string) => new Uint8Array(await (await load(file)).arrayBuffer())
    const json = async (file: string) => (await load(file)).json()
    const w = index < 0 || id === 'alpine' ? null : await json('world.json')
    const course = w ? manifest(w, await json(w.roads), source).routes[0].load() : alpine()
    // Only attach packaged scenery when the centreline actually matches.
    const useLocal =
      !remote ||
      (index >= 0 &&
        Math.abs(course.length - remote.length) < 0.01 &&
        course.points.length === remote.points.length &&
        course.points.every((p, i) => {
          const q = remote.points[i]
          return (
            Math.max(
              Math.abs(p.x - q.x),
              Math.abs(p.y - q.y),
              Math.abs(p.z - q.z),
              Math.abs(p.s - q.s),
              Math.abs(p.width - q.width),
            ) < 0.01 && p.gravel === q.gravel
          )
        }))
    const web = browser?.world()
    const route = web?.course ?? (useLocal ? course : { ...remote!, tiles: [] })
    const next = new Session(route, remote ? at : start)
    const streamed = !useLocal && !web && remote?.environment && remote.world
    const loadTile = streamed
      ? async (index: string) => {
          const data = await terrain.load(streamed, index, (request) => {
            if (mobile) mobile.post(request)
            else link?.send(request)
          })
          return data === null ? null : JSON.parse(data)
        }
      : json
    if (pending) return
    const nextScene = scenery(
      route,
      shared,
      loadTile,
      useLocal ? relief : undefined,
      useLocal && relief ? await source('relief.bin') : undefined,
      web,
    )
    preparing = nextScene
    try {
      await nextScene.update(next.ride.distance)
    } catch (error) {
      nextScene.dispose()
      throw error
    }
    if (pending) {
      nextScene.dispose()
      return
    }
    active?.dispose()
    active = nextScene
    scene.add(active.group)
    session = next
    selected = index
    console.log(
      'VirtualBike ready',
      useLocal ? id : 'custom',
      Math.round(route.length),
      'm at',
      Math.round(session.ride.distance),
    )
  } finally {
    preparing = undefined
    loading = false
  }
}
let pending: Road | undefined, frame: Frame | undefined
const link = address ? new WebSocket(address) : undefined
let previousMode = ''
async function loadPending(): Promise<void> {
  if (!pending || loading || !frame) return
  const road = pending
  pending = undefined
  try {
    await select(
      catalog.findIndex((c) => c.name === road.name),
      road,
      frame.distance,
    )
  } catch (error) {
    if (!pending) throw error
  }
  if (pending) return loadPending()
}
function receive(data: Packet) {
  if ('tile' in data) return terrain.reply(data)
  if ('road' in data) {
    terrain.reset()
    preparing?.cancel()
    active?.cancel()
    pending = data.road
    frame = undefined
  } else {
    frame = data
    if (pending)
      loadPending().catch((error) => {
        console.error(error)
        if (mobile) mobile.post('error')
        else window.close()
      })
    else if (link && session && !loading) {
      // The offscreen host acquires its presentation texture at RAF entry.
      requestAnimationFrame((now) => {
        render(now)
        link.send('next')
      })
      return
    }
    link?.send('next')
  }
}
if (mobile) {
  mobile.onMessage(receive)
  mobile.post('ready')
} else if (link) {
  link.addEventListener('message', (e) => receive(JSON.parse(e.data)))
  link.addEventListener('close', () => window.close())
  link.addEventListener('error', () => window.close())
} else await select(0)
window.addEventListener('keydown', (e) => {
  if (mobile || link) return
  if (e.code === 'Escape') {
    window.close()
    return
  }
  if (loading) return
  if (e.code === 'KeyB' && !e.repeat) {
    paintIndex = (paintIndex + 1) % bikeColors.length
    return
  }
  if (e.code === 'KeyL' && !e.repeat) {
    lightName = lighting.next()
    lightUntil = performance.now() + 2200
    console.log('Lighting', lightName)
    return
  }
  if (e.code === 'KeyN' || e.code.startsWith('Digit')) {
    if (!e.repeat)
      select(
        e.code === 'KeyN' ? (selected + 1) % catalog.length : Number(e.code.slice(5)) - 1,
      ).catch(console.error)
  } else if (!e.repeat || ['ArrowUp', 'ArrowDown'].includes(e.code)) session.key(e.code)
})
let last = 0
function render(now: number) {
  if (browser) {
    if (!browser.tick(now)) return
    if (renderer.getPixelRatio() !== browser.scale()) resize()
  }
  const dt = last ? Math.min((now - last) * 0.001, 0.2) : 0
  last = now
  if (mobile || link) {
    if (!session || loading || pending || !frame) return
    session.follow(frame, dt)
    const weather = frame.weather ?? 'clear'
    lighting.weather(weather)
    shared.road.roughness = weather === 'rain' ? 0.34 : weather === 'light-rain' ? 0.53 : 0.94
  } else if (!loading) session.tick(dt)
  const { route, distance } = session.ride
  const p = sample(route, distance)
  const road = section(route, distance)
  const offset = road.w * 0.43
  rider.position.copy(road.pos(offset, 0.015))
  rider.rotation.set(Math.atan(p.grade / 100), -direction(route, distance, 7), 0, 'YXZ')
  rider.updateMatrixWorld()
  rider.visible = !session.firstPerson
  paint(session.frame?.bikeColor ?? bikeColors[paintIndex][1])
  if (rider.visible) pose(session.angle, distance, session.posture)
  for (const other of others.values()) other.rider.visible = false
  for (const r of session.frame?.riders ?? []) {
    if (!others.has(r.index)) others.set(r.index, cyclist(jerseys[r.index % jerseys.length]))
    const other = others.get(r.index)!
    other.rider.visible = true
    other.rider.position.copy(section(route, r.distance).pos(r.offset, 0.015))
    other.rider.rotation.set(
      Math.atan(sample(route, r.distance).grade / 100),
      -direction(route, r.distance, 7),
      0,
      'YXZ',
    )
    other.rider.updateMatrixWorld()
    other.angle += (dt * r.rpm * Math.PI) / 30
    other.pose(other.angle, r.distance)
  }
  const view = session.frame?.camera
  const s = session.firstPerson ? distance + 0.4 : distance - (link ? 5.8 : 4.5)
  camera.position.copy(section(route, s).pos(offset, session.firstPerson ? 1.54 : 1.94))
  const target = section(route, distance + 10).pos(offset, session.firstPerson ? 1.25 : 0.66)
  // On a narrow screen keep the bike in frame around bends. Preserve the
  // chase camera's pitch by projecting the rider onto the look-ahead radius.
  if (!session.firstPerson && camera.aspect < 1) {
    const ahead = target.clone().sub(camera.position).setY(0)
    const through = rider.position.clone().sub(camera.position).setY(0).setLength(ahead.length())
    ahead.lerp(through, Math.min(1, (1 - camera.aspect) * 1.75))
    target.x = camera.position.x + ahead.x
    target.z = camera.position.z + ahead.z
  }
  camera.lookAt(target)
  if (view === 2 || view === 3) {
    const side = view === 3
    camera.position.copy(
      section(route, distance - (side ? 0 : 10.4)).pos(offset + (side ? 4 : 0), side ? 1.25 : 5.4),
    )
    camera.lookAt(section(route, distance + (side ? 0 : 10)).pos(offset, 0.93))
  }
  lighting.follow(rider.position)
  if (!loading) active.update(distance).catch(console.error)
  const panorama = browser?.sky(p.x, p.z)
  const sky = scene.background
  const yaw = scene.backgroundRotation.y
  if (panorama) {
    scene.background = panorama.texture
    scene.backgroundRotation.y = panorama.yaw
  }
  renderer.render(scene, camera)
  if (panorama) {
    scene.background = sky
    scene.backgroundRotation.y = yaw
  }
  // The mobile page exposes a method, the standalone desktop host a property.
  const rt = renderer as typeof renderer & {
    hybridStats?: { active: boolean }
    getHybridStats?(): { active: boolean } | null
  }
  const stats = rt.getHybridStats?.() ?? rt.hybridStats
  const mode = stats?.active ? 'HYBRID RT' : 'RASTER'
  if (previousMode !== mode && (mobile || link?.readyState === 1)) {
    previousMode = mode
    const status = stats?.active ? 'hybrid' : 'raster'
    if (mobile) mobile.post(status)
    else link?.send(status)
  }
  browser?.drawn()
  if (!overlay) return
  overlay.draw(session, loading ? 'LOADING' : performance.now() < lightUntil ? lightName : mode)
  renderer.autoClear = false
  renderer.render(overlay.scene, overlay.camera)
  renderer.autoClear = true
}
// Desktop frames are already paced by the controller.
if (!link) renderer.setAnimationLoop(render)
