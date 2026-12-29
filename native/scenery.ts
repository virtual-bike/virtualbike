import { buildings } from '../src/buildings.ts'
import * as T from 'three/webgpu'
import { section } from '../src/road-section.ts'
import { clamp, sample, type Course } from '../src/world.ts'
import { plantModels, scatterVerge } from '../src/planting.ts'
import {
  bridgeAt,
  gradeTerrain,
  elevation,
  parseTerrain,
  roadIndex,
  type Background,
  type Terrain,
  type RoadIndex,
} from '../src/geography.ts'

export type Relief = Extract<Background, { kind: 'relief' }> & { width: number; height: number }
// The browser shader packs wall families into 32-bay UV bands. Bake a
// repeating bay for native materials and pin non-wall UVs to a white texel.
function siding() {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 256
  const g = canvas.getContext('2d')!
  g.fillStyle = '#ffffff'
  g.fillRect(0, 0, 256, 256)
  g.fillStyle = '#dadada'
  for (let y = 10; y < 256; y += 14) g.fillRect(0, y, 256, 1)
  g.fillStyle = '#565656'
  g.fillRect(48, 42, 160, 154)
  g.fillStyle = '#ebe9da'
  g.fillRect(51, 45, 154, 148)
  const glass = g.createLinearGradient(0, 50, 0, 188)
  glass.addColorStop(0, '#95bddb')
  glass.addColorStop(0.58, '#436a8d')
  glass.addColorStop(1, '#213947')
  g.fillStyle = glass
  for (const x of [57, 130]) {
    g.fillRect(x, 51, 69, 52)
    g.fillRect(x, 107, 69, 80)
  }
  const t = new T.CanvasTexture(canvas)
  t.wrapS = t.wrapT = T.RepeatWrapping
  t.colorSpace = T.SRGBColorSpace
  t.anisotropy = 4
  return t
}
export async function materials(url: (file: string) => string, trees: T.Group[]) {
  async function texture(file: string, linear = false) {
    const t = await new T.TextureLoader().loadAsync(url(file))
    if (!linear) t.colorSpace = T.SRGBColorSpace
    t.wrapS = t.wrapT = T.RepeatWrapping
    t.anisotropy = 8
    return t
  }
  const [tar, normal, grass, canopy] = await Promise.all([
    texture('asphalt_01.jpg'),
    texture('asphalt_01_nor_gl.jpg', true),
    texture('leafy-grass.jpg'),
    texture('canopy.webp'),
  ])
  for (const model of trees) {
    model.updateMatrixWorld(true)
    model.traverse((node) => {
      if (!(node instanceof T.Mesh) || !node.material.alphaTest) return
      const mat = node.material as T.MeshStandardMaterial
      mat.alphaTest = 0.36
      mat.color.multiplyScalar(1.55)
      mat.emissive.setRGB(0.19, 0.26, 0.12)
      mat.emissiveMap = mat.map
    })
  }
  const standard = (p: T.MeshStandardMaterialParameters) => new T.MeshStandardMaterial(p)
  return {
    trees,
    road: standard({
      map: tar,
      normalMap: normal,
      normalScale: new T.Vector2(0.55, 0.55),
      roughness: 0.82,
    }),
    grass: standard({ map: grass, color: 0xd6ebbb }),
    leaf: standard({
      map: canopy,
      emissiveMap: canopy,
      emissive: 0x74775d,
      alphaTest: 0.5,
      side: T.DoubleSide,
    }),
    plants: standard({ vertexColors: true, side: T.DoubleSide }),
    white: standard({ color: 0xe0e1d6 }),
    yellow: standard({ color: 0xeeb635 }),
    water: standard({ color: 0x29627b, metalness: 0.25, roughness: 0.19 }),
    house: standard({ vertexColors: true, side: T.DoubleSide, map: siding() }),
    mountain: new T.MeshBasicMaterial({ vertexColors: true, fog: false, side: T.DoubleSide }),
  }
}
type Palette = Awaited<ReturnType<typeof materials>>

class Surface {
  xyz: number[] = []
  uv: number[] = []
  index: number[] = []
  point(p: T.Vector3, u: number, v: number) {
    this.xyz.push(p.x, p.y, p.z)
    this.uv.push(u, v)
  }
  add(group: T.Group, material: T.Material) {
    if (!this.index.length) return
    const g = new T.BufferGeometry()
    g.setAttribute('position', new T.Float32BufferAttribute(this.xyz, 3))
    g.setAttribute('uv', new T.Float32BufferAttribute(this.uv, 2))
    g.setIndex(this.index)
    g.computeVertexNormals()
    const mesh = new T.Mesh(g, material)
    mesh.receiveShadow = true
    group.add(mesh)
    return mesh
  }
}
function road(c: Course, start: number, end: number, m: Palette) {
  const group = new T.Group()
  const tar = new Surface(),
    white = new Surface(),
    yellow = new Surface(),
    verge = new Surface()
  for (let s = start; s <= end; s++) {
    const { pos, w } = section(c, s)
    function ribbon(surface: Surface, left: number, right: number, height: number, connect = true) {
      const i = surface.xyz.length / 3
      surface.point(pos(left, height), left / 4, s / 4)
      surface.point(pos(right, height), right / 4, s / 4)
      if (s > start && connect) surface.index.push(i - 2, i - 1, i, i, i - 1, i + 1)
    }
    ribbon(tar, -w, w, 0)
    for (const side of [-1, 1]) {
      const mid = (w - 0.22) * side
      const i = white.xyz.length / 3
      white.point(pos(mid - 0.054, 0.012), 0, 0)
      white.point(pos(mid + 0.054, 0.012), 1, 0)
      if (s > start) white.index.push(i - 4, i - 3, i, i, i - 3, i + 1)
    }
    ribbon(yellow, -0.065, 0.065, 0.013, s % 10 < 4)
    if (!c.environment) ribbon(verge, -125, 125, -0.16)
  }
  tar.add(group, m.road)
  white.add(group, m.white)
  yellow.add(group, m.yellow)
  verge.add(group, m.grass)
  return group
}
function release(group: T.Group) {
  group.removeFromParent()
  group.traverse((node) => {
    if (node instanceof T.InstancedMesh) {
      if (node.userData.card) node.geometry.dispose()
      node.dispose()
    } else if (node instanceof T.Mesh) node.geometry.dispose()
  })
}
function ground(t: Terrain, m: Palette, nearest: RoadIndex, level: number) {
  const group = new T.Group(),
    floor = new Surface(),
    shrubs = new Surface(),
    ponds = new Surface()
  for (let i = 0; i < t.heights.length; i++) {
    const x = t.x + (i % t.cols) * t.step,
      z = t.z + Math.floor(i / t.cols) * t.step
    floor.point(new T.Vector3(x, t.heights[i], z), x / 5, z / 5)
    if (t.cover?.[i] === 8 && i % t.cols < t.cols - 1 && i + t.cols < t.heights.length) {
      const k = ponds.xyz.length / 3
      for (const j of [i, i + t.cols, i + t.cols + 1, i + 1]) {
        ponds.point(
          new T.Vector3(
            t.x + (j % t.cols) * t.step,
            t.heights[j] + 0.035,
            t.z + Math.floor(j / t.cols) * t.step,
          ),
          0,
          0,
        )
      }
      ponds.index.push(k, k + 1, k + 2, k, k + 2, k + 3)
    }
    if (i % t.cols && i >= t.cols)
      floor.index.push(i - t.cols - 1, i - 1, i, i, i - t.cols, i - t.cols - 1)
  }
  floor.add(group, m.grass)
  ponds.add(group, m.water)
  if (t.buildings.length) {
    const houses = buildings(t.buildings, nearest, (x, z) => elevation(t, x, z), {
      tree: (p, h, w, a) => card(shrubs, p, h, w, a, 6),
    })
    houses.material.dispose()
    const uv = houses.geometry.getAttribute('uv')
    for (let i = 0; i < uv.count; i++) if (uv.getX(i) < 32) uv.setXY(i, 0, 0)
    const mesh = new T.Mesh(houses.geometry, m.house)
    mesh.castShadow = mesh.receiveShadow = true
    group.add(mesh)
    shrubs.add(group, m.leaf)
  }
  const trees: Tree[] = []
  for (const [x, z, h, kind] of t.trees) {
    const edge = nearest(x, z).edge
    const y = elevation(t, x, z)
    if (edge < 1.3 || y < level - 0.1) continue
    const angle = Math.abs(Math.sin(x * 7 + z * 11)) * Math.PI
    const pine = kind === 'conifer' || (!kind && angle < 1)
    const w = Math.min(h * (pine ? 0.48 : 0.86), Math.max(edge * 1.85, 5))
    trees.push({ p: new T.Vector3(x, y - 0.19, z), h, w, angle, pine })
  }
  return { group, trees, t }
}
type Tree = { p: T.Vector3; h: number; w: number; angle: number; pine: boolean }
function card(s: Surface, p: T.Vector3, h: number, w: number, a: number, slot: number) {
  const u = (slot % 4) * 0.25 + 0.003,
    v = (slot >> 2) * 0.5 + 0.006
  for (const angle of [a, a + Math.PI / 2]) {
    const d = new T.Vector3(Math.cos(angle), 0, Math.sin(angle)).multiplyScalar(w / 2)
    const i = s.xyz.length / 3
    const left = p.clone().sub(d),
      right = p.clone().add(d)
    s.point(left, u, v)
    s.point(right, u + 0.244, v)
    left.y += h
    right.y += h
    s.point(right, u + 0.244, v + 0.488)
    s.point(left, u, v + 0.488)
    s.index.push(i, i + 1, i + 2, i, i + 2, i + 3)
  }
}
// Keep mesh identities stable across stream boundaries. Replacing materials
// or geometry here invalidates ThreeRT's acceleration structures.
function vegetation(c: Course, m: Palette) {
  const group = new T.Group()
  const batches = new Set<T.InstancedMesh>()
  function batch(
    geometry: T.BufferGeometry,
    material: T.Material,
    capacity: number,
    shadow = true,
  ) {
    const mesh = new T.InstancedMesh(geometry, material, capacity)
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
    mesh.count = 0
    mesh.castShadow = shadow
    mesh.receiveShadow = true
    batches.add(mesh)
    group.add(mesh)
    return mesh
  }
  const trees = m.trees.map((model) => {
    const box = new T.Box3().setFromObject(model)
    const size = box.getSize(new T.Vector3())
    const base = new T.Matrix4().makeScale(1 / size.x, 1 / box.max.y, 1 / size.z)
    const parts: { mesh: T.InstancedMesh; transform: T.Matrix4 }[] = []
    model.traverse((node) => {
      if (node instanceof T.Mesh)
        parts.push({
          mesh: batch(node.geometry, node.material, 256),
          transform: base.clone().multiply(node.matrixWorld),
        })
    })
    return parts
  })
  const cards = new Map<number, T.InstancedMesh>()
  for (const slot of [0, 1, 3, 4, 6]) {
    const sprite = new Surface()
    card(sprite, new T.Vector3(), 1, 1, 0, slot)
    const plane = sprite.add(new T.Group(), m.leaf)!
    const mesh = batch(plane.geometry, m.leaf, 4096)
    mesh.userData.card = true
    cards.set(slot, mesh)
  }
  const plants = new Map<T.BufferGeometry, T.InstancedMesh>()
  for (const shape of new Set(plantModels)) {
    const mesh = batch(shape, m.plants, 4096, false)
    mesh.setColorAt(0, new T.Color())
    plants.set(shape, mesh)
  }
  const place = new T.Matrix4(),
    model = new T.Matrix4(),
    scale = new T.Vector3(),
    color = new T.Color()
  function sprite(slot: number) {
    const mesh = cards.get(slot)!
    if (mesh.count < mesh.instanceMatrix.count) mesh.setMatrixAt(mesh.count++, place)
  }
  function update(
    tiles: Iterable<ReturnType<typeof ground>>,
    center: number,
    x: number,
    z: number,
  ) {
    for (const mesh of batches) mesh.count = 0
    const plots: Terrain[] = []
    for (const tile of tiles) {
      plots.push(tile.t)
      for (const { p, h, w, angle, pine } of tile.trees) {
        const d = (p.x - x) ** 2 + (p.z - z) ** 2
        if (d > 235 ** 2) continue
        place
          .makeRotationY(angle)
          .scale(scale.set(w, h, w))
          .setPosition(p)
        const parts = trees[pine ? 1 : 0]
        if (d < 52 ** 2 && h > 3 && parts[0].mesh.count < parts[0].mesh.instanceMatrix.count) {
          for (const { mesh, transform } of parts)
            mesh.setMatrixAt(mesh.count++, model.multiplyMatrices(place, transform))
        } else sprite(h < 3 ? 6 : pine ? (angle < 1 ? 4 : 3) : angle < 1.8 ? 0 : 1)
      }
    }
    for (const side of [-1, 1]) {
      for (let s = Math.max(0, center - 14); s < Math.min(c.length, center + 74); s++) {
        if (bridgeAt(c.environment, s)) continue
        const a = section(c, s),
          b = section(c, s + 1)
        const point = (distance: number, d: number) =>
          a.pos(side * (a.w + d)).lerp(b.pos(side * (b.w + d)), distance - s)
        scatterVerge(s, s + 1, side, 3.6, (station, d, slot, h, w, angle, light) => {
          const p = point(station, d)
          const tile = plots.find(
            (t) =>
              p.x >= t.x &&
              p.z >= t.z &&
              p.x <= t.x + (t.cols - 1) * t.step &&
              p.z <= t.z + (t.rows - 1) * t.step,
          )
          p.y = tile ? elevation(tile, p.x, p.z) : p.y - 0.16
          if (p.y < (c.environment?.waterLevelM ?? -Infinity)) return
          const mesh = plants.get(plantModels[slot])!
          if (mesh.count === mesh.instanceMatrix.count) return
          place
            .makeRotationY(angle)
            .scale(scale.set(w, h, w * 0.81))
            .setPosition(p)
          mesh.setColorAt(mesh.count, color.setRGB(light * 0.92, light * 0.91, light * 0.83))
          mesh.setMatrixAt(mesh.count++, place)
        })
        if (!c.environment && s % 8 === 0) {
          place
            .makeRotationY(s)
            .scale(scale.set(5, 9 + 3 * Math.sin(s), 5))
            .setPosition(point(s, 8 + Math.abs(Math.cos(s)) * 8))
          sprite(3)
        }
      }
    }
    for (const mesh of batches) {
      mesh.visible = mesh.count > 0
      if (!mesh.visible) continue
      for (const buffer of [mesh.instanceMatrix, mesh.instanceColor]) {
        if (!buffer) continue
        buffer.clearUpdateRanges()
        buffer.addUpdateRange(0, mesh.count * buffer.itemSize)
        buffer.needsUpdate = true
      }
      mesh.computeBoundingSphere()
    }
  }
  return { group, update }
}

// Sample the same georeferenced DEM as the browser. Keep the horizon inside
// the camera's depth range while preserving apparent elevation angles.
function horizon(b: Relief, dem: Uint8Array, m: Palette) {
  const { width, height, inset } = b
  const n = 192
  const geometry = new T.PlaneGeometry(1, 1, n, n)
  const position = geometry.getAttribute('position')
  const colors = new T.BufferAttribute(new Float32Array(position.count * 3), 3)
  geometry.setAttribute('color', colors)
  const mesh = new T.Mesh(geometry, m.mountain)
  // Far relief is already shaded by elevation and haze. Keep the DEM out
  // of the near-field acceleration structure and update its buffers in place.
  mesh.userData.threeRTTraced = false
  mesh.frustumCulled = false
  const haze = new T.Color(0xb5cada)
  const directions = Array.from({ length: n + 1 }, (_, i) => {
    const angle = (i / n) * 2 * Math.PI
    return { dx: Math.sin(angle), dz: Math.cos(angle) }
  })
  const rings = Array.from({ length: n + 1 }, (_, j) => {
    const distance = 105 * Math.pow((b.rangeM ?? 46000) / 105, j / n)
    const fade = clamp(0.06 + Math.log(distance / 150) * 0.14, 0, 0.92)
    const [snow, rocks, forest] = [0xe7eff5, 0x626963, 0x284e40].map((hex) =>
      new T.Color(hex).lerp(haze, fade),
    )
    return {
      distance,
      scale: Math.min(1, 14000 / distance),
      sink: Math.max(0, (320 - distance) * 0.32),
      snow,
      rocks,
      forest,
    }
  })
  function move(center: T.Vector3) {
    let k = 0
    for (const { distance, scale, sink, snow, rocks, forest } of rings) {
      for (const { dx, dz } of directions) {
        const x = (center.x + distance * dx - b.x) / b.step,
          z = (center.z + distance * dz - b.z) / b.step
        const ix = inset ? ((x - width / 2) * b.step) / inset.step + width / 2 : 0
        const iz = inset ? ((z - height / 2) * b.step) / inset.step + height / 2 : 0
        const local = inset && ix >= 0 && iz >= 0 && ix < width && iz < height
        const source = local ? inset : b
        const u = local ? ix : x,
          v = local ? iz : z
        const valid = u >= 0 && v >= 0 && u < width && v < height
        const value = valid ? dem[2 * (Math.floor(v) * width + Math.floor(u)) + (local ? 1 : 0)] : 0
        const h = source.baseM + value * source.scaleM
        const y = center.y + (h - center.y) * scale - sink
        const tint = h > (b.snowLineM ?? 1e5) ? snow : h > 1260 ? rocks : forest
        position.setXYZ(k, center.x + dx * distance * scale, y, center.z + dz * distance * scale)
        colors.setXYZ(k++, tint.r, tint.g, tint.b)
      }
    }
    position.needsUpdate = colors.needsUpdate = true
  }
  return { mesh, move }
}

export function scenery(
  c: Course,
  m: Palette,
  json: (file: string) => Promise<unknown>,
  b?: Relief,
  dem?: Uint8Array,
) {
  const group = new T.Group(),
    tiles = new Map<string, ReturnType<typeof ground>>()
  const nearest = roadIndex(c),
    env = c.environment
  let prev = -1,
    rev = 0,
    track: T.Group | undefined
  const back = b && dem ? horizon(b, dem, m) : undefined
  if (back) group.add(back.mesh)
  const grove = vegetation(c, m)
  group.add(grove.group)
  let origin = -1000,
    roadAt = -1000
  let water: T.Mesh | undefined
  if (env && !env.mappedWater) {
    water = new T.Mesh(new T.PlaneGeometry(12000, 12000), m.water)
    water.rotation.x = -Math.PI / 2
    group.add(water)
  }
  async function update(s: number) {
    const center = Math.floor(s / 32) * 32
    if (prev === center) return
    const streaming = prev >= 0 && Math.abs(center - prev) === 32
    const serial = ++rev
    prev = center
    const p = sample(c, center + 16)
    const wanted = new Set<string>()
    for (const t of env?.tiles ?? []) {
      if (Math.hypot(p.x - t.positionM[0], p.z - t.positionM[2]) > t.radiusM + 255) continue
      wanted.add(t.path)
      if (tiles.has(t.path)) continue
      const raw = await json(t.path)
      if (serial !== rev) return
      const tile = gradeTerrain(parseTerrain(raw), nearest, env)
      // A newly requested tile is over 200 m away during regular riding.
      // Spread decoding, mesh construction and the road update across draws.
      if (streaming) await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
      if (serial !== rev) return
      const obj = ground(tile, m, nearest, env!.waterLevelM)
      tiles.set(t.path, obj)
      group.add(obj.group)
      if (streaming) await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
      if (serial !== rev) return
    }
    for (const [key, obj] of tiles)
      if (!wanted.has(key)) {
        release(obj.group)
        tiles.delete(key)
      }
    if (!track || Math.abs(center - roadAt) > 96) {
      if (track) release(track)
      roadAt = center
      track = road(c, center - 160, Math.min(center + 530, Math.ceil(c.length) + 35), m)
      group.add(track)
    }
    grove.update(tiles.values(), center, p.x, p.z)
    if (back && Math.abs(center - origin) > 128) {
      origin = center
      back.move(new T.Vector3(p.x, p.y, p.z))
    }
    if (water && env) water.position.set(p.x, env.waterLevelM, p.z)
  }
  return {
    group,
    update,
    dispose() {
      rev++
      release(group)
      tiles.clear()
    },
  }
}
