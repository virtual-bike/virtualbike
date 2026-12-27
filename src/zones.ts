import type { RecordPoint } from './ride.ts'

// Zwift's six power zones and colors. `top` is the last whole percent of FTP
// inside a zone. https://zwiftinsider.com/power-zone-colors
export const zones = [
  { top: 59, color: '#7f7f7f' },
  { top: 75, color: '#338cff' },
  { top: 89, color: '#59bf59' },
  { top: 104, color: '#ffcc3f' },
  { top: 118, color: '#ff6639' },
  { top: Infinity, color: '#ff330c' },
]
// Zero-based, so Zone 1 is 0.
export const powerZone = (watts: number, ftp: number) =>
  zones.findIndex(({ top }) => Math.round((100 * watts) / ftp) <= top)

// The first and last watts of each zone, which always join without a gap.
export function zoneWatts(ftp: number) {
  let low = 0
  return zones.map(({ top }) => {
    const from = low
    if (top === Infinity) return [from, Infinity]
    let to = Math.ceil(((top + 0.5) * ftp) / 100) - 1
    low = to + 1
    return [from, to]
  })
}

// The graph covers the last ten minutes, one second per step.
export const span = 600
export function effort(canvas: HTMLCanvasElement, points: RecordPoint[], ftp: number) {
  const ctx = canvas.getContext('2d')!
  const { width: w, height: h } = canvas
  ctx.clearRect(0, 0, w, h)
  const start = Math.max(0, points.length - span)
  const shown = points.slice(start)
  // Three seconds of smoothing keeps single pedal strokes from changing color.
  const watts = shown.map((_, i) => {
    const recent = points.slice(Math.max(0, start + i - 2), start + i + 1)
    return recent.reduce((n, p) => n + p.watts, 0) / recent.length
  })
  const top = Math.max(ftp ? ftp * 1.3 : 250, ...watts)
  const step = w / span
  const y = (value: number) => h - (value / top) * h * 0.9
  watts.forEach((value, i) => {
    ctx.fillStyle = ftp ? zones[powerZone(value, ftp)].color + 'd9' : '#ffffff80'
    // Overlap by a pixel to hide seams between steps.
    ctx.fillRect(i * step, y(value), step + 1, h)
  })
  ctx.strokeStyle = '#ff3b45'
  ctx.lineWidth = 4
  ctx.lineJoin = 'round'
  ctx.beginPath()
  let joined = false
  shown.forEach(({ bpm }, i) => {
    if (!bpm) return void (joined = false)
    const at = h - ((Math.min(200, Math.max(50, bpm)) - 50) / 150) * h * 0.94 - 3
    if (joined) ctx.lineTo(i * step, at)
    else ctx.moveTo(i * step, at)
    joined = true
  })
  ctx.stroke()
}
