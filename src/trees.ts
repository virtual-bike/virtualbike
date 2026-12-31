import { photoreal } from './photoreal.ts'
import * as T from 'three'
import { crownMaterial, naturalFlora, leafLight } from './foliage.ts'
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js'
const { sin, cos } = Math
const crown = new T.TextureLoader().load('/art/trees/layers.webp')
crown.colorSpace = T.SRGBColorSpace
const bark = new T.TextureLoader().load('/art/trees/bark.webp')
bark.wrapS = bark.wrapT = T.RepeatWrapping
bark.colorSpace = T.SRGBColorSpace

// Hand off each shadow exactly once when switching geometry. Three normally
// renders both levels into the shadow map regardless of their colour masks.
function treeDepth(
  m: T.MeshBasicMaterial | T.MeshLambertMaterial | T.MeshStandardMaterial,
  near = false,
) {
  const depth = new T.MeshDepthMaterial({
    depthPacking: T.RGBADepthPacking,
    map: m.map,
    alphaTest: m.alphaTest,
    side: m.side,
  })
  depth.customProgramCacheKey = () => (near ? 'detail-depth' : 'crown-depth')
  depth.onBeforeCompile = (shader) => {
    shader.vertexShader =
      'attribute float treeMix;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        if(treeMix${near ? '<' : '>='}.5) transformed=vec3(0.);`,
      )
  }
  return depth
}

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
    g.setAttribute('treeMix', new T.BufferAttribute(new Float32Array(this.points.length / 3), 1))
    if (!leaves) g.computeVertexNormals()
    const m =
      leaves && naturalFlora
        ? crownMaterial(g, crown, true)
        : leaves
          ? new T.MeshBasicMaterial({
              map: crown,
              side: T.DoubleSide,
              alphaTest: 0.34,
              vertexColors: true,
            })
          : new T.MeshLambertMaterial({ map: bark, side: T.DoubleSide, vertexColors: true })
    if (leaves && !naturalFlora)
      m.onBeforeCompile = (shader) => {
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <map_fragment>',
          `
        vec4 layer = texture2D(map,vMapUv,-.85);
        // Suppress thin edge-on slices before they turn into vertical streaks.
        layer.a *= 1. - smoothstep(.018,.042,fwidth(vMapUv.x));
        diffuseColor *= layer;`,
        )
      }
    blendMaterial(m)
    const mesh = new T.Mesh(g, m)
    if (photoreal) mesh.customDepthMaterial = treeDepth(m)
    mesh.receiveShadow = !leaves || naturalFlora
    mesh.castShadow = true
    return mesh
  }
}

// Tapered wood and crown slices share two draw calls per road segment.
// They also cast the shadows for the detailed trees.
export class RoadsideTrees {
  private stems: Stem[] = []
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
      batch.add(radial.multiplyScalar(r0).add(start), color, 0.56, i / sides, 0)
      batch.add(top, color, 1, i / sides, span * 0.32)
      if (i) {
        const j = base + i * 2
        batch.faces.push(j - 2, j, j - 1, j - 1, j, j + 1)
      }
    }
  }
  // Each view contains two complementary depth slices of the same crown.
  // Offsetting them keeps some parallax on the intermediate detail level.
  private layers(
    p: T.Vector3,
    h: number,
    w: number,
    angle: number,
    tint: T.Color,
    pine: boolean,
    lean: T.Vector3,
  ) {
    const batch = this.canopy,
      axis = new T.Vector3(0, 1, 0)
    for (let slot = 0; slot < 4; slot++) {
      const n = batch.points.length / 3
      for (const x of [-1, 1])
        for (const y of [0, 1]) {
          const radius = x * 0.52,
            // Join the four spruce slices at one tip instead of four spires.
            depth = (slot % 2 === 0 ? 0.15 : -0.15) * (pine && y ? 0 : 1)
          const localX = slot < 2 ? radius : depth,
            localZ = slot < 2 ? depth : -radius
          const point = new T.Vector3(
            w * localX,
            h * (y * 1.03 - 0.01),
            w * localZ * (1 + 0.14 * cos(9 * angle)),
          )
          point
            .applyAxisAngle(axis, angle * 2)
            .add(p)
            .addScaledVector(lean, y)
          batch.add(
            point,
            tint,
            0.48 + y * 0.55,
            (slot + 0.5 + x * 0.499) * 0.25,
            (Number(pine) + y) * 0.5,
          )
        }
      batch.faces.push(n, n + 1, n + 2, n + 2, n + 1, n + 3)
    }
  }
  tree(p: T.Vector3, h: number, w: number, angle: number, tint: T.Color, pine: boolean) {
    const woodStart = this.wood.points.length / 3,
      leafStart = this.canopy.points.length / 3
    const slot = pine ? 3 : Math.floor(angle * 71) % 3
    const wood = new T.Color(pine ? '#c1b7ac' : slot === 1 ? '#fff0d5' : '#cfbfa6')
    const width =
      Math.min(w, h * 0.84) * (pine ? 1.07 + 0.14 * sin(angle * 21) : 0.94 + 0.09 * sin(angle * 21))
    const radius = Math.min(0.315, (0.0135 + 0.003 * cos(7 * angle)) * h, width * 0.049)
    const lean = new T.Vector3(cos(angle * 9), 0, sin(angle * 9)).multiplyScalar(
      width * (pine ? 0.039 : 0.07),
    )
    const at = (t: number) =>
      p
        .clone()
        .addScaledVector(lean, t)
        .add(new T.Vector3(0, h * t, 0))
    const crotch = pine ? 0.1 + 0.04 * sin(6 * angle) : 0.355 + 0.055 * sin(angle * 4)
    this.branch(at(-0.04), at(0.056), radius * 1.65, radius, wood, 7)
    this.branch(at(0.054), at(crotch + 0.025), radius, radius * 0.74, wood, 7)
    this.branch(at(crotch), at(0.91), radius * 0.75, radius * 0.13, wood, 5)
    const count = pine ? 15 : 11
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
      this.branch(limb, tip, radius * (0.37 - 0.21 * f), radius * 0.085, wood, 3)
    }
    const color = tint.clone().multiplyScalar(pine ? 1.23 : 1)
    if (pine) color.multiply(new T.Color(1 + 0.19 * cos(angle * 11), 1, 1 + 0.32 * sin(angle * 3)))
    if (!pine && sin(angle * 24) > 0.906) color.multiply(new T.Color(2.9, 0.74, 0.31))
    if (naturalFlora) {
      const warmth = sin(17 * angle)
      color.multiply(new T.Color(1.04 + 0.19 * warmth, 1.06 + 0.05 * warmth, 1.11 - 0.17 * warmth))
    }
    this.layers(p, h, width, angle, color, pine, lean)
    this.stems.push({
      p: p.clone(),
      h,
      w: width,
      angle,
      pine,
      lean,
      tint: color,
      mix: 0,
      ranges: [
        [woodStart, this.wood.points.length / 3],
        [leafStart, this.canopy.points.length / 3],
      ],
      attributes: [],
    })
  }
  build(g: T.Group) {
    if (!this.stems.length) return
    const wood = this.wood.mesh(false),
      leaves = this.canopy.mesh(true)
    g.add(wood, leaves)
    const attributes = [wood, leaves].map(
      (m) => m.geometry.getAttribute('treeMix') as T.BufferAttribute,
    )
    for (const stem of this.stems) stem.attributes = attributes
    stands.set(wood, this.stems)
  }
}

// Complementary coverage masks keep branches opaque and correctly depth-tested
// as the rider crosses a detail boundary. Each tree owns one blend value.
function blendMaterial(m: T.Material, near = false) {
  const previous = m.onBeforeCompile
  const key = m.customProgramCacheKey()
  m.customProgramCacheKey = () => key + (near ? '-near-tree' : '-roadside')
  m.onBeforeCompile = (shader, renderer) => {
    previous.call(m, shader, renderer)
    shader.vertexShader =
      'attribute float treeMix; varying float mixLevel;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
      mixLevel=treeMix;
      #ifndef USE_INSTANCING
        if (treeMix==1.) transformed=vec3(0.);
      #endif`,
      )
    shader.fragmentShader =
      'varying float mixLevel;\n' +
      shader.fragmentShader.replace(
        '#include <clipping_planes_fragment>',
        `#include <clipping_planes_fragment>
      float noiseValue=fract(52.982 * fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
      if (noiseValue ${near ? '>=' : '<'} mixLevel) discard;`,
      )
  }
}

type Stem = {
  p: T.Vector3
  h: number
  w: number
  angle: number
  pine: boolean
  lean: T.Vector3
  tint: T.Color
  mix: number
  ranges: number[][]
  attributes: T.BufferAttribute[]
}
function setBlend(stem: Stem) {
  stem.attributes.forEach((a, i) => {
    const [start, end] = stem.ranges[i]
    a.array.fill(stem.mix, start, end)
    a.addUpdateRange(start, end - start)
    a.needsUpdate = true
  })
}
const stands = new WeakMap<T.Object3D, Stem[]>()
const limit = photoreal ? 18 : 8
const capacity = limit + 3
type Detail = { mesh: T.InstancedMesh; transform: T.Matrix4; leaves: boolean }
function prepare(scene: T.Scene, model: T.Group) {
  const bounds = new T.Box3().setFromObject(model, true)
  const size = bounds.getSize(new T.Vector3())
  const normalize = new T.Matrix4().makeScale(1 / size.x, 1 / bounds.max.y, 1 / size.z)
  const parts: Detail[] = []
  model.traverse((node) => {
    if (!(node instanceof T.Mesh)) return
    const mat = (node.material as T.MeshStandardMaterial).clone()
    const leaves = !!mat.alphaTest
    mat.alphaTest = leaves ? 0.31 : 0
    mat.roughness = 0.86
    if (mat.map) mat.map.anisotropy = 4
    if (!photoreal) mat.color.setScalar(leaves ? 1.65 : 1)
    else if (leaves) mat.color.multiplyScalar(1.35)
    if (naturalFlora && leaves)
      mat.onBeforeCompile = (shader) => {
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <lights_fragment_begin>',
          leafLight,
        )
      }
    blendMaterial(mat, true)
    node.geometry.setAttribute(
      'treeMix',
      new T.InstancedBufferAttribute(new Float32Array(capacity), 1),
    )
    const mesh = new T.InstancedMesh(node.geometry, mat, capacity)
    mesh.name = node.name + '-near'
    mesh.castShadow = photoreal
    if (photoreal) mesh.customDepthMaterial = treeDepth(mat, true)
    mesh.receiveShadow = true
    mesh.frustumCulled = false
    mesh.count = 0
    scene.add(mesh)
    parts.push({ mesh, transform: normalize.clone().multiply(node.matrixWorld), leaves })
  })
  return parts
}

export function nearTrees(scene: T.Scene, load: (path: string) => Promise<GLTF>) {
  const models = new Map<boolean, Detail[]>()
  let changed = false
  void Promise.allSettled(
    (photoreal ? ['silver-birch', 'norway-spruce'] : ['aspen', 'young-spruce']).map(
      async (name, index) => {
        const model = await load('/art/trees/' + name + '.glb')
        models.set(index === 1, prepare(scene, model.scene))
        changed = true
      },
    ),
  )
  let selected = new Set<Stem>()
  const active = new Set<Stem>()
  const placement = new T.Matrix4(),
    matrix = new T.Matrix4(),
    scale = new T.Vector3()
  const wood = new T.Color()
  const previous = new T.Vector3(Infinity, 0, 0)
  return (p: T.Vector3, eco: boolean, refresh: boolean, dt: number) => {
    if (!models.size) return
    const jump = previous.distanceToSquared(p) > 100 || changed || previous.equals(p)
    previous.copy(p)
    const rebuild = refresh || changed
    if (rebuild) {
      // A small preference for current trees prevents rapid swapping at the boundary.
      const candidates: { stem: Stem; dist: number }[] = []
      scene.traverseVisible((o) => {
        const group = stands.get(o)
        if (!group) return
        for (const stem of group) {
          const dist = stem.p.distanceToSquared(p)
          if (dist < (photoreal && !eco ? 46 * 46 : 30 * 30) && models.has(stem.pine))
            candidates.push({ stem, dist: dist * (selected.has(stem) ? 0.78 : 1) })
        }
      })
      candidates.sort((a, b) => a.dist - b.dist)
      selected = new Set(candidates.slice(0, eco ? 4 : limit).map((c) => c.stem))
      for (const stem of selected) active.add(stem)
      // Keep a few slots for trees fading out, including when the route is scrubbed.
      for (const stem of active) {
        if (active.size <= (eco ? 6 : capacity)) break
        if (selected.has(stem)) continue
        stem.mix = 0
        setBlend(stem)
        active.delete(stem)
      }
    }
    let dirty = rebuild
    for (const stem of active) {
      const increment = selected.has(stem) ? 1 : -1
      const mix =
        jump || dt === 0
          ? Math.max(0, increment)
          : T.MathUtils.clamp(stem.mix + dt * increment * 1.85, 0, 1)
      if (mix !== stem.mix) {
        stem.mix = mix
        setBlend(stem)
        dirty = true
      }
      if (!mix && !selected.has(stem)) active.delete(stem)
    }
    changed = false
    if (!dirty) return
    for (const parts of models.values()) for (const { mesh } of parts) mesh.count = 0
    for (const stem of active) {
      const { p, h, w, angle, tint, pine, lean } = stem
      placement
        .makeRotationY(angle * 2)
        .scale(scale.set(w, h, w * (1 + 0.14 * cos(9 * angle))))
        .setPosition(p)
      // Shear along the trunk without shifting the roots or detaching the crown.
      placement.elements[4] = lean.x
      placement.elements[6] = lean.z
      wood.setScalar(0.71 + sin(7 * angle) * 0.16)
      for (const { mesh, transform, leaves } of models.get(pine)!) {
        mesh.setMatrixAt(mesh.count, matrix.multiplyMatrices(placement, transform))
        mesh.setColorAt(mesh.count, leaves ? tint : wood)
        mesh.geometry.attributes.treeMix.setX(mesh.count++, stem.mix)
      }
    }
    for (const parts of models.values())
      for (const { mesh } of parts) {
        mesh.visible = !!mesh.count
        mesh.instanceMatrix.needsUpdate = true
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
        mesh.geometry.attributes.treeMix.needsUpdate = true
      }
  }
}
