import { createScene } from '../scene.ts'
import { installed } from '../load.ts'
import { sample, direction } from '../world.ts'
import { roadIndex } from '../geography.ts'
import { GaussianLayer } from './gaussians.ts'
import { residence, shoreline } from './scenery.ts'
import * as T from 'three'

const canvas = document.querySelector('canvas')!
const status = document.querySelector<HTMLOutputElement>('#status')!
const slider = document.querySelector<HTMLInputElement>('#distance')!
const play = document.querySelector<HTMLButtonElement>('#play')!
const km = document.querySelector<HTMLOutputElement>('#km')!
const stats = document.querySelector('#stats')!
const start = Number(slider.min),
  end = Number(slider.max)

async function run() {
  const course = (await installed('lake-washington')).routes[0].load()
  const env = course.environment
  if (!env || course.length < end) throw Error('需要本地 Lake Washington Boulevard 地图')
  document.querySelector('#credits')!.textContent = env.attribution
  const nearest = roadIndex(course)
  const layer = new GaussianLayer()
  shoreline(layer, env.waterLevelM)
  let s = slider.valueAsNumber,
    angle = 62,
    scale = 1,
    playing = false,
    count = 0
  const app = createScene(
    canvas,
    (message) => {
      status.hidden = false
      status.value = message
    },
    'clear',
    {
      facade(wall) {
        residence(layer, nearest, wall, start, end)
      },
      beforeDraw(scene, camera) {
        if (!layer.mesh.parent) scene.add(layer.mesh)
        if (angle) {
          const { x, y, z } = sample(course, s)
          const a = direction(course, s, 9) + (angle * Math.PI) / 180
          const f = new T.Vector3(Math.sin(a), 0, -Math.cos(a))
          const pos = new T.Vector3(x, y + 1.25, z)
          camera.position.copy(pos).addScaledVector(f, -7.4)
          camera.position.y += 1.65
          camera.lookAt(pos.addScaledVector(f, 7))
        }
        count = layer.update(camera, canvas, scale)
      },
    },
  )
  app.reset(course)
  status.hidden = true
  for (const button of document.querySelectorAll<HTMLButtonElement>('.group button')) {
    button.onclick = () => {
      for (const other of button.parentElement!.children)
        other.setAttribute('aria-pressed', String(other === button))
      if (button.dataset.angle) angle = Number(button.dataset.angle)
      else scale = Number(button.dataset.scale)
      app.invalidate()
    }
  }
  let previous = performance.now(),
    frames = 0,
    elapsed = 0,
    fps = 0
  function setPlaying(value: boolean) {
    playing = value
    play.setAttribute('aria-label', playing ? '暂停' : '播放')
    play
      .querySelector('path')!
      .setAttribute('d', playing ? 'M5 4h5v16H5ZM14 4h5v16h-5Z' : 'M6 3L21 12 6 21Z')
    previous = performance.now()
    frames = elapsed = fps = 0
    app.invalidate()
  }
  play.onclick = () => setPlaying(!playing)
  slider.oninput = () => {
    setPlaying(false)
    s = slider.valueAsNumber
  }
  window.addEventListener('keydown', (event) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return
    if (event.code === 'Space') {
      event.preventDefault()
      if (!event.repeat) setPlaying(!playing)
    }
    if (event.code === 'KeyA' || event.code === 'KeyB')
      document
        .querySelector<HTMLButtonElement>(
          event.code === 'KeyA' ? '[data-scale="0"]' : '[data-scale="1"]',
        )!
        .click()
  })
  function draw(time: number) {
    const delta = Math.max(0, (time - previous) / 1000)
    previous = time
    const dt = Math.min(delta, 0.15)
    if (playing) {
      s += dt * 7
      if (s > end) s = start
      slider.value = String(s)
      frames++
      elapsed += delta
      if (elapsed >= 0.8) {
        fps = Math.round(frames / elapsed)
        frames = elapsed = 0
      }
    }
    app.update(s, dt, playing ? 80 : 0)
    km.value = (s / 1000).toFixed(3) + ' km'
    stats.textContent =
      (scale ? count.toLocaleString('en-US') + ' 个高斯点' : '原版场景') +
      (fps ? '  ·  ' + fps + ' FPS' : '')
    requestAnimationFrame(draw)
  }
  requestAnimationFrame(draw)
}

run().catch((error) => {
  console.error(error)
  status.hidden = false
  status.value = '无法载入演示。请检查本地 lake-washington 地图及 WebGL 支持。'
})
