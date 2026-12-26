import * as T from 'three'
import { MeshoptSimplifier } from 'meshoptimizer/meshopt_simplifier.module.js'
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js'
import { jerseys } from './group.ts'
import { headgear } from './helmet.ts'
import { dress } from './kit.ts'
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js'
const v = (...a: number[]) => new T.Vector3(...a)
const quat = () => new T.Quaternion()
const turn = (x: number, y = 0, z = 0) => quat().setFromEuler(new T.Euler(x, y, z))
const position = (obj: T.Object3D) => obj.getWorldPosition(v())
const orientation = (obj: T.Object3D) => obj.getWorldQuaternion(quat())
function orient(obj: T.Object3D, target: T.Quaternion) {
  obj.quaternion.copy(orientation(obj.parent!).invert().multiply(target))
}

// Solve in the rig's untransformed frame. The pole selects the knee or elbow bend.
function limb(upper: T.Object3D, lower: T.Object3D, tip: T.Object3D, pole: T.Vector3) {
  const start = position(upper),
    mid = position(lower),
    end = position(tip)
  const a = start.distanceTo(mid),
    b = mid.distanceTo(end)
  const restA = orientation(upper),
    restB = orientation(lower),
    restTip = orientation(tip)
  const axisA = mid.clone().sub(start).normalize(),
    axisB = end.clone().sub(mid).normalize()
  return (target: T.Vector3, rotation: T.Quaternion) => {
    const origin = position(upper)
    const axis = target.clone().sub(origin)
    const d = Math.min(a + b - 0.00001, axis.length())
    axis.normalize()
    const offset = (a * a - b * b + d * d) / (2 * d)
    const height = Math.sqrt(Math.max(0, a * a - offset * offset))
    const bend = pole.clone().addScaledVector(axis, -pole.dot(axis)).normalize()
    const joint = origin.clone().addScaledVector(axis, offset).addScaledVector(bend, height)
    const aim = (base: T.Quaternion, from: T.Vector3, to: T.Vector3) =>
      quat().setFromUnitVectors(from, to.normalize()).multiply(base)
    orient(upper, aim(restA, axisA, joint.clone().sub(origin)))
    orient(lower, aim(restB, axisB, target.clone().sub(joint)))
    orient(tip, rotation.clone().multiply(restTip))
  }
}

// The frame shares its stock material with the bottle, tape and tires.
function paintFrame(frame: T.Mesh<T.BufferGeometry, T.MeshStandardMaterial>) {
  const paint = frame.material.clone()
  frame.material = paint
  paint.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <map_fragment>',
      `#include <map_fragment>
      vec3 coat = diffuseColor.rgb;
      float enamel = smoothstep(.005,.04,coat.b-coat.r);
      diffuseColor.rgb = mix(coat, vec3(.87,.064,.018),enamel);`,
    )
  }
}

// The sun shadow covers a wide area. Local occlusion grounds each narrow tire.
function groundShadow() {
  const geometry = new T.PlaneGeometry(0.94, 2.12)
  geometry.rotateX(-Math.PI / 2)
  const material = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    vertexShader: `
      varying vec2 ground;
      void main() {
        ground = position.xz;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
      }`,
    fragmentShader: `
      varying vec2 ground;
      void main(){
        vec2 p = vec2(ground.x, abs(ground.y - .09) - .5);
        vec2 contact = p * vec2(19., 7.);
        vec2 shade = ground * vec2(4.8, 1.95);
        float opacity = .60 * exp(-dot(contact,contact)) + .28 * exp(-dot(shade,shade));
        gl_FragColor = vec4(.03,.043,.075,opacity);
      }`,
  })
  const mesh = new T.Mesh(geometry, material)
  mesh.position.y = 0.003
  return mesh
}

export function rigCyclist(
  root: T.Group,
  model: T.Group,
  bike: T.Group,
  jersey?: string,
  helmet?: T.Object3D,
) {
  model.scale.setScalar(1.12)
  const bone = (name: string) => model.getObjectByName(name)!
  const part = (name: string) => bike.getObjectByName(name)!
  const hips = bone('hips'),
    head = bone('head'),
    chest = bone('chest')
  const cranks = part('cranks'),
    rear = part('wheel_R'),
    front = part('wheel_F')
  const body = bone('cyclist') as T.SkinnedMesh
  if (jersey) body.material = (body.material as T.MeshStandardMaterial).clone()
  dress(body, jersey)
  if (helmet)
    for (const part of helmet.children) {
      if (part instanceof T.Mesh) head.add(part.clone())
    }
  else headgear(head)
  paintFrame(part('body') as T.Mesh<T.BufferGeometry, T.MeshStandardMaterial>)
  // Cache the IK chains before posing the pelvis or the spine.
  const sides = ['L', 'R'].map((letter, index) => {
    const sign = index === 0 ? 1 : -1
    const get = (name: string) => bone(name + '_' + letter)
    const leg = limb(get('thigh'), get('calf'), get('foot'), v(0.03 * sign, 0, 1))
    const arm = limb(get('upperarm'), get('forearm'), get('hand'), v(sign * 0.115, -0.74, -1))
    const pedal = part('pedal_' + letter)
    for (const f of ['index', 'middle', 'ring', 'pinky']) {
      get(f + '_01').rotateX(-0.63)
      get(f + '_02').rotateX(-0.94)
      get(f + '_03').rotateX(-0.75)
    }
    return { arm, leg, pedal, sign }
  })
  hips.position.set(0, 0.972, -0.183)
  hips.rotation.set(0.398, 0, 0)
  bone('spine').rotation.set(0.381, 0, 0)
  bone('spine1').rotation.set(0.244, 0, 0)
  bone('neck').rotation.set(-0.54, 0, 0)
  const rig = new T.Group()
  rig.add(model, bike)
  // A soft fill keeps the rider legible against the bright sky.
  const fill = new T.DirectionalLight(0xfff3de, 0.58)
  fill.position.set(-2, 3, -4)
  fill.target.position.set(0, 1, 0)
  if (!jersey) rig.add(fill, fill.target)
  rig.traverse((o) => {
    if (o instanceof T.Mesh) {
      o.castShadow = o.parent !== head
      o.receiveShadow = true
      o.frustumCulled = false
    }
  })
  const shadow = groundShadow()
  rig.add(shadow)
  // Freeze the root matrix while solving joints, then place the rig in road space.
  rig.matrixWorldAutoUpdate = false
  root.add(rig)
  return (angle: number, distance: number) => {
    rig.matrixWorld.identity()
    shadow.rotation.z = root.rotation.z
    const sway = Math.cos(angle) * 0.027
    const pedalStroke = Math.sin(2 * angle - 0.6)
    cranks.rotation.x = angle
    rear.rotation.x = distance / 0.336
    front.rotation.x = distance / 0.336 + 0.31
    chest.rotation.set(0.055 + 0.009 * pedalStroke, sway, -sway)
    head.rotation.set(-0.36 - 0.006 * pedalStroke, -sway, 0.7 * sway)
    hips.position.y = 0.972 + 0.0015 * pedalStroke
    hips.position.x = 0.007 * Math.sin(angle)
    for (const { arm, leg, pedal, sign } of sides) {
      const pitch = 0.2 - 0.083 * Math.cos(angle - 0.56) * sign
      pedal.rotation.x = pitch - angle
      // The ankle sits behind the spindle. Rotate its offset with the shoe sole.
      const foot = position(pedal).add(
        v(0.022 * sign, 0.101, -0.132).applyAxisAngle(v(1, 0, 0), pitch),
      )
      leg(foot, turn(pitch, -0.05 * sign))
      arm(v(0.21 * sign, 0.959, 0.472), turn(-0.76, -sign * 1.24, 0))
    }
    rig.matrixWorld.makeRotationY(Math.PI)
    rig.matrixWorld.premultiply(root.matrixWorld)
    rig.updateMatrixWorld(true)
  }
}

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
