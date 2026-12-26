import { roadSpeed, type Activity } from './ride.ts'
import { sample, clamp, type Course } from './world.ts'

export const jerseys = ['#20d8bd', '#ffbb25', '#bb84ff', '#c8ff41', '#42caff']
export const paceIndex = 3,
  replayIndex = 4

export function replayAt(a: Activity, time: number) {
  const points = a.points
  const last = points.at(-1)!
  if (time >= last.t) return { distance: last.distance, rpm: 0, finished: true }
  let i = 0,
    j = points.length - 1
  while (j - i > 1) {
    const mid = (i + j) >> 1
    if (points[mid].t <= time) i = mid
    else j = mid
  }
  const p = points[i],
    q = points[j]
  const distance = p.distance + (q.distance - p.distance) * clamp((time - p.t) / (q.t - p.t), 0, 1)
  const rpm = p.distance === q.distance ? 0 : a.hasCadence === false ? 80 : p.rpm
  return { distance, rpm, finished: false }
}

export type Companion = {
  index: number
  distance: number
  speed: number
  rpm: number
  lane: number
  active: boolean
}
// The fast rider starts a few metres behind the start line. Negative
// positions are simulated on the approach and kept out of the scene.
const starts = [11, 25, -7, 5, 0]
export class RideGroup {
  riders: Companion[] = starts.map((distance, index) => ({
    index,
    distance,
    speed: 0,
    rpm: 0,
    lane: [0.27, 0.11, -0.12, 0.2, -0.24][index],
    active: false,
  }))
  count = 3
  pace = 0
  replay?: Activity
  time = 0
  constructor(course: Course) {
    this.reset(course)
  }
  reset(course: Course, at = 0) {
    this.time = 0
    for (const r of this.riders) {
      r.distance = at + starts[r.index]
      r.rpm = r.speed = 0
      r.active =
        r.distance < course.length &&
        (r.index < this.count ||
          (r.index === paceIndex && this.pace > 0) ||
          (r.index === replayIndex && !!this.replay && at === 0))
    }
  }
  configure(
    count: number,
    pace: number,
    course: Course,
    at: number,
    speed: number,
    regroup = false,
  ) {
    this.count = count
    this.pace = pace
    for (const r of this.riders) {
      if (r.index === replayIndex) continue
      const enabled = r.index < count || (r.index === paceIndex && pace > 0)
      if (enabled && (!r.active || regroup)) {
        r.distance = at + starts[r.index]
        r.speed = speed
      }
      r.active = enabled && r.distance < course.length
    }
  }
  setReplay(activity: Activity | undefined, course: Course, time: number) {
    this.replay = activity
    this.updateReplay(course, time)
  }
  updateReplay(course: Course, time: number) {
    const r = this.riders[replayIndex]
    if (!this.replay) {
      r.active = false
      return
    }
    const point = replayAt(this.replay, time)
    r.distance = point.distance
    r.rpm = point.rpm
    r.active = !point.finished && r.distance < course.length
  }
  advance(course: Course, time: number, player: number, kg: number) {
    // Use the ride clock so pauses and slow render frames cannot create drift.
    while (this.time < time) {
      const dt = Math.min(0.05, time - this.time)
      this.time += dt
      for (const r of this.riders) {
        const i = r.index
        if (!r.active || i === replayIndex) continue
        const pacer = i === paceIndex
        const watts = pacer
          ? this.pace
          : [125, 164, 255][i] * (1 + 0.12 * Math.sin(this.time * 0.13 + i))
        const p = sample(course, r.distance)
        r.speed = roadSpeed(r.speed, p, watts, pacer ? kg : [71, 78, 68][i], dt)
        r.distance += r.speed * dt
        r.rpm =
          r.speed < 0.1 || r.speed > 16
            ? 0
            : clamp(58 + 0.1 * watts + Math.sin(this.time * 0.39 + i) * 4, 55, 105)
        // Reuse distant traffic out of sight. The pacer never teleports.
        if (!pacer) {
          if (r.distance < player - 17) r.distance = player + 90 + 9 * i
          if (r.distance > player + 136 && player > 35) r.distance = player - 12 - i
          if (r.distance > player + 136 && player <= 35) r.distance = player + 92 + i * 9
        }
        if (r.distance >= course.length) r.active = false
      }
    }
    this.updateReplay(course, time)
  }
}

// Each rider has a separate passing line. Move towards it before coming
// alongside, then ease back into the normal riding position.
const passing = [0.395, -0.09, -0.235, 0.055, -0.38]
export function laneOffset(r: Companion, width: number, gap: number, riders: Companion[]) {
  let clearance = Math.abs(gap)
  for (const other of riders) {
    if (other.active && other !== r)
      clearance = Math.min(clearance, Math.abs(other.distance - r.distance))
  }
  const t = clamp((8 - clearance) / 5, 0, 1)
  const blend = t * t * (3 - 2 * t)
  return Math.min(width, 6.2) * (r.lane + (passing[r.index] - r.lane) * blend)
}
