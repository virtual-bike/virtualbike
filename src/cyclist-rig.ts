import { bikeColor, type RidingPose } from './cycling.ts'
import * as T from 'three'
import { headgear } from './helmet.ts'
import { dress } from './kit.ts'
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

// The shipped road-bicycle body starts with 2,920 enamel triangles. The
// saddle, bottle, cables and fittings use the same atlas, but separate indices.
// Keep their original texture and share the vertex buffers across riders.
export function framePaint(bike: T.Group) {
  const body = bike.getObjectByName('body') as T.Mesh<T.BufferGeometry, T.MeshStandardMaterial>
  const geometry = body.geometry
  const indices = geometry.index!
  const split = 2920 * 3
  function section(start: number, end: number) {
    const part = new T.BufferGeometry()
    for (const [name, attribute] of Object.entries(geometry.attributes))
      part.setAttribute(name, attribute)
    part.setIndex(new T.BufferAttribute(indices.array.slice(start, end), 1))
    return part
  }
  const material = body.material.clone()
  material.map = null
  material.metalness = 0.24
  material.roughness = 0.48
  const coat = new T.Mesh(section(0, split), material)
  coat.name = 'frame-paint'
  coat.castShadow = body.castShadow
  coat.receiveShadow = body.receiveShadow
  coat.frustumCulled = body.frustumCulled
  body.geometry = section(split, indices.count)
  body.add(coat)
  let previous = ''
  return (value?: string) => {
    const color = bikeColor(value)
    if (previous === color) return
    previous = color
    material.color.set(color)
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
  const spine = bone('spine'),
    upperSpine = bone('spine1'),
    neck = bone('neck')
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
  return (angle: number, distance: number, posture?: RidingPose) => {
    rig.matrixWorld.identity()
    shadow.rotation.z = root.rotation.z
    const stand = posture?.standing ?? 0
    const tuck = posture?.tuck ?? 0
    const drive = -Math.cos(angle)
    const pedalStroke = Math.sin(2 * angle - 0.6)
    const sway = -drive * (0.027 + stand * 0.05 - tuck * 0.018)
    // Pivot at the contact line. The bike leans away from the loaded pedal
    // while the rider shifts over it and the head stays comparatively level.
    const roll = drive * stand * 0.093
    bike.rotation.z = roll
    cranks.rotation.x = angle
    rear.rotation.x = distance / 0.336
    front.rotation.x = distance / 0.336 + 0.31
    hips.position.set(
      0.007 * Math.sin(angle) + drive * stand * 0.029,
      0.972 + stand * 0.041 + (0.0015 + stand * 0.009) * pedalStroke,
      -0.183 + stand * 0.126 + tuck * 0.01,
    )
    hips.rotation.set(0.398 - 0.02 * stand + 0.145 * tuck, 0, -roll * 0.4)
    spine.rotation.x = 0.381 - 0.018 * stand + 0.126 * tuck
    upperSpine.rotation.x = 0.244 + 0.08 * tuck
    chest.rotation.set(0.055 + 0.009 * pedalStroke, sway, -sway + roll * 0.36)
    neck.rotation.x = -0.54 + 0.025 * stand - 0.21 * tuck
    head.rotation.set(-0.36 - 0.006 * pedalStroke + 0.013 * stand - 0.12 * tuck, -sway, 0.7 * sway)
    for (const { arm, leg, pedal, sign } of sides) {
      const pitch = 0.2 - 0.083 * Math.cos(angle - 0.56) * sign + 0.48 * stand
      pedal.rotation.x = pitch - angle
      // Both target position and orientation follow the tilted bicycle.
      const shoe = bike.quaternion.clone().multiply(turn(pitch))
      const foot = position(pedal).add(v(0.022 * sign, 0.101, -0.132).applyQuaternion(shoe))
      leg(foot, shoe.multiply(turn(0, -0.05 * sign)))
      arm(
        v(0.21 * sign, 0.959, 0.472).applyQuaternion(bike.quaternion),
        turn(-0.76, -sign * 1.24, 0).premultiply(bike.quaternion),
      )
    }
    rig.matrixWorld.makeRotationY(Math.PI)
    rig.matrixWorld.premultiply(root.matrixWorld)
    rig.updateMatrixWorld(true)
  }
}
