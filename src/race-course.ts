import { alpine, sample, type Course } from './world.ts'
import { hub } from './load.ts'

// Both ends run the same course. Never send a rider's private route or fetch
// an arbitrary URL supplied by a guest.
export const raceCourses = {
  sprint: 'Lake Aurora · 250 m',
  climb: 'Lake Aurora · 2 km',
  lake: 'Lake Aurora · 12.8 km',
  washington: 'Lake Washington Loop · 77.8 km',
}
export type CourseId = keyof typeof raceCourses
export async function raceCourse(id: CourseId): Promise<Course> {
  if (id === 'washington') {
    const world = await hub(
      'virtualbike/lake-washington-loop@eb135fc450c8580144811fbe80a9c9b2d31ea9c5',
    )
    return world.routes[0].load()
  }
  const c = alpine()
  if (id === 'lake') return c
  const length = id === 'sprint' ? 250 : 2000
  // Keep the short race on the gentle lakeside section, away from the
  // double-digit gradients on the climb.
  const start = id === 'sprint' ? 8650 : 0
  const points = [
    sample(c, start),
    ...c.points.filter((p) => p.s > start && p.s < start + length),
    sample(c, start + length),
  ].map((p) => ({ ...p, s: p.s - start }))
  const gain = points.slice(1).reduce((n, p, i) => n + Math.max(0, p.y - points[i].y), 0)
  return { ...c, name: raceCourses[id], length, gain, points }
}

export type Racer = {
  slot: number
  name: string
  trainer: boolean
  ready: boolean
  paused: boolean
  left: boolean
  distance: number
  speed: number
  watts: number
  rpm: number
  gain: number
  work: number
  finish: number | null
}
export type RaceState = {
  code: string
  ends: number
  revision: number
  course: CourseId
  host: number
  elapsed: number | null
  riders: Racer[]
}
