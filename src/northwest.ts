import * as T from 'three'
import { clamp, type Course } from './world.ts'
import { gradeTerrain, elevation, type Terrain, type RoadIndex } from './geography.ts'
import { roadSurface, createGrove, section, atmosphere } from './landscape.ts'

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
 vec3 horizonColor(vec3 d){
  float h=asin(d.y);
  float u=atan(d.x,-d.z)/3.14159265+.5;
  float t=.158+h*1.23;
  vec3 c=textureLod(panorama,vec2(u,clamp(t,.08,.999)),0.).rgb;
  c=mix(c,vec3(.033,.142,.32),smoothstep(.86,1.05,t));
  float glow=distance(d,normalize(vec3(.93,.37,.25)));
  c+=vec3(1.,.68,.32)*(.22*exp(-glow*5.)+1.8*exp(-glow*44.)+1.-smoothstep(.017,.023,glow));
return c;
 }`

function blended(group: T.Group) {
  const panorama = texture('northwest/shore.png')
  group.traverse((node) => {
    if (node instanceof T.Mesh) atmosphere(node.material, panorama, skyShader)
  })
  return group
}

// The background stays at infinity. Ripples on the lake use world coordinates
// so their parallax follows the road as the bicycle approaches the shoreline.
export function waterfront() {
  const panorama = texture('northwest/shore.png')
  panorama.wrapS = T.MirroredRepeatWrapping
  panorama.wrapT = T.ClampToEdgeWrapping
  const uniforms = { panorama: { value: panorama }, time: { value: 0 } }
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
 float ripple(vec2 p){
 return sin(p.x*4.26+sin(p.y*2.3+time)+time)+.56*sin(8.1*p.x+p.y*1.98-time*1.74)+.24*sin(15.*p.x-1.12*p.y+sin(3.*p.y)+time*2.);
 }
 void main(){
  vec3 d=normalize(surface-cameraPosition);
  float dist=length(surface-cameraPosition);
  float wave=ripple(surface.xz)*.014*mix(1.,.08,smoothstep(12.,95.,dist));
  vec3 n=normalize(vec3(wave,1.,ripple(surface.zx*.84)*.013*mix(1.,.09,smoothstep(12.,95.,dist))));
  vec3 r=reflect(d,n);
  vec3 sun=normalize(vec3(.93,.37,.25));
  float gleam=pow(max(0.,dot(sun,r)),280.);
  vec2 uv=vec2(atan(r.x,-r.z)/3.14159+.5,.156+max(.0,r.y)*.75);
  vec3 refl=textureLod(panorama,uv,1.).rgb;
  vec3 base=vec3(.012,.185,.227)+vec3(wave*.28);
  vec3 c=mix(base,refl*vec3(.58,.81,.97),.19+.45*pow(1.-max(0.,-d.y),4.));
  c+=vec3(2.,1.4,.75)*gleam;
  c=mix(c,vec3(.32,.51,.60),smoothstep(100.,820.,dist)*.68);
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
    update(p: T.Vector3, y: number, seconds: number) {
      sky.position.copy(p)
      water.position.set(p.x, y, p.z)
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
class Surface {
  pos: number[] = []
  uv: number[] = []
  colors: number[] = []
  vertex(x: number, y: number, z: number, col: T.Color, u: number, v: number) {
    this.pos.push(x, y, z)
    this.colors.push(col.r, col.g, col.b)
    this.uv.push(u, v)
  }
  quad(a: T.Vector3, b: T.Vector3, c: T.Vector3, d: T.Vector3, color: T.Color, u = 1, v = 1) {
    this.vertex(a.x, a.y, a.z, color, 0, 0)
    this.vertex(b.x, b.y, b.z, color, u, 0)
    this.vertex(d.x, d.y, d.z, color, 0, v)
    this.vertex(b.x, b.y, b.z, color, u, 0)
    this.vertex(c.x, c.y, c.z, color, u, v)
    this.vertex(d.x, d.y, d.z, color, 0, v)
  }
  mesh(map: T.Texture | null = null, indices?: number[]) {
    const g = new T.BufferGeometry()
    g.setAttribute('position', new T.Float32BufferAttribute(this.pos, 3))
    g.setAttribute('color', new T.Float32BufferAttribute(this.colors, 3))
    g.setAttribute('uv', new T.Float32BufferAttribute(this.uv, 2))
    if (indices) g.setIndex(indices)
    g.computeVertexNormals()
    const mesh = new T.Mesh(
      g,
      new T.MeshLambertMaterial({ map, vertexColors: true, side: T.DoubleSide }),
    )
    mesh.receiveShadow = true
    return mesh
  }
}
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
    tint.lerp(new T.Color('#f6bd8b'), clamp(1.5 - (y - waterLevel), 0, 1))
    bed.vertex(x, y, z, tint.multiplyScalar(1 - 0.6 * Math.min(1, occlusion[i])), x / 5, z / 5)
    if (col > 0 && row > 0) idx.push(i - t.cols - 1, i - 1, i, i, i - t.cols, i - t.cols - 1)
  }
  return bed.mesh(texture('northwest/leafy-grass.jpg'), idx)
}

function buildings(
  t: Terrain,
  nearest: RoadIndex,
  rng: () => number,
  grove: ReturnType<typeof createGrove>,
) {
  const walls = new Surface()
  const garden = random(t.x * 3 + t.z * 13 + 1121)
  let hedges = 0
  const palette = ['#cdc7b4', '#8f9689', '#58707c', '#625e55', '#ad7954', '#d7cec0', '#764334']
  for (const { ring, height } of t.buildings) {
    const pts = ring.map(([x, z]) => new T.Vector2(x, z))
    if (pts[0].equals(pts.at(-1)!)) pts.pop()
    if (pts.length < 3 || pts.some((p) => nearest(p.x, p.y).edge < 0.85)) continue
    const floor = pts.map((p) => elevation(t, p.x, p.y)),
      min = Math.min(...floor) - 0.35
    const y = floor.reduce((a, b) => a + b, 0) / floor.length + Math.max(3, height)
    const col = new T.Color(palette[Math.floor(rng() * palette.length)])
    const roof = new T.Color(rng() < 0.24 ? '#704d40' : '#45494b').multiplyScalar(0.6 + rng() * 0.7)
    const ccw = T.ShapeUtils.isClockWise(pts)
    // Align a gable with the longest wall. Split faces crossing the ridge so
    // even concave footprints can keep their original outline.
    const sides = pts.map((p, i) => pts[(i + 1) % pts.length].clone().sub(p))
    const axis = sides.reduce((a, b) => (a.lengthSq() > b.lengthSq() ? a : b))
    const normal = new T.Vector2(-axis.y, axis.x).normalize()
    const offset = pts.map((p) => normal.dot(p)),
      low = Math.min(...offset),
      high = Math.max(...offset)
    const span = high - low,
      ridge = (high + low) * 0.5
    const pitch = height < 8 && span < 23 && span > 1 ? Math.min(0.64, 6.6 / span) : 0
    const signed = (p: T.Vector2) => normal.dot(p) - ridge
    const top = (p: T.Vector2) => y + pitch * (span / 2 - Math.abs(signed(p)))
    const point = (p: T.Vector2, h: number) => new T.Vector3(p.x, h, p.y)
    const split = (p: T.Vector2, q: T.Vector2) =>
      p.clone().lerp(q, signed(p) / (signed(p) - signed(q)))
    const crosses = (p: T.Vector2, q: T.Vector2) => pitch && signed(p) * signed(q) < 0
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i],
        b = pts[(i + 1) % pts.length],
        w = a.distanceTo(b)
      walls.quad(
        point(a, min),
        point(b, min),
        point(b, y),
        point(a, y),
        col,
        Math.max(1, Math.round(w / 3.1)),
        Math.max(1, Math.round((y - min) / 3.2)),
      )
      const lip = height < 8 ? 0.34 : 0.2
      const nx = ((b.y - a.y) / (w || 1)) * (ccw ? -lip : lip),
        nz = ((a.x - b.x) / (w || 1)) * (ccw ? -lip : lip)
      const radius = nearest(a.x, a.y).edge
      // Only model relief on nearby facades. Distant windows are shaded
      // in the wall material and add no geometry or extra draw calls.
      if (radius < 42 && w > 2 && w < 60 && y - min < 24 && walls.pos.length < 600000) {
        const along = (u: number, up: number, push: number) =>
          new T.Vector3(
            a.x + (b.x - a.x) * u + (nx * push) / lip,
            up,
            a.y + (b.y - a.y) * u + (nz * push) / lip,
          )
        const molding = (
          u: number,
          v: number,
          up: number,
          thick: number,
          depth: number,
          tone: T.Color,
        ) => {
          const left = along(u, up, depth),
            right = along(v, up, depth)
          walls.quad(
            left,
            right,
            along(v, up + thick, depth),
            along(u, up + thick, depth),
            tone,
            0,
            0,
          )
          walls.quad(
            along(u, up + thick, 0),
            along(v, up + thick, 0),
            along(v, up + thick, depth),
            along(u, up + thick, depth),
            tone,
            0,
            0,
          )
        }
        const rows = Math.max(1, Math.round((y - min) / 3.2)),
          cols = Math.max(1, Math.round(w / 3.1))
        const sash = roof.clone().lerp(new T.Color('#e3dace'), 0.48)
        for (let j = 0; j < rows; j++) {
          const floorH = (y - min) / rows,
            base = min + floorH * j
          if (j > 0) molding(0, 1, base, 0.13, 0.098, roof)
          for (let k = 0; k < cols; k++) {
            const l = (k + 0.158) / cols,
              r = (k + 0.842) / cols
            molding(l, r, base + floorH * 0.218, 0.095, 0.204, sash)
            molding(l, r, base + floorH * 0.78, 0.14, 0.19, roof)
          }
        }
        molding(0, 1, y - 0.15, 0.145, 0.27, roof)
        if (garden() < 0.51)
          for (let dist = 0.8; dist < w && hedges < 135; dist += 1.12) {
            const place = along(dist / w, 0, 1.28)
            if (nearest(place.x, place.z).edge < 2) continue
            place.y = elevation(t, place.x, place.z) - 0.11
            const h = 0.92 + garden() * 0.98
            grove.tree(place, h, 1.72, garden() * Math.PI, new T.Color(0.87, 1.02, 0.86), 'shrub')
            hedges++
          }
      }
      const out = (p: T.Vector2) => point(p, top(p) + 0.04).add(new T.Vector3(nx, 0, nz))
      const eave = (p: T.Vector2, q: T.Vector2) => {
        if (pitch)
          walls.quad(point(p, y), point(q, y), point(q, top(q)), point(p, top(p)), col, 0, 0)
        walls.quad(point(p, top(p) - 0.12), point(q, top(q) - 0.12), out(q), out(p), roof, 0, 0)
      }
      if (crosses(a, b)) {
        const mid = split(a, b)
        eave(a, mid)
        eave(mid, b)
      } else eave(a, b)
    }
    for (const tri of T.ShapeUtils.triangulateShape(pts, [])) {
      const sides = [[] as T.Vector2[], [] as T.Vector2[]]
      for (let i = 0; i < 3; i++) {
        const p = pts[tri[i]],
          q = pts[tri[(i + 1) % 3]]
        if (!pitch || signed(p) <= 0) sides[0].push(p)
        if (pitch && signed(p) >= 0) sides[1].push(p)
        if (crosses(p, q)) for (const half of sides) half.push(split(p, q))
      }
      for (const half of sides)
        for (let i = 2; i < half.length; i++) {
          for (const p of [half[0], half[i - 1], half[i]])
            walls.vertex(p.x, top(p) + 0.04, p.y, roof, 0, 0)
        }
    }
  }
  const mesh = walls.mesh()
  mesh.castShadow = true
  mesh.material.onBeforeCompile = (shader) => {
    shader.vertexShader =
      'varying vec2 facade;\n' +
      shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nfacade=uv;')
    shader.fragmentShader =
      'varying vec2 facade;\n' +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        `
  #include <color_fragment>
  vec2 f=fract(facade);
  vec2 pane=abs(f-vec2(.5,.52));
  vec3 siding=diffuseColor.rgb;
  float scheme=fract(dot(siding,vec3(3.58,1.42,8.76)));
  float blind=fract(sin(dot(floor(facade),vec2(23.5,17.7))+scheme)*54.35);
  float boards=facade.y*17.;
  float aa=clamp(fwidth(boards),.08,1.);
  vec3 faceNormal=cross(dFdx(ray),dFdy(ray));
  faceNormal*=inversesqrt(max(dot(faceNormal,faceNormal),1e-18));
  float clapboard=1.-smoothstep(.03,.09+aa*.5,fract(boards));
  diffuseColor.rgb*=1.-.19*clapboard*(1.-aa);
  diffuseColor.rgb*=1.-.5*smoothstep(.855,.998,f.y);
  diffuseColor.rgb*=.47+.53*smoothstep(.0,.43,facade.y);
  if(facade!=vec2(0.)){
    if(f.y<.041)diffuseColor.rgb*=.65;
    if(pane.x<.338&&f.y<.31&&f.y>.19)diffuseColor.rgb*=.49;
    if(pane.x<.317 && pane.y<.274) {
      vec3 trim=scheme>.51?vec3(.73,.71,.62):vec3(.115,.116,.121);
      diffuseColor.rgb=trim;
      bool mullion=scheme>.25&&pane.x<.011;
      if(pane.x<.277&&pane.y<.239&&!mullion&&abs(f.y-.61)>.009){
        // A shallow inset frame, sky reflection and a different shade in each room.
        vec3 eyeDir=normalize(ray);
        vec3 glass=mix(vec3(.016,.028,.036),vec3(.115,.21,.26),smoothstep(.34,.69,f.y+.11*eyeDir.y));
        glass*=.51+.5*blind;
        if(blind>.91)glass=vec3(.53,.255,.091);
        if(blind<.67&&f.y>.405+blind*.47)glass=vec3(.18,.155,.106);
        float fresnel=.34*pow(max(0.,1.-abs(dot(faceNormal,eyeDir))),3.);
        diffuseColor.rgb=mix(glass,vec3(.29,.366,.425),fresnel);
        diffuseColor.rgb*=.48+.52*smoothstep(.0,.065,min(.277-pane.x,.239-pane.y));
      }
    }
  }else diffuseColor.rgb=siding;
  `,
      )
  }
  return mesh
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

export function buildTerrain(raw: Terrain, nearest: RoadIndex, level: number) {
  const t = gradeTerrain(raw, nearest)
  const group = new T.Group(),
    grove = createGrove(),
    maples = new Surface()
  const rng = random(t.x * 313 + t.z * 127)
  group.add(terrain(t, level))
  if (t.buildings.length) group.add(buildings(t, nearest, rng, grove))
  if (t.streets.length) group.add(streets(t, nearest))
  for (const [x, z, h, kind] of t.trees) {
    const y = elevation(t, x, z),
      edge = nearest(x, z).edge
    if (y < level - 0.1 || edge < 1.3 || (edge > 35 && rng() < 0.42)) continue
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
  return blended(group)
}

export function geoRoad(c: Course, start: number, end: number) {
  const group = new T.Group(),
    shoulder = new Surface(),
    grove = createGrove()
  const rng = random(start * 31 + 17)
  const stone = new T.Color('#fff1c7'),
    verge = new T.Color('#aeca85'),
    grass = new Surface()
  let a = section(c, start)
  for (let s = start + 1; ; s++) {
    const b = section(c, Math.min(s, end))
    for (const side of [-1, 1]) {
      const at = (p: typeof a, d: number, h: number) => p.pos((p.w + d) * side, h)
      shoulder.quad(
        at(a, 0, -0.004),
        at(a, 0.36, -0.035),
        at(b, 0.36, -0.035),
        at(b, 0, -0.004),
        stone,
        0.36,
        1,
      )
      const points = [
        at(a, 0.36, -0.035),
        at(a, 2.1, -0.21),
        at(b, 2.1, -0.21),
        at(b, 0.36, -0.035),
      ]
      for (const i of [0, 1, 3, 1, 2, 3]) {
        const v = points[i]
        grass.vertex(v.x, v.y, v.z, verge, v.x / 5, v.z / 5)
      }
      const count = Math.floor(2 + 3 * (1 + Math.sin(s * 0.102 + side)) + 1.5 * Math.sin(s * 0.87))
      for (let k = 0; k < count; k++) {
        const d = 0.28 + rng() ** 1.6 * 2.29
        grove.tuft(
          at(a, d, -Math.min(d * 0.105, 0.19)).lerp(at(b, d, -Math.min(d * 0.105, 0.19)), rng()),
          0.14 + rng() ** 2 * Math.min(0.46, d * 0.67),
          Math.min(d * 1.68, 0.39 + rng() * 0.83),
          rng() * 4,
          new T.Color(1.37, 1.32, 1.07).multiplyScalar(0.72 + rng() * 0.69),
        )
      }
    }
    if (s >= end) break
    a = b
  }
  group.add(
    roadSurface(c, start, end, 1),
    shoulder.mesh(texture('grass_ground.jpg')),
    grass.mesh(texture('northwest/leafy-grass.jpg')),
    grove.build(),
  )
  return blended(group)
}
