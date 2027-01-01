import { clamp } from './world.ts'

export const bikeColors = [
  ['Midnight blue', '#203758'],
  ['Racing red', '#e72b37'],
  ['Tangerine', '#ff681e'],
  ['Lime', '#bcf234'],
  ['Lagoon', '#16c6c2'],
  ['Cobalt', '#3375ff'],
  ['Orchid', '#bc78ff'],
  ['Pearl white', '#f5f5ec'],
] as const

export function bikeColor(value?: string | null) {
  return value && /^#[0-9a-f]{6}$/i.test(value) ? value.toLowerCase() : bikeColors[0][1]
}

// The display needs relative effort, not the rider's profile. With no FTP,
// use body weight to scale the animation only. Never feed this into physics.
export function effortRatio(watts: number, ftp = 0, kg = 75) {
  return watts / (ftp >= 50 && ftp <= 600 ? ftp : 3.2 * clamp(kg, 30, 220))
}

function blend(value: number, low: number, high: number) {
  const t = clamp((value - low) / (high - low), 0, 1)
  return t * t * (3 - 2 * t)
}

export class RidingPose {
  standing = 0
  tuck = 0

  // Speeds are m/s and grades are percent. Blend in time, independently of
  // the render rate. A sprint takes priority over the downhill position.
  update(dt: number, effort: number, rpm: number, speed: number, grade: number) {
    const climb = blend(grade, 3, 10)
    const stand = blend(effort + 0.24 * climb, 1.12, 1.42) * blend(rpm, 10, 40)
    const tuck = blend(-grade, 2, 5) * blend(speed, 6, 11) * (1 - stand)
    const response = 1 - Math.exp(-dt / 0.42)
    this.standing += response * (stand - this.standing)
    this.tuck += response * (tuck - this.tuck)
  }
}
