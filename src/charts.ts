import { jerseys, type Companion } from './group.ts'
import { direction, sample, type Course } from './world.ts'
import type { Terrain, Pair } from './geography.ts'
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
export function map(
  canvas: HTMLCanvasElement,
  c: Course,
  s: number,
  zoom: number,
  terrain: Iterable<Terrain>,
  riders: Companion[] = [],
) {
  const ctx = canvas.getContext('2d')!,
    w = canvas.width,
    h = canvas.height
  const p = sample(c, s),
    a = direction(c, s)
  const scale = (c.environment ? 0.95 : 0.19) * zoom
  ctx.fillStyle = '#23302d'
  ctx.fillRect(0, 0, w, h)
  ctx.save()
  ctx.translate(w * 0.48, h * 0.64)
  if (c.environment) {
    ctx.save()
    ctx.scale(scale, scale)
    ctx.translate(-p.x, -p.z)
    const draw = (ring: Pair[], color: string, line = 0) => {
      ctx.beginPath()
      for (const [x, z] of ring) ctx.lineTo(x, z)
      if (line) {
        ctx.lineWidth = line
        ctx.strokeStyle = color
        ctx.stroke()
      } else {
        ctx.fillStyle = color
        ctx.fill()
      }
    }
    for (const t of terrain) {
      if (c.origin && t.cover) {
        // Draw adjacent water runs in one pass to avoid antialiasing gaps.
        ctx.beginPath()
        for (const [a, b, , d] of t.water) ctx.rect(a[0], a[1], b[0] - a[0], d[1] - a[1])
        ctx.fillStyle = '#2a6178'
        ctx.fill()
      } else for (const polygon of t.water) draw(polygon, '#2a6178')
      ctx.fillStyle = '#355443'
      for (const [x, z, h] of t.trees) {
        if (Math.abs(x - p.x) * scale > w * 0.53 || Math.abs(z - p.z) * scale > 235) continue
        ctx.beginPath()
        ctx.arc(x, z, Math.min(7, h * 0.33), 0, 2 * Math.PI)
        ctx.fill()
      }
      for (const b of t.buildings) draw(b.ring, '#48534d')
      for (const line of t.streets) draw(line, '#718073', 4)
    }
    ctx.restore()
  } else {
    ctx.strokeStyle = '#405143'
    ctx.lineWidth = 1.2
    for (let line = -20; line < 28; line++) {
      ctx.beginPath()
      for (let z = -250; z <= 180; z += 6) {
        const y = z + p.z * scale
        ctx.lineTo(
          line * 22 +
            Math.sin(y / 52 + line * 0.31) * 33 +
            Math.sin(y / 90) * 45 -
            ((p.x * scale) % 22),
          z,
        )
      }
      ctx.stroke()
    }
  }
  const trace = (off: number) => {
    ctx.beginPath()
    for (let i = -70; i <= 110; i++) {
      const m = sample(c, s + ((i * 18) / scale) * 0.25)
      ctx.lineTo((m.x - p.x) * scale + off, (m.z - p.z) * scale)
    }
  }
  if (c.theme === 'alpine' || c.theme === 'coast') {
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
  for (const r of riders) {
    if (!r.active || r.distance < 0 || Math.abs(r.distance - s) > 2200 / scale) continue
    const q = sample(c, r.distance)
    ctx.beginPath()
    // At the default zoom the arrow is wider than the spacing between
    // cyclists. Offset crowded markers to keep them legible on the map.
    const x = (q.x - p.x) * scale,
      z = (q.z - p.z) * scale
    const offset = Math.hypot(x, z) < 28 ? (r.offset > 0 ? 31 : -31) : 0
    ctx.arc(x + offset * Math.cos(a), z + offset * Math.sin(a), 9, 0, 2 * Math.PI)
    ctx.fillStyle = jerseys[r.index]
    ctx.fill()
    ctx.strokeStyle = '#132124'
    ctx.lineWidth = 3
    ctx.stroke()
  }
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
