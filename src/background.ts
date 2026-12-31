import { sunGLSL, photoreal, skyLight, skySampling } from './photoreal.ts'
import * as T from 'three'
import type { Background } from './geography.ts'
import type { Source } from './world.ts'

export const skyFunctions = `
 ${skySampling}
 float hash2(vec2 p) {
   vec3 v=fract(p.xyx*.1031);
   v+=dot(v,v.yzx+33.33);
   return fract((v.x+v.y)*v.z);
 }
 float noise2d(vec2 p){
   vec2 i=floor(p), f=fract(p);
   f=f*f*(3.-2.*f);
   return mix(mix(hash2(i),hash2(i+vec2(1,0)),f.x),
              mix(hash2(i+vec2(0,1)),hash2(i+1.),f.x),f.y);
 }
 vec3 daylight(vec3 d){
   ${photoreal ? 'if(skyReady) return skyRadiance(d);' : ''}
   vec3 c=mix(vec3(.33,.56,.80),vec3(.045,.24,.52),smoothstep(-.04,.46,d.y));
   vec2 p=d.xz*2.2/max(.012,d.y);
   float clouds=.52*noise2d(p)+.30*noise2d(p*2.7)+.18*noise2d(p*7.3);
   c=mix(c,vec3(.98,.96,.9),smoothstep(.54,.77,clouds)*smoothstep(.0,.19,d.y)*.85);
   float glow=distance(d,normalize(vec3(.93,.37,.25)));
   return c+vec3(1.,.8,.52)*(.28*exp(-glow*5.)+2.*exp(-glow*44.));
 }
`

// The same sky is sampled by the sky dome, water and the distant edge of each tile.
export const backgroundShader = `
 uniform int backgroundMode;
 uniform float yaw;
 ${skyFunctions}
 void fadeToRelief(float rangeM) {
   if(smoothstep(145.,260.,rangeM)>hash2(floor(gl_FragCoord.xy))) discard;
 }
 vec3 customSky(vec3 d){
   if(backgroundMode==1) {
     vec2 uv=vec2(.5+atan(d.x,-d.z)/6.2831853-yaw,.5-asin(clamp(d.y,-1.,1.))/3.14159265);
     return textureLod(panorama,uv,0.).rgb;
   }
   vec3 sky=daylight(d);
   if(backgroundMode==3){
     float h=noise2d(d.xz*5.)*.062+noise2d(d.xz*19.)*.013;
     return mix(vec3(.16,.27,.25),sky,smoothstep(h-.005,h+.002,d.y));
   }
   return sky;
 }
`

// A polar mesh concentrates samples near the rider. Compress radial depth to
// fit the camera's far plane while preserving each terrain point's sight line.
function reliefMesh() {
  const material = new T.ShaderMaterial({
    uniforms: {
      dem: { value: null as T.Texture | null },
      grid: { value: new T.Vector4() },
      heights: { value: new T.Vector2() },
      inset: { value: new T.Vector3() },
      radius: { value: 41115 },
      waterLevel: { value: 0 },
      snowLine: { value: 1e7 },
    },
    side: T.DoubleSide,
    vertexShader: `
    uniform sampler2D dem;
    uniform vec4 grid;
    uniform vec2 heights;
    uniform vec3 inset;
    uniform float radius;
    varying vec3 site;
    varying vec3 slopeNormal;
    varying vec2 coords;
    float elevation(vec2 uv) {
      float h=heights.x+heights.y*textureLod(dem,uv,0.).r;
      if(inset.x>0.) {
        vec2 center=.5+.5/vec2(textureSize(dem,0));
        vec2 p=(uv-center)*inset.x+center;
        float edge=max(abs(p.x-.5),abs(p.y-.5));
        float local=inset.y+inset.z*textureLod(dem,p,0.).g;
        h=mix(local,h,smoothstep(.445,.498,edge));
      }
      return h;
    }
    void main(){
      float a=uv.x*6.2831853;
      float r=115.+(radius-115.)*uv.y*uv.y*uv.y;
      vec2 offset=vec2(sin(a),cos(a))*r;
      vec2 xz=cameraPosition.xz+offset;
      coords=(xz-grid.xy)*grid.zw+.5/vec2(textureSize(dem,0));
      float y=elevation(coords);
      // Sample in world space to keep the lighting stable as the polar grid moves.
      float stride=clamp(r*.004,24.,180.);
      vec2 sx=vec2(stride*grid.z,0.), sz=vec2(0.,stride*grid.w);
      slopeNormal=normalize(vec3(elevation(coords-sx)-elevation(coords+sx),
                                 2.*stride,elevation(coords-sz)-elevation(coords+sz)));
      site=vec3(xz.x,y,xz.y);
      vec3 delta=site-cameraPosition;
      delta.y-=r*r/12742000.;
      float rangeM=length(delta);
      float depth=320.+1800.*rangeM/(rangeM+4200.);
      gl_Position=projectionMatrix*vec4(mat3(viewMatrix)*delta*(depth/rangeM),1.);
    }`,
    fragmentShader: `
    uniform float snowLine;
    uniform float waterLevel;
    varying vec3 site;
    varying vec3 slopeNormal;
    varying vec2 coords;
    ${skyFunctions}
    void main(){
      if(any(lessThan(coords,vec2(0))) || any(greaterThan(coords,vec2(1)))) discard;
      vec3 n=normalize(slopeNormal);
      float light=clamp(dot(n,normalize(vec3(${photoreal ? sunGLSL : '.93,.45,.25'}))),0.,1.);
      float d=distance(site,cameraPosition);
      float steep=1.-n.y;
      vec2 p=site.xz;
      float grove=noise2d(p*.0035);
      float mottling=noise2d(p*.019+grove*2.);
      float canopy=mix(.5,noise2d(p*.114),1.-smoothstep(1500.,8500.,d));
      float grain=.52*grove+.3*mottling+.18*canopy;
      vec3 spruce=vec3(.015,.069,.062);
      vec3 broadleaf=vec3(.114,.179,.069);
      vec3 forest=mix(spruce,broadleaf,smoothstep(.24,.78,grain)*(1.-smoothstep(450.,1400.,site.y)));
      vec3 stone=mix(vec3(.069,.095,.125),vec3(.34,.30,.26),mottling);
      float cliff=smoothstep(.09,.43,steep+grain*.09);
      float treeline=smoothstep(-420.,-26.,site.y-snowLine+175.*(grove-.5));
      vec3 color=mix(forest,stone,max(cliff,treeline));
      color*=(.50+light*1.31)*(.67+.57*grain+.18*(canopy-.5));
      float snow=smoothstep(-39.,39.,site.y-snowLine+(grain-.5)*320.-light*82.-steep*480.);
      color=mix(color,mix(vec3(.33,.49,.74),vec3(1.26,1.23,1.14),light),snow);
      float air=.065+.64*(1.-exp(-d*.000032));
      color=mix(color,vec3(.31,.48,.69),air);
      if(site.y<=waterLevel+.08) color=vec3(.226,.393,.49);
      gl_FragColor=vec4(color,1.);
      #include <colorspace_fragment>
    }`,
  })
  const mesh = new T.Mesh(new T.PlaneGeometry(1, 1, 1024, 240), material)
  mesh.frustumCulled = false
  mesh.visible = false
  mesh.renderOrder = 3
  return mesh
}

export async function readPng(path: string, source: Source) {
  const data = await source(path)
  const head = new DataView(data.buffer, data.byteOffset, data.byteLength)
  if (
    data.length < 33 ||
    head.getUint32(0) !== 0x89504e47 ||
    head.getUint32(4) !== 0x0d0a1a0a ||
    head.getUint32(8) !== 13 ||
    head.getUint32(12) !== 0x49484452 ||
    head.getUint32(16) > 4096 ||
    head.getUint32(20) > 2048
  )
    throw Error('Invalid background PNG.')
  return createImageBitmap(new Blob([data.slice()], { type: 'image/png' }), {
    colorSpaceConversion: 'none',
  })
}

async function readTexture(b: Background, source: Source) {
  const map = new T.Texture(await readPng(b.path, source))
  map.flipY = false
  if (b.kind === 'panorama') {
    map.colorSpace = T.SRGBColorSpace
    map.wrapS = T.RepeatWrapping
  }
  map.generateMipmaps = false
  map.minFilter = T.LinearFilter
  map.needsUpdate = true
  return map
}

export type Backdrop = ReturnType<typeof createBackdrop>['backdrop']
export function createBackdrop(defaultSky: T.Texture) {
  const relief = reliefMesh()
  const uniforms = relief.material.uniforms
  const backdrop = {
    ...skyLight,
    panorama: { value: defaultSky },
    backgroundMode: { value: 0 },
    yaw: { value: 0 },
    snowLine: { value: 1e7 },
  }
  let selected: Background | undefined
  let current: T.Texture | undefined
  let generation = 0

  function release(map?: T.Texture) {
    map?.dispose()
    map?.image.close()
  }
  function reset(inland = false) {
    generation++
    selected = undefined
    release(current)
    current = undefined
    backdrop.panorama.value = defaultSky
    backdrop.snowLine.value = 1e7
    backdrop.backgroundMode.value = inland ? 3 : 0
    uniforms.dem.value = null
    relief.visible = false
  }
  function select(b: Background | undefined, source: Source, done: (ok: boolean) => void) {
    if (b === selected) return
    if (!b) return reset()
    const id = ++generation
    selected = b
    if (!current) backdrop.backgroundMode.value = 2
    void readTexture(b, source).then(
      (map) => {
        if (id !== generation) return release(map)
        release(current)
        current = map
        relief.visible = b.kind === 'relief'
        uniforms.dem.value = relief.visible ? map : null
        backdrop.panorama.value = b.kind === 'panorama' ? map : defaultSky
        backdrop.snowLine.value = b.kind === 'relief' ? (b.snowLineM ?? 1e7) : 1e7
        if (b.kind === 'panorama') {
          backdrop.backgroundMode.value = 1
          backdrop.yaw.value = (b.yawDeg ?? 0) / 360
        } else {
          backdrop.backgroundMode.value = 2
          uniforms.grid.value.set(
            b.x,
            b.z,
            1 / (b.step * map.image.width),
            1 / (b.step * map.image.height),
          )
          uniforms.heights.value.set(b.baseM, 255 * b.scaleM)
          uniforms.snowLine.value = backdrop.snowLine.value
          uniforms.radius.value = b.rangeM ?? 41115
          if (b.inset)
            uniforms.inset.value.set(b.step / b.inset.step, b.inset.baseM, b.inset.scaleM * 255)
          else uniforms.inset.value.set(0, 0, 0)
        }
        done(true)
      },
      () => {
        if (id === generation) {
          if (!current) backdrop.backgroundMode.value = 0
          done(false)
        }
      },
    )
  }
  function useHorizon(snowLineM?: number) {
    reset()
    backdrop.backgroundMode.value = 2
    backdrop.snowLine.value = snowLineM ?? 1e7
  }
  return { backdrop, relief, select, reset, useHorizon }
}
