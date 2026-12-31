import * as T from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import { cyclist } from '../rider.ts'
import { api } from '../load.ts'
import { reconstruction } from './reconstruction.ts'

const canvas = document.querySelector('canvas')!
const status = document.querySelector<HTMLOutputElement>('#status')!
const distance = document.querySelector<HTMLInputElement>('#distance')!
const play = document.querySelector<HTMLButtonElement>('#play')!
const center = document.querySelector<HTMLButtonElement>('#center')!
const km = document.querySelector<HTMLOutputElement>('#km')!
const stats = document.querySelector('#stats')!
const folder = 'worlds/kitti-0039/'

type Street = {
  cameras: number[][][]
  focal: number
  background: [number, number, number]
  count: number
  chunks: number
}

async function loadStreet() {
  const meta: Street = await api(folder + 'street.json')
  if (
    !Number.isInteger(meta.count) ||
    meta.count < 1 ||
    meta.count > 1500000 ||
    meta.chunks !== Math.ceil(meta.count / 450000) ||
    meta.cameras.length < 20
  )
    throw Error('Invalid street')
  const data = new Uint8Array(meta.count * 32)
  let offset = 0
  for (let i = 0; i < meta.chunks; i++) {
    const bytes = atob(await api(folder + 'points-' + i + '.json'))
    if (offset + bytes.length > data.length) throw Error('Oversized chunk')
    for (let j = 0; j < bytes.length; j++) data[offset++] = bytes.charCodeAt(j)
  }
  if (offset !== data.length) throw Error('Incomplete street')
  return { meta, street: reconstruction(data) }
}

// Convert calibrated camera poses to Three.js and interpolate by metres.
function trajectory(poses: number[][][]) {
  const flip = new T.Matrix4().makeRotationX(Math.PI)
  let last = new T.Vector3(),
    length = 0
  const path = poses.map((pose, i) => {
    const m = new T.Matrix4().fromArray(pose.flat()).transpose().premultiply(flip).multiply(flip)
    const p = new T.Vector3().setFromMatrixPosition(m)
    const q = new T.Quaternion().setFromRotationMatrix(m)
    if (i) length += p.distanceTo(last)
    last = p
    return { p, q, s: length }
  })
  function at(s: number) {
    let i = 1
    while (i < path.length - 1 && path[i].s < s) i++
    const a = path[i - 1],
      b = path[i]
    const f = T.MathUtils.clamp((s - a.s) / (b.s - a.s), 0, 1)
    return { p: a.p.clone().lerp(b.p, f), q: a.q.clone().slerp(b.q, f) }
  }
  return { at, length }
}

async function run() {
  const { meta, street } = await loadStreet()
  const route = trajectory(meta.cameras)
  // Trim the capture ends to retain overlapping views ahead of the bicycle.
  const limit = Math.floor(route.length - 16)
  distance.max = String(limit)
  const renderer = new T.WebGLRenderer({ canvas, antialias: false })
  // The capture corridor is clear of obstacles. Composite the rider after
  // the street to keep transparent road samples from fading the wheels.
  renderer.autoClear = false
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = T.PCFSoftShadowMap
  const scene = new T.Scene()
  const foreground = new T.Scene()
  const sky = new T.Color().setRGB(...meta.background, T.SRGBColorSpace)
  scene.background = sky
  scene.add(street.mesh)
  const camera = new T.PerspectiveCamera(
    (2 * Math.atan(158 / meta.focal) * 180) / Math.PI,
    1,
    0.1,
    250,
  )
  const sun = new T.DirectionalLight(0xffefdc, 3.1)
  sun.castShadow = true
  sun.shadow.normalBias = 0.012
  Object.assign(sun.shadow.camera, { left: -2.8, right: 2.8, top: 2.8, bottom: -2.8, far: 16 })
  sun.shadow.camera.updateProjectionMatrix()
  const shadow = new T.Mesh(
    new T.PlaneGeometry(7, 7),
    new T.ShadowMaterial({
      opacity: 0.4,
      depthWrite: false,
      color: 0x0b1321,
    }),
  )
  shadow.rotation.x = -Math.PI / 2
  shadow.receiveShadow = true
  foreground.add(shadow, sun.target, sun, new T.HemisphereLight(0xe0efff, 0xeabfaa, 1.55))
  const ktx = new KTX2Loader().setTranscoderPath('/basis/').detectSupport(renderer)
  const loader = new GLTFLoader().setKTX2Loader(ktx).setMeshoptDecoder(MeshoptDecoder)
  const loads: Promise<unknown>[] = []
  const rider = cyclist((path) => {
    const model = loader.loadAsync(path)
    loads.push(model)
    return model
  }, console.warn)
  foreground.add(rider.root)
  await Promise.all(loads)
  ktx.dispose()
  let dirty = true,
    playing = false,
    mode = 'ride',
    offset = 0,
    s = distance.valueAsNumber
  function resize() {
    const host = canvas.parentElement!
    const h = host.clientHeight,
      w = Math.min(host.clientWidth, Math.floor(3.35 * h))
    if (!w || !h) return
    canvas.style.width = w + 'px'
    camera.aspect = w / h
    camera.updateProjectionMatrix()
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1500 / w, 760 / h))
    renderer.setSize(w, h, false)
    dirty = true
  }
  new ResizeObserver(resize).observe(canvas.parentElement!)
  resize()
  status.hidden = true
  function toggle(on: boolean) {
    if (on && s >= limit) s = 0
    playing = on
    play.setAttribute('aria-label', on ? '暂停' : '播放')
    play
      .querySelector('path')!
      .setAttribute('d', on ? 'M5 4h5v16H5ZM14 4h5v16h-5Z' : 'M6 3L21 12 6 21Z')
    dirty = true
  }
  play.onclick = () => toggle(!playing)
  window.onkeydown = (e) => {
    if (e.code === 'Space' && !e.repeat) {
      e.preventDefault()
      toggle(!playing)
    }
  }
  distance.oninput = () => {
    toggle(false)
    s = distance.valueAsNumber
  }
  for (const b of document.querySelectorAll<HTMLButtonElement>('[data-mode]')) {
    b.onclick = () => {
      mode = b.dataset.mode!
      for (const item of b.parentElement!.children)
        item.setAttribute('aria-pressed', String(item === b))
      dirty = true
    }
  }
  let origin = 0
  canvas.onpointerdown = (e) => {
    canvas.setPointerCapture(e.pointerId)
    origin = e.clientX - offset * canvas.clientWidth
  }
  canvas.onpointermove = (e) => {
    if (!canvas.hasPointerCapture(e.pointerId)) return
    offset = T.MathUtils.clamp((e.clientX - origin) / canvas.clientWidth, -0.25, 0.25)
    dirty = true
  }
  center.onclick = () => {
    offset = 0
    dirty = true
  }
  let previous = performance.now()
  function draw(time: number) {
    const dt = T.MathUtils.clamp((time - previous) / 1000, 0, 0.12)
    previous = time
    requestAnimationFrame(draw)
    if (!dirty && !playing) return
    dirty = false
    if (playing) {
      s += dt * 6.8
      if (s >= limit) {
        s = limit
        toggle(false)
      }
      distance.value = String(s)
    }
    const pose = route.at(s + 4)
    camera.position.copy(pose.p)
    camera.quaternion.copy(pose.q)
    camera.rotateX(-0.017)
    camera.translateX(0.24 + offset)
    const ahead = route.at(s + 13.8)
    rider.root.position.copy(ahead.p)
    rider.root.position.y -= 1.63
    rider.root.quaternion.copy(ahead.q)
    rider.root.translateX(0.24)
    rider.root.visible = mode === 'ride'
    rider.update(dt, playing ? 82 : 0, s)
    scene.background = mode === 'dots' ? new T.Color(0x0f1e25) : sky
    const count = street.update(camera, canvas, mode === 'dots')
    km.value = s.toFixed(1) + ' / ' + limit + ' m'
    center.textContent = offset
      ? '横移 ' + Math.round(offset * 100) + ' cm · 点击居中'
      : '左右拖动画面 · 镜头居中'
    stats.textContent =
      count.toLocaleString('en-US') + ' / ' + meta.count.toLocaleString('en-US') + ' 个高斯点'
    renderer.clear()
    renderer.render(scene, camera)
    if (rider.root.visible) {
      sun.target.position.copy(rider.root.position)
      sun.position.copy(rider.root.position)
      sun.position.x += 6
      sun.position.y += 6
      sun.position.z -= 1.5
      shadow.position.copy(rider.root.position)
      renderer.render(foreground, camera)
    }
  }
  requestAnimationFrame(draw)
}

run().catch((error) => {
  console.error(error)
  status.hidden = false
  status.value = '无法载入本地模型。请检查 kitti-0039 数据及 WebGL 2 支持。'
})
