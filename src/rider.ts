import * as T from 'three'
import { MeshoptSimplifier } from 'meshoptimizer/meshopt_simplifier.module.js'
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js'
import { jerseys } from './group.ts'
import { rigCyclist } from './cyclist-rig.ts'
export { rigCyclist } from './cyclist-rig.ts'
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js'

// The near and far index buffers share
// vertex data. No skeletons or contact points are recalculated on a cut.
export function bikeDetail(bike: T.Group, body?: T.SkinnedMesh) {
  const levels: { geometry: T.BufferGeometry; near: T.BufferAttribute; far: T.BufferAttribute }[] =
    []
  const seen = new Set<T.BufferGeometry>()
  bike.traverse((part) => {
    if (!(part instanceof T.Mesh)) return
    part.castShadow = part.name === 'body' || part.name.endsWith('_mesh')
    const geometry = part.geometry as T.BufferGeometry
    const index = geometry.index
    if (!index || index.count < 1200 || seen.has(geometry)) return
    seen.add(geometry)
    const p = geometry.getAttribute('position')
    const data = new Float32Array(p.count * 3)
    for (let i = 0; i < p.count; i++) {
      data[i * 3] = p.getX(i)
      data[i * 3 + 1] = p.getY(i)
      data[i * 3 + 2] = p.getZ(i)
    }
    const [indices] = MeshoptSimplifier.simplify(
      Uint32Array.from(index.array),
      data,
      3,
      Math.floor(index.count / 12) * 3,
      0.005,
    )
    const far = new T.BufferAttribute(p.count <= 65535 ? Uint16Array.from(indices) : indices, 1)
    levels.push({ geometry, near: index, far })
  })
  if (body) {
    // Keep the clothing seams and re-use the exact same weights and bones.
    const geometry = body.geometry,
      near = geometry.index!
    const p = geometry.attributes.position
    const [indices] = MeshoptSimplifier.simplify(
      Uint32Array.from(near.array),
      p.array as Float32Array,
      3,
      Math.floor(near.count * 0.14) * 3,
      0.002,
      ['LockBorder'],
    )
    const far = new T.BufferAttribute(p.count <= 65535 ? Uint16Array.from(indices) : indices, 1)
    levels.push({ geometry, near, far })
  }
  let close: boolean | undefined
  return (side: boolean) => {
    if (side === close) return
    close = side
    for (const { geometry, near, far } of levels) geometry.setIndex(side ? near : far)
  }
}

export function cyclist(load: (path: string) => Promise<GLTF>, warn: (s: string) => void) {
  const root = new T.Group()
  const companions = jerseys.map((jersey, i) => ({
    root: new T.Group(),
    jersey,
    phase: i * 1.34,
    pose: undefined as ReturnType<typeof rigCyclist> | undefined,
  }))
  let build: ((rider: (typeof companions)[number]) => void) | undefined
  let animate = (phase: number, s: number) => {}
  let detail = (side: boolean) => {}
  let phase = 0.42
  let ready = false
  Promise.all(['racer', 'road-bicycle'].map((n) => load('/art/' + n + '.glb')))
    .then(async ([person, bicycle]) => {
      const model = person.scene,
        bike = bicycle.scene
      // Clone the unposed armature once. All companions share the same
      // low-detail buffers even when the player's side camera changes LOD.
      const personTemplate = clone(model) as T.Group,
        bikeTemplate = bike.clone()
      animate = rigCyclist(root, model, bike)
      if (MeshoptSimplifier.supported) {
        await MeshoptSimplifier.ready
        detail = bikeDetail(bike, model.getObjectByName('cyclist') as T.SkinnedMesh)
      }
      detail(false)
      const buffers = new Map<T.BufferGeometry, T.BufferGeometry>()
      for (const template of [personTemplate, bikeTemplate]) {
        template.traverse((part) => {
          if (!(part instanceof T.Mesh)) return
          const original = part.geometry
          if (!buffers.has(original)) {
            const geometry = new T.BufferGeometry()
            for (const [name, attr] of Object.entries(original.attributes))
              geometry.setAttribute(name, attr as T.BufferAttribute)
            geometry.setIndex(original.index)
            for (const group of original.groups)
              geometry.addGroup(group.start, group.count, group.materialIndex)
            buffers.set(original, geometry)
          }
          part.geometry = buffers.get(original)
        })
      }
      build = (rider) => {
        rider.pose = rigCyclist(
          rider.root,
          clone(personTemplate) as T.Group,
          bikeTemplate.clone(),
          rider.jersey,
          model.getObjectByName('head'),
        )
      }
      ready = true
    })
    .catch((e) => {
      console.error(e)
      warn('Rider model failed to load. Try refreshing the page.')
    })
  function update(dt: number, cadence: number, distance: number, side = false) {
    detail(side)
    phase += (cadence * dt * Math.PI) / 30
    root.updateWorldMatrix(true, false)
    animate(phase, distance)
  }
  return {
    root,
    companions,
    updateCompanion(i: number, dt: number, cadence: number, distance: number) {
      const rider = companions[i]
      if (!rider.pose) build?.(rider)
      rider.phase += (dt * cadence * Math.PI) / 30
      rider.root.updateWorldMatrix(true, false)
      rider.pose?.(rider.phase, distance)
    },
    update,
    get ready() {
      return ready
    },
  }
}
