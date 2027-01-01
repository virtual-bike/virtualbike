import { sample, type Course } from './world.ts'

// Only the fictional lakeside and coastal roads have known shorelines.
// Group offline GPS samples into districts so noisy grades don't change
// the architecture or vegetation from one metre to the next.
export function landform(c: Course, distance: number) {
  const block = Math.floor(Math.max(0, distance) / 360)
  const center = Math.min(c.length, block * 360 + 180)
  if (c.theme === 'coast' && (center < 720 || center > 4320)) return 'city'
  if (c.theme === 'alpine' && (block === 1 || block === 18)) return 'city'
  const p = sample(c, center)
  const a = sample(c, center - 160),
    b = sample(c, center + 160)
  const grade = (Math.abs(a.y - p.y) + Math.abs(b.y - p.y)) / Math.max(1, b.s - a.s)
  if (c.theme === 'coast') {
    if (p.y < 9) return 'beach'
    return p.y > 28 || grade > 0.04 ? 'cliff' : 'meadow'
  }
  if (c.theme === 'alpine') {
    if (block === 0 || block === 17) return 'beach'
    if (p.y > 185) return 'cliff'
    return grade < 0.05 ? 'meadow' : 'forest'
  }
  if (p.y > 2000 || grade > 0.085) return 'cliff'
  if (grade > 0.035 || p.y > 1200) return 'forest'
  if (!p.gravel && grade < 0.016 && p.y < 700 && block % 5 === 0) return 'city'
  return 'meadow'
}
