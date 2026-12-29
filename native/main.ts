import * as T from 'three/webgpu'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js'
import { alpine, manifest, direction, sample } from '../src/world.ts'
import { rigCyclist } from '../src/cyclist-rig.ts'
import { section } from '../src/road-section.ts'
import { Session } from './session.ts'
import { scenery, materials, type Relief } from './scenery.ts'
import { hud } from './hud.ts'

const renderer = new T.WebGPURenderer({ antialias: true })
document.body.appendChild(renderer.domElement)
await renderer.init()
document.title = 'VirtualBike'
const scene = new T.Scene()
const camera = new T.PerspectiveCamera(56, 1, 0.12, 24000)
function resize() {
  renderer.setSize(innerWidth, innerHeight)
  camera.aspect = innerWidth / innerHeight
  camera.updateProjectionMatrix()
}
resize()
window.addEventListener('resize', resize)
renderer.toneMapping = T.ACESFilmicToneMapping
renderer.toneMappingExposure = 1
const url = (path: string) => new URL('/assets/' + path, location.href).href
async function read(path: string) {
  const response = await fetch(url(path))
  if (!response.ok) throw Error('Could not load ' + path)
  return response
}
const catalog: { id: string; start: number; relief?: Relief }[] = await (
  await read('catalog.json')
).json()
const glb = async (name: string) => (await new GLTFLoader().loadAsync(url(name + '.glb'))).scene
const [sky, model, bike, aspen, spruce] = await Promise.all([
  new HDRLoader().loadAsync(url('kloofendal_48d_partly_cloudy_puresky_2k.hdr')),
  glb('racer'),
  glb('road-bicycle'),
  glb('aspen'),
  glb('young-spruce'),
])
sky.mapping = T.EquirectangularReflectionMapping
scene.background = scene.environment = sky
scene.environmentIntensity = 0.75
scene.backgroundIntensity = 0.85
scene.fog = new T.FogExp2(0xc4d6e4, 0.0023)
const sun = new T.DirectionalLight(0xffefd4, 2.12)
sun.castShadow = true
sun.shadow.mapSize.set(2048, 2048)
Object.assign(sun.shadow.camera, { left: -36, right: 36, top: 36, bottom: -36, near: 1, far: 175 })
sun.shadow.camera.updateProjectionMatrix()
sun.shadow.normalBias = 0.025
renderer.shadowMap.enabled = true
const rider = new T.Group()
scene.add(rider, sun, sun.target, new T.HemisphereLight(0xdaebff, 0x928969, 1.03))
const pose = rigCyclist(rider, model, bike, '#ff470e')
// Translate the WebGL kit shader into a stock material for the hybrid pass.
rider.traverse((node) => {
  if (!(node instanceof T.Mesh)) return
  if (node.material.isShaderMaterial) node.visible = false
  if (node.name !== 'cyclist') return
  const fit = node.geometry.getAttribute('fit')
  const colors = []
  for (let i = 0; i < fit.count; i++) {
    const part = Math.round(fit.getW(i))
    const skin = part <= 2
    const color =
      part === 5
        ? 0xfa3b0d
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
const shared = await materials(url, [aspen, spruce])
const overlay = hud()
let session: Session
let active: ReturnType<typeof scenery>
let selected = 0,
  loading = false
async function select(index: number) {
  if (loading || !catalog[index]) return
  loading = true
  try {
    const { id, start, relief } = catalog[index]
    const load = (file: string) => read(id + '/' + file)
    const source = async (file: string) => new Uint8Array(await (await load(file)).arrayBuffer())
    const json = async (file: string) => (await load(file)).json()
    const w = id === 'alpine' ? null : await json('world.json')
    const course = w ? manifest(w, await json(w.roads), source).routes[0].load() : alpine()
    const next = new Session(course, start)
    const nextScene = scenery(
      course,
      shared,
      json,
      relief,
      relief ? await source('relief.bin') : undefined,
    )
    await nextScene.update(next.ride.distance)
    active?.dispose()
    active = nextScene
    scene.add(active.group)
    session = next
    selected = index
    console.log(
      'VirtualBike ready',
      id,
      Math.round(course.length),
      'm at',
      Math.round(session.ride.distance),
    )
  } finally {
    loading = false
  }
}
await select(0)
window.addEventListener('keydown', (e) => {
  if (e.code === 'Escape') {
    window.close()
    return
  }
  if (loading) return
  if (e.code === 'KeyN' || e.code.startsWith('Digit')) {
    if (!e.repeat)
      select(
        e.code === 'KeyN' ? (selected + 1) % catalog.length : Number(e.code.slice(5)) - 1,
      ).catch(console.error)
  } else if (!e.repeat || ['ArrowUp', 'ArrowDown'].includes(e.code)) session.key(e.code)
})
let last = 0
renderer.setAnimationLoop((now) => {
  if (!loading) session.tick(last ? (now - last) * 0.001 : 0)
  last = now
  const { route, distance } = session.ride
  const p = sample(route, distance)
  const road = section(route, distance)
  const offset = road.w * 0.43
  rider.position.copy(road.pos(offset, 0.015))
  rider.rotation.set(Math.atan(p.grade / 100), -direction(route, distance, 7), 0, 'YXZ')
  rider.updateMatrixWorld()
  rider.visible = !session.firstPerson
  if (rider.visible) pose(session.angle, distance)
  const s = session.firstPerson ? distance + 0.4 : distance - 4.5
  camera.position.copy(section(route, s).pos(offset, session.firstPerson ? 1.54 : 1.94))
  camera.lookAt(section(route, distance + 10).pos(offset, session.firstPerson ? 1.25 : 0.66))
  sun.target.position.copy(rider.position)
  sun.position.set(-50, 67, 30).add(rider.position)
  if (!loading) active.update(distance).catch(console.error)
  renderer.render(scene, camera)
  const stats = (renderer as typeof renderer & { hybridStats?: { active: boolean } }).hybridStats
  const mode = stats?.active ? 'HYBRID RT' : 'RASTER'
  overlay.draw(session, loading ? 'LOADING' : mode)
  renderer.autoClear = false
  renderer.render(overlay.scene, overlay.camera)
  renderer.autoClear = true
})
