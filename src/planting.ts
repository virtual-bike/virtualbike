import * as T from 'three'

// Absolute 1 m cells keep plants stable when the renderer splits a route into
// different chunks. Smooth fields describe clearings and local plant colonies.
function hash(x: number) {
  let a = Math.imul(x ^ (x >>> 16), 0x21f0aaad)
  a = Math.imul(a ^ (a >>> 15), 0x735a2d97)
  return ((a ^ (a >>> 15)) >>> 0) / 4294967296
}
export function habitat(s: number, side: number, scale: number, seed: number) {
  const x = s / scale,
    i = Math.floor(x),
    f = x - i
  const key = i + side * 32839 + seed * 1987
  const a = hash(key)
  return a + (hash(key + 1) - a) * f * f * (3 - 2 * f)
}

// Slots follow the atlas order documented in docs/landscape-credits.md.
const aspect = [2.55, 0.77, 2.24, 1.72, 1.8, 1.46, 2.28, 1.5]
type Spawn = (
  s: number,
  d: number,
  slot: number,
  h: number,
  w: number,
  angle: number,
  light: number,
) => void
export function scatterVerge(
  start: number,
  end: number,
  side: number,
  reach: number,
  spawn: Spawn,
) {
  if (reach < 0.6) return
  const depth = Math.min(reach, 6)
  for (let i = Math.floor(start); i < end; i++) {
    const cell = Math.imul(i, 18761) + side * 7189
    let seed = cell
    const rng = () => hash(seed++)
    const cover = habitat(i, side, 9, 11) * 0.65 + habitat(i, side, 3.1, 22) * 0.35
    const lush = Math.min(1, Math.max(0, (cover - 0.24) * 1.85))
    const count = Math.floor((0.35 + 22 * lush) * (depth < 2.5 ? 0.71 : 1) + rng())
    const warmth = habitat(i, side, 6.5, 32)
    for (let n = 0; n < count; n++) {
      seed = cell + (n + 1) * 32
      const s = i + rng()
      if (s < start || s >= end) continue
      const d = 0.29 + rng() ** 1.39 * (depth - 0.44)
      const patch = habitat(s + d * 0.78, side, 2.7, 15)
      const field = habitat(s - d * 1.35, side, 4.9, 16)
      const meadow = d > 0.72 && rng() < 0.52
      let slot = rng() < 0.64 ? 0 : 5
      if (meadow) {
        if (field > 0.77) slot = patch > 0.52 ? 3 : 1
        else if (field < 0.23) slot = patch > 0.5 ? 6 : 4
        else if (patch > 0.64) slot = 2
        else if (d > 1.65 && patch < 0.17) slot = 7
      }
      const scale = Math.min(1, 0.18 + d * 0.56) * (depth < 2.5 ? 0.75 : 1)
      const height = (0.25 + 0.24 * lush + 0.18 * patch) * (0.68 + rng() * 0.68) * scale
      const h = slot === 1 ? height * 1.27 : slot === 7 ? height * 1.68 : height
      const w = Math.min(h * aspect[slot] * (0.87 + rng() * 0.39), 1.7 * Math.min(d, reach - d))
      if (w < 0.19) continue
      const light = (0.68 + 0.52 * warmth + rng() * 0.33) * (slot === 6 || slot === 4 ? 0.82 : 1)
      spawn(s, d, slot, h, w, rng() * Math.PI, light)
    }
  }
}

// Vertex colors bake the dark root zone and lighter, sunlit leaf tips.
// All species use solid tapered geometry without cutout textures.
class Foliage {
  xyz: number[] = []
  rgb: number[] = []
  indices: number[] = []
  point(x: number, y: number, z: number, c: T.Color, f: number) {
    this.xyz.push(x, y, z)
    this.rgb.push(c.r * f, c.g * f, c.b * f)
  }
  leaf(
    x: number,
    y: number,
    z: number,
    a: number,
    span: number,
    rise: number,
    bend: number,
    r: number,
    c: T.Color,
    light: number,
  ) {
    const dx = Math.cos(a),
      dz = Math.sin(a)
    const j = this.xyz.length / 3
    this.point(x - dz * r * 0.36, y, z + dx * r * 0.36, c, 0.28 * light)
    this.point(x + dz * r * 0.36, y, z - dx * r * 0.36, c, 0.28 * light)
    const top = y + 0.56 * rise + bend
    this.point(x + dx * span * 0.42 - dz * r, top, z + dz * span * 0.42 + dx * r, c, 0.84 * light)
    this.point(x + dx * span * 0.42 + dz * r, top, z + dz * span * 0.42 - dx * r, c, 0.64 * light)
    this.point(x + dx * span, y + rise, z + dz * span, c, 1.06 * light)
    this.indices.push(j, j + 1, j + 2, j + 2, j + 1, j + 3, j + 2, j + 3, j + 4)
  }
  geometry() {
    const g = new T.BufferGeometry()
    g.setAttribute('position', new T.Float32BufferAttribute(this.xyz, 3))
    g.setAttribute('color', new T.Float32BufferAttribute(this.rgb, 3))
    g.setIndex(this.indices)
    g.computeVertexNormals()
    return g
  }
}
const grass = new Foliage()
for (let i = 0; i < 12; i++) {
  const a = i * 2.4,
    radius = hash(i + 53) * 0.25
  const h = 0.42 + hash(i + 30) * 0.53 - radius * 0.65
  grass.leaf(
    Math.cos(a) * radius,
    -0.1,
    Math.sin(a) * radius,
    a,
    0.13 + hash(i + 11) * 0.15,
    h,
    0.11,
    0.009 + hash(i + 4) * 0.013,
    new T.Color(i % 5 ? '#798f43' : '#a59559'),
    0.62 + hash(i + 32) * 0.51,
  )
}
const grassShape = grass.geometry()
const bracken = new T.Color('#869446'),
  juniper = new T.Color('#53713b'),
  heather = new T.Color('#9564a9'),
  daisy = new T.Color('#e4dbb8')

function flower(daisies: boolean) {
  const m = new Foliage()
  const c = daisies ? daisy : heather
  for (let i = 0; i < 3; i++) {
    const angle = 2.4 * i,
      dx = Math.cos(angle),
      dz = Math.sin(angle)
    const rise = 0.68 + 0.13 * i,
      span = 0.08 + 0.04 * i
    m.leaf(0, -0.04, 0, angle, span, rise, 0, 0.008, bracken, 1)
    const n = daisies ? 4 : 7
    for (let j = 0; j < n; j++) {
      const t = daisies ? 0.99 : 0.72 + 0.043 * j
      m.leaf(
        dx * span * (t - 0.16 * (1 - t)),
        -0.04 + rise * (t + 0.12 * (1 - t)),
        dz * span * (t - 0.16 * (1 - t)),
        angle + 2.4 * j,
        0.044,
        0.05,
        0.014,
        0.021,
        c,
        1.25,
      )
    }
  }
  return m.geometry()
}
function thicket(fern: boolean) {
  const m = new Foliage()
  const count = fern ? 5 : 9
  const green = fern ? bracken : juniper
  for (let k = 0; k < count; k++) {
    const angle = 2.4 * k,
      dx = Math.cos(angle),
      dz = Math.sin(angle)
    const spread = 0.54 + 0.46 * Math.sin(k * 13)
    const span = 0.09 + 0.26 * spread,
      rise = 1 - 0.58 * spread
    const bend = fern ? 0.24 : 0.11
    m.leaf(0, -0.06, 0, angle, span, rise, bend, fern ? 0.012 : 0.041, green, 1)
    // Opposing leaflets follow both segments of the curved central stem.
    for (let j = 1; j <= 5; j++) {
      const f = j / 6,
        b = f < 0.5 ? f * 2 : 2 - f * 2
      const u = f - 0.08 * b,
        v = rise * (f + 0.06 * b) + bend * b - 0.06
      const length = (fern ? 0.14 : 0.22) * (1 - 0.39 * f)
      for (const side of [-1, 1]) {
        m.leaf(
          dx * span * u,
          v,
          dz * span * u,
          angle + side * (1.22 - f * 0.5),
          length,
          length * (fern ? 0.28 : 0.77),
          length * 0.18,
          length * (fern ? 0.22 : 0.42),
          green,
          0.72 + 0.36 * f,
        )
      }
    }
  }
  return m.geometry()
}
const flowers = flower(false),
  daisies = flower(true),
  ferns = thicket(true),
  shrubs = thicket(false)
export const plantModels = [grassShape, flowers, daisies, flowers, ferns, grassShape, ferns, shrubs]
export class GroundCover {
  private batches = new Map<T.BufferGeometry, number[]>()
  add(p: T.Vector3, slot: number, h: number, w: number, a: number, light: number) {
    const shape = plantModels[slot]
    let batch = this.batches.get(shape)
    if (!batch) {
      batch = []
      this.batches.set(shape, batch)
    }
    batch.push(p.x, p.y, p.z, h, w, a, light)
    if (shape === daisies) this.add(p, 0, h * 0.85, w, a, light)
  }
  build(group: T.Group) {
    for (const [model, data] of this.batches) {
      // Each chunk owns its buffers, so unloading one cannot affect its neighbours.
      const material = new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide })
      // Treat a leaf as a translucent blade with a rounded cross section.
      // Keep its sky-facing normal when looking at the reverse side.
      material.onBeforeCompile = (shader) => {
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <normal_fragment_begin>',
          `
          #include <normal_fragment_begin>
          normal=normalize(normal*.39+viewMatrix[1].xyz);
        `,
        )
      }
      const mesh = new T.InstancedMesh(model.clone(), material, data.length / 7)
      const matrix = new T.Matrix4(),
        scale = new T.Vector3(),
        tint = new T.Color()
      for (let i = 0; i < data.length; i += 7) {
        const width = data[i + 4],
          light = data[i + 6]
        matrix
          .makeRotationY(data[i + 5])
          .scale(scale.set(width, data[i + 3], width * 0.81))
          .setPosition(data[i], data[i + 1], data[i + 2])
        mesh.setMatrixAt(i / 7, matrix)
        mesh.setColorAt(i / 7, tint.setRGB(light * 0.92, light * 0.91, light * 0.83))
      }
      mesh.receiveShadow = true
      mesh.userData.range = model === shrubs ? 48 : 34
      mesh.computeBoundingBox()
      mesh.computeBoundingSphere()
      instances.set(mesh, {
        matrices: Float32Array.from(mesh.instanceMatrix.array),
        colors: Float32Array.from(mesh.instanceColor!.array),
      })
      mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
      mesh.instanceColor!.setUsage(T.DynamicDrawUsage)
      group.add(mesh)
    }
  }
}

// Only upload the visible strip, even when a 120 m chunk straddles the
// rider. Preserve the original world bounds for later visits and jumps.
const instances = new WeakMap<T.InstancedMesh, { matrices: Float32Array; colors: Float32Array }>()
export function selectGroundCover(
  mesh: T.InstancedMesh,
  p: T.Vector3,
  heading: number,
  eco: boolean,
  camera: number,
) {
  const batch = instances.get(mesh)
  if (!batch || !mesh.instanceColor) return
  const { matrices, colors } = batch
  const x = Math.sin(heading),
    z = -Math.cos(heading)
  const radius = mesh.userData.range * (eco ? 0.62 : 1)
  const behind = camera === 3 ? radius : camera === 2 ? 15 : camera === 1 ? 4 : 11
  let count = 0
  for (let i = 0; i < matrices.length; i += 16) {
    const dx = matrices[i + 12] - p.x,
      dz = matrices[i + 14] - p.z
    if (dx * dx + dz * dz > radius * radius || x * dx + z * dz < -behind) continue
    const id = i / 16
    if (eco && id % 2) continue
    for (let j = 0; j < 16; j++) mesh.instanceMatrix.array[count * 16 + j] = matrices[i + j]
    for (let j = 0; j < 3; j++) mesh.instanceColor.array[count * 3 + j] = colors[id * 3 + j]
    count++
  }
  mesh.count = count
  mesh.visible = count > 0
  for (const buffer of [mesh.instanceMatrix, mesh.instanceColor]) {
    buffer.clearUpdateRanges()
    if (count) {
      buffer.addUpdateRange(0, count * buffer.itemSize)
      buffer.needsUpdate = true
    }
  }
}
