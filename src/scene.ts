import { desktopPresentation, type NativeFrame } from './presentation.ts'
import { photoreal, daylightDirection, lightFromSky } from './photoreal.ts'
import type { Facade } from './buildings.ts'
import { readPng } from './background.ts'
import { liveTerrain } from './atlas.ts'
import * as T from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { horizon, scenery, section } from './landscape.ts'
import { backgroundAt, parseTerrain, roadIndex, type RoadIndex, type Terrain } from './geography.ts'
import { buildTerrain, waterfront, geoRoad } from './northwest.ts'
import { precipitation, weatherState, readWeather, type Weather } from './weather.ts'
import { optics } from './optics.ts'
import type { Look } from './film.ts'
import type { View } from './photos.ts'
import { FrameBudget, qualitySetting, type Quality } from './quality.ts'
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import { selectGroundCover } from './planting.ts'
import { nearTrees } from './trees.ts'
import { ridingWidth, type RideGroup } from './group.ts'
import { cyclist } from './rider.ts'
import { sample, direction, clamp, type Course, type Tile } from './world.ts'

function dispose(root: T.Object3D) {
  root.removeFromParent()
  root.traverse((o) => {
    if (o instanceof T.Mesh) {
      o.geometry.dispose()
      o.customDepthMaterial?.dispose()
      if (o instanceof T.InstancedMesh) o.dispose()
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
        for (const item of Object.values(m))
          if (item instanceof T.Texture && !item.image?.src?.includes('/art/')) item.dispose()
        m.dispose()
      }
    }
  })
}
async function tileMesh(c: Course, t: Tile) {
  const data = await c.source!(t.path)
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
  if (
    view.getUint32(0, true) !== 0x46546c67 ||
    view.getUint32(4, true) !== 2 ||
    view.getUint32(8, true) !== data.length
  )
    throw Error('Invalid GLB')
  const size = view.getUint32(12, true)
  if (size > 2000000) throw Error('Oversized GLB metadata')
  const info = JSON.parse(new TextDecoder().decode(data.subarray(20, 20 + size)))
  // Accept a bounded subset of glTF for community scenery.
  if (
    info.extensionsUsed?.length ||
    info.images?.length ||
    info.skins?.length ||
    info.animations?.length ||
    info.nodes.length > 4000 ||
    info.accessors.reduce((n: number, a: any) => n + Math.abs(a.count), 0) > 2500000 ||
    /"uri"\s*:/.test(JSON.stringify(info))
  )
    throw Error('Use static, untextured, embedded GLB tiles.')
  const mesh = (await new GLTFLoader().parseAsync(data.slice().buffer, '')).scene
  mesh.position.set(...t.positionM)
  return mesh
}
export function createScene(
  canvas: HTMLCanvasElement,
  warn: (s: string) => void,
  initialWeather = readWeather(localStorage.getItem('weather')),
  preview?: {
    facade: (wall: Facade) => void
    beforeDraw: (scene: T.Scene, camera: T.PerspectiveCamera) => void
  },
) {
  const renderer = new T.WebGLRenderer({
    canvas,
    antialias: false,
    powerPreference: 'default',
  })
  const weather = weatherState(initialWeather)
  const rain = precipitation()
  const pipeline = optics(renderer, weather.values)
  let nativeFrame: NativeFrame | undefined
  const budget = new FrameBudget(qualitySetting(localStorage.getItem('quality')))
  const sunDir = new T.Vector3()
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = T.PCFSoftShadowMap
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(57, 1, 0.08, 3400)
  // One finite group of bundled models shares the texture worker pool.
  const ktx = new KTX2Loader().setTranscoderPath('/basis/').detectSupport(renderer)
  const loader = new GLTFLoader().setKTX2Loader(ktx).setMeshoptDecoder(MeshoptDecoder)
  const models: Promise<unknown>[] = []
  function load(path: string) {
    const model = loader.loadAsync(path)
    models.push(model)
    return model
  }
  if (photoreal) models.push(lightFromSky(scene, renderer).catch(() => {
    warn('HDR sky unavailable. Using the standard sky.')
  }))
  const updateTrees = nearTrees(scene, load)
  const sky = horizon(),
    bike = cyclist(load, warn)
  void Promise.allSettled(models).then(() => {
    ktx.dispose()
    dirty = true
  })
  for (const rider of bike.companions) scene.add(rider.root)
  const sun = new T.DirectionalLight(photoreal ? 0xfff6e7 : 0xffe1b2, 5.25)
  sun.castShadow = true
  function shadowSize() {
    return photoreal && budget.quality !== 'eco' ? 4096 : budget.shadowSize
  }
  sun.shadow.mapSize.setScalar(shadowSize())
  Object.assign(sun.shadow.camera, {
    left: -22,
    right: 22,
    bottom: -22,
    top: 22,
    near: 0.1,
    far: 180,
  })
  sun.shadow.camera.updateProjectionMatrix()
  sun.shadow.normalBias = 0.012
  sun.shadow.bias = -0.00012
  const hemi = new T.HemisphereLight(0xcce5ff, 0xb9aeaa, 1.31)
  if (photoreal) {
    hemi.color.set(0xc0d9ff)
    hemi.groundColor.set(0xad9984)
  }
  scene.add(sky, bike.root, hemi, sun, sun.target, rain.drops)
  scene.fog = new T.FogExp2(0xe4d8bb, 0.0049)
  const chunk = new Map<number, T.Group>(),
    tiles = new Map<Tile, T.Group | null>()
  const geography = new Map<Tile, Terrain>()
  let coast: ReturnType<typeof waterfront> | undefined, nearest: RoadIndex | undefined
  let visibleTiles: Tile[] = [],
    loading = 0,
    warned = false
  const pending = new Set<Tile>()
  let course: Course,
    heading = 0,
    mode = 0,
    dirty = true,
    lastDistance = -1
  T.DefaultLoadingManager.onLoad = () => {
    dirty = true
  }
  function resize() {
    dirty = true
    const w = canvas.clientWidth,
      h = canvas.clientHeight
    if (!w || !h) return
    camera.aspect = w / h
    camera.fov = w < h ? 72 : 57
    camera.updateProjectionMatrix()
    const dpr = photoreal && budget.quality !== 'eco'
      ? Math.max(1.4, window.devicePixelRatio)
      : window.devicePixelRatio
    // WebGL's adaptive budget applies to its own scene. Keep the native
    // presentation sharp up to the display's physical pixel density.
    const ratio = nativeFrame
      ? Math.min(window.devicePixelRatio, nativeFrame.width / w, nativeFrame.height / h)
      : budget.pixelRatio(w, h, dpr)
    renderer.setPixelRatio(ratio)
    renderer.setSize(w, h, false)
    if (nativeFrame) nativeFrame.draw()
    else pipeline.resize(canvas.width, canvas.height, budget.quality === 'eco')
  }
  desktopPresentation(canvas, renderer, weather.values, () => pipeline.look, (frame) => {
    nativeFrame = frame
    resize()
  })
  resize()
  new ResizeObserver(resize).observe(canvas)
  // Generated meshes already use world coordinates. Skip those beyond
  // the haze boundary, even when a large tile's bounding sphere overlaps.
  const detail = new WeakMap<T.Mesh, boolean>()
  let lastCull = -Infinity
  function cull(group: T.Group, p: T.Vector3) {
    group.traverse((o) => {
      if (!(o instanceof T.Mesh)) return
      const bounds = o instanceof T.InstancedMesh ? o : o.geometry
      if (!bounds.boundingBox) bounds.computeBoundingBox()
      const d = bounds.boundingBox!.distanceToPoint(p)
      if (!detail.has(o)) detail.set(o, o.castShadow)
      const range = o.userData.range ?? 268
      o.visible = d < range
      if (o.visible && o instanceof T.InstancedMesh)
        selectGroundCover(o, p, heading, budget.quality === 'eco', mode)
      o.castShadow = d < 85 && detail.get(o)!
    })
  }
  let atlas: ReturnType<typeof liveTerrain> | undefined
  let partial = false
  let mapRevision = 0
  let horizonLayer:
    ReturnType<typeof import('./splats/reconstruction.ts').reconstruction> | undefined
  let roadsideLayer: ReturnType<typeof import('./splats/roadside.ts').roadside> | undefined
  let splatGeneration = 0
  async function loadSplats(c: Course, generation: number) {
    try {
      const { openRideSplat } = await import('./ridesplat.ts')
      const index = await openRideSplat(c)
      if (generation !== splatGeneration || !index) return
      if (index.layer === 'roadside') {
        // Use the inland sky for a corridor without its own backdrop.
        if (!c.environment?.background && !c.environment?.tiles.some((t) => t.background)) {
          coast!.reset(true)
          dirty = true
        }
        if (new URLSearchParams(location.search).get('roadside') === 'off') return
        const { roadside } = await import('./splats/roadside.ts')
        if (generation !== splatGeneration) return
        roadsideLayer = roadside(
          index,
          scene,
          canvas,
          () => {
            dirty = true
          },
          warn,
        )
        dirty = true
        return
      }
      if (
        index.layer !== 'horizon' ||
        new URLSearchParams(location.search).get('horizon') === 'off'
      )
        return
      const [page, { reconstruction }] = await Promise.all([
        index.read(0),
        import('./splats/reconstruction.ts'),
      ])
      if (generation !== splatGeneration) return
      const layer = reconstruction(page.points, true)
      layer.mesh.position.fromArray(page.positionM)
      layer.mesh.quaternion.fromArray(page.rotation)
      layer.mesh.name = 'RideSplat horizon'
      horizonLayer = layer
      scene.add(layer.mesh)
      const b = c.environment?.background
      coast!.useHorizon(b?.kind === 'relief' ? b.snowLineM : undefined)
      dirty = true
    } catch {
      if (generation === splatGeneration) warn('RideSplat scenery unavailable. Using base scenery.')
    }
  }
  function reset(c: Course) {
    splatGeneration++
    roadsideLayer?.dispose()
    roadsideLayer = undefined
    horizonLayer?.dispose()
    horizonLayer = undefined
    const index = c.environment ? roadIndex(c) : undefined
    const next = c.origin && c.environment ? liveTerrain(c) : undefined
    atlas?.stop()
    atlas = next
    partial = false
    mapRevision++
    nearest = index
    visibleTiles = c.tiles.concat(c.environment?.tiles ?? [])
    warned = false
    geography.clear()
    sky.visible = !c.environment
    sky.material.uniforms.landMode.value = c.theme === 'alpine' ? 0 : c.theme === 'coast' ? 1 : 2
    if (c.environment && !coast) {
      coast = waterfront()
      scene.add(coast.sky, coast.water, coast.relief)
    }
    if (coast) {
      coast.reset(!!atlas || !!c.environment?.tiles.some((t) => t.facadeAtlas))
      coast.sky.visible = !!c.environment
      coast.water.visible = !!c.environment && !c.environment.mappedWater
    }
    scene.fog = c.environment ? new T.FogExp2(0xbdd1d6, 0.0042) : new T.FogExp2(0xe4d8bb, 0.0049)
    chunk.forEach(dispose)
    chunk.clear()
    tiles.forEach((o) => o && dispose(o))
    tiles.clear()
    dirty = true
    course = c
    heading = direction(c, 0, 13)
    if (c.environment && c.rideSplat) void loadSplats(c, splatGeneration)
  }
  async function stream(c: Course, tile: Tile) {
    pending.add(tile)
    loading++
    tiles.set(tile, null)
    try {
      let obj: T.Group
      if (tile.path.endsWith('.json')) {
        const raw = atlas
          ? await atlas.load(tile)
          : parseTerrain(JSON.parse(new TextDecoder().decode(await c.source!(tile.path))))
        if (c !== course || !tiles.has(tile)) return
        if ('missing' in raw && Array.isArray(raw.missing) && raw.missing.length && !partial) {
          partial = true
          warn('Some map data is unavailable. Missing scenery is estimated.')
        }
        const atlasPath = c.environment?.tiles.find((t) => t === tile)?.facadeAtlas
        let photo: ImageBitmap | undefined
        if (atlasPath && !atlas && new URLSearchParams(location.search).get('facades') !== 'off') {
          try {
            photo = await readPng(atlasPath, c.source!)
          } catch {
            if (c === course) warn('Facade photos unavailable. Using generated buildings.')
          }
          if (c !== course || !tiles.has(tile)) {
            photo?.close()
            return
          }
        }
        obj = buildTerrain(
          raw,
          nearest!,
          c.environment!,
          coast!.backdrop,
          c.environment?.mappedWater && raw.cover ? coast!.water.material : undefined,
          preview?.facade,
          photo,
        )
        geography.set(tile, raw)
        mapRevision++
      } else obj = await tileMesh(c, tile)
      if (c !== course || !tiles.has(tile)) dispose(obj)
      else {
        tiles.set(tile, obj)
        scene.add(obj)
      }
    } catch {
      if (c === course && !warned) {
        if (atlas) {
          partial = true
          mapRevision++
        }
        warned = true
        warn('A scenery tile could not load. The route is still rideable.')
      }
    } finally {
      pending.delete(tile)
      loading--
      dirty = true
    }
  }
  let idleTime = 0
  let groupTime = 0
  function update(s: number, dt: number, rpm: number, group?: RideGroup, blend = 1) {
    const renderTime = group ? group.time - group.tickDuration * (1 - blend) : 0
    const riderDt = clamp(renderTime - groupTime, 0, 0.25)
    groupTime = renderTime
    if (!dirty && s === lastDistance && !rpm && !riderDt) {
      if (!weather.active) return
      idleTime += dt
      if (idleTime < 1 / 20 - 0.001) return
      dt = idleTime
    }
    idleTime = 0
    const speed = dt > 0 ? clamp((s - lastDistance) / dt, 0, 24) : 0
    // Mesh bounds are static between tile loads and chunk changes.
    let refreshVisibility = dirty || Math.abs(s - lastCull) >= 2
    dirty = false
    if (Math.abs(lastDistance - s) > 8) heading = direction(course, s, 13)
    lastDistance = s
    roadsideLayer?.seek(s)
    const p = sample(course, s),
      base = new T.Vector3(p.x, p.y, p.z)
    const i = Math.floor(s / 120)
    for (const [key, obj] of chunk)
      if (key < i - 1 || key > i + 3) {
        dispose(obj)
        chunk.delete(key)
      }
    for (let key = i - 1; key <= i + 3; key++) {
      if (key < 0 || key * 120 >= course.length || chunk.has(key)) continue
      const start = key === 0 ? -60 : key * 120
      const end = (key + 1) * 120 >= course.length ? course.length + 60 : (key + 1) * 120
      const obj = course.environment
        ? geoRoad(course, start, end, weather.values, coast!.backdrop)
        : scenery(course, start, end, weather.values)
      scene.add(obj)
      chunk.set(key, obj)
      refreshVisibility = true
    }
    if (refreshVisibility) {
      if (course.environment && course.source) {
        const background = backgroundAt(course.environment, p.x, p.z)
        if (!horizonLayer)
          coast!.select(background, course.source, (ok) => {
            dirty = true
            if (!ok) warn('Could not load the terrain background.')
          })
      }
      const queue: { tile: Tile; d: number }[] = []
      const candidates = atlas ? atlas.around(p.x, p.z) : visibleTiles
      for (const [tile, obj] of tiles) {
        const [x, , z] = tile.positionM
        const range = tile.path.endsWith('.json') ? 240 : 350
        if (Math.hypot(x - p.x, z - p.z) - tile.radiusM <= range + 100) continue
        if (obj) dispose(obj)
        tiles.delete(tile)
        if (geography.delete(tile)) mapRevision++
      }
      for (const tile of candidates) {
        const [x, , z] = tile.positionM
        const d = Math.hypot(x - p.x, z - p.z) - tile.radiusM
        const range = tile.path.endsWith('.json') ? 240 : 350
        if (d < range && !tiles.has(tile) && !pending.has(tile)) queue.push({ tile, d })
      }
      queue.sort((a, b) => a.d - b.d)
      for (const { tile } of queue) {
        if (loading >= 3) break
        void stream(course, tile)
      }
      chunk.forEach((obj) => cull(obj, base))
      for (const [t, obj] of tiles) if (obj && geography.has(t)) cull(obj, base)
      lastCull = s
    }
    updateTrees(base, budget.quality === 'eco', refreshVisibility, dt)
    const a = direction(course, s, 3),
      ahead = direction(course, s + 2, 12)
    const diff = ahead - heading
    heading += Math.atan2(Math.sin(diff), Math.cos(diff)) * (1 - Math.exp(-dt * 6))
    const right = Math.min(ridingWidth(course, s) * 0.225, 1.24)
    bike.root.position
      .copy(base)
      .add(new T.Vector3(Math.cos(a) * right, 0.002, Math.sin(a) * right))
    bike.root.rotation.order = 'YXZ'
    bike.root.rotation.set(
      Math.atan(p.grade / 100),
      -a,
      -clamp(Math.sin(ahead - a) * 0.6, -0.23, 0.23),
    )
    bike.root.visible = mode !== 1
    bike.update(dt, rpm, s, mode === 3)
    for (const [i, r] of bike.companions.entries()) {
      const other = group?.riders[i]
      r.root.visible = false
      if (!other?.active) continue
      const distance = T.MathUtils.lerp(other.previous, other.distance, blend)
      const gap = distance - s
      if (gap < -12 || gap > 85) continue
      r.root.visible = true
      const q = sample(course, distance)
      const yaw = direction(course, q.s, 3)
      const turn = direction(course, q.s + 2, 10) - yaw
      const lateral = T.MathUtils.lerp(other.previousOffset, other.offset, blend)
      r.root.position.copy(section(course, distance).pos(lateral, 0.002))
      r.root.rotation.set(
        Math.atan(q.grade / 100),
        -yaw - other.steering,
        -clamp(Math.sin(turn) * 0.5 + other.lean, -0.25, 0.25),
        'YXZ',
      )
      bike.updateCompanion(i, riderDt, other.rpm, q.s)
    }
    const forward = new T.Vector3(Math.sin(heading), 0, -Math.cos(heading))
    const distance = mode === 1 ? 0 : mode === 2 ? 10.4 : 6.25
    camera.position.copy(bike.root.position).addScaledVector(forward, -distance)
    if (mode === 0)
      camera.position.addScaledVector(new T.Vector3(Math.cos(heading), 0, Math.sin(heading)), -1.28)
    camera.position.y +=
      (mode === 1 ? 1.57 : mode === 2 ? 5.4 : 2.22) - distance * clamp(p.grade / 100, -0.09, 0.09)
    const target = bike.root.position.clone().addScaledVector(forward, 13)
    target.y +=
      (mode === 1 ? 0.2 : mode === 2 ? -0.6 : 0.92) +
      clamp(sample(course, s + 13).y - p.y, -1.5, 1.5)
    if (mode === 0)
      target.addScaledVector(new T.Vector3(Math.cos(heading), 0, Math.sin(heading)), 2.06)
    if (mode === 3) {
      camera.position.copy(bike.root.position).addScaledVector(forward, -1.1)
      camera.position.addScaledVector(new T.Vector3(Math.cos(heading), 0, Math.sin(heading)), 2.72)
      camera.position.y += 1.15
      target.copy(bike.root.position)
      target.y += 0.84
    }
    camera.lookAt(target)
    sky.position.copy(base)
    if (course.environment)
      coast!.update(base, course.environment.waterLevelM, performance.now() / 1000)
    if (photoreal) sunDir.copy(daylightDirection).multiplyScalar(70)
    else if (course.environment) sunDir.set(60, 24, 16)
    else sunDir.set(-54, 24, -39)
    sun.position.copy(base).add(sunDir)
    sun.target.position.copy(base)
    weather.advance(dt)
    const cloud = weather.values.x
    sun.intensity = (photoreal ? 3.95 : 5.25) * (1 - 0.95 * cloud)
    hemi.intensity = photoreal ? 1.57 + 1.1 * cloud : 1.31 + 1.38 * cloud
    if (photoreal) scene.environmentIntensity = 0.13 * (1 - 0.8 * cloud)
    rain.update(weather.values.w, dt, budget.quality === 'eco', forward, speed)
    preview?.beforeDraw(scene, camera)
    // Keep camera and photo capture up to date while Metal presents below WebKit.
    if (!nativeFrame && !document.documentElement.classList.contains('metal')) drawWithSplats(camera)
  }
  function drawWithSplats(view: T.PerspectiveCamera) {
    horizonLayer?.update(view, canvas, false)
    roadsideLayer?.draw(view)
    pipeline.draw(scene, view, sunDir)
  }
  // Render and snapshot within the same task. WebGL discards the back buffer
  // after presentation. Never enable preserveDrawingBuffer for ordinary frames.
  function photograph(view: View) {
    return new Promise<Blob>((resolve, reject) => {
      const shot = view === 'current' ? camera : camera.clone()
      const visible = bike.root.visible
      try {
        if (shot !== camera) {
          const forward = new T.Vector3(Math.sin(heading), 0, -Math.cos(heading))
          const right = new T.Vector3(-forward.z, 0, forward.x)
          const side = view === 'side',
            wide = view === 'wide'
          const behind = side ? 1.1 : wide ? 10 : 5
          const aim = bike.root.position.clone()
          shot.position
            .copy(aim)
            .addScaledVector(forward, -behind)
            .addScaledVector(right, side ? 2.8 : wide ? -1.8 : -1.1)
          shot.position.y +=
            (side ? 1.15 : wide ? 5.4 : 1.85) -
            behind * clamp(sample(course, lastDistance).grade / 100, -0.09, 0.09)
          aim.y += side ? 0.84 : wide ? 0.25 : 1.05
          if (!side) aim.addScaledVector(forward, wide ? 6 : 2)
          shot.lookAt(aim)
          bike.root.visible = true
          if (side) bike.update(0, 0, lastDistance, true)
        }
        if (nativeFrame && shot === camera) nativeFrame.draw()
        else drawWithSplats(shot)
        canvas.toBlob(
          (image) => (image ? resolve(image) : reject(Error('Photo unavailable.'))),
          'image/jpeg',
          0.92,
        )
      } finally {
        if (shot !== camera) {
          bike.root.visible = visible
          if (view === 'side') bike.update(0, 0, lastDistance, mode === 3)
          if (nativeFrame) nativeFrame.draw()
          else drawWithSplats(camera)
        }
      }
    })
  }
  return {
    photograph,
    budget,
    invalidate() {
      dirty = true
    },
    setWeather(name: Weather) {
      weather.set(name)
      dirty = true
    },
    get look() {
      return pipeline.look
    },
    setLook(look: Look) {
      if (look === pipeline.look) return
      pipeline.setLook(look)
      localStorage.setItem('look', look)
      dirty = true
    },
    quality(setting: Quality) {
      if (setting === budget.quality) return
      budget.set(setting)
      sun.shadow.map?.dispose()
      sun.shadow.map = null
      sun.shadow.mapSize.setScalar(shadowSize())
      resize()
    },
    adapt(dt: number) {
      if (!nativeFrame && budget.observe(dt)) resize()
    },
    geography,
    get partial() {
      return partial
    },
    get mapRevision() {
      return mapRevision
    },
    reset,
    update,
    camera: () => {
      dirty = true
      return (mode = (mode + 1) % 4)
    },
  }
}
