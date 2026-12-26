import * as T from 'three'
const { sin, cos } = Math
const crown = new T.TextureLoader().load('/art/crowns.webp')
crown.colorSpace = T.SRGBColorSpace
const bark = new T.TextureLoader().load('/art/rocky_terrain_03.jpg')
bark.wrapS = bark.wrapT = T.RepeatWrapping
bark.colorSpace = T.SRGBColorSpace

class ForestBatch {
  points: number[] = []
  uv: number[] = []
  colors: number[] = []
  faces: number[] = []
  add(p: T.Vector3, c: T.Color, light: number, u: number, v: number) {
    this.points.push(p.x, p.y, p.z)
    this.colors.push(c.r * light, c.g * light, c.b * light)
    this.uv.push(u, v)
  }
  mesh(leaves: boolean) {
    const g = new T.BufferGeometry()
    g.setAttribute('position', new T.Float32BufferAttribute(this.points, 3))
    g.setAttribute('uv', new T.Float32BufferAttribute(this.uv, 2))
    g.setAttribute('color', new T.Float32BufferAttribute(this.colors, 3))
    g.setIndex(this.faces)
    if (!leaves) g.computeVertexNormals()
    const m = leaves
      ? new T.MeshBasicMaterial({
          map: crown,
          side: T.DoubleSide,
          alphaTest: 0.33,
          vertexColors: true,
        })
      : new T.MeshLambertMaterial({ map: bark, side: T.DoubleSide, vertexColors: true })
    const mesh = new T.Mesh(g, m)
    mesh.receiveShadow = !leaves
    mesh.castShadow = true
    return mesh
  }
}

// Use solid tapering branches near the rider, plus small foliage clusters
// at varying depths. Each stretch shares two draw calls for the whole stand.
export class RoadsideTrees {
  wood = new ForestBatch()
  canopy = new ForestBatch()
  private branch(
    start: T.Vector3,
    end: T.Vector3,
    r0: number,
    r1: number,
    color: T.Color,
    sides: number,
  ) {
    const batch = this.wood,
      base = batch.points.length / 3
    const axis = end.clone().sub(start)
    const span = axis.length()
    const u = new T.Vector3(-axis.y, axis.x, 0).normalize()
    const v = new T.Vector3().crossVectors(axis, u).normalize()
    const q = new T.Vector3()
    for (let i = 0; i <= sides; i++) {
      const theta = (2 * Math.PI * i) / sides
      const radial = q.copy(u).multiplyScalar(cos(theta)).addScaledVector(v, sin(theta))
      const top = end.clone().addScaledVector(radial, r1)
      batch.add(radial.multiplyScalar(r0).add(start), color, 0.56, 0, i / sides)
      batch.add(top, color, 1, span * 0.37, i / sides)
      if (i) {
        const j = base + i * 2
        batch.faces.push(j - 2, j, j - 1, j - 1, j, j + 1)
      }
    }
  }
  private spray(
    center: T.Vector3,
    size: number,
    angle: number,
    slot: number,
    shade: T.Color,
    aspect: number,
  ) {
    const batch = this.canopy
    for (let n = 0; n < 2; n++) {
      const a = angle + Math.PI * 0.5 * n
      const across = new T.Vector3(cos(a), n ? 0.15 : -0.12, sin(a)).multiplyScalar(size * 0.54)
      const up = new T.Vector3(-sin(a) * 0.32, aspect, cos(a) * 0.32).multiplyScalar(size * 0.55)
      const i = batch.points.length / 3
      for (const dx of [-1, 1])
        for (const dy of [-1, 1]) {
          const point = center.clone().addScaledVector(across, dx).addScaledVector(up, dy)
          batch.add(
            point,
            shade,
            dy === 1 ? 1.21 : 0.52,
            (slot + 0.5 + dx * 0.49) * 0.25,
            0.5 + dy * 0.49,
          )
        }
      batch.faces.push(i, i + 1, i + 2, i + 2, i + 1, i + 3)
    }
  }
  tree(p: T.Vector3, h: number, w: number, angle: number, tint: T.Color, pine: boolean) {
    const slot = pine ? 3 : Math.floor(angle * 71) % 3
    const wood = new T.Color(pine ? '#c1b7ac' : slot === 1 ? '#fff0d5' : '#cfbfa6')
    const width = Math.min(w, h * 0.84) * (0.93 + 0.07 * sin(angle * 21))
    const radius = Math.min(0.315, (0.0135 + 0.003 * cos(7 * angle)) * h, width * 0.049)
    const lean = new T.Vector3(cos(angle * 9), 0, sin(angle * 9)).multiplyScalar(
      width * (pine ? 0.052 : 0.165),
    )
    const at = (t: number) =>
      p
        .clone()
        .addScaledVector(lean, t)
        .add(new T.Vector3(0, h * t, 0))
    const crotch = pine ? 0.125 + 0.065 * sin(6 * angle) : 0.285 + 0.128 * sin(angle * 4)
    this.branch(at(-0.04), at(0.056), radius * 1.65, radius, wood, 7)
    this.branch(at(0.054), at(crotch + 0.025), radius, radius * 0.74, wood, 7)
    this.branch(at(crotch), at(0.91), radius * 0.75, radius * 0.13, wood, 5)
    const count = pine ? 17 : 11
    const shade = tint.clone().multiplyScalar(pine ? 2.17 : 1.6)
    shade.multiply(new T.Color(pine ? '#d0e4ff' : slot === 0 ? '#f9ebcd' : '#f7fffb'))
    if (!pine && sin(angle * 24) > 0.784) shade.multiply(new T.Color(3.6, 0.55, 0.28))
    for (let j = 0; j < count; j++) {
      const f = j / count,
        a = j * 2.4 + angle * 14
      const offset = pine ? 0.219 * (1 - f) + 0.028 : 0.155 + 0.126 * sin(f * Math.PI)
      const height01 = crotch + f * (0.89 - crotch)
      const limb = at(height01)
      const tip = limb
        .clone()
        .add(
          new T.Vector3(
            cos(a) * width * offset,
            h * (pine ? 0.036 : 0.12 + 0.04 * sin(a * 4)),
            sin(a) * width * offset,
          ),
        )
      const length = pine ? 1 - 0.711 * f : 0.59 - 0.17 * f
      this.branch(limb, tip, radius * (0.37 - 0.21 * f), radius * 0.085, wood, 3)
      const light = 0.575 + f * 0.57 + 0.21 * cos(a * 3)
      this.spray(
        tip,
        width * length,
        a + angle,
        slot,
        shade.clone().multiplyScalar(light),
        pine ? 0.81 : 1.12,
      )
    }
    this.spray(at(0.93), width * (pine ? 0.33 : 0.46), angle, slot, shade, pine ? 1.65 : 0.86)
  }
  build(g: T.Group) {
    if (this.wood.faces.length) g.add(this.wood.mesh(false), this.canopy.mesh(true))
  }
}
