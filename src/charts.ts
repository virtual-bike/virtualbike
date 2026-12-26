import { direction, sample, type Course } from './world.ts'
const lime = '#cbff59'
export function profile(canvas: HTMLCanvasElement, c: Course, s: number) {
  const ctx = canvas.getContext('2d')!,
    w = canvas.width,
    h = canvas.height
  const heights = Array.from({ length: 500 }, (_, i) => sample(c, (c.length * i) / 499).y)
  const min = Math.min(...heights),
    range = Math.max(2, Math.max(...heights) - min)
  const y = (height: number) => h - 14 - ((height - min) * (h - 28)) / range
  ctx.clearRect(0, 0, w, h)
  const grad = ctx.createLinearGradient(0, 0, 0, h)
  grad.addColorStop(0, '#caff5780')
  grad.addColorStop(1, '#caff5711')
  ctx.fillStyle = grad
  ctx.beginPath()
  heights.forEach((height, i) => ctx.lineTo(10 + ((w - 20) * i) / 499, y(height)))
  ctx.lineWidth = 3
  ctx.strokeStyle = lime
  ctx.stroke()
  ctx.lineTo(w - 10, h)
  ctx.lineTo(10, h)
  ctx.fill()
  const x = 10 + ((w - 20) * s) / c.length
  ctx.fillStyle = '#f7fff8'
  ctx.beginPath()
  ctx.arc(x, y(sample(c, s).y), 9, 0, 7)
  ctx.fill()
}
export function map(canvas: HTMLCanvasElement, c: Course, s: number, zoom: number) {
  const ctx = canvas.getContext('2d')!,
    w = canvas.width,
    h = canvas.height
  const p = sample(c, s),
    a = direction(c, s)
  const scale = 0.19 * zoom
  ctx.fillStyle = '#23302d'
  ctx.fillRect(0, 0, w, h)
  ctx.save()
  ctx.translate(w * 0.48, h * 0.64)
  ctx.strokeStyle = '#405143'
  ctx.lineWidth = 1.2
  for (let line = -20; line < 28; line++) {
    ctx.beginPath()
    for (let z = -250; z <= 180; z += 6) {
      const y = z + p.z * scale
      ctx.lineTo(
        line * 22 + Math.sin(y / 52 + line * 0.31) * 33 + Math.sin(y / 90) * 45 - ((p.x * scale) % 22),
        z,
      )
    }
    ctx.stroke()
  }
  const trace = (off: number) => {
    ctx.beginPath()
    for (let i = -70; i <= 110; i++) {
      const m = sample(c, s + ((i * 18) / scale) * 0.25)
      ctx.lineTo((m.x - p.x) * scale + off, (m.z - p.z) * scale)
    }
  }
  if (c.theme === 'alpine') {
    trace(-46)
    ctx.lineTo(-600, -500)
    ctx.lineTo(-600, 500)
    ctx.fillStyle = '#295266'
    ctx.fill()
  }
  trace(0)
  ctx.lineJoin = 'round'
  ctx.lineWidth = 15
  ctx.strokeStyle = '#0e2527'
  ctx.stroke()
  ctx.lineWidth = 7
  ctx.strokeStyle = lime
  ctx.stroke()
  ctx.rotate(a)
  ctx.beginPath()
  ctx.moveTo(0, -26)
  ctx.lineTo(18, 17)
  ctx.lineTo(0, 10)
  ctx.lineTo(-18, 17)
  ctx.closePath()
  ctx.strokeStyle = '#193139'
  ctx.lineWidth = 10
  ctx.stroke()
  ctx.fillStyle = 'white'
  ctx.fill()
  ctx.restore()
}
