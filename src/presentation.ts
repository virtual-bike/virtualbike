import { readLook, type Look } from './film.ts'
import { FrameBudget, qualitySetting, type Quality } from './quality.ts'
import type { Weather } from './weather.ts'
import type { Course, Tile } from './world.ts'
import type { Terrain } from './geography.ts'

// The ride controller owns the HUD. It never allocates another 3D scene behind
// a ThreeRT surface. Desktop frames stay on a canvas for TV and JPEG capture.
export function createScene(canvas: HTMLCanvasElement, initial: Weather) {
  const link = window.rideDisplay
  let look = readLook(localStorage.getItem('look'))
  let weather = initial
  let camera = 0
  const budget = link?.budget ?? new FrameBudget(qualitySetting(localStorage.getItem('quality')))
  const geography = new Map<Tile, Terrain>()
  let draw = () => {}
  const filter = () =>
    look === 'Cinema' ? 'contrast(105%)' : look === 'Natural' ? 'saturate(88%)' : 'none'
  if (link?.budget) {
    draw = () => {
      canvas.style.filter = filter()
    }
    draw()
  }
  if (link?.present) {
    const source = document.createElement('canvas')
    const buffer = source.getContext('2d', { alpha: false })!
    const output = canvas.getContext('2d', { alpha: false })!
    draw = () => {
      const w = canvas.clientWidth,
        h = canvas.clientHeight
      if (!w || !h || !canvas.dataset.resolution) return
      const ratio = Math.min(devicePixelRatio, source.width / w, source.height / h)
      const width = Math.round(w * ratio),
        height = Math.round(h * ratio)
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width
        canvas.height = height
      }
      const scale = Math.max(width / source.width, height / source.height)
      const sw = width / scale,
        sh = height / scale
      output.filter = filter()
      output.drawImage(
        source,
        (source.width - sw) / 2,
        (source.height - sh) / 2,
        sw,
        sh,
        0,
        0,
        width,
        height,
      )
      output.filter = 'none'
      if (weather === 'rain' || weather === 'light-rain') {
        output.strokeStyle = '#ffffff33'
        output.beginPath()
        for (let n = weather === 'rain' ? 360 : 130; n > 0; --n) {
          const x = Math.random() * width,
            y = Math.random() * height
          output.moveTo(x, y)
          output.lineTo(x - 1, y + 9)
        }
        output.stroke()
      }
    }
    link.present((pixels, width, height) => {
      if (pixels.byteLength !== width * height * 4) return
      if (source.width !== width || source.height !== height) {
        source.width = width
        source.height = height
      }
      const rgba = new Uint8ClampedArray(
        pixels.buffer as ArrayBuffer,
        pixels.byteOffset,
        pixels.byteLength,
      )
      buffer.putImageData(new ImageData(rgba, width, height), 0, 0)
      canvas.dataset.resolution = width + 'x' + height
      draw()
    })
    new ResizeObserver(draw).observe(canvas)
  }
  return {
    budget,
    geography,
    invalidate: () => draw(),
    reset(course: Course) {
      geography.clear()
      link?.reset?.(course, geography)
    },
    camera: () => (camera = (camera + 1) % 4),
    setWeather(value: Weather) {
      weather = value
    },
    get look() {
      return look
    },
    setLook(value: Look) {
      look = value
      localStorage.setItem('look', value)
      draw()
    },
    quality(value: Quality) {
      budget.set(value)
    },
    async photograph() {
      if (link?.photo) return link.photo()
      if (!canvas.dataset.resolution) throw Error('Waiting for ThreeRT')
      return new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(
          (image) => (image ? resolve(image) : reject(Error('Photo unavailable.'))),
          'image/jpeg',
          0.92,
        )
      })
    },
  }
}
