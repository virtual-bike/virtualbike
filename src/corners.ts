import { sample, type Course } from './world.ts'

// Course geometry is immutable during a ride. Share one lookup table across
// riders and let the course and its table be collected together.
const profiles = new WeakMap<Course, Float32Array>()
const spacing = 4 // metres along the road, independent of GPS point spacing
const braking = 2.5 // planned net deceleration in m/s²

function plan(course: Course) {
  const last = Math.ceil(course.length / spacing)
  const squared = new Float32Array(last + 1)
  squared[last] = 32 ** 2 // existing simulation speed ceiling, in (m/s)²
  // Average the turn across two 12 m chords. The signed angle from their
  // cross and dot products also works across the ±π heading boundary.
  for (let i = last - 1; i >= 0; i--) {
    const s = i * spacing
    const a = sample(course, s - 12)
    const b = sample(course, s)
    const c = sample(course, s + 12)
    const x = b.x - a.x,
      z = b.z - a.z
    const u = c.x - b.x,
      v = c.z - b.z
    const angle = i === 0 ? 0 : Math.abs(Math.atan2(x * v - z * u, x * u + z * v))
    const curvature = (2 * angle) / (c.s - a.s)
    const lateral = b.gravel ? 1.8 : 2.75 // simulated lateral acceleration in m/s²
    // v² = a_lat / curvature at the turn. Work backwards to find the
    // latest braking point, accounting for tighter turns further ahead.
    squared[i] = Math.min(lateral / curvature, squared[i + 1] + 2 * braking * spacing)
  }
  profiles.set(course, squared)
  return squared
}

export function cornerSpeed(course: Course, distance: number) {
  const squared = profiles.get(course) ?? plan(course)
  const index = Math.max(0, distance) / spacing
  const i = Math.floor(index)
  if (i >= squared.length - 1) return Infinity
  const a = squared[i],
    b = squared[i + 1]
  return Math.sqrt(a + (b - a) * (index - i))
}
