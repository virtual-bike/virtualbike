import { sunGLSL, photoreal } from './photoreal.ts'
import { createBackdrop, backgroundShader, type Backdrop } from './background.ts'
import { buildings, type Facade } from './buildings.ts'
import { frontages } from './frontages.ts'
import { scannedPavement } from './pavement.ts'
import { Surface } from './surface.ts'
import * as T from 'three'
import { clamp, type Course } from './world.ts'
import {
  bridgeAt,
  type Environment,
  gradeTerrain,
  elevation,
  type Terrain,
  type RoadIndex,
} from './geography.ts'
import { forestFloor, naturalFlora } from './foliage.ts'
import { roadSurface, createGrove, section, atmosphere, earth, stone as rock } from './landscape.ts'

const textures = new Map<string, T.Texture>()
function texture(name: string) {
  let t = textures.get(name)
  if (!t) {
    t = new T.TextureLoader().load('/art/' + name)
    t.anisotropy = 4
    t.wrapS = t.wrapT = T.RepeatWrapping
    t.colorSpace = T.SRGBColorSpace
    textures.set(name, t)
  }
  return t
}

const skyShader = `uniform sampler2D panorama;
 ${backgroundShader}
 vec3 horizonColor(vec3 d){
  if(backgroundMode!=0) return customSky(d);
  float h=asin(d.y);
  float u=atan(d.x,-d.z)/3.14159265+.5;
  float t=.158+h*1.23;
  vec3 c=textureLod(panorama,vec2(u,clamp(t,.08,.999)),0.).rgb;
  c=mix(c,vec3(.033,.142,.32),smoothstep(.86,1.05,t));
  float glow=distance(d,normalize(vec3(.93,.37,.25)));
  c+=vec3(1.,.68,.32)*(.22*exp(-glow*5.)+1.8*exp(-glow*44.)+1.-smoothstep(.017,.023,glow));
  ${photoreal ? 'if(skyReady) return mix(c,skyRadiance(d),smoothstep(.025,.093,d.y));' : ''}
  return c;
 }`

function blended(group: T.Group, backdrop: Backdrop) {
  const panorama = texture('northwest/shore.png')
  group.traverse((node) => {
    if (node instanceof T.Mesh) atmosphere(node.material, panorama, skyShader, backdrop)
  })
  return group
}

// The background stays at infinity. Ripples on the lake use world coordinates
// so their parallax follows the road as the bicycle approaches the shoreline.
export function waterfront() {
  const panorama = texture('northwest/shore.png')
  panorama.wrapS = T.MirroredRepeatWrapping
  panorama.wrapT = T.ClampToEdgeWrapping
  const background = createBackdrop(panorama)
  const uniforms = { ...background.backdrop, time: { value: 0 } }
  const sky = new T.Mesh(
    new T.SphereGeometry(2400, 60, 30),
    new T.ShaderMaterial({
      uniforms,
      side: T.BackSide,
      depthWrite: false,
      vertexShader: `varying vec3 ray; void main(){ray=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: `varying vec3 ray;
 ${skyShader}
 void main(){
  vec3 c=horizonColor(normalize(ray));
  gl_FragColor=vec4(c,1.);
  #include <colorspace_fragment>
 }`,
    }),
  )
  sky.renderOrder = 5
  const water = new T.Mesh(
    new T.PlaneGeometry(2900, 2900),
    new T.ShaderMaterial({
      uniforms,
      vertexShader: `varying vec3 surface;void main(){surface=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(surface,1.);}`,
      fragmentShader: `varying vec3 surface; uniform sampler2D panorama; uniform float time;
 ${backgroundShader}
 float ripple(vec2 p){
 return sin(p.x*4.26+sin(p.y*2.3+time)+time)+.56*sin(8.1*p.x+p.y*1.98-time*1.74)+.24*sin(15.*p.x-1.12*p.y+sin(3.*p.y)+time*2.);
 }
 void main(){
  vec3 d=normalize(surface-cameraPosition);
  float dist=length(surface-cameraPosition);
  float wave=ripple(surface.xz)*.014*mix(1.,.08,smoothstep(12.,95.,dist));
  vec3 n=normalize(vec3(wave,1.,ripple(surface.zx*.84)*.013*mix(1.,.09,smoothstep(12.,95.,dist))));
  vec3 r=reflect(d,n);
  vec3 sun=normalize(vec3(${photoreal ? sunGLSL : '.93,.37,.25'}));
  float gleam=pow(max(0.,dot(sun,r)),280.);
  vec2 uv=vec2(atan(r.x,-r.z)/3.14159+.5,.156+max(.0,r.y)*.75);
  vec3 refl=backgroundMode==0 ? textureLod(panorama,uv,1.).rgb : customSky(r);
  ${photoreal ? 'if(skyReady && backgroundMode==0) refl=mix(refl,skyRadiance(r),smoothstep(.025,.093,r.y));' : ''}
  vec3 base=vec3(.012,.185,.227)+vec3(wave*.28);
  vec3 c=mix(base,refl*vec3(.58,.81,.97),.19+.45*pow(1.-max(0.,-d.y),4.));
  ${photoreal ? 'c=mix(vec3(.014,.071,.082)+wave*.18,refl*.72,.09+.55*pow(1.-max(0.,-d.y),4.));' : ''}
  c+=vec3(2.,1.4,.75)*gleam;
  c=mix(c,vec3(.32,.51,.60),smoothstep(100.,820.,dist)*.68);
  // Match the linear-RGB distant water in the relief and splat horizons before the plane ends.
  if(backgroundMode==2) c=mix(c,vec3(.226,.393,.49),smoothstep(180.,540.,dist));
  gl_FragColor=vec4(c,1.);
  #include <colorspace_fragment>
 }`,
    }),
  )
  water.rotation.x = -Math.PI / 2
  water.renderOrder = 4
  return {
    sky,
    water,
    ...background,
    update(p: T.Vector3, y: number, seconds: number) {
      sky.position.copy(p)
      water.position.set(p.x, y, p.z)
      background.relief.material.uniforms.waterLevel.value = Math.max(0, y)
      uniforms.time.value = seconds
    },
  }
}

function random(seed: number) {
  let i = seed | 0
  return () => {
    i = (Math.imul(i, 1664525) + 1013904223) | 0
    return (i >>> 0) / 4294967296
  }
}
// Land cover tiles use the mapped water mask in place of one lake plane.
// Share the reflection shader and clock with the existing waterfront.
function mappedWater(t: Terrain, material: T.ShaderMaterial) {
  const points: number[] = [],
    indices: number[] = []
  for (let i = 0; i < t.heights.length; i++) {
    const x = i % t.cols,
      z = Math.floor(i / t.cols)
    points.push(t.x + x * t.step, t.heights[i] + 0.045, t.z + z * t.step)
    if (x === t.cols - 1 || z === t.rows - 1 || t.cover![i] !== 8) continue
    indices.push(i, i + t.cols, i + 1, i + 1, i + t.cols, i + t.cols + 1)
  }
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.Float32BufferAttribute(points, 3))
  geometry.setIndex(indices)
  return new T.Mesh(
    geometry,
    new T.ShaderMaterial({
      uniforms: material.uniforms,
      vertexShader: material.vertexShader,
      fragmentShader: material.fragmentShader,
      side: T.DoubleSide,
    }),
  )
}

const coverColors = [
  '',
  '#c0b7a8',
  '#bcd782',
  '#dfc277',
  '#64985c',
  '#efdaac',
  '#a59888',
  '#e4edf0',
  '#5395ac',
  '#b9b39e',
  '#aaa79e',
]
function terrain(t: Terrain, waterLevel: number) {
  const bed = new Surface(),
    idx: number[] = []
  // Bake soft ground occlusion beneath the measured crowns.
  const occlusion = new Float32Array(t.heights.length)
  for (const [x, z, h] of t.trees) {
    const u = (x - t.x) / t.step,
      v = (z - t.z) / t.step,
      r = clamp(h * 0.29, 2, 7) / t.step
    for (let j = Math.max(0, Math.ceil(v - r)); j <= Math.min(t.rows - 1, v + r); j++)
      for (let i = Math.max(0, Math.ceil(u - r)); i <= Math.min(t.cols - 1, u + r); i++)
        occlusion[j * t.cols + i] += Math.max(0, 1 - ((i - u) ** 2 + (j - v) ** 2) / (r * r))
  }
  for (let i = 0; i < t.heights.length; i++) {
    const col = i % t.cols,
      row = Math.floor(i / t.cols)
    const x = t.x + col * t.step,
      z = t.z + row * t.step,
      y = t.heights[i]
    const tint = new T.Color('#c4e096').lerp(
      new T.Color('#88b776'),
      0.5 + 0.32 * Math.sin(x * 0.17 + z * 0.08) + 0.18 * Math.cos(z * 0.29),
    )
    const cover = t.cover?.[i]
    if (cover)
      tint.lerp(new T.Color(coverColors[cover]), [1, 5, 6, 7, 8, 9, 10].includes(cover) ? 1 : 0.78)
    tint.lerp(new T.Color('#f6bd8b'), clamp(1.5 - (y - waterLevel), 0, 1))
    bed.vertex(x, y, z, tint.multiplyScalar(1 - 0.6 * Math.min(1, occlusion[i])), x / 5, z / 5)
    if (col > 0 && row > 0) idx.push(i - t.cols - 1, i - 1, i, i, i - t.cols, i - t.cols - 1)
  }
  const mesh = bed.mesh(texture('northwest/leafy-grass.jpg'), idx)
  // Blend the mapped ground into the same snow line as the regional mesh.
  mesh.geometry.setAttribute(
    'cover',
    new T.Float32BufferAttribute(
      Array.from(t.cover ?? new Uint8Array(t.heights.length), (code) =>
        [1, 5, 6, 7, 8, 9, 10].includes(code) ? 1 : 0,
      ),
      1,
    ),
  )
  mesh.material.onBeforeCompile = (shader) => {
    shader.vertexShader =
      'attribute float cover; varying float mineral;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nmineral=cover;',
      )
    shader.fragmentShader =
      'varying float mineral; uniform float snowLine;\n' +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        `
    #include <color_fragment>
    vec3 p=ray+cameraPosition;
    float grain=noise2d(p.xz*5.)-.5;
    diffuseColor.rgb=mix(diffuseColor.rgb,vColor.rgb*(.68+.23*grain),mineral);
    if(p.y>snowLine-150.){
      float patchiness=100.*noise2d(p.xz*.028)+36.*noise2d(p.xz*.14)+14.*grain;
      float snow=smoothstep(118.,139.,p.y-snowLine+patchiness-60.*(1.-abs(normalize(cross(dFdx(p),dFdy(p))).y)));
      diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.77,.86,.97)*(.91+.14*grain),snow);
    }
    `,
      )
  }
  return forestFloor(mesh, earth, rock, occlusion)
}

function streets(t: Terrain, nearest: RoadIndex) {
  const surface = new Surface(),
    col = new T.Color('#a5aab8')
  for (const line of t.streets) {
    for (let i = 1; i < line.length; i++) {
      const [x, z] = line[i - 1],
        [x2, z2] = line[i]
      const len = Math.hypot(x - x2, z - z2)
      if (len < 0.2 || len > 1000) continue
      const nx = ((z - z2) / len) * 2.9,
        nz = ((x2 - x) / len) * 2.9
      function edge(d: number, side: number) {
        const u = x + d * (x2 - x) + side * nx,
          v = z + d * (z2 - z) + side * nz
        return new T.Vector3(u, elevation(t, u, v) + 0.065, v)
      }
      const steps = Math.ceil(len / 3)
      for (let j = 0; j < steps; j++) {
        const f = j / steps,
          g = (j + 1) / steps
        if (nearest(x + f * (x2 - x), z + f * (z2 - z)).edge < 0.4) continue
        surface.quad(edge(f, -1), edge(f, 1), edge(g, 1), edge(g, -1), col, 1.5, len / steps / 4)
        if (surface.pos.length > 600000) throw Error('Street tile too dense.')
      }
    }
  }
  return surface.mesh(texture('asphalt_01.jpg'))
}

export function buildTerrain(
  raw: Terrain,
  nearest: RoadIndex,
  env: Environment,
  backdrop: Backdrop,
  water?: T.ShaderMaterial,
  facade?: (wall: Facade) => void,
  photo?: ImageBitmap,
) {
  const level = env.waterLevelM
  const t = gradeTerrain(raw, nearest, env)
  const group = new T.Group(),
    grove = createGrove(),
    maples = new Surface()
  const rng = random(t.x * 313 + t.z * 127)
  group.add(terrain(t, level))
  if (photo) group.add(frontages(t.buildings, nearest, photo, grove))
  const ordinary = photo ? t.buildings.filter((b) => !b.frontUV) : t.buildings
  if (ordinary.length)
    group.add(buildings(ordinary, nearest, (x, z) => elevation(t, x, z), grove, facade))
  if (t.streets.length) group.add(streets(t, nearest))
  const flora = random(t.x * 31 + t.z * 13 + 902)
  const understory = random(t.x * 307 + t.z * 151 + 33)
  let bladesLeft = 1600
  let remaining = 1400
  for (const [x, z, h, kind] of t.trees) {
    const y = elevation(t, x, z),
      edge = nearest(x, z).edge
    if (y < level - 0.1 || edge < 1.3 || (edge > 35 && rng() < 0.42)) continue
    if (naturalFlora && edge < 16 && h > 4 && bladesLeft > 0) {
      // Colonies of low blades and ferns around the outer edge of the crown.
      // Draw from a separate stream so enabling them never moves a tree.
      const bearing = understory() * 2 * Math.PI
      const radius = clamp(h * 0.24, 1.6, 5)
      for (let j = 0; j < 13 && bladesLeft > 0; j++) {
        const angle = bearing + (understory() - 0.5) * 1.7
        const r = radius * (0.46 + understory() * 0.93)
        const u = x + Math.cos(angle) * r,
          v = z + Math.sin(angle) * r
        const col = (u - t.x) / t.step,
          row = (v - t.z) / t.step
        if (col < 0 || row < 0 || col >= t.cols - 1 || row >= t.rows - 1) continue
        const i = Math.floor(row) * t.cols + Math.floor(col)
        const cover = t.cover?.[i]
        if (
          (cover && (cover < 2 || cover > 4)) ||
          nearest(u, v).edge < Math.max(2.15, env.sidewalkM ?? 0)
        )
          continue
        // Match the bed's diagonal exactly. Bilinear elevation can leave short
        // blades floating several centimetres above a steep triangle.
        const f = col % 1,
          g = row % 1,
          heights = t.heights
        const y =
          heights[i] * (1 - Math.max(f, g)) +
          heights[i + t.cols + 1] * Math.min(f, g) +
          (f > g ? heights[i + 1] : heights[i + t.cols]) * Math.abs(f - g)
        if (
          y < level + 0.1 ||
          (env.background?.kind === 'relief' && y >= (env.background.snowLineM ?? Infinity))
        )
          continue
        const height = 0.12 + 0.29 * understory() ** 2
        grove.understory(
          new T.Vector3(u, y - 0.01, v),
          height,
          understory() * Math.PI,
          0.57 + 0.62 * understory(),
        )
        bladesLeft--
      }
    }
    // Break up bare lawns with colonies rooted in the actual terrain.
    // Keep their seeds independent from the measured tree canopy.
    if (edge < 24 && h > 5 && remaining > 0 && flora() < 0.77) {
      const bearing = flora() * Math.PI * 2,
        reach = 1.4 + flora() * 2.7
      const n = 3 + Math.floor(flora() * 8)
      for (let j = 0; j < n; j++) {
        const a = bearing + (flora() - 0.5) * 2.1,
          r = flora() * reach + 0.45
        const u = x + Math.cos(a) * r,
          v = z + Math.sin(a) * r
        if (
          u < t.x ||
          u > t.x + (t.cols - 1) * t.step ||
          v < t.z ||
          v > t.z + (t.rows - 1) * t.step ||
          nearest(u, v).edge < 1.8
        )
          continue
        const base = elevation(t, u, v)
        if (base < level + 0.04) continue
        const spot = new T.Vector3(u, base - 0.065, v)
        const size = 0.29 + flora() ** 2 * 1.12
        const tint = new T.Color(0.58 + flora() * 0.39, 0.68 + flora() * 0.47, 0.52 + flora() * 0.3)
        if (j % 3 === 0)
          grove.tree(spot, size * 1.17, size * 1.78, flora() * Math.PI, tint, 'shrub')
        else grove.tuft(spot, size * 0.6, size * 1.16, flora() * Math.PI, tint)
        remaining--
      }
    }
    const pine = kind === 'conifer' || (!kind && rng() < 0.36)
    const p = new T.Vector3(x, y - 0.22, z)
    const angle = rng() * Math.PI
    const w = Math.min(h * (pine ? 0.46 : 0.83) * (0.85 + rng() * 0.4), Math.max(edge * 1.85, 5))
    const tint = new T.Color('#f5fff1').multiplyScalar(0.88 + rng() * 0.58)
    if (!pine && h > 7 && rng() < 0.23 && edge >= 17) {
      for (const r of [angle, angle + Math.PI / 2]) {
        const offset = new T.Vector3(Math.cos(r), 0, Math.sin(r)).multiplyScalar(w * 0.7)
        const a = p.clone().sub(offset),
          b = p.clone().add(offset),
          up = new T.Vector3(0, h, 0)
        maples.quad(a, b, b.clone().add(up), a.clone().add(up), tint)
      }
    } else grove.tree(p, h, w, angle, tint, pine ? 'pine' : h < 4 ? 'shrub' : 'leaf', edge < 17)
  }
  if (maples.pos.length) {
    const maple = maples.mesh(texture('northwest/maple.png'))
    maple.material.alphaTest = 0.46
    maple.castShadow = true
    group.add(maple)
  }
  group.add(grove.build())
  blended(group, backdrop)
  if (water && t.water.length) group.add(mappedWater(t, water))
  return group
}

// A continuous curb and painted steel rail share a single shadow-casting
// mesh per chunk. Use course distance for the spacing across chunk seams.
type Section = ReturnType<typeof section>
const concrete = new T.Color('#a5a39b'),
  steel = new T.Color('#456367'),
  highlight = new T.Color('#809697')
function bridgeSide(deck: Surface, a: Section, b: Section, side: number) {
  const point = (p: Section, d: number, y: number) => p.pos(side * (p.w + d), y)
  function beam(x: number, w: number, y: number, h: number, color: T.Color, top = color) {
    const at = (p: Section) => [
      point(p, x, y),
      point(p, x, y + h),
      point(p, x + w, y + h),
      point(p, x + w, y),
    ]
    const u = at(a),
      v = at(b)
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4
      deck.quad(u[i], u[j], v[j], v[i], i === 1 ? top : color)
    }
  }
  beam(-a.w, a.w + 1.05, -0.62, 0.59, concrete)
  beam(0.04, 0.97, -0.03, 0.17, concrete)
  beam(0.74, 0.14, 1.19, 0.095, steel, highlight)
  for (const y of [0.38, 0.65, 0.92]) beam(0.78, 0.055, y, 0.047, steel, highlight)
  if (a.s % 2 === 0) {
    const corners = [
      [0.73, 0],
      [0.89, 0],
      [0.89, 0.15],
      [0.73, 0.15],
    ].map(([d, t]) => point(a, d, 0.14).lerp(point(b, d, 0.14), t))
    const up = new T.Vector3(0, 1.05, 0)
    corners.forEach((p, i) => {
      const q = corners[(i + 1) % 4]
      deck.quad(p, q, q.clone().add(up), p.clone().add(up), steel)
    })
  }
}

export function geoRoad(
  c: Course,
  start: number,
  end: number,
  weather: T.Vector4,
  backdrop: Backdrop,
) {
  const group = new T.Group(),
    shoulder = new Surface(),
    deck = new Surface(),
    sidewalk = new Surface(),
    litter = new Surface(),
    grove = createGrove()
  const stone = new T.Color('#fff1c7'),
    verge = new T.Color('#aeca85'),
    grass = new Surface()
  let a = section(c, start)
  for (let s = start + 1; ; s++) {
    const b = section(c, Math.min(s, end))
    for (const side of [-1, 1]) {
      if (bridgeAt(c.environment, (a.s + b.s) * 0.5)) {
        bridgeSide(deck, a, b, side)
        continue
      }
      const at = (p: typeof a, d: number, h: number) => p.pos((p.w + d) * side, h)
      // Seed from absolute metres so the scatter survives revisiting a chunk.
      if (scannedPavement && !a.gravel) {
        const rng = random(Math.imul(a.s, 73856093) + side * 65537)
        const cluster = 0.5 + 0.5 * Math.sin(side * 1.73 + a.s * 0.49)
        const n = Math.floor(4 + cluster ** 3 * 24 * rng())
        for (let j = 0; j < n; j++) {
          const angle = rng() * Math.PI * 2
          const leaf = rng() < 0.35
          const size = leaf ? 0.03 + 0.048 * rng() : 0.009 + 0.016 * rng()
          const offset = -0.028 - rng() ** 3 * (0.27 + cluster * 0.48)
          const t = 0.09 + 0.82 * rng()
          const pos = (l: number, w: number, h: number) => {
            const d = offset + size * (l * Math.cos(angle) - w * Math.sin(angle))
            const f = t + size * (l * Math.sin(angle) + w * Math.cos(angle))
            return at(a, d, h).lerp(at(b, d, h), f)
          }
          const tint = new T.Color(
            leaf ? (rng() < 0.5 ? '#ba7828' : '#846531') : '#867760',
          ).multiplyScalar(0.55 + rng() * 0.65)
          litter.quad(
            pos(-1, 0, 0.005),
            pos(0, -0.46, 0.004),
            pos(1, 0, 0.008),
            pos(0.16, 0.48, 0.011),
            tint,
          )
        }
      }
      const walk = c.environment?.sidewalkM
      if (walk) {
        const top = 0.115
        const curb = new T.Color('#a29989'),
          slab = new T.Color('#b3aa9c')
        const strip = (d: number, h: number, f: number, k: number, tint: T.Color) =>
          sidewalk.quad(
            at(a, d, h),
            at(b, d, h),
            at(b, f, k),
            at(a, f, k),
            tint,
            0.5,
            0.5 * Math.abs(f - d),
          )
        strip(0, -0.015, 0.01, top, curb)
        strip(0.01, top, 0.165, top, slab)
        strip(0.165, top, 0.18, top - 0.008, curb)
        strip(
          0.18,
          top - 0.008,
          walk,
          top,
          slab.multiplyScalar(0.88 + Math.sin(a.s * 37.1) ** 2 * 0.12),
        )
        strip(walk, top, walk, -0.35, curb)
        const joint = new T.Color('#706b62')
        sidewalk.quad(
          at(a, 0.18, top - 0.003),
          at(a, walk, top + 0.005),
          at(a, walk, top + 0.005).lerp(at(b, walk, top + 0.002), 0.012),
          at(a, 0.18, top - 0.003).lerp(at(b, 0.18, top - 0.006), 0.012),
          joint,
        )
        continue
      }
      // Interpolate the same shoulder profile on both sides of chunk seams.
      const reach = ({ s, gravel }: Section) =>
        scannedPavement && !gravel
          ? 0.38 + 0.14 * Math.sin(s * 0.79 + side) + 0.085 * Math.sin(s * 2.45)
          : 0.36
      shoulder.quad(
        at(a, 0, -0.004),
        at(a, reach(a), -0.035),
        at(b, reach(b), -0.035),
        at(b, 0, -0.004),
        stone,
        0.36,
        1,
      )
      const points = [
        at(a, reach(a), -0.035),
        at(a, 2.1, -0.21),
        at(b, 2.1, -0.21),
        at(b, reach(b), -0.035),
      ]
      for (const i of [0, 1, 3, 1, 2, 3]) {
        const v = points[i]
        grass.vertex(v.x, v.y, v.z, verge, v.x / 5, v.z / 5)
      }
      grove.verge(a.s, b.s, side, 2.1, (d, t) => at(a, d, -d * 0.1).lerp(at(b, d, -d * 0.1), t))
    }
    if (s >= end) break
    a = b
  }
  if (litter.pos.length) {
    const debris = litter.mesh()
    debris.userData.range = 42
    group.add(debris)
  }
  if (sidewalk.pos.length) {
    const walk = sidewalk.mesh(texture('asphalt_01.jpg'))
    walk.material.color.setScalar(4.8)
    group.add(walk)
  }
  if (deck.pos.length) {
    const mesh = deck.mesh()
    mesh.castShadow = true
    group.add(mesh)
  }
  group.add(roadSurface(c, start, end, 1, weather))
  if (shoulder.pos.length)
    group.add(
      shoulder.mesh(texture('grass_ground.jpg')),
      forestFloor(grass.mesh(texture('northwest/leafy-grass.jpg')), earth, rock),
      grove.build(),
    )
  return blended(group, backdrop)
}
