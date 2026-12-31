import * as T from 'three'
import { Surface } from './surface.ts'
import { type Terrain, type RoadIndex } from './geography.ts'
import type { createGrove } from './landscape.ts'

type Plan = {
  name: string
  roof: 'gable' | 'hip' | 'shed' | 'flat'
  pitch: number
  bay: number
  walls: string[]
  trim: string
  cap: string
  opening: number
  sill: number
}
const plans: Plan[] = [
  {
    name: 'Craftsman',
    roof: 'gable',
    pitch: 0.52,
    bay: 3.25,
    walls: ['#657771', '#697888', '#9a7861', '#afaa88'],
    trim: '#f2e3c6',
    cap: '#4b4943',
    opening: 0.61,
    sill: 0.27,
  },
  {
    name: 'Tudor',
    roof: 'gable',
    pitch: 0.88,
    bay: 2.65,
    walls: ['#ded3b8', '#d1bc98', '#dfd6c3'],
    trim: '#4f3c32',
    cap: '#6a4b42',
    opening: 0.49,
    sill: 0.26,
  },
  {
    name: 'Ranch',
    roof: 'hip',
    pitch: 0.34,
    bay: 3.7,
    walls: ['#b2b4a4', '#d6cdb5', '#808986', '#9f6950'],
    trim: '#e1d5b9',
    cap: '#5d5c5a',
    opening: 0.69,
    sill: 0.32,
  },
  {
    name: 'Cedar',
    roof: 'shed',
    pitch: 0.16,
    bay: 3.9,
    walls: ['#ac7144', '#c08456', '#985b3b', '#886444'],
    trim: '#322f2e',
    cap: '#3b4449',
    opening: 0.78,
    sill: 0.17,
  },
  {
    name: 'Brick court',
    roof: 'flat',
    pitch: 0,
    bay: 2.8,
    walls: ['#98584b', '#88503e', '#ab7159', '#836056'],
    trim: '#ddd1b9',
    cap: '#525456',
    opening: 0.54,
    sill: 0.23,
  },
  {
    name: 'Lake flats',
    roof: 'flat',
    pitch: 0,
    bay: 3.45,
    walls: ['#8c9894', '#b4b5a9', '#566576', '#d4c9b2'],
    trim: '#2e3c43',
    cap: '#374650',
    opening: 0.77,
    sill: 0.14,
  },
]

type P = T.Vector2
type Plane = (p: P) => number
const world = (p: P, h: number) => new T.Vector3(p.x, h, p.y)
const color = (c: string) => new T.Color(c)
const nearBlack = color('#252d32'),
  stone = color('#948c7c'),
  cedar = color('#9a5637')
const darkness = (c: T.Color, f: number) => c.clone().multiplyScalar(f)

// The roof is the lower envelope of the pitched planes. Clip each base triangle
// to its portion of each plane to keep the notches in L- and U-shaped buildings.
function roofPlanes(points: P[], axis: P, plan: Plan, base: number) {
  const perpendicular = new T.Vector2(-axis.y, axis.x)
  const planes: Plane[] = []
  if (plan.roof === 'flat') return [() => base + 0.25]
  for (const dir of plan.roof === 'hip' ? [perpendicular, axis] : [perpendicular]) {
    const offsets = points.map((p) => dir.dot(p))
    const lo = Math.min(...offsets),
      hi = Math.max(...offsets)
    const slope = Math.min(plan.pitch, 8 / Math.max(1, hi - lo))
    planes.push((p) => base + (dir.dot(p) - lo) * slope)
    if (plan.roof !== 'shed') planes.push((p) => base + (hi - dir.dot(p)) * slope)
  }
  return planes
}
function clip(points: P[], distance: Plane) {
  const out: P[] = []
  for (let i = 0; i < points.length; i++) {
    const a = points[i],
      b = points[(i + 1) % points.length],
      da = distance(a),
      db = distance(b)
    if (da <= 0) out.push(a)
    if (da * db < 0) out.push(a.clone().lerp(b, da / (da - db)))
  }
  return out
}
function roof(s: Surface, points: P[], planes: Plane[], cap: T.Color, axis: P) {
  const left = Math.min(...points.map((p) => axis.dot(p)))
  for (const face of T.ShapeUtils.triangulateShape(points, [])) {
    for (const plane of planes) {
      let part = face.map((i) => points[i])
      for (const other of planes) if (plane !== other) part = clip(part, (p) => plane(p) - other(p))
      for (let i = 2; i < part.length; i++)
        for (const p of [part[0], part[i - 1], part[i]])
          s.vertex(p.x, plane(p), p.y, cap, left - axis.dot(p) - 1, plane(p))
    }
  }
}

type Placement = (along: number, height: number, depth: number) => T.Vector3
function joinery(s: Surface, at: Placement) {
  // Rectangular projections use their wall as the back. Detached rails and
  // posts can opt into a closed back face.
  return (l: number, r: number, b: number, t: number, depth: number, col: T.Color, inside = 0) => {
    const a = at(l, b, depth),
      d = at(l, t, depth),
      c = at(r, t, depth),
      e = at(r, b, depth)
    const A = at(l, b, inside),
      D = at(l, t, inside),
      C = at(r, t, inside),
      E = at(r, b, inside)
    s.quad(a, e, c, d, col)
    s.quad(d, c, C, D, col)
    s.quad(a, d, D, A, col)
    s.quad(e, E, C, c, col)
    s.quad(a, A, E, e, darkness(col, 0.55))
    if (inside !== 0) s.quad(A, D, C, E, col)
  }
}

function entrance(
  s: Surface,
  at: Placement,
  x: number,
  base: number,
  ground: number,
  trim: T.Color,
  modern: boolean,
  apartment: boolean,
) {
  const box = joinery(s, at)
  const eave = base + 2.44
  const glass = color('#354755')
  // Recessed panel, sidelight and three small glazed panes.
  box(x - 1.01, x + 1.01, base - 0.08, eave, 0.12, trim)
  box(x - 0.88, x + 0.88, base, eave - 0.11, 0.145, nearBlack)
  box(x - 0.71, x + 0.33, base, eave - 0.18, 0.17, modern ? cedar : color('#843d31'))
  for (let i = 0; i < 3; i++)
    box(x - 0.61 + i * 0.28, x - 0.36 + i * 0.28, eave - 0.87, eave - 0.33, 0.181, glass)
  box(x + 0.45, x + 0.79, base + 0.21, eave - 0.22, 0.16, glass)
  box(x + 0.17, x + 0.25, base + 0.85, base + 1.19, 0.2, color('#dab277'))
  box(x - 1.28, x + 1.28, Math.min(ground - 0.35, base - 0.28), base, 1.38, stone)
  if (base - ground > 0.12) box(x - 1.05, x + 1.05, ground - 0.35, base - 0.16, 1.7, stone, 1.36)
  const radius = apartment ? 1.78 : 1.45
  box(x - radius, x + radius, eave, eave + 0.17, 1.58, modern ? nearBlack : trim)
  for (const offset of [-1, 1]) {
    const p = x + offset * 1.09
    box(p - 0.075, p + 0.075, base, eave, 1.31, modern ? nearBlack : trim, 1.16)
    if (!modern) box(p - 0.15, p + 0.15, base, base + 0.74, 1.38, stone, 1.08)
  }
  if (!modern && !apartment) {
    const l = at(x - radius, eave + 0.17, 1.56),
      r = at(x + radius, eave + 0.17, 1.56),
      peak = at(x, eave + 0.89, 1.56)
    for (const v of [l, r, peak]) s.vertex(v.x, v.y, v.z, trim, 0, 0)
    for (const side of [-1, 1]) {
      const left = x + side * (radius + 0.1)
      s.quad(
        at(left, eave + 0.12, 0.01),
        at(left, eave + 0.12, 1.71),
        at(x, eave + 0.97, 1.71),
        at(x, eave + 0.97, 0.01),
        nearBlack,
      )
    }
  }
}
function dormer(
  s: Surface,
  at: Placement,
  x: number,
  y: number,
  paint: T.Color,
  trim: T.Color,
  cap: T.Color,
) {
  const box = joinery(s, at)
  box(x - 1.25, x + 1.25, y + 0.32, y + 1.82, -0.95, paint, -3.28)
  box(x - 1.03, x + 1.03, y + 0.85, y + 1.68, -0.86, trim, -1)
  for (const k of [-1, 0, 1])
    box(x + k * 0.66 - 0.29, x + k * 0.66 + 0.29, y + 0.93, y + 1.6, -0.84, color('#3f5763'), -0.9)
  box(x - 1.41, x + 1.41, y + 1.82, y + 1.96, -0.73, cap, -3.51)
}
function balcony(s: Surface, at: Placement, x: number, base: number, w: number, trim: T.Color) {
  const box = joinery(s, at),
    a = x - w / 2,
    b = x + w / 2
  box(a, b, base - 0.09, base + 0.09, 1.18, trim)
  box(a, b, base + 1, base + 1.065, 1.17, nearBlack, 1.08)
  for (const u of [a, b - 0.065]) box(u, u + 0.065, base + 1, base + 1.065, 1.09, nearBlack)
  for (let i = 0; i <= 8; i++) {
    const k = a + ((w - 0.042) * i) / 8
    s.quad(
      at(k, base, 1.12),
      at(k + 0.042, base, 1.12),
      at(k + 0.042, base + 1.01, 1.12),
      at(k, base + 1.01, 1.12),
      nearBlack,
    )
  }
  box(a + 0.16, a + w * 0.48, base + 0.09, base + 0.4, 1, cedar, 0.64)
  box(a + 0.11, a + w * 0.51, base + 0.4, base + 0.57, 1.04, color('#526d39'), 0.6)
}

export type Facade = {
  at: Placement
  base: number
  story: number
  levels: number
  bay: number
  bays: number
  door: number
  plan: Plan
  paint: T.Color
  ground: (x: number, z: number) => number
}

export function buildings(
  footprints: Terrain['buildings'],
  nearest: RoadIndex,
  heightAt: (x: number, z: number) => number,
  grove: Pick<ReturnType<typeof createGrove>, 'tree'>,
  facade?: (wall: Facade) => void,
) {
  const s = new Surface()
  let shrubs = 0
  for (const { ring, height } of footprints) {
    const pts = ring
      .map(([x, z]) => new T.Vector2(x, z))
      .filter((p, i, a) => !p.equals(a[(i + 1) % a.length]))
    if (pts.length < 3 || Math.abs(T.ShapeUtils.area(pts)) < 1) continue
    const edges = pts.map((p) => nearest(p.x, p.y).edge)
    if (Math.min(...edges) < 0.85) continue
    const floors = pts.map((p) => heightAt(p.x, p.y))
    const foundation = Math.min(...floors) - 0.5
    const base = floors.reduce((a, b) => a + b, 0) / pts.length + 0.14
    const levels = Math.max(1, Math.round(height / 3.2)),
      story = Math.max(3, height) / levels,
      y = base + story * levels
    // A location seed keeps architecture independent of streaming and grove order.
    let seed =
      Math.imul(Math.round(pts[0].x * 10), 73856093) ^
      Math.imul(Math.round(pts[0].y * 10), 19349663)
    const rng = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
    const apartment = levels >= 3
    const style = apartment ? 4 + Math.floor(rng() * 2) : Math.floor(rng() * 4)
    const plan = plans[style],
      modern = style === 3 || style === 5
    const trim = color(plan.trim),
      cap = darkness(color(plan.cap), 0.74 + rng() * 0.57)
    const paint = color(plan.walls[Math.floor(rng() * plan.walls.length)])
    const cw = T.ShapeUtils.isClockWise(pts)
    const sides = pts.map((a, i) => {
      const b = pts[(i + 1) % pts.length],
        v = b.clone().sub(a),
        w = v.length()
      const dir = v.normalize(),
        normal = new T.Vector2(dir.y, -dir.x).multiplyScalar(cw ? -1 : 1)
      const mid = a.clone().lerp(b, 0.5)
      const edge = nearest(mid.x, mid.y).edge
      const front = mid.clone().addScaledVector(normal, 1.5)
      const approach = nearest(front.x, front.y).edge
      const score =
        w > 3.25 && edge > 2.75 && approach < edge - 0.2 ? edge - Math.min(12, w) * 0.45 : Infinity
      return { a, b, w, dir, normal, edge, score, facesRoad: approach < edge - 0.2 }
    })
    const entry = sides.reduce((a, b) => (a.score < b.score ? a : b))
    const axis = sides.reduce((a, b) => (a.w > b.w ? a : b)).dir
    const planes = roofPlanes(pts, axis, plan, y)
    const top = (p: P) => Math.min(...planes.map((h) => h(p)))
    roof(s, pts, planes, cap, axis)
    for (const side of sides) {
      const { a, b, w, dir, normal, edge } = side
      const at: Placement = (u, h, d) =>
        new T.Vector3(a.x + dir.x * u + normal.x * d, h, a.y + dir.y * u + normal.y * d)
      const bays = Math.min(30, Math.max(1, Math.round(w / plan.bay))),
        bay = w / bays
      const detail = edge < 35 && w > 1.85 && w < 60 && levels <= 6 && s.pos.length < 260000
      const front = entry === side && Number.isFinite(entry.score)
      const door = front && detail ? Math.floor(bays * 0.47) : -1
      const doorX = (door + 0.5) * bay
      const ground = (u: number) => {
        const p = at(u, 0, 1.25)
        return heightAt(p.x, p.z)
      }
      const storyBottom = Math.min(base - 0.12, foundation)
      const opening = w < 1.75 ? 0 : 32 * (style + 1)
      // UV encodes the facade family in 32-bay bands. The floor grid is level
      // around the building, even when the foundation follows a steep street.
      for (const [p, u, v] of [
        [a, 0, 0],
        [b, bays, 0],
        [a, 0, levels],
        [b, bays, 0],
        [b, bays, levels],
        [a, 0, levels],
      ] as const) {
        const up = v > 0 ? y : storyBottom
        s.vertex(p.x, up, p.y, paint, opening + u, (up - base) / story)
      }
      const cuts = [0, 1]
      for (let i = 1; i < planes.length; i++)
        for (let j = 0; j < i; j++) {
          const left = planes[i](a) - planes[j](a),
            right = planes[i](b) - planes[j](b)
          if (left * right < 0) cuts.push(left / (left - right))
        }
      cuts.sort((a, b) => a - b)
      for (let i = 1; i < cuts.length; i++) {
        if (cuts[i] - cuts[i - 1] < 1e-5) continue
        const p = a.clone().lerp(b, cuts[i - 1]),
          q = a.clone().lerp(b, cuts[i])
        const u = cuts[i - 1] * w,
          v = cuts[i] * w,
          h = top(p),
          k = top(q)
        if (h > y + 0.001 || k > y + 0.001)
          s.quad(world(p, y), world(q, y), world(q, k), world(p, h), paint)
        if (detail) {
          const lip = apartment ? 0.15 : modern ? 0.54 : 0.38
          s.quad(at(u, h, 0), at(v, k, 0), at(v, k, lip), at(u, h, lip), cap)
          s.quad(
            at(u, h - 0.17, lip),
            at(v, k - 0.17, lip),
            at(v, k, lip),
            at(u, h, lip),
            modern ? cap : trim,
          )
          s.quad(
            at(u, h - 0.17, lip),
            at(v, k - 0.17, lip),
            at(v, k - 0.17, 0),
            at(u, h - 0.17, 0),
            darkness(cedar, 0.55),
          )
        }
      }
      if (!detail) continue
      if (facade && side.facesRoad)
        facade({
          at,
          base,
          story,
          levels,
          bay,
          bays,
          door,
          plan,
          paint,
          ground: heightAt,
        })
      const box = joinery(s, at)
      box(0, 0.11, foundation, y, 0.06, trim)
      box(w - 0.11, w, foundation, y, 0.06, trim)
      if (front) entrance(s, at, doorX, base, ground(doorX), trim, modern, apartment)
      if (front && style < 2 && w > 6) {
        const x = w - 1.42,
          h = top(a.clone().addScaledVector(dir, x).addScaledVector(normal, -1.11)) + 1.35
        box(x - 0.38, x + 0.38, y - 0.15, h, -0.75, color('#805343'), -1.47)
        box(x - 0.45, x + 0.45, h, h + 0.14, -0.68, stone, -1.54)
        const center = a.clone().lerp(b, 0.5)
        if (w > 8 && top(center) < y + 0.05 && top(center.addScaledVector(normal, -3.5)) > y + 1.68)
          dormer(s, at, w * 0.5, y, paint, trim, cap)
      }
      for (let j = 0; j < levels && s.pos.length < 280000; j++) {
        const low = base + story * j
        if (j > 0) box(0, w, low - 0.12, low + 0.05, 0.11, modern ? nearBlack : trim)
        for (let k = 0; k < bays && s.pos.length < 280000; k++) {
          if (k === door && j === 0) continue
          const center = (k + 0.5) * bay,
            r = plan.opening * bay * 0.5 + 0.07
          const sill = low + story * plan.sill,
            head = low + story * 0.82
          box(center - r, center + r, sill - 0.085, sill, 0.2, trim)
          if (!modern) box(center - r, center + r, head, head + 0.105, 0.128, trim)
          if (style === 1)
            for (const side of [-1, 1])
              box(
                center + r * side - 0.108,
                center + r * side + 0.108,
                sill,
                head,
                0.079,
                nearBlack,
              )
          if (
            j > 0 &&
            edge > 2.5 &&
            side.facesRoad &&
            ((apartment && (k % 2 === 0 || style === 5)) || (modern && front && k === 0))
          )
            balcony(s, at, center, low, Math.min(bay * 0.94, 3.25), trim)
        }
      }
      if (front || rng() < 0.23)
        for (let u = 0.45; u < w && shrubs < 135; u += 1.24) {
          if (front && Math.abs(u - doorX) < 2) continue
          const p = at(u, ground(u) - 0.12, 1.25)
          if (nearest(p.x, p.z).edge < 1.75) continue
          grove.tree(
            p,
            0.68 + rng() * 0.91,
            1.72,
            rng() * Math.PI,
            new T.Color(0.94, 1.03, 0.83),
            'shrub',
          )
          shrubs++
        }
    }
  }
  const mesh = s.mesh()
  mesh.castShadow = true
  mesh.material.onBeforeCompile = (shader) => {
    shader.vertexShader =
      'varying vec2 facade;\n' +
      shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nfacade=uv;')
    shader.fragmentShader =
      'varying vec2 facade;\n' +
      shader.fragmentShader.replace('#include <color_fragment>', facadeShader)
  }
  return mesh
}

const facadeShader = `
#include <color_fragment>
float family=floor(facade.x/32.);
vec2 f=fract(facade);
float boards=facade.y*18.;
float aa=clamp(fwidth(boards),.01,1.);
if(family<0.){
  vec2 tiles=facade*vec2(2.9,8.);
  tiles.x+=mod(floor(tiles.y),2.)*.5;
  float variation=fract(sin(dot(floor(tiles),vec2(17.13,21.76)))*56.86);
  float groove=1.-smoothstep(.02,.13+aa*.6,fract(tiles.y));
  diffuseColor.rgb*=1.+(variation*.24-.12-.34*groove)*(1.-aa);
}else if(family>=1.){
  vec3 wall=diffuseColor.rgb;
  float seed=fract(dot(wall,vec3(1.6,2.35,4.76)));
  float room=fract(sin(dot(floor(facade),vec2(23.57,15.38))+seed)*43.826);
  bool modern=family==4.||family==6.;
  bool timber=family==2.;
  bool brick=family==5.;
  float width=.3, sill=.26;
  vec3 casing=vec3(.815,.76,.62);
  ${plans
    .map((p, i) => {
      const c = color(p.trim)
      return `if(family==${i + 1}.){ width=${p.opening * 0.5}; sill=${p.sill}; casing=vec3(${c.r.toFixed(4)},${c.g.toFixed(4)},${c.b.toFixed(4)}); }`
    })
    .join('\n')}
  if(brick){
    vec2 grid=facade*vec2(12.,36.);
    grid.x+=mod(floor(grid.y),2.)*.5;
    vec2 mortar=fract(grid);
    float edge=min(mortar.x*2.5,mortar.y);
    float fleck=fract(sin(dot(floor(grid),vec2(12.9,18.5)))*64.);
    wall=mix(wall*(.84+fleck*.28),vec3(.33,.24,.19),.72*(1.-smoothstep(.02,.17,edge))*(1.-aa));
  }else if(modern){
    float siding=fract(facade.x*21.);
    wall*=.83+.17*smoothstep(.01,.145,siding);
    if(family==6.&&mod(floor(facade.x),3.)==1.)wall=vec3(.32,.16,.075)*(.8+.2*siding);
  }else if(timber){
    if(f.x<.044||f.y<.055)wall=casing;
  }else{
    float lip=1.-smoothstep(.03,.13+aa*.5,fract(boards));
    wall*=1.-.28*lip*(1.-aa);
  }
  wall*=1.-.56*smoothstep(.77,1.,f.y);
  wall*=.62+.38*smoothstep(.0,.4,facade.y);
  if(facade.y<0.)wall=vec3(.14,.129,.12);
  vec2 inset=vec2(width-abs(f.x-.5),min(f.y-sill,.82-f.y));
  if(min(inset.x,inset.y)>0.&&facade.y>=0.){
    wall=casing;
    float mullion=modern?abs(fract((f.x-.5)*3.+.5)-.5)/3.:abs(f.x-.5);
    bool bar=mullion<.009||(!modern&&abs(f.y-.627)<.011);
    if(timber)bar=bar||abs(f.y-.44)<.008;
    if(min(inset.x,inset.y)>.025&&!bar){
      vec3 gaze=normalize(vViewPosition), face=normalize(vNormal);
      vec3 reflected=(vec4(reflect(-gaze,face),0.)*viewMatrix).xyz;
      float azimuth=atan(reflected.x,reflected.z);
      float skyline=.075+.035*sin(azimuth*15.)+.026*sin(azimuth*47.)+.008*sin(azimuth*193.);
      float sky=smoothstep(skyline-.012,skyline+.013,reflected.y);
      vec3 outside=mix(vec3(.029,.056,.052),vec3(.186,.312,.39),sky);
      vec3 roomColor=room>.92?vec3(.45,.26,.124):vec3(.014,.024,.031);
      if(room<.47&&f.y>.51+room*.54)roomColor=vec3(.43,.37,.28)*(.85+.15*fract(f.y*53.));
      float grazing=1.-abs(dot(gaze,face));
      wall=mix(roomColor,outside,.24+.43*grazing*grazing+.22*f.y);
      wall*=.65+.35*room;
      wall*=.47+.53*smoothstep(.025,.08,min(inset.x,inset.y));
    }
  }
  diffuseColor.rgb=wall;
}
`
