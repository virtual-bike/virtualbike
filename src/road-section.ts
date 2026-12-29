import { Vector3 } from 'three'
import { sample, direction, type Course } from './world.ts'

export function section(c: Course, s: number) {
  const p = sample(c, s),
    a = direction(c, p.s, 7),
    dx = Math.cos(a),
    dz = Math.sin(a),
    extra = s - p.s
  const pos = (offset: number, h = 0) =>
    new Vector3(
      p.x + offset * dx + extra * dz,
      p.y + h + (extra * p.grade) / 100,
      p.z + offset * dz - extra * dx,
    )
  return { pos, w: p.width / 2, s, gravel: p.gravel }
}
