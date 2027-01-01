import type { Frame } from '../src/display.ts'
import { RidingPose, effortRatio } from '../src/cycling.ts'
import { Ride } from '../src/ride.ts'
import { clamp, sample, type Course } from '../src/world.ts'

export class Session {
  ride: Ride
  watts = 180
  paused = false
  firstPerson = false
  angle = 0
  posture = new RidingPose()
  constructor(course: Course, start = 0) {
    this.ride = new Ride(course)
    this.ride.distance = clamp(start, 0, course.length)
  }
  get finished() {
    return this.ride.distance >= this.ride.route.length
  }
  key(code: string) {
    if (code === 'Space') this.paused = !this.paused
    if (code === 'KeyC') this.firstPerson = !this.firstPerson
    if (code === 'ArrowUp' || code === 'ArrowDown')
      this.watts = clamp(this.watts + (code === 'ArrowUp' ? 20 : -20), 0, 1200)
    if (['KeyR', 'End', 'PageUp', 'PageDown', 'ArrowLeft', 'ArrowRight'].includes(code)) {
      const { route, distance } = this.ride
      this.ride = new Ride(route)
      const positions: Record<string, number> = {
        KeyR: 0,
        End: route.length - 1000,
        PageUp: distance + 1000,
        PageDown: distance - 1000,
        ArrowRight: distance + 100,
        ArrowLeft: distance - 100,
      }
      this.ride.distance = clamp(positions[code], 0, route.length)
      this.angle = 0
      this.posture = new RidingPose()
    }
  }
  frame?: Frame
  // In display mode all distances (including scrubbing and race corrections)
  // come from the controller. The native window only animates the crank.
  follow(frame: Frame, seconds: number) {
    this.frame = frame
    this.ride.distance = clamp(frame.distance, 0, this.ride.route.length)
    this.ride.speed = frame.speed
    this.watts = frame.watts
    this.paused = !frame.running
    this.firstPerson = frame.camera === 1
    if (frame.running) this.animate(clamp(seconds, 0, 0.2), frame.rpm, frame.effort)
  }
  private animate(dt: number, rpm: number, effort = effortRatio(this.watts)) {
    this.angle += (dt * rpm * Math.PI) / 30
    const { route, distance, speed } = this.ride
    this.posture.update(dt, effort, rpm, speed, sample(route, distance).grade)
  }
  tick(seconds: number) {
    if (this.paused || this.finished) return
    const dt = clamp(seconds, 0, 0.2)
    const cadence = this.watts ? clamp(60 + this.watts / 8, 60, 110) : 0
    this.ride.tick(dt, this.watts, cadence, 75)
    this.animate(dt, cadence)
  }
}
