import { cornerSpeed } from './corners.ts'
import type { Racer } from './race-course.ts'
import { clamp, locate, sample, type Sample, type Course } from './world.ts'
import type { RidePhoto } from './photos.ts'

// The right pedal's share of power. Some meters do not say which side they
// report, in which case `right` is false and the side is unknown.
export type Balance = { percent: number; right: boolean }
export type RecordPoint = {
  t: number
  watts: number
  rpm: number
  bpm?: number
  speed: number
  distance: number
  height: number
  grade?: number
  lat?: number
  lon?: number
  balance?: Balance
  // ERG target, in watts.
  target?: number
}
type Extra = Pick<RecordPoint, 'balance' | 'target'>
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

const rolling = (p: Sample) => (p.gravel ? 0.011 : 0.004)

// Estimated drag area in m². Blend postures so crossing a grade or power
// threshold never switches the entire aerodynamic load in one physics tick.
function dragArea(speed: number, grade: number, wattsPerKg: number) {
  const standing = clamp((grade - 4) / 5, 0, 1) * clamp((wattsPerKg - 2) / 2, 0, 1)
  const tuck = clamp((-grade - 2) / 4, 0, 1) * clamp((speed - 11) / 6, 0, 1)
  return 0.335 + 0.115 * standing - 0.065 * tuck
}

export function roadSpeed(
  speed: number,
  p: Sample,
  watts: number,
  kg: number,
  step: number,
  course?: Course,
) {
  const mass = kg + 9
  // Keep torque available for low gears on steep climbs.
  const drive = (0.97 * watts) / Math.max(speed, 1)
  const air = 0.5 * 1.225 * dragArea(speed, p.grade, watts / kg) * speed ** 2
  // Grade is tan(theta). Project weight onto and along the road.
  const slope = p.grade / 100
  const normal = (mass * 9.81) / Math.hypot(1, slope)
  const resistance = normal * rolling(p)
  const acceleration = (drive - air - resistance - normal * slope) / mass
  const next = clamp(speed + clamp(acceleration, -6, 3) * step, 0, 32)
  if (!course) return next
  const limit = cornerSpeed(course, p.s + next * step)
  return Math.max(speed - 6 * step, Math.min(next, limit))
}

// Virtual gears for a trainer with a single cog. The neutral gear sends the
// road grade unchanged. Other gears scale the road's force by the gear ratio,
// then find the grade that produces it at the flywheel's own speed.
export const gears = 24
export const neutralGear = 12
export function gearGrade(p: Sample, speed: number, kg: number, gear: number) {
  const ratio = 1.09 ** (gear - neutralGear)
  // Keep the trainer's reference drag independent of the virtual rider's posture.
  const wind = (0.205 * speed ** 2) / ((kg + 9) * 9.81)
  const force = rolling(p) + p.grade / 100 + wind
  return 100 * (force * ratio - rolling(p) - wind / ratio ** 2)
}

export class Ride {
  distance = 0
  gain = 0
  speed = 0
  time = 0
  work = 0
  // Seconds rolling without power.
  idle = 0
  private peakPower = 0
  private peakSpeed = 0
  private latest?: Pick<RecordPoint, 'watts' | 'rpm' | 'bpm'> & { extra?: Extra }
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
  // `flat` ignores the route's grade, for ERG rides where power is already set.
  tick(
    dt: number,
    watts: number,
    rpm: number,
    kg: number,
    bpm?: number,
    extra?: Extra,
    flat = false,
  ) {
    // The physics loop can see a short sprint between one-second FIT records.
    this.peakPower = Math.max(this.peakPower, watts)
    this.latest = { watts, rpm, bpm, extra }
    if (!this.id) {
      this.id = crypto.randomUUID()
      this.start = Date.now()
      this.log(watts, rpm, bpm, extra)
    }
    while (dt > 0 && this.distance < this.route.length) {
      const step = Math.min(0.05, dt)
      const p = sample(this.route, this.distance)
      // The clock follows the bike. It starts with the first pedal stroke and
      // stops at a standstill, so waiting never lowers the averages.
      if (!this.speed && !watts) break
      this.idle = watts ? 0 : this.idle + step
      this.speed = roadSpeed(this.speed, flat ? { ...p, grade: 0 } : p, watts, kg, step, this.route)
      // A rider who stops pedaling brakes, except downhill. Rolling to a halt on
      // a flat road would take two minutes.
      if (this.idle > 5 && (flat || p.grade > -1)) this.speed = Math.max(0, this.speed - 1.5 * step)
      if (!this.speed) break
      if (!this.time) this.start = Date.now()
      this.peakSpeed = Math.max(this.peakSpeed, this.speed)
      this.distance = Math.min(this.route.length, this.distance + this.speed * step)
      this.gain += Math.max(0, sample(this.route, this.distance).y - p.y)
      this.time += step
      this.work += watts * step
      dt -= step
      if (this.time >= this.points.length) this.log(watts, rpm, bpm, extra)
    }
  }
  syncRace(p: Racer, elapsed: number, bpm?: number, extra?: Extra) {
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
    this.latest = { watts: p.watts, rpm: p.rpm, bpm, extra }
    while (this.time >= this.points.length) this.log(p.watts, p.rpm, bpm, extra)
  }
  log(watts: number, rpm: number, bpm?: number, extra?: Extra) {
    const p = sample(this.route, this.distance)
    const [lon, lat] = locate(this.route, p)
    this.points.push({
      t: this.points.length,
      watts,
      rpm,
      bpm,
      distance: this.distance,
      height: p.y,
      speed: this.speed,
      grade: p.grade,
      lat,
      lon,
      ...extra,
    })
  }
  finish(): Activity {
    const last = this.points.at(-1)!
    const reading = this.latest ?? last
    if (this.time - last.t > 0.01)
      this.log(reading.watts, reading.rpm, reading.bpm, this.latest?.extra)
    return this.snapshot()
  }
  // The ride so far, without ending it.
  snapshot(): Activity {
    return {
      id: this.id,
      name: this.route.name,
      start: this.start,
      points: this.points.slice(),
      gain: this.gain,
      avg: this.avg,
      peakPower: this.peakPower,
      peakSpeed: this.peakSpeed,
    }
  }
}
