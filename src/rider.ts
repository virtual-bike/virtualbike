import * as T from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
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

export function cyclist(renderer: T.WebGLRenderer, warn: (s: string) => void) {
  const root = new T.Group()
  const ktx = new KTX2Loader().setTranscoderPath('/basis/').detectSupport(renderer)
  const loader = new GLTFLoader().setKTX2Loader(ktx).setMeshoptDecoder(MeshoptDecoder)
  let animate = (phase: number, s: number) => {}
  let phase = 0.42
  let ready = false
  Promise.all(['cyclist', 'road-bicycle'].map((n) => loader.loadAsync('/art/' + n + '.glb')))
    .then(([person, bicycle]) => {
      const model = person.scene,
        bike = bicycle.scene
      model.scale.setScalar(1.12)
      const bone = (name: string) => model.getObjectByName(name)!
      const part = (name: string) => bike.getObjectByName(name)!
      const hips = bone('hips'),
        chest = bone('chest')
      const cranks = part('cranks'),
        rear = part('wheel_R'),
        front = part('wheel_F')
      const sides = ['L', 'R'].map((letter, index) => {
        const sign = index === 0 ? 1 : -1
        const get = (name: string) => bone(name + '_' + letter)
        const leg = limb(get('thigh'), get('calf'), get('foot'), v(0.03 * sign, 0, 1))
        const arm = limb(get('upperarm'), get('forearm'), get('hand'), v(sign * 0.64, -1, -0.55))
        const pedal = part('pedal_' + letter)
        for (const f of ['index', 'middle', 'ring', 'pinky']) {
          get(f + '_01').rotateX(-0.26)
          get(f + '_02').rotateX(-0.8)
          get(f + '_03').rotateX(-0.55)
        }
        return { arm, leg, pedal, sign }
      })
      hips.position.set(0, 0.987, -0.194)
      hips.rotation.set(0.37, 0, 0)
      bone('spine').rotation.set(0.41, 0, 0)
      bone('spine1').rotation.set(0.23, 0, 0)
      bone('neck').rotation.set(-0.59, 0, 0)
      const rig = new T.Group()
      rig.add(model, bike)
      // A soft fill keeps the rider legible against the bright sky.
      const fill = new T.DirectionalLight(0xfff6e5, 1.6)
      fill.position.set(-2, 3, -4)
      fill.target.position.set(0, 1, 0)
      rig.add(fill, fill.target)
      rig.traverse((o) => {
        if (o instanceof T.Mesh) {
          o.castShadow = true
          o.receiveShadow = true
          o.frustumCulled = false
        }
      })
      // Freeze the root matrix while solving joints, then place the rig in road space.
      rig.matrixWorldAutoUpdate = false
      animate = (angle, distance) => {
        rig.matrixWorld.identity()
        const sway = Math.sin(angle) * 0.024
        cranks.rotation.x = angle
        rear.rotation.x = distance / 0.336
        front.rotation.x = distance / 0.336 + 0.31
        chest.rotation.set(0.12, sway, -sway)
        bone('head').rotation.set(-0.28, -sway, sway)
        hips.position.x = 0.007 * Math.sin(angle)
        for (const { arm, leg, pedal, sign } of sides) {
          pedal.rotation.x = -angle
          const pitch = 0.16 + 0.13 * Math.sin(angle) * sign
          const foot = position(pedal).add(
            v(0.022 * sign, 0.097, -0.091).applyAxisAngle(v(1, 0, 0), pitch),
          )
          leg(foot, turn(pitch, -0.05 * sign))
          arm(v(0.195 * sign, 0.901, 0.49), turn(0.57, -sign * 1.24, 0))
        }
        rig.matrixWorld.makeRotationY(Math.PI)
        rig.matrixWorld.premultiply(root.matrixWorld)
        rig.updateMatrixWorld(true)
      }
      root.add(rig)
      ready = true
    })
    .catch((e) => {
      console.error(e)
      warn('Rider model failed to load. Try refreshing the page.')
    })
    .finally(() => ktx.dispose())
  function update(dt: number, cadence: number, distance: number) {
    phase += (cadence * dt * Math.PI) / 30
    root.updateWorldMatrix(true, false)
    animate(phase, distance)
  }
  return {
    root,
    update,
    get ready() {
      return ready
    },
  }
}
