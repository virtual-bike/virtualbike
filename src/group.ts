import type { Racer } from './race-course.ts'
import { roadSpeed, type Activity } from './ride.ts'
import { sample, clamp, type Course } from './world.ts'

export const jerseys = [
  '#20d8bd',
  '#ffbb25',
  '#bb84ff',
  '#c8ff41',
  '#42caff',
  '#ff7399',
  '#ff8641',
  '#6795ff',
  '#fbf5d7',
]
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
  // Positions and lateral motion in metres, seconds and radians.
  previous: number
  offset: number
  previousOffset: number
  drift: number
  lean: number
  steering: number
  holdUntil: number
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
    previous: distance,
    offset: 0,
    previousOffset: 0,
    drift: 0,
    lean: 0,
    steering: 0,
    holdUntil: 0,
    active: false,
  }))
  count = 3
  pace = 0
  replay?: Activity
  time = 0
  player = 0
  previousPlayer = 0
  tickDuration = 0
  constructor(course: Course) {
    this.reset(course)
  }
  reset(course: Course, at = 0) {
    this.time = 0
    this.player = this.previousPlayer = at
    this.tickDuration = 0
    this.riders.length = starts.length
    for (const r of this.riders) {
      r.distance = at + starts[r.index]
      r.rpm = r.speed = 0
      r.active =
        r.distance < course.length &&
        (r.index < this.count ||
          (r.index === paceIndex && this.pace > 0) ||
          (r.index === replayIndex && !!this.replay && at === 0))
    }
    for (const r of this.riders) this.place(course, r)
  }
  private place(course: Course, r: Companion) {
    r.previous = r.distance
    r.holdUntil = this.time
    r.lean = r.steering = r.drift = 0
    r.previousOffset = r.offset = laneOffset(
      r,
      ridingWidth(course, r.distance),
      r.distance - this.player,
      this.riders,
    )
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
    this.player = this.previousPlayer = at
    this.tickDuration = 0
    for (const r of this.riders) {
      if (r.index === replayIndex) continue
      const enabled = r.index < count || (r.index === paceIndex && pace > 0)
      if (enabled && (!r.active || regroup)) {
        r.distance = at + starts[r.index]
        r.speed = speed
        this.place(course, r)
      }
      r.active = enabled && r.distance < course.length
    }
  }
  setReplay(activity: Activity | undefined, course: Course, time: number) {
    this.replay = activity
    this.updateReplay(course, time)
    this.place(course, this.riders[replayIndex])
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
  syncRace(course: Course, seconds: number, me: Racer, riders: Racer[]) {
    this.tickDuration = seconds - this.time
    this.time = seconds
    this.previousPlayer = this.player
    this.player = me.distance
    // Solo rides only allocate the five traffic, pacer and replay slots.
    const count = Math.max(...riders.map((p) => p.slot))
    while (this.riders.length < count)
      this.riders.push({ ...this.riders[0], index: this.riders.length, active: false })
    // Keep jerseys and riding lines stable when two riders swap places.
    for (const p of riders) {
      if (p.slot === me.slot) continue
      const r = this.riders[p.slot < me.slot ? p.slot : p.slot - 1]
      r.previous = r.active ? r.distance : p.distance
      r.distance = p.distance
      const width = ridingWidth(course, p.distance)
      const offset =
        (count <= 4
          ? [0.035, -0.16, -0.35, 0.4]
          : [0.03, -0.16, -0.35, 0.415, -0.065, 0.125, -0.255, 0.32, -0.445])[r.index] * width
      r.previousOffset = r.active ? r.offset : offset
      r.offset = offset
      r.active = !p.left && p.finish === null
      r.speed = p.speed
      r.rpm = p.rpm
    }
  }
  advance(course: Course, time: number, player: number, kg: number) {
    if (time <= this.time) return
    this.previousPlayer = this.player
    this.tickDuration = time - this.time
    const playerSpeed = (player - this.player) / this.tickDuration
    for (const r of this.riders) {
      r.previous = r.distance
      r.previousOffset = r.offset
    }
    // Use the ride clock so pauses and slow render frames cannot create drift.
    while (this.time < time) {
      const dt = Math.min(0.05, time - this.time)
      this.time += dt
      this.player += playerSpeed * dt
      for (const r of this.riders) {
        const i = r.index
        if (!r.active || i === replayIndex) continue
        const pacer = i === paceIndex
        const watts = pacer
          ? this.pace
          : [125, 164, 255][i] * (1 + 0.12 * Math.sin(this.time * 0.13 + i))
        const p = sample(course, r.distance)
        r.speed = roadSpeed(r.speed, p, watts, pacer ? kg : [71, 78, 68][i], dt, course)
        r.distance += r.speed * dt
        r.rpm =
          r.speed < 0.1 || r.speed > 16
            ? 0
            : clamp(58 + 0.1 * watts + Math.sin(this.time * 0.39 + i) * 4, 55, 105)
        // Reuse distant traffic out of sight. The pacer never teleports.
        if (!pacer) {
          const gap = r.distance - this.player
          if (gap < -20 || gap > 136) {
            r.distance = this.player + (gap > 136 && this.player > 35 ? -15 - i : 90 + 9 * i)
            this.place(course, r)
          }
        }
        if (r.distance >= course.length) r.active = false
      }
      const ghost = this.riders[replayIndex]
      const before = ghost.distance
      this.updateReplay(course, this.time)
      ghost.speed = (ghost.distance - before) / dt
      for (const r of this.riders) {
        if (r.active) steer(course, r, this.riders, this.player, playerSpeed, this.time, dt)
      }
    }
    this.player = player
  }
}

// A road may change width in discrete steps. Taper the riding lines on
// both approaches, never extending beyond the narrower edge. Keep road
// geometry, distance, grade and the recorded activity untouched.
const widths = new WeakMap<Course, Float32Array>()
const taper = 0.07 // metres of usable width per metre along the road
export function ridingWidth(course: Course, s: number) {
  const p = course.points
  let w = widths.get(course)
  if (!w) {
    w = Float32Array.from(p, (point) => Math.min(6.2, point.width))
    for (let i = 1; i < p.length; i++)
      w[i] = Math.min(w[i], w[i - 1] + taper * (p[i].s - p[i - 1].s))
    for (let i = p.length - 2; i >= 0; i--)
      w[i] = Math.min(w[i], w[i + 1] + taper * (p[i + 1].s - p[i].s))
    widths.set(course, w)
  }
  let a = 0,
    b = p.length - 1
  while (b - a > 1) {
    const m = (a + b) >> 1
    if (p[m].s <= s) a = m
    else b = m
  }
  return w[a] + (w[b] - w[a]) * clamp((s - p[a].s) / (p[b].s - p[a].s), 0, 1)
}

// The slow rider holds the outside line. A rider only needs to make room for
// the neighbouring line to their right. Passing a whole group should be one
// continuous manoeuvre, without a sideways twitch between each pair of bikes.
const cruise = [0.395, 0.035, -0.08, 0.17, -0.235]
const passing = [0.395, -0.09, -0.235, 0.055, -0.38]
const neighbour = [-1, paceIndex, 1, -1, 2]

function clearance(r: Companion, gap: number, riders: Companion[], playerSpeed: number) {
  const other = riders[neighbour[r.index]]
  if (other && !other.active) return Infinity
  const delta = other ? other.distance - r.distance : -gap
  const closing = Math.sign(delta) * (r.speed - (other?.speed ?? playerSpeed))
  return Math.abs(delta) - clamp(closing, 0, 15) * 3
}

export function laneOffset(
  r: Companion,
  width: number,
  gap: number,
  riders: Companion[],
  playerSpeed = 0,
  held = false,
) {
  const d = held ? 0 : clearance(r, gap, riders, playerSpeed)
  // On a narrow path hold a stable line even between passes.
  const t = clamp(Math.max((11 - d) / 6, (5.5 - width) / 2.1), 0, 1)
  const lane = cruise[r.index] + (passing[r.index] - cruise[r.index]) * t * t * (3 - 2 * t)
  return Math.min(2.15, Math.min(width, 6.2) * lane)
}

function steer(
  course: Course,
  r: Companion,
  riders: Companion[],
  player: number,
  playerSpeed: number,
  time: number,
  dt: number,
) {
  const gap = r.distance - player
  if (clearance(r, gap, riders, playerSpeed) < 5) r.holdUntil = time + 1.3
  // Start tucking in before a path narrows. Do not chase each individual
  // width sample at road/trail transitions.
  const localWidth = sample(course, r.distance).width
  const width = ridingWidth(course, r.distance + r.speed)
  const target = laneOffset(r, width, gap, riders, playerSpeed, time < r.holdUntil)
  // Critically damped steering with a speed-dependent heading limit.
  const limit = Math.min(0.55, r.speed * 0.13)
  const acceleration = clamp(4 * (target - r.offset) - 4 * r.drift, -0.72, 0.72)
  const velocity = clamp(r.drift + dt * acceleration, -limit, limit)
  const edge = Math.max(0, localWidth * 0.5 - 0.32)
  r.offset = clamp(r.offset + velocity * dt, -edge, edge)
  const moving = clamp(r.speed / 1.5, 0, 1)
  const lean = Math.atan((velocity - r.drift) / (dt * 9.81)) * moving
  r.lean += (lean - r.lean) * (1 - Math.exp(-dt * 8))
  r.steering = Math.atan2(velocity, Math.max(r.speed, 0.5))
  r.drift = velocity
}
