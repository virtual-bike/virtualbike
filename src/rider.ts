import * as T from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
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

// Work in head-relative bind space so details stay attached through skinning.
function fitRider(mesh: T.SkinnedMesh, head: T.Object3D) {
  const { position, skinIndex, skinWeight } = mesh.geometry.attributes
  const headIndex = mesh.skeleton.bones.indexOf(head as T.Bone)
  const bind = mesh.skeleton.boneInverses[headIndex]
  const kit = new Float32Array(position.count * 3)
  const point = v()
  for (let i = 0; i < position.count; i++) {
    point.fromBufferAttribute(position, i).applyMatrix4(bind)
    point.toArray(kit, i * 3)
    // The stock neck weights stretch the jaw when the rider looks up.
    if (point.y > -0.076 && point.z > 0.045 && point.y < 0.005 && Math.abs(point.x) < 0.065) {
      skinIndex.setXYZW(i, headIndex, 0, 0, 0)
      skinWeight.setXYZW(i, 1, 0, 0, 0)
    }
  }
  mesh.geometry.setAttribute('fit', new T.BufferAttribute(kit, 3))
}

// Cut the jersey, gloves and other panels in the same space as the undeformed mesh.
// This keeps the seams fixed during pedalling and preserves the GLB's normal map.
function teamKit(material: T.MeshStandardMaterial) {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader =
      'attribute vec3 fit; varying vec3 vFit;\n' +
      shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvFit = fit;')
    shader.fragmentShader =
      'varying vec3 vFit;\n' +
      shader.fragmentShader
        .replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
        roughnessFactor = max(roughnessFactor, vFit.y < -0.1 ? .68 : .4);`,
        )
        .replace(
          '#include <map_fragment>',
          `#include <map_fragment>
        vec3 ink = vec3(.009, .015, .029);
        vec3 lime = vec3(.59, .97, .057);
        vec3 snow = vec3(.85, .93, .97);
        vec3 kit = diffuseColor.rgb;
        float x = abs(vFit.x), y = vFit.y, z = vFit.z;
        float arm = x - y;
        float stripe = y - x * .65;
        float feather = max(.0005, .5 * fwidth(stripe));
        if (y > .076) {
          float vent = x + .55*z*z - .026;
          float slits = min(abs(vent),abs(vent - .035));
          float width = .010 * smoothstep(.0,.048, .108 - abs(z+.013));
          kit = mix(snow, ink, 1. - smoothstep(width, width+.002, slits));
          if (x < .011) kit = lime;
          if (y < .086) kit = ink;
        } else if (x > .43 && arm > 1.005 && arm < 1.187) {
          kit = arm < 1.022 ? lime : ink;
        } else if (y < -.11 && y > -.63 && x < .36 && kit.r < kit.b * 1.45) {
          kit = mix(vec3(.009,.041,.24), vec3(.025,.36,.97),smoothstep(-.60,-.18,stripe));
          if (x > .18 && arm > .49) kit = arm < .51 ? lime : ink;
          if (x < .16 && z < -.02) {
            // Two tapered chevrons across the shoulder blades and a pocket band.
            float mark = stripe + .31;
            float edge = min(abs(mark) + .14*x - .02, abs(mark+.045) + .11*x - .011);
            kit = mix(lime,kit,smoothstep(-feather,feather,edge));
            if (y < -.47) kit *= .59;
            if (abs(y+.47) < .004) kit = ink;
            if (abs(y+.535-x*.34) < .005 && x < .036) kit = snow;
          }
        } else if (y < -.63 && y > -.925 && x < .23) {
          kit = mix(ink,vec3(.031,.043,.075),smoothstep(.117,.15,x));
          if (abs(y+.898) < .005 && x > .093) kit = lime;
        } else if (y < -1.22 && y > -1.423 && z < .063) {
          kit = abs(y+1.25)<.009 ? ink : (abs(y+1.234)<.005 ? lime : snow);
        } else if (y < -1.391 && y > -1.497) {
          kit = z < -.015 ? lime : ink;
        }
        diffuseColor.rgb = kit;`,
        )
  }
}

// The curved shield follows the helmet, independent of the rider's gaze.
function eyewear(head: T.Object3D) {
  const frame = new T.MeshStandardMaterial({ color: 0x111522, roughness: 0.55 })
  const straps: T.BufferGeometry[] = []
  const tube = (points: T.Vector3[], radius: number) =>
    straps.push(new T.TubeGeometry(new T.CatmullRomCurve3(points), 16, radius, 6))
  const vertices: number[] = [],
    colors: number[] = [],
    indices: number[] = []
  const rim: T.Vector3[] = []
  const tint = [0x102142, 0x156497, 0x6ae6fa, 0x18365c, 0x101931]
  for (let i = 0; i <= 24; i++) {
    const t = (i - 12) / 12,
      x = 0.077 * t
    const top = 0.069 - 0.012 * t * t
    const bottom = 0.012 + 0.019 * t ** 4 + 0.023 * Math.exp(-50 * t * t)
    const z = 0.118 - 0.054 * t * t
    rim.push(v(x, top, z))
    for (let j = 0; j < tint.length; j++) {
      const k = vertices.length / 3
      vertices.push(x, T.MathUtils.lerp(top, bottom, j / (tint.length - 1)), z - 0.001 * j)
      new T.Color(tint[j]).toArray(colors, k * 3)
      if (i && j) {
        const prev = k - tint.length
        indices.push(prev - 1, prev, k, prev - 1, k, k - 1)
      }
    }
  }
  const lens = new T.BufferGeometry()
  lens.setAttribute('position', new T.Float32BufferAttribute(vertices, 3))
  lens.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
  lens.setIndex(indices)
  lens.computeVertexNormals()
  head.add(
    new T.Mesh(
      lens,
      new T.MeshStandardMaterial({ vertexColors: true, side: T.DoubleSide, roughness: 0.19 }),
    ),
  )
  tube(rim, 0.003)
  for (const sign of [-1, 1]) {
    const p = (x: number, y: number, z: number) => v(sign * x, y, z)
    tube(
      [p(0.074, 0.052, 0.067), p(0.083, 0.052, 0.022), p(0.082, 0.048, -0.019), p(0.072, 0.025, -0.049)],
      0.0045,
    )
    tube(
      [
        p(0.069, 0.09, 0.046),
        p(0.077, 0.012, 0.027),
        p(0.051, -0.049, 0.046),
        p(0.027, -0.068, 0.066),
        p(0, -0.069, 0.067),
      ],
      0.0037,
    )
    tube([p(0.062, 0.09, -0.082), p(0.076, 0.012, -0.035), p(0.055, -0.039, 0.041)], 0.0035)
  }
  head.add(new T.Mesh(mergeGeometries(straps), frame))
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
      diffuseColor.rgb = mix(coat, vec3(.012,.21,.64),enamel);`,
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

export function rigCyclist(root: T.Group, model: T.Group, bike: T.Group) {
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
  fitRider(body, head)
  teamKit(body.material as T.MeshStandardMaterial)
  eyewear(head)
  paintFrame(part('body') as T.Mesh<T.BufferGeometry, T.MeshStandardMaterial>)
  // Cache the IK chains before posing the pelvis or the spine.
  const sides = ['L', 'R'].map((letter, index) => {
    const sign = index === 0 ? 1 : -1
    const get = (name: string) => bone(name + '_' + letter)
    const leg = limb(get('thigh'), get('calf'), get('foot'), v(0.03 * sign, 0, 1))
    const arm = limb(get('upperarm'), get('forearm'), get('hand'), v(sign * 0.21, -0.52, -1))
    const pedal = part('pedal_' + letter)
    for (const f of ['index', 'middle', 'ring', 'pinky']) {
      get(f + '_01').rotateX(-0.63)
      get(f + '_02').rotateX(-0.94)
      get(f + '_03').rotateX(-0.75)
    }
    return { arm, leg, pedal, sign }
  })
  hips.position.set(0, 0.972, -0.183)
  hips.rotation.set(0.41, 0, 0)
  bone('spine').rotation.set(0.42, 0, 0)
  bone('spine1').rotation.set(0.23, 0, 0)
  bone('neck').rotation.set(-0.635, 0, 0)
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
    head.rotation.set(-0.31 - 0.006 * pedalStroke, -sway, 0.7 * sway)
    hips.position.y = 0.972 + 0.0015 * pedalStroke
    hips.position.x = 0.007 * Math.sin(angle)
    for (const { arm, leg, pedal, sign } of sides) {
      const pitch = 0.2 - 0.083 * Math.cos(angle - 0.56) * sign
      pedal.rotation.x = pitch - angle
      // The ankle sits behind the spindle. Rotate its offset with the shoe sole.
      const foot = position(pedal).add(v(0.022 * sign, 0.101, -0.132).applyAxisAngle(v(1, 0, 0), pitch))
      leg(foot, turn(pitch, -0.05 * sign))
      arm(v(0.21 * sign, 0.959, 0.472), turn(-0.76, -sign * 1.24, 0))
    }
    rig.matrixWorld.makeRotationY(Math.PI)
    rig.matrixWorld.premultiply(root.matrixWorld)
    rig.updateMatrixWorld(true)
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
      animate = rigCyclist(root, model, bike)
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
