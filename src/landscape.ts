import { section } from './road-section.ts'
export { section } from './road-section.ts'
import { photoreal, skyLight } from './photoreal.ts'
import * as T from 'three'
import { scannedPavement, scannedMaterial, weathering, roughness } from './pavement.ts'
import { skyFunctions } from './background.ts'
import { buildings } from './buildings.ts'
import { landform } from './landform.ts'
import { crownMaterial, naturalFlora } from './foliage.ts'
import { RoadsideTrees } from './trees.ts'
import { habitat, scatterVerge, GroundCover } from './planting.ts'
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { roadIndex, type RoadIndex, type Terrain } from './geography.ts'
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
    this.pos.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z)
    this.rgb.push(col.r, col.g, col.b, d.r, d.g, d.b, e.r, e.g, e.b)
  }
  quad(a: T.Vector3, b: T.Vector3, c: T.Vector3, d: T.Vector3, col: T.Color, other = col) {
    this.tri(a, b, c, col, col, other)
    this.tri(c, d, a, other, other, col)
  }
  build(indices?: number[]) {
    const geometry = new T.BufferGeometry()
    if (indices) geometry.setIndex(indices)
    geometry.setAttribute('position', new T.Float32BufferAttribute(this.pos, 3))
    geometry.setAttribute('color', new T.Float32BufferAttribute(this.rgb, 3))
    geometry.computeVertexNormals()
    const props = { vertexColors: true, side: T.DoubleSide }
    const mesh = new T.Mesh(geometry, new T.MeshLambertMaterial(props))
    mesh.receiveShadow = true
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
  canopy = texture('canopy.webp'),
  wood = texture('fine_grained_wood.jpg')
export { earth, stone }
canopy.anisotropy = 1
canopy.wrapS = canopy.wrapT = T.ClampToEdgeWrapping
const panorama = texture('aurora.png')
panorama.wrapT = T.ClampToEdgeWrapping
panorama.wrapS = T.MirroredRepeatWrapping
const skyShader = `
uniform sampler2D panorama;
uniform int landMode;
${skyFunctions}
vec3 horizonColor(vec3 d) {
 float u=atan(d.x,-d.z)/3.141593+.585;
 float t=.332+asin(clamp(d.y,-1.,1.))*1.72;
 t=t<.31?.31*exp((t-.31)*3.22):t;
 vec2 uv=vec2(u,t);
 if(landMode!=0){
   vec3 sky=daylight(d);
   if(landMode==1){
     // Hazy headlands with narrow inlets, reflected in the water below.
     float ridge=.064*noise2d(d.xz*5.4)+.023*noise2d(d.xz*17.)+.008*noise2d(d.xz*63.);
     ridge+=.0035*(noise2d(d.xz*265.)-.5);
     float land=ridge-.012;
     float point=ridge*.72-.026+.015*sin(32.*u);
     vec3 distant=mix(vec3(.19,.28,.31),sky,.49);
     float reflectedHeight=abs(d.y);
     if(d.y<0.) {
       vec2 reflection=vec2(u*140.,d.y*1440.);
       reflectedHeight+=min(.038,-d.y*.86)*(noise2d(reflection)+.58*noise2d(reflection*3.7)-.79);
     }
     vec3 shore=mix(distant,sky,smoothstep(land-.001,land+.001,reflectedHeight));
     shore=mix(shore,vec3(.088,.163,.186)+.045*noise2d(vec2(u*482.,reflectedHeight*175.))+.5*reflectedHeight,1.-smoothstep(point-.001,point+.001,reflectedHeight));
     if (d.y>=0.) return shore;
     vec2 p=cameraPosition.xz+d.xz*max(1.,cameraPosition.y)/max(.0001,-d.y);
     vec2 along=vec2(dot(p,vec2(.83,.56)),dot(p,vec2(-.56,.83)));
     float chop=noise2d(along*vec2(.52,2.8))-.5;
     float swell=noise2d(along*vec2(.088,.64))-.5;
     float ripples=(chop+.53*swell)*smoothstep(.008,.13,-d.y);
     vec3 water=mix(vec3(.018,.208,.232),vec3(.028,.115,.158),smoothstep(0.,110.,length(p-cameraPosition.xz)));
     water+=vec3(.07,.135,.16)*ripples;
     float glaze=pow(1.+d.y,8.);
     water+=.041*(noise2d(vec2(u*280.,d.y*1850.))-.5)*smoothstep(.0,.045,-d.y);
     return mix(water,shore,.07+.44*glaze)+.58*smoothstep(.45,.65,ripples);
   }
   float hills=.025+.02*sin(18.85*u)+.014*sin(31.416*u)+.005*sin(107.*u);
   return mix(vec3(.16,.27,.25),sky,smoothstep(hills-.005,hills+.003,d.y));
 }
 if(t<.30){
   // Ripples are anchored to a plane below the rider. Their perspective
   // changes with travel and vanishes at the far side of the lake.
   vec2 lake=cameraPosition.xz+d.xz*(7./max(.02,-d.y));
   float swell=sin(dot(lake,vec2(.175,.69)))+sin(dot(lake,vec2(.15,1.35)));
   uv.y+=swell*.0019*(1.-smoothstep(.12,.30,t));
 }
 vec3 c=textureLod(panorama,uv,0.).rgb;
 ${photoreal ? 'if(skyReady) return mix(c,skyRadiance(d),smoothstep(.25,.43,d.y));' : ''}
 return mix(c,vec3(.037,.22,.465),smoothstep(.87,1.03,t));
}`
export function horizon() {
  const sky = new T.Mesh(
    new T.SphereGeometry(2200, 64, 32),
    new T.ShaderMaterial({
      uniforms: { ...skyLight, panorama: { value: panorama }, landMode: { value: 0 } },
      side: T.BackSide,
      depthWrite: false,
      vertexShader: `varying vec3 ray; void main(){
        vec4 eye=modelViewMatrix*vec4(position,1.);
        ray=(vec4(eye.xyz,0.)*viewMatrix).xyz;
        gl_Position=projectionMatrix*eye;
      }`,
      fragmentShader: `varying vec3 ray;
 ${skyShader}
 void main(){
 gl_FragColor=vec4(horizonColor(normalize(ray)),1.);
 #include <colorspace_fragment>
 }`,
    }),
  )
  sky.renderOrder = 5
  return sky
}

// Fade the streamed meshes into the same backdrop as the sky, avoiding a
// visible solid wall of fog beyond the last segment as the road curves.
export function atmosphere(
  material: T.Material,
  image = panorama,
  shaderSource = skyShader,
  backdrop?: Record<string, T.IUniform>,
) {
  const previous = material.onBeforeCompile
  const key = material.customProgramCacheKey()
  material.customProgramCacheKey = () => key + image.uuid + shaderSource
  material.onBeforeCompile = (shader, renderer) => {
    previous.call(material, shader, renderer)
    shader.uniforms.panorama = { value: image }
    Object.assign(shader.uniforms, skyLight, backdrop)
    shader.vertexShader =
      'varying vec3 ray;\n' +
      shader.vertexShader.replace(
        '#include <project_vertex>',
        '#include <project_vertex>\nray=(vec4(mvPosition.xyz,0.)*viewMatrix).xyz;',
      )
    shader.fragmentShader =
      'varying vec3 ray;\n' +
      shaderSource +
      '\n' +
      shader.fragmentShader.replace('#include <fog_fragment>', '').replace(
        '#include <opaque_fragment>',
        `
 float rangeM=length(ray);
 float nearHaze=smoothstep(6.,145.,rangeM);
 outgoingLight=mix(outgoingLight,vec3(.355,.462,.55),${photoreal ? '.20' : '.37'}*nearHaze);
 if(rangeM>100.) {
   ${backdrop?.backgroundMode ? 'if(backgroundMode==2) { fadeToRelief(rangeM); } else' : ''}
   outgoingLight=mix(outgoingLight,horizonColor(ray/rangeM),smoothstep(100.,265.,rangeM));
 }
 #include <opaque_fragment>`,
      )
  }
}
function textured(b: Batch, map: T.Texture, size: number) {
  const m = b.build()
  m.material.map = map
  const uv = []
  for (let i = 0; i < b.pos.length; i += 3) uv.push(b.pos[i] / size, b.pos[i + 2] / size)
  m.geometry.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  return m
}
// Markings use the same triangles and depth as the surface. vMapUv is measured
// in metres across and along the road. Keep the origin local on long courses.
export function roadSurface(
  c: Course,
  start: number,
  end: number,
  step: number,
  weather: T.Vector4,
) {
  const geometry = new T.BufferGeometry()
  const positions: number[] = [],
    uv: number[] = [],
    profile: number[] = [],
    indices: number[] = []
  if (!(step > 0)) throw Error('Expected a positive surface step.')
  let hasAsphalt = false
  const origin = Math.floor(start / 120) * 120
  for (let s = start; ; s = Math.min(end, s + step)) {
    const { pos, w, gravel } = section(c, s)
    const i = positions.length / 3
    positions.push(...pos(-w).toArray(), ...pos(w).toArray())
    uv.push(-w, s - origin, w, s - origin)
    if (!gravel) hasAsphalt = true
    profile.push(w, +gravel, w, +gravel)
    if (i) indices.push(i - 2, i - 1, i + 1, i + 1, i, i - 2)
    if (s >= end) break
  }
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  geometry.setAttribute('profile', new T.Float32BufferAttribute(profile, 2))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  const scanned = scannedPavement && hasAsphalt
  const material = scanned
    ? scannedMaterial(asphalt)
    : new T.MeshPhongMaterial({
        specular: 0x46495b,
        shininess: 18,
        map: asphalt,
        side: T.DoubleSide,
      })
  material.onBeforeCompile = (shader) => {
    shader.uniforms.weather = { value: weather }
    shader.uniforms.aggregate = { value: earth }
    shader.uniforms.stationOrigin = { value: origin }
    shader.vertexShader =
      'attribute vec2 profile; varying vec2 roadProfile;\n' +
      shader.vertexShader.replace(
        '#include <uv_vertex>',
        '#include <uv_vertex>\nroadProfile=profile;',
      )
    shader.fragmentShader =
      'uniform float stationOrigin; uniform vec4 weather; uniform sampler2D aggregate; varying vec2 roadProfile;\n' +
      shader.fragmentShader
        .replace(
          '#include <map_fragment>',
          `
 vec2 p = vMapUv;
 float w=roadProfile.x;
 float x=abs(p.x);
 float coarse=texture2D(map,p/4.).g;
 float aggregateTone=texture2D(aggregate,p*vec2(.278,.103)).r;
 float grain=texture2D(map,p.yx/1.5).r;
 float grit=texture2D(aggregate,p/1.2).r;
 float edge=w-x+(grit-.2)*.18+(aggregateTone-.12)*.1;
 float dust=1.-smoothstep(.0,.52,edge);
 float track=abs(abs(x-.5*w)-.76);
 float polish=1.-smoothstep(.0,.46,track);
 vec3 tar=vec3(.77,.88,1.01)*max(.014,.007+.66*coarse+.31*grain+.084*grit);
 tar*=clamp(.878+.94*aggregateTone,.86,1.17);
 tar*=1.-.20*polish;
 vec3 gravel=vec3(1.25,.89,.56)*(.14+.95*grit+.3*grain-.036*polish);
 vec3 base=mix(tar,gravel,max(roadProfile.y,dust*.83));

 ${scanned ? weathering : ''}
 base*=1.-weather.z*.43;
 // Fade paint once the projected line is smaller than a pixel.
 float aa=max(.005,fwidth(p.x));
 float stripe=1.-smoothstep(.055-aa,.055+aa,abs(edge-.245));
 float dash=1.-smoothstep(1.96,2.04,abs(mod(p.y+2.,10.)-5.));
 float middle=(1.-smoothstep(.062-aa,.062+aa,x))*dash*step(3.,w);
 float wear=clamp(.31+grain+grit*.76,.0,.91)*(1.-roadProfile.y)*(1.-smoothstep(.05,.22,aa));
 ${scanned ? 'wear*=clamp(.93+grain*1.8+grit-.76*dirt-.57*crack-.45*repair,0.,1.);' : ''}
 base=mix(base,vec3(.97,.96,.86),stripe*wear*step(1.75,w));
 diffuseColor.rgb=mix(base,vec3(1.,.64,.12),middle*wear);
 `,
        )
        .replace(
          '#include <opaque_fragment>',
          `
 if(weather.z>0.){
   // Wet aggregate reflects more sky at grazing angles. Stretch the broken
   // sheen along the wheel tracks without a second reflection pass.
   float film=texture2D(aggregate,p*vec2(.37,.075)).g;
   float coverage=smoothstep(.065,.245,film+.055*polish-.18*grain);
   float grazing=1.-clamp(dot(normal,normalize(vViewPosition)),0.,1.);
   float sheen=weather.z*(.15+.55*coverage+.12*polish)*(1.-dust)*(1.-.89*roadProfile.y);
   outgoingLight=mix(outgoingLight,vec3(.37,.45,.54),sheen*pow(grazing,3.));
 }
 #include <opaque_fragment>`,
        )
        .replace(
          '#include <specularmap_fragment>',
          `
      float specularStrength=(.19+.26*polish+.54*aggregateTone+.27*grain)*(1.-dust)*(1.-roadProfile.y*.86);
      `,
        )
        .replace(
          '#include <roughnessmap_fragment>',
          scanned ? roughness : '#include <roughnessmap_fragment>',
        )
        .replace(
          '#include <normal_fragment_maps>',
          scanned
            ? '#include <normal_fragment_maps>'
            : `
       vec3 grainN=vec3(dFdx(grain),dFdy(grain),0.);
       normal=normalize(normal-.88*grainN);
      `,
        )
  }
  const mesh = new T.Mesh(geometry, material)
  mesh.receiveShadow = true
  return mesh
}

class PlantCards {
  positions: number[] = []
  colors: number[] = []
  uvs: number[] = []
  indices: number[] = []
  add(
    slot: number,
    p: T.Vector3,
    h: number,
    w: number,
    angle: number,
    tint: T.Color,
    shade: number,
  ) {
    const x = Math.cos(angle) * w * 0.5,
      z = -Math.sin(angle) * w * 0.5,
      y = p.y - 0.04 * h
    const i = this.positions.length / 3
    this.positions.push(
      p.x - x,
      y,
      p.z - z,
      p.x + x,
      y,
      p.z + z,
      p.x + x,
      y + h,
      p.z + z,
      p.x - x,
      y + h,
      p.z - z,
    )
    const { r, g, b } = tint
    this.colors.push(
      r * shade,
      g * shade,
      b * shade,
      r * shade,
      g * shade,
      b * shade,
      r,
      g,
      b,
      r,
      g,
      b,
    )
    // Leave a gutter around each tile so mip filtering does not pull in
    // neighbouring silhouettes at a distance.
    const u = (slot % 4) * 0.25 + 0.003,
      v = (slot >> 2) * 0.5 + 0.006
    this.uvs.push(u, v, u + 0.244, v, u + 0.244, v + 0.488, u, v + 0.488)
    this.indices.push(i, i + 1, i + 2, i, i + 2, i + 3)
  }
  build(map: T.Texture) {
    const geometry = new T.BufferGeometry()
    geometry.setAttribute('position', new T.Float32BufferAttribute(this.positions, 3))
    geometry.setAttribute('uv', new T.Float32BufferAttribute(this.uvs, 2))
    geometry.setAttribute('color', new T.Float32BufferAttribute(this.colors, 3))
    geometry.setIndex(this.indices)
    if (naturalFlora) {
      const trees = new T.Mesh(geometry, crownMaterial(geometry, map, false))
      trees.castShadow = trees.receiveShadow = true
      return trees
    }
    const mesh = new T.Mesh(
      geometry,
      new T.MeshBasicMaterial({
        map,
        side: T.DoubleSide,
        alphaTest: 0.31,
        vertexColors: true,
      }),
    )
    // A small negative mip bias keeps distant branch detail visible
    // when the source tile covers only a few dozen pixels on screen.
    mesh.material.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <map_fragment>',
        `
        diffuseColor*=texture2D(map,vMapUv,-1.6);
      `,
      )
    }
    mesh.castShadow = map === canopy
    return mesh
  }
}

type TreeKind = 'pine' | 'leaf' | 'shrub'
const species = { pine: [3, 4, 3, 2, 3, 4], leaf: [0, 1, 7, 0, 1, 5, 7], shrub: [6, 7, 6] }
const herbs = [0, 2, 5, 1, 5, 3, 6, 1, 4, 5, 0, 2, 5, 7]
// Use 3D geometry close to the road and a shared canopy atlas for the back of the forest.
export function createGrove() {
  const roadside = new RoadsideTrees()
  const trees = new PlantCards(),
    plants = new GroundCover()
  const pick = (list: number[], angle: number) =>
    list[Math.floor(Math.abs(angle * 71)) % list.length]
  return {
    tree(
      p: T.Vector3,
      h: number,
      w: number,
      angle: number,
      tint: T.Color,
      kind: TreeKind = 'pine',
      near = false,
    ) {
      if (kind === 'shrub' && near) {
        plants.add(p, 7, h, w, angle, tint.g)
        return
      }
      if (near && h > 3.8 && kind !== 'shrub') {
        roadside.tree(p, h, w, angle, tint, kind === 'pine')
        return
      }
      const slot = pick(species[kind], angle)
      trees.add(slot, p, h, w, angle, tint, 0.55)
      trees.add(slot, p, h, w, angle + Math.PI / 2, tint, 0.44)
    },
    verge(
      start: number,
      end: number,
      side: number,
      reach: number,
      point: (d: number, t: number) => T.Vector3,
    ) {
      if (photoreal) {
        // A low strip of fine grass fills the gaps beneath the taller plants.
        // The seed follows absolute metres even across a chunk boundary.
        for (let cell = Math.floor(start); cell < end; cell++) {
          const randomBlade = random(Math.imul(cell, 83791) + side * 701)
          const lush = habitat(cell, side, 3.7, 49)
          for (let j = 0; j < 22 + 30 * lush; j++) {
            const s = cell + randomBlade()
            const d = .47 + randomBlade() * (Math.min(2.1, reach) - .52)
            const h = (.07 + .18 * randomBlade()) * (.51 + lush) * Math.min(1, d)
            const angle = randomBlade() * Math.PI
            const light = .58 + randomBlade() * .56
            if (s >= start && s < end && d < reach - .04)
              plants.add(point(d, (s-start)/(end-start)), 0, h, h * 1.98, angle, light)
          }
        }
      }
      scatterVerge(start, end, side, reach, (s, d, slot, h, w, angle, light) => {
        plants.add(point(d, (s - start) / (end - start)), slot, h, w, angle, light)
      })
    },
    understory(p: T.Vector3, h: number, angle: number, light: number) {
      plants.add(p, h > 0.36 ? 4 : 0, h, h * 1.85, angle, light)
    },
    tuft(p: T.Vector3, h: number, w: number, angle: number, tint: T.Color) {
      const slot = pick(herbs, angle)
      plants.add(p, slot, h, w, angle, tint.g)
    },
    build() {
      const group = new T.Group()
      roadside.build(group)
      if (trees.indices.length) group.add(trees.build(canopy))
      plants.build(group)
      return group
    },
  }
}
const boulder = mergeVertices(
  new T.IcosahedronGeometry(1, 2).deleteAttribute('normal').deleteAttribute('uv'),
)
class Outcrops extends Batch {
  indices: number[] = []
  add(q: T.Vector3, r: number, rng: () => number) {
    const angle = rng() * 5,
      height = 0.63 + rng() * 0.65
    const base = color('#d1d0c4').multiplyScalar(0.82 + rng() * 0.51)
    const rotate = new T.Matrix4().makeRotationY(angle)
    const p = new T.Vector3()
    const vertices = boulder.getAttribute('position'),
      first = this.pos.length / 3
    for (const index of boulder.index!.array) this.indices.push(index + first)
    for (let i = 0; i < vertices.count; i++) {
      p.fromBufferAttribute(vertices, i)
      const scale = r * (0.93 + 0.13 * Math.cos(p.y * 7 + angle) + 0.09 * Math.sin(p.z * 11))
      const shade = 0.73 + 0.27 * p.y
      this.rgb.push(base.r * shade, base.g * shade, base.b * shade)
      p.y *= height
      p.z *= 1 + 0.105 * Math.sign(p.z) * Math.sin(p.x * 5 + angle)
      p.x += Math.sin(p.y * 5 + angle) * 0.073
      p.x *= 1.23
      p.multiplyScalar(scale).applyMatrix4(rotate).add(q)
      this.pos.push(p.x, p.y, p.z)
    }
  }
  mesh() {
    const m = this.build(this.indices)
    // Blend three world-space projections to preserve detail on steep faces.
    m.material.onBeforeCompile = (shader) => {
      shader.uniforms.stone = { value: stone }
      const declarations = 'varying vec3 rockPosition; varying vec3 rockNormal;\n'
      shader.vertexShader =
        declarations +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          '#include <begin_vertex>\nrockPosition=position/2.4;rockNormal=normal;',
        )
      shader.fragmentShader =
        declarations +
        'uniform sampler2D stone;\n' +
        shader.fragmentShader.replace(
          '#include <map_fragment>',
          `
      vec3 weight=pow(abs(rockNormal),vec3(4.));
      weight/=max(.001,dot(weight,vec3(1.)));
      diffuseColor.rgb=weight.x*texture2D(stone,rockPosition.zy).rgb
                      +weight.y*texture2D(stone,rockPosition.xz).rgb
                      +weight.z*texture2D(stone,rockPosition.xy).rgb;
      diffuseColor.rgb*=vec3(.98,1.03,1.02)*(.59+.68*smoothstep(.036,.28,diffuseColor.g));
    `,
        )
    }
    m.castShadow = true
    return m
  }
}

const grass = texture('grass_ground.jpg')
function meadow(b: Batch) {
  const mesh = textured(b, grass, 4)
  mesh.material.onBeforeCompile = (shader) => {
    shader.uniforms.rock = { value: earth }
    shader.fragmentShader =
      'uniform sampler2D rock;\n' +
      shader.fragmentShader.replace(
        '#include <map_fragment>',
        `
 vec3 dirt=texture2D(rock,vMapUv*2.).rgb;
 vec3 grass=texture2D(map,vMapUv).rgb;
 float mixAmount=smoothstep(.06,.25,texture2D(map,vMapUv*.25).r);
 // Break up the four metre repeat with a rotated, larger grass layer.
 vec3 turf=texture2D(map,mat2(.44,-.37,.37,.44)*vMapUv).rgb;
 float patchiness=noise2d(vMapUv*.63);
 float stones=smoothstep(.53,.93,patchiness+.24*mixAmount);
 vec3 field=mix(grass,turf,.22+.44*patchiness);
 vec3 dry=mix(vec3(.88,1.08,.85),vec3(1.32,1.09,.82),patchiness);
 diffuseColor.rgb=mix(field*dry,dirt,.08+.55*stones)*mix(vec3(1.),diffuseColor.rgb,.48);

 `,
      )
  }
  return mesh
}

// Square-cut posts and capped rails in one batch. UVs run along
// the grain of each piece, including on turns and climbing sections.
class Balustrade extends Batch {
  uv: number[] = []
  plank(a: T.Vector3, b: T.Vector3, across: T.Vector3, up: T.Vector3, col: T.Color) {
    const corners = (p: T.Vector3) => [
      p.clone().sub(across).sub(up),
      p.clone().add(across).sub(up),
      p.clone().add(across).add(up),
      p.clone().sub(across).add(up),
    ]
    const front = corners(a),
      back = corners(b),
      u = a.distanceTo(b) * 0.5
    const face = (
      p: T.Vector3,
      q: T.Vector3,
      r: T.Vector3,
      s: T.Vector3,
      width: number,
      height: number,
    ) => {
      this.quad(p, q, r, s, col)
      this.uv.push(0, 0, width, 0, width, height, width, height, 0, height, 0, 0)
    }
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4
      face(front[i], back[i], back[j], front[j], u, 0.15)
    }
    face(front[0], front[1], front[2], front[3], 0.08, 0.08)
    face(back[3], back[2], back[1], back[0], 0.08, 0.08)
  }
  panel(a: ReturnType<typeof section>, b: ReturnType<typeof section>) {
    const oak = color('#edd7bd').multiplyScalar(1.38)
    const side = (p: typeof a, d: number) => p.pos(d).sub(p.pos(0))
    const post = (p: typeof a) => {
      const axis = side(p, 0.086),
        forward = v(axis.z, 0, -axis.x)
      this.plank(p.pos(-p.w - 0.86, -0.15), p.pos(-p.w - 0.86, 0.85), axis, forward, oak)
    }
    if (a.s % 4 === 0 || Math.cos((a.s - 2) / 64 + 0.3) <= -0.6) post(a)
    if (Math.cos(b.s / 64 + 0.3) <= -0.6) post(b)
    for (const h of [0.32, 0.71]) {
      this.plank(
        a.pos(-a.w - 0.727, h),
        b.pos(-b.w - 0.727, h),
        side(a, 0.048),
        v(0, 0.071, 0),
        oak,
      )
    }
  }
  mesh() {
    const m = this.build()
    m.geometry.setAttribute('uv', new T.Float32BufferAttribute(this.uv, 2))
    m.material.map = wood
    m.castShadow = true
    return m
  }
}

// A fallback route can approach itself on a hairpin. March toward each
// neighbouring stretch in steps bounded by the distance to the road, and
// stop the slope and props before reaching the other shoulder.
const nearby = new WeakMap<Course, RoadIndex>()
function roadside(c: Course) {
  let nearest = nearby.get(c)
  if (!nearest) {
    nearest = roadIndex(c)
    nearby.set(c, nearest)
  }
  return (s: number) => {
    const p = section(c, s)
    function reach(side: number, limit: number) {
      if (!nearest || c.theme === 'alpine' || c.theme === 'coast') return limit
      for (let d = 1.5; d < limit + 1;) {
        const q = p.pos(side * (p.w + d))
        const { edge } = nearest(q.x, q.z)
        if (edge < 1) return Math.max(0, d + edge - 1)
        d += Math.min(edge, 12)
      }
      return limit
    }
    return { ...p, left: reach(-1, 26), right: reach(1, 65) }
  }
}

export function scenery(c: Course, start: number, end: number, weather: T.Vector4) {
  const scene = new T.Group(),
    ground = new Batch(),
    sand = new Batch(),
    pavement = new Batch(),
    slabs: number[] = [],
    surf = new Batch(),
    rocks = new Outcrops(),
    grove = createGrove(),
    fence = new Balustrade()
  const seed = c.scenerySeed ?? 0
  const rng = random(start + 6818 + seed)
  const seaside = c.theme === 'coast'
  const shoreRoute = seaside || c.theme === 'alpine'
  const lots: Terrain['buildings'] = []
  const terrainHeight = (type: ReturnType<typeof landform>, d: number, s: number) => {
    if (type === 'city' && (d >= 0 || !shoreRoute)) return 0
    if (type === 'beach' && d < 0)
      return -Math.max(0, -d - 1) * (seaside ? sample(c, s).y / (18 + Math.sin(s * 0.09)) : 0.25)
    const bank = Math.max(0, Math.abs(d) - 1)
    if (!shoreRoute && d < 0) return bank * (0.05 + 0.1 * Math.sin(s * 0.018))
    if (d < 0) return -Math.max(0, -d - 2) * 0.81
    const steepness = type === 'cliff' ? 0.65 : type === 'forest' ? 0.35 : 0.07
    const ripple = Math.sin(d*.64+s*.22)*.13 + Math.cos(s*.047+d*.231)*.48 + Math.sin(s*.125-d*.37)*.22
    return bank * steepness * (1 + 0.5 * Math.sin(s * 0.063) + 0.36 * Math.sin(s * 0.017)) +
      ripple * Math.min(1,bank*.22)
  }
  const first = landform(c, start),
    next = landform(c, end)
  // Ease banks into the next district over 60 metres to avoid vertical walls.
  const land = (d: number, s: number) => {
    const h = terrainHeight(first, d, s)
    if (first === next || s < end - 60) return h
    const f = (s - end + 60) / 60
    return h + (terrainHeight(next, d, s) - h) * f * f * (3 - 2 * f)
  }
  const slope = [0, 0.37, 1, 2.7, 5, 9, 15, 24, 39, 65],
    shore = [0, 0.37, 1, 2, 4, 8, 16, 26]
  const tint = (d: number, s: number) => {
    const light =
      0.94 + 0.22 * Math.sin(d * 0.41 + s * 0.085) + 0.25 * Math.sin(s * 0.38 - d * 0.11)
    return d === 0
      ? color('#ffe9d6').multiplyScalar(1.86)
      : color('#bde9ba').multiplyScalar(light * 1.17)
  }
  const stems: T.Vector3[] = []
  const at = roadside(c)
  let last = at(start)
  for (let s = start; s < end; s += 2) {
    const cur = at(Math.min(end, s + 2))
    const type = first
    const city = type === 'city',
      beach = type === 'beach',
      cliff = type === 'cliff',
      open = type === 'meadow'
    for (const side of [-1, 1]) {
      const waterfront = side < 0 && shoreRoute
      const paved = city && !waterfront
      const widths = side === 1 ? slope : shore
      const edge = side === 1 ? 'right' : 'left'
      const reach = Math.min(last[edge], cur[edge])
      const base = (p: typeof last, offset: number) => {
        const d = Math.min(offset, p[edge])
        return p.pos(side * (p.w + d), land(d * side, p.s) - 0.022)
      }
      for (let i = 1; i < widths.length; i++) {
        const a = widths[i - 1],
          b = widths[i]
        if (a >= last[edge] && a >= cur[edge]) break
        const [left, right] = side === 1 ? [a, b] : [b, a]
        const A = base(last, left),
          B = base(last, right),
          C = base(cur, right),
          D = base(cur, left)
        const ca = tint(left, s),
          cb = tint(right, s),
          cc = tint(right, cur.s),
          cd = tint(left, cur.s)
        if (paved) {
          slabs.push(a,s,b,s,b,cur.s,b,cur.s,a,cur.s,a,s)
          pavement.quad(A, B, C, D, color(a < 0.37 ? '#e9e3d9' : a < 2.7 ? '#b6b8b7' : '#97958c'))
        } else if (beach && (waterfront || (seaside && a < 5)))
          sand.quad(A, B, C, D, color(a >= 16 ? '#ad895a' : '#efcf94'))
        else {
          ground.tri(A, B, C, ca, cb, cc)
          ground.tri(C, D, A, cc, cd, ca)
        }
      }
      if (paved) {
        if (s >= 0 && s + 14 < c.length && s % 20 === 0 && reach > 15) {
          const back = at(s + 14)
          const ring = [
            last.pos(side * (last.w + 4)),
            back.pos(side * (back.w + 4)),
            back.pos(side * (back.w + 14)),
            last.pos(side * (last.w + 14)),
          ]
          if (back[edge] > 15 && ring[0].distanceTo(ring[1]) > 9)
            lots.push({
              ring: ring.map((p) => [p.x, p.z]),
              height: 3.2 * (2 + Math.floor(rng() * 4)),
            })
        }
        if (s % 20 === 16 && reach > 5)
          grove.tree(base(last, 1.9), 5.4, 3.1, rng() * Math.PI, color('#fff6dc'), 'leaf', true)
        continue
      }
      if (beach && waterfront) {
        if (!seaside) {
          // Rocky bank and low reeds preserve the view across the lake.
          const bank = random(Math.imul(s,76157)+197)
          if (reach > 2 && bank()<.63) {
            for(let j=0;j<3;j++){
              const d=.85+bank()*1.5
              const q=base(last,d).lerp(base(cur,d),bank())
              if(j===0 || bank()<.6) rocks.add(q,.12+bank()**2*.52,bank)
              else grove.understory(q,.25+bank()*.44,bank()*Math.PI,.78)
            }
          }
        }
        if (seaside) {
          const point = (p: typeof last, d: number) => p.pos(-p.w - d, -p.pos(0).y + 0.035)
          surf.quad(
            point(last, 18.7),
            point(cur, 18.7),
            point(cur, 20),
            point(last, 20),
            color('#d7f9f4'),
            color('#62c5cc'),
          )
        }
        continue
      }
      if (reach > 1 && waterfront && Math.cos(s / 64 + 0.3) > -0.6) fence.panel(last, cur)

      const place = (d: number) => base(last, d).lerp(base(cur, d), rng())
      const density = habitat(s, side, 18, 13)
      grove.verge(s, cur.s, side, Math.min(reach, side === 1 ? 6 : 2.45), (d, t) =>
        base(last, d).lerp(base(cur, d), t),
      )
      if (
        (side > 0 && rng() < (cliff ? 0.89 : open || beach || city ? 0.035 : 0.66)) ||
        rng() < 0.045
      ) {
        const d = 2.15 + rng() * 5
        if (d + 2.7 < reach)
          rocks.add(place(d), Math.min(d * 0.46, 0.3 + rng() ** 2 * (side > 0 ? 1.52 : 0.61)), rng)
      }
      if (!city && !beach && rng() < density * (side > 0 ? 0.62 : 0.24)) {
        const d = 1.65 + rng() * (side > 0 ? 5.4 : 1.8)
        const p = place(d),
          h = 0.7 + rng() * 1.75
        p.y -= 0.18
        if (d + h * 0.6 < reach)
          grove.tree(
            p,
            h,
            h * (0.74 + rng() * 0.45),
            rng() * Math.PI,
            color('#f7ffbd').multiplyScalar(0.85 + rng() * 0.8),
            'shrub',
            true,
          )
      }
      // Irregular belts of spruce and broadleaf trees frame open sections.
      // Leave intermittent windows down the shore and across the meadows.
      if (side > 0 && (beach || open) && !seaside) {
        const seedling = random(Math.imul(s,53197)+250353+seed)
        for (let j=0;j<3;j++) {
          const d = j===0 ? 3.9+seedling()*7.4 : 11+seedling()*22
          const along = s+seedling()*2
          const clump = habitat(along+d*.43,side,18,27)
          const chance = (j===0?.17:.65)*(.32+1.18*clump)
          if (seedling()>chance || d+3.5>=reach) continue
          const q=base(last,d).lerp(base(cur,d),(along-s)/2)
          if(stems.some(t=>t.distanceToSquared(q)<9)) continue
          stems.push(q)
          if(stems.length>18) stems.shift()
          const pine=seedling()>.28
          const h=(pine?8:6)+seedling()*(pine?10:5)
          const w=Math.min(d*1.15,h*(pine?.28+.19*seedling():.62+.23*seedling()))
          q.y-=.21
          grove.tree(q,h,w,seedling()*Math.PI,color(pine?'#d1ded4':'#e9dfb8').multiplyScalar(.87+.56*seedling()),pine?'pine':'leaf',d<14)
          if(d>=10 && seedling()<.74){
            const b=base(cur,d-1.75)
            grove.tree(b,1.35+seedling()*1.1,2.5,seedling()*Math.PI,color('#b9caa3'),'shrub')
          }
          if (d<10) {
            const b = base(last,d*.66)
            grove.tree(b,1.6,2.3,seedling()*Math.PI,color('#d5e0b4'),'shrub',true)
            rocks.add(base(cur,d*.72),.25+.56*seedling(),seedling)
          }
        }
      }
      // Sample the whole hillside. Nearby seeds share a habitat, but have
      // different ages and crown widths. Shoreline gaps preserve lake views.
      const woods = random(Math.imul(Math.floor(s), 79639) + side * 257193 + seed)
      const count = city || beach ? 0 : side === 1 ? 3 + (woods() < 0.42 ? 1 : 0) : 1
      for (let j = 0; j < count; j++) {
        const d = side === 1 ? 3.65 + woods() * 44 : 3.6 + woods() * 4.8
        const station = s + woods() * (cur.s - s)
        const cover = habitat(station + d * 0.58, side, 23, 9)
        const thicket = habitat(station - d * 0.81, side, 7.5, 18)
        const chance =
          side === 1 ? 0.25 + cover * 0.81 + thicket * 0.28 : Math.max(0, cover - 0.66) * 0.97
        if (woods() > chance * (cliff ? 0.08 : open ? 0.025 : 1) || d > reach) continue
        const p = base(last, d).lerp(base(cur, d), (station - s) / (cur.s - s))
        if (stems.some((q) => q.distanceToSquared(p) < 7)) continue
        const broadleaf = d < 19 && woods() < 0.22 + 0.65 * density
        const age = 0.18 + 0.52 * thicket + 0.67 * woods()
        const h = broadleaf ? 3.9 + age * 6.35 : 6.6 + age * 10.75
        const width = Math.min(h * ((broadleaf ? 0.49 : 0.29) + woods() * 0.18), d * 1.28)
        if (d + width * 0.65 >= reach) continue
        stems.push(p)
        if (stems.length > 14) stems.shift()
        p.y -= 0.32
        const shade = color(broadleaf ? '#fff6cf' : '#ebf9f1').multiplyScalar(1.08 + woods() * 0.72)
        grove.tree(p, h, width, woods() * Math.PI, shade, broadleaf ? 'leaf' : 'pine', d < 14)
      }
    }
    last = cur
  }
  if (lots.length) {
    const nearest = nearby.get(c)!
    scene.add(buildings(lots, nearest, (x, z) => nearest(x, z).y - 0.022, grove))
  }
  if (sand.pos.length) {
    const dunes = textured(sand, earth, 3)
    dunes.material.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <map_fragment>',
        `
        float grain=texture2D(map,vMapUv*1.8).r;
        float dunes=texture2D(map,vMapUv*.18).r;
        vec3 pebble=texture2D(map, vMapUv*.94).rgb;
        diffuseColor.rgb*=.33+.68*grain+.43*dunes;
        diffuseColor.rgb=mix(diffuseColor.rgb,pebble,.24+.38*noise2d(vMapUv*.95));`,
      )
    }
    scene.add(dunes)
  }
  if (pavement.pos.length) {
    const walk = pavement.build()
    walk.geometry.setAttribute('uv',new T.Float32BufferAttribute(slabs,2))
    walk.material.map=earth
    walk.material.onBeforeCompile=shader=>{
      shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>',`
        vec2 metres=vMapUv;
        vec2 panel=metres/vec2(1.16,1.68);
        panel.x-=.37/1.16;
        if(metres.x<.37) panel=metres/vec2(.37,.84);
        vec2 edge=abs(fract(panel+.5)-.5);
        vec2 aa=max(fwidth(panel),vec2(.001));
        vec2 line=1.-smoothstep(.003-aa*.44,.009+aa*.44,edge);
        float seam=max(line.x,line.y)*(1.-smoothstep(.028,.12,aa.y));
        float grit=texture2D(map,metres*.45).r;
        float stain=texture2D(map,metres*.097).g;
        float slab=hash2(floor(panel));
        float curb=1.-smoothstep(.33,.52,metres.x);
        float wear=1.-smoothstep(0.,.12,abs(metres.x-.39));
        diffuseColor.rgb*=(.44+.7*grit+.43*stain+.14*slab)*(1.-.55*seam-.29*wear);
        diffuseColor.rgb*=mix(vec3(.92,.905,.88),vec3(.8,.79,.76),curb);
      `)
    }
    scene.add(walk)
  }
  if (surf.pos.length) scene.add(surf.build())
  const stones = rocks.mesh()
  stones.userData.range = 160
  scene.add(
    meadow(ground),
    roadSurface(c, start, end, 2, weather),
    grove.build(),
    stones,
    fence.mesh(),
  )
  const uniforms = { landMode: { value: c.theme === 'alpine' ? 0 : seaside ? 1 : 2 } }
  scene.traverse((node) => {
    if (node instanceof T.Mesh) atmosphere(node.material, panorama, skyShader, uniforms)
  })
  return scene
}
