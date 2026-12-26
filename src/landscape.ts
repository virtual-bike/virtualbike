import * as T from 'three'
import { direction, sample, type Course } from './world.ts'

const v = (x: number, y: number, z: number) => new T.Vector3(x, y, z)
function random(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
}
const color = (c: string) => new T.Color(c)
class Batch {
  pos: number[] = []
  rgb: number[] = []
  tri(a: T.Vector3, b: T.Vector3, c: T.Vector3, col: T.Color, d = col, e = col) {
    this.pos.push(...a.toArray(), ...b.toArray(), ...c.toArray())
    this.rgb.push(...col.toArray(), ...d.toArray(), ...e.toArray())
  }
  quad(a: T.Vector3, b: T.Vector3, c: T.Vector3, d: T.Vector3, col: T.Color, other = col) {
    this.tri(a, b, c, col, col, other)
    this.tri(c, d, a, other, other, col)
  }
  build(lit = true) {
    const geometry = new T.BufferGeometry()
    geometry.setAttribute('position', new T.Float32BufferAttribute(this.pos, 3))
    geometry.setAttribute('color', new T.Float32BufferAttribute(this.rgb, 3))
    if (lit) geometry.computeVertexNormals()
    const props = { vertexColors: true, side: T.DoubleSide }
    const mesh = new T.Mesh(
      geometry,
      lit ? new T.MeshLambertMaterial(props) : new T.MeshBasicMaterial({ ...props, fog: false }),
    )
    mesh.receiveShadow = lit
    return mesh
  }
}
function texture(name: string) {
  const t = new T.TextureLoader().load('/art/' + name)
  t.wrapS = t.wrapT = T.RepeatWrapping
  t.anisotropy = 8
  t.colorSpace = T.SRGBColorSpace
  return t
}
const asphalt = texture('asphalt_01.jpg'),
  earth = texture('rocky_terrain_03.jpg'),
  stone = texture('mossy_rock.jpg'),
  fir = texture('spruce.png')
const flora = texture('verge.png')
export function horizon() {
  const panorama = texture('aurora.png')
  panorama.wrapT = T.ClampToEdgeWrapping
  panorama.wrapS = T.MirroredRepeatWrapping
  const sky = new T.Mesh(
    new T.SphereGeometry(2200, 64, 32),
    new T.ShaderMaterial({
      uniforms: { panorama: { value: panorama } },
      side: T.BackSide,
      depthWrite: false,
      vertexShader: `varying vec3 ray; void main(){ray=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: `varying vec3 ray; uniform sampler2D panorama;
 void main(){
 vec3 d=normalize(ray);
 float u=atan(d.x,-d.z)/3.141593+.585;
 float h=asin(d.y);
 float t=.332+h*1.72;
 t=t<.31?.31*exp((t-.31)*3.22):t;
 vec3 c=texture2D(panorama,vec2(u,t)).rgb;
 c=mix(c,vec3(.037,.22,.465),smoothstep(.87,1.03,t));
 gl_FragColor=vec4(c,1.);
 #include <colorspace_fragment>
 }`,
    }),
  )
  sky.renderOrder = -5
  return sky
}
function textured(b: Batch, map: T.Texture, size: number) {
  const m = b.build()
  m.material.map = map
  if (map === asphalt) {
    m.material.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <map_fragment>',
        `
 #include <map_fragment>
 vec3 grain=texture2D(map,vMapUv*2.53).rgb;
 diffuseColor.rgb=mix(diffuseColor.rgb,vec3(dot(diffuseColor.rgb,vec3(.333)))*vec3(.89,1.,1.14),.68);
 diffuseColor.rgb*=.8+grain*1.6;
 `,
      )
    }
  }
  const uv = []
  for (let i = 0; i < b.pos.length; i += 3) uv.push(b.pos[i] / size, b.pos[i + 2] / size)
  m.geometry.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  return m
}
class Grove {
  matrices: T.Matrix4[] = []
  colors: T.Color[] = []
  plant(p: T.Vector3, h: number, w: number, a: number, tint: T.Color) {
    const m = new T.Matrix4().makeRotationY(a)
    m.scale(v(w, h, 1)).setPosition(p.x, p.y + h * 0.5, p.z)
    this.matrices.push(m)
    this.colors.push(tint)
  }
  build(map: T.Texture) {
    const material = new T.MeshBasicMaterial({
      map,
      side: T.DoubleSide,
      alphaTest: 0.38,
      alphaToCoverage: true,
    })
    const m = new T.InstancedMesh(new T.PlaneGeometry(), material, this.matrices.length)
    this.matrices.forEach((a, i) => {
      m.setMatrixAt(i, a)
      m.setColorAt(i, this.colors[i])
    })
    if (map === flora)
      material.onBeforeCompile = (shader) => {
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <alphatest_fragment>',
          `
 float noise=fract(sin(dot(floor(vMapUv*220.),vec2(36.3,74.1)))*4711.);
 diffuseColor.a*=(.55+noise)*smoothstep(0.,.22,vMapUv.x)*smoothstep(0.,.22,1.-vMapUv.x);
 diffuseColor.rgb*=.43+.57*smoothstep(.0,.68,vMapUv.y);
 #include <alphatest_fragment>`,
        )
      }
    m.castShadow = map === fir
    return m
  }
}
const boulder = new T.IcosahedronGeometry(1, 1).getAttribute('position')
function rock(b: Batch, q: T.Vector3, r: number, rng: () => number) {
  const angle = rng() * 5,
    height = 0.63 + rng() * 0.65
  const pt = (i: number) => {
    const p = new T.Vector3().fromBufferAttribute(boulder, i)
    const scale = r * (0.95 + 0.17 * Math.cos(p.y * 7 + angle) + 0.12 * Math.sin(p.z * 15))
    p.y *= height
    p.x *= 1.23
    return p
      .multiplyScalar(scale)
      .applyAxisAngle(v(0, 1, 0), angle)
      .add(q)
  }
  const c = color('#cec2ae').multiplyScalar(0.7 + rng() * 0.36)
  for (let i = 0; i < boulder.count; i += 3) b.tri(pt(i), pt(i + 1), pt(i + 2), c)
}

export function scenery(c: Course, start: number, end: number) {
  const scene = new T.Group(),
    ground = new Batch(),
    trees = new Batch(),
    paint = new Batch(),
    road = new Batch(),
    rocks = new Batch(),
    forest = new Grove(),
    meadow = new Grove()
  const rng = random(start + 6818)
  function cross(s: number) {
    const p = sample(c, s),
      a = direction(c, s, 7),
      dx = Math.cos(a),
      dz = Math.sin(a),
      w = p.width / 2
    const extra = s - p.s
    const pos = (x: number, y = 0) =>
      v(p.x + x * dx + extra * dz, p.y + y + (extra * p.grade) / 100, p.z + x * dz - extra * dx)
    return { p, w, pos, dx, dz }
  }
  const turf = ['#b2cb7b', '#a4c073', '#bfcc86', '#ced490'].map(color)
  const land = (x: number, s: number) =>
    x < 0
      ? -Math.max(0, -x - 2) * 0.81
      : Math.max(0, x - 1) * (0.35 + 0.21 * Math.sin(s * 0.063) + 0.14 * Math.sin(s * 0.017))

  let last = cross(start)
  for (let s = start; s < end; s += 2) {
    const cur = cross(Math.min(end, s + 2))
    const { w, pos, p, dx, dz } = last
    const strip = (offset: number, width: number, y: number, col: string) => {
      const other = offset ? Math.sign(offset) * (cur.w - (w - Math.abs(offset))) : offset
      paint.quad(
        pos(offset - width / 2, y),
        pos(offset + width / 2, y),
        cur.pos(other + width / 2, y),
        cur.pos(other - width / 2, y),
        color(col),
      )
    }
    road.quad(pos(-w), pos(w), cur.pos(cur.w), cur.pos(-cur.w), color(p.gravel ? '#edc895' : '#aabbdb'))
    if (!p.gravel) {
      for (const sign of [-1, 1]) strip(sign * (w - 0.24), 0.105, 0.022, '#fff5d5')
      if (w >= 3 && s % 10 < 5) strip(0, 0.12, 0.023, '#ffda83')
    }
    for (const side of [-1, 1]) {
      const pt = (slot: number, off: number, dy: number) =>
        (slot === 0 ? pos : cur.pos)(side * ((slot === 0 ? w : cur.w) + off), dy)
      const widths = side === 1 ? [0, 0.32, 1.7, 4, 10, 19, 42, 84] : [0, 0.34, 1.8, 4, 12, 26]
      for (let i = 1; i < widths.length; i++) {
        const a = widths[i - 1],
          b = widths[i]
        const dst = (j: number, k: number) => pt(j, k, -0.022 + land(k * side, s + j * 2))
        const A = dst(0, a),
          B = dst(0, b),
          C = dst(1, b),
          D = dst(1, a)
        const col = i === 1 ? color('#e1dbcd') : turf[Math.floor(rng() * turf.length)]
        if (side > 0) ground.quad(A, B, C, D, col)
        else ground.quad(B, A, D, C, col)
      }
      if (side === -1 && Math.cos(s / 64 + 0.3) > -0.6) {
        const col = color('#80543a')
        const a = w + 0.74,
          b = cur.w + 0.74
        if (s % 4 === 0) {
          const q = pos(-a)
          const r = (x: number, z: number, h: number) => v(q.x + x, q.y + h, q.z + z)
          for (const i of [-0.074, 0.074]) {
            trees.quad(
              r(i, -0.074, -0.05),
              r(i, 0.074, -0.05),
              r(i, 0.074, 0.86),
              r(i, -0.074, 0.86),
              col,
            )
            trees.quad(
              r(-0.074, i, -0.05),
              r(0.074, i, -0.05),
              r(0.074, i, 0.86),
              r(-0.074, i, 0.86),
              col,
            )
          }
        }
        for (const h of [0.36, 0.73]) {
          trees.quad(
            pos(-a, h),
            cur.pos(-b, h),
            cur.pos(-b, h + 0.094),
            pos(-a, h + 0.094),
            color('#a3764a'),
          )
          trees.quad(
            pos(-a, h + 0.094),
            cur.pos(-b, h + 0.094),
            cur.pos(-b + 0.065, h + 0.094),
            pos(-a + 0.065, h + 0.094),
            color('#c19258'),
          )
        }
      }
      // Crossed foliage cards are anchored to the shoulder, independent of camera rotation.
      for (let i = 0; i < 10; i++) {
        const off = 0.58 + rng() ** 1.5 * 4.8,
          base = pos(side * (w + off), land(off * side, s) - 0.16),
          d = rng() * 2
        base.x += dz * d
        base.z -= dx * d
        base.y -= 0.1
        const h = 0.39 + rng() * 0.69
        const angle = rng() * 3,
          tint = color('#fffddf').multiplyScalar(0.58 + rng() * 0.52)
        meadow.plant(base, h, h * 2, angle, tint)
        meadow.plant(base, h * 0.84, h * 1.9, angle + 1.54, tint)
      }
      if ((side > 0 && rng() < 0.76) || rng() < 0.17) {
        const d = 3.1 + rng() * 5
        const q = pos(side * (w + d), land(side * d, s) - 0.3)
        rock(rocks, q, 0.36 + rng() ** 2 * (side > 0 ? 1.32 : 0.52), rng)
      }
    }
    if (s % 4 === 0) {
      const tree = (x: number, h: number) => {
        const q = pos(Math.sign(x) * w + x, land(x, s) - 1.22)
        const tint = color('#d6edee').multiplyScalar(0.5 + rng() * 0.61)
        const angle = rng() * Math.PI,
          width = h * (0.34 + rng() * 0.19)
        forest.plant(q, h, width, angle, tint)
        forest.plant(q, h, width, angle + 1.571, tint)
      }
      for (const off of [4 + rng() * 5, 10 + rng() * 6, 18 + rng() * 9, 30 + rng() * 16]) {
        if (rng() < 0.1) continue
        tree(off, 5 + rng() * 14)
      }
      if (Math.sin(s / 34 + 2.38) > 0.72 && rng() < 0.48) tree(-3 - rng() * 5, 10 + rng() * 10)
    }
    last = cur
  }
  const stones = textured(rocks, stone, 2.8)
  const uv = stones.geometry.getAttribute('uv')
  for (let i = 0; i < uv.count; i++) uv.setY(i, uv.getY(i) + rocks.pos[i * 3 + 1] / 2.8)
  const fence = textured(trees, stone, 1.5)
  fence.material.color.setScalar(2.5)
  stones.castShadow = fence.castShadow = true
  scene.add(
    textured(ground, earth, 6),
    textured(road, asphalt, 3.8),
    forest.build(fir),
    meadow.build(flora),
    stones,
    fence,
    paint.build(),
  )
  return scene
}
