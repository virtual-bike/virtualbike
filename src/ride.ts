import type { Racer } from './race-course.ts'
import { clamp, sample, type Sample, type Course } from './world.ts'
import type { RidePhoto } from './photos.ts'
import { validBpm } from './heart.ts'

export type RecordPoint = {
  t: number
  watts: number
  rpm: number
  bpm?: number
  speed: number
  distance: number
  height: number
}
export type Activity = {
  id: string
  name: string
  start: number
  points: RecordPoint[]
  gain: number
  avg: number
  peakPower?: number
  peakSpeed?: number
  source?: 'Strava' | 'FIT' | 'GPX' | 'TCX'
  hasPower?: boolean
  hasCadence?: boolean
  track?: (number | null)[][]
  photos?: RidePhoto[]
  race?: { place: number; total: number; seconds: number } | null
  stravaId?: string
}

const air = 0.205
const rolling = (p: Sample) => (p.gravel ? 0.011 : 0.004)
export function roadSpeed(speed: number, p: Sample, watts: number, kg: number, step: number) {
  const mass = kg + 9
  // Allow low gears on climbs. A 2.6 m/s floor capped the available
  // torque below gravity at ordinary power on a 10% slope.
  const drive = (0.97 * watts) / Math.max(speed, 1)
  const drag = air * speed ** 2 + mass * 9.81 * (rolling(p) + p.grade / 100)
  return clamp(speed + clamp((drive - drag) / mass, -6, 3) * step, 0, 32)
}

// Virtual gears for a trainer with a single cog. The neutral gear sends the
// road grade unchanged. Other gears scale the road's force by the gear ratio,
// then find the grade that produces it at the flywheel's own speed.
export const gears = 24
export const neutralGear = 12
export function gearGrade(p: Sample, speed: number, kg: number, gear: number) {
  const ratio = 1.09 ** (gear - neutralGear)
  const wind = (air * speed ** 2) / ((kg + 9) * 9.81)
  const force = rolling(p) + p.grade / 100 + wind
  return 100 * (force * ratio - rolling(p) - wind / ratio ** 2)
}

export class Ride {
  distance = 0
  gain = 0
  speed = 0
  time = 0
  work = 0
  private peakPower = 0
  private peakSpeed = 0
  private latest?: Pick<RecordPoint, 'watts' | 'rpm' | 'bpm'>
  points: RecordPoint[] = []
  start = 0
  id = ''
  route: Course
  constructor(c: Course) {
    this.route = c
  }
  get avg() {
    return Math.round(this.work / (this.time || 1))
  }
  tick(dt: number, watts: number, rpm: number, kg: number, bpm?: number) {
    // The physics loop can see a short sprint between one-second FIT records.
    this.peakPower = Math.max(this.peakPower, watts)
    this.latest = { watts, rpm, bpm }
    if (!this.id) {
      this.id = crypto.randomUUID()
      this.start = Date.now()
      this.log(watts, rpm, bpm)
    }
    while (dt > 0 && this.distance < this.route.length) {
      const step = Math.min(0.05, dt)
      const p = sample(this.route, this.distance)
      this.speed = roadSpeed(this.speed, p, watts, kg, step)
      this.peakSpeed = Math.max(this.peakSpeed, this.speed)
      this.distance = Math.min(this.route.length, this.distance + this.speed * step)
      this.gain += Math.max(0, sample(this.route, this.distance).y - p.y)
      this.time += step
      this.work += watts * step
      dt -= step
      if (this.time >= this.points.length) this.log(watts, rpm, bpm)
    }
  }
  syncRace(p: Racer, elapsed: number, bpm?: number) {
    // The server owns distance and elapsed time, including pauses. Heart rate
    // is sampled locally and never travels over the race connection.
    if (!this.id) {
      this.id = crypto.randomUUID()
      this.start = Date.now() - Math.round(elapsed * 1000)
    }
    this.distance = p.distance
    this.time = p.finish ?? elapsed
    this.speed = p.speed
    this.gain = p.gain
    this.work = p.work
    this.peakPower = Math.max(this.peakPower, p.watts)
    this.peakSpeed = Math.max(this.peakSpeed, p.speed)
    this.latest = { watts: p.watts, rpm: p.rpm, bpm }
    while (this.time >= this.points.length) this.log(p.watts, p.rpm, bpm)
  }
  log(watts: number, rpm: number, bpm?: number) {
    this.points.push({
      t: this.points.length,
      watts,
      rpm,
      bpm,
      distance: this.distance,
      height: sample(this.route, this.distance).y,
      speed: this.speed,
    })
  }
  finish(): Activity {
    const last = this.points.at(-1)!
    const reading = this.latest ?? last
    if (this.time - last.t > 0.01) this.log(reading.watts, reading.rpm, reading.bpm)
    return {
      id: this.id,
      name: this.route.name,
      start: this.start,
      points: this.points,
      gain: this.gain,
      avg: this.avg,
      peakPower: this.peakPower,
      peakSpeed: this.peakSpeed,
    }
  }
}
const epoch = 631065600
export function crc(data: Uint8Array) {
  let value = 0
  for (const byte of data) {
    value ^= byte
    for (let b = 0; b < 8; b++) value = value & 1 ? (value >>> 1) ^ 0xa001 : value >>> 1
  }
  return value
}
// FIT little-endian message definitions. No virtual locations are sent as real GPS.
export function encodeFit(activity: Activity) {
  const parts: number[] = []
  const u16 = (v: number) => parts.push(v & 255, (v >> 8) & 255)
  const u32 = (v: number) => {
    u16(v)
    u16(v >>> 16)
  }
  const U8 = 2,
    U16 = 132,
    U32 = 134,
    Enum = 0
  function define(id: number, msg: number, fields: number[][]) {
    parts.push(64 + id, 0, 0)
    u16(msg)
    parts.push(fields.length)
    for (const [field, type] of fields)
      parts.push(field, type >= U32 ? 4 : type === U16 ? 2 : 1, type)
    return (...values: number[]) => {
      parts.push(id)
      fields.forEach(([, type], i) => {
        const value = Math.round(values[i])
        if (type >= U32) u32(value)
        else if (type === U16) u16(value)
        else parts.push(value)
      })
    }
  }
  const { points } = activity,
    start = Math.floor(activity.start / 1000) - epoch,
    last = points.at(-1)!,
    end = start + last.t
  const stamp = [253, U32]
  define(0, 0, [
    [0, Enum],
    [1, U16],
    [2, U16],
    [3, 140],
    [4, U32],
  ])(4, 255, 1, (activity.start % 4294967294) + 1, start)
  const event = define(1, 21, [stamp, [0, Enum], [1, Enum]])
  event(start, 0, 0)
  const heart = points.some((p) => validBpm(p.bpm))
  const record = define(2, 20, [
    stamp,
    [5, U32],
    [6, U16],
    [2, U16],
    [7, U16],
    [4, U8],
    ...(heart ? [[3, U8]] : []),
  ])
  for (const p of points)
    record(
      start + p.t,
      p.distance * 100,
      p.speed * 1000,
      clamp((p.height + 500) * 5, 0, 65534),
      p.watts,
      clamp(p.rpm, 0, 254),
      validBpm(p.bpm) ? p.bpm : 255,
    )
  event(end, 0, 4)
  const common = [stamp, [0, Enum], [1, Enum], [2, U32], [7, U32], [8, U32], [9, U32]]
  const totals = [start, last.t * 1000, last.t * 1000, last.distance * 100]
  define(3, 19, [...common, [19, U16], [21, U16], [25, Enum], [254, U16]])(
    end,
    9,
    1,
    ...totals,
    activity.avg,
    activity.gain,
    2,
    0,
  )
  define(4, 18, [
    ...common,
    [5, Enum],
    [6, Enum],
    [20, U16],
    [22, U16],
    [25, U16],
    [26, U16],
    [254, U16],
  ])(end, 8, 1, ...totals, 2, 58, activity.avg, activity.gain, 0, 1, 0)
  define(5, 34, [stamp, [0, U32], [1, U16], [2, Enum], [3, Enum], [4, Enum]])(
    end,
    last.t * 1000,
    1,
    0,
    26,
    1,
  )
  const data = new Uint8Array(parts.length + 16),
    view = new DataView(data.buffer)
  data.set([14, 16, 0, 8, 0, 0, 0, 0, 46, 70, 73, 84])
  view.setUint32(4, parts.length, true)
  view.setUint16(12, crc(data.subarray(0, 12)), true)
  data.set(parts, 14)
  view.setUint16(data.length - 2, crc(data.subarray(0, -2)), true)
  return data
}
