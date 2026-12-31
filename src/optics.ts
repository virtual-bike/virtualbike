import { photoreal, groundOcclusion } from './photoreal.ts'
import * as T from 'three'
import { bakeLook, cubeSize, readLook, shaper, type Look } from './film.ts'

// One opaque scene, one quarter-resolution light buffer and one resolve.
// Reuse depth for contact shading, light shafts and focus falloff.
const vertexShader = `
varying vec2 coord;
void main(){
 coord=position.xy*.5+.5;
 gl_Position=vec4(position.xy,0.,1.);
}`
const inputs = `
varying vec2 coord;
uniform sampler2D frame;
uniform sampler2D depthBuffer;
uniform vec2 pixel;
uniform vec3 sun;
uniform vec2 clip;
uniform bool classic;
uniform bool cinema;
float meters(vec2 p){
 return clip.x/(1.-texture2D(depthBuffer,p).r*clip.y);
}
float luma(vec3 c){return dot(c,vec3(.25,.62,.13));}
`

const scatter = `
void main(){
 vec3 light=vec3(0.);
 for(int i=0;i<8;i++){
   float a=float(i)*2.4;
   vec2 delta=vec2(cos(a),sin(a))*(float(i)+1.)*1.7;
   vec3 s=texture2D(frame,coord+pixel*delta).rgb;
   if(classic)s=min(s,vec3(1.));
   light+=min(s,vec3(3.))*smoothstep(.42,.92,luma(s));
 }
 float ray=0.;
 vec2 toLight=sun.xy-coord;
 float strength=sun.z*max(0.,1.-length(toLight)*1.11);
 if(strength>.001){
   vec2 stride=toLight*.028;
   vec2 p=coord;
   for(int i=0;i<16;i++){
     p+=stride;
     ray+=smoothstep(75.,360.,meters(p))*(1.-float(i)*.046);
   }
 }
 gl_FragColor=vec4(light*.125,ray*.095*strength*strength);
}`
const resolve = `
${photoreal ? '#define PHOTO' : ''}
uniform vec4 weather;
uniform mat3 skyRay;
uniform sampler2D clouds;
uniform sampler2D lightBuffer;
uniform highp sampler3D filmCube;
vec3 smoothEdge(vec3 center,float d){
 // Directional edge filter. Leave low-contrast fabric and gravel alone.
 vec3 nw=texture2D(frame,coord+pixel*vec2(-1.,1.)).rgb;
 vec3 ne=texture2D(frame,coord+pixel).rgb;
 vec3 sw=texture2D(frame,coord-pixel).rgb;
 vec3 se=texture2D(frame,coord+pixel*vec2(1.,-1.)).rgb;
 vec4 corners=sqrt(vec4(luma(nw),luma(ne),luma(sw),luma(se)));
 float lo=min(min(corners.x,corners.y),min(corners.z,corners.w));
 float hi=max(max(corners.x,corners.y),max(corners.z,corners.w));
 float mid=sqrt(luma(center));
 if(cinema){
   // Reuse the edge taps for a small focus falloff on distant scenery.
   // Preserve the texture of the rider and nearby road.
   float soft=smoothstep(14.,72.,d);
   vec3 mean=.25*(nw+ne+sw+se);
   center=mix(center,mean,.44*soft);
 }
 if(max(mid,hi)-min(mid,lo)<max(.041,hi*.112))return center;
 if(hi-lo<.064)return mix(center,.25*(nw+ne+sw+se),.30);
 vec2 dir=vec2(dot(corners,vec4(-1.,-1.,1.,1.)),dot(corners,vec4(-1.,1.,-1.,1.)));
 dir=clamp(dir/(.068+min(abs(dir.x),abs(dir.y))),-6.,6.)*pixel;
 vec3 a=.5*(texture2D(frame,coord-dir/6.).rgb+texture2D(frame,coord+dir/6.).rgb);
 vec3 b=.5*a+.25*(texture2D(frame,coord-dir*.5).rgb+texture2D(frame,coord+dir*.5).rgb);
 float y=sqrt(luma(b));
 return mix(y<lo||y>hi?a:b,center,.17);
}
#ifndef ECONOMY
${photoreal ? groundOcclusion : ''}
float occlusion(float d,vec2 offset){
 // Opposite taps cancel planar slopes. Reject distant silhouettes.
 float a=d-meters(coord+offset),b=d-meters(coord-offset);
 vec2 delta=vec2(a,b);
 vec2 mask=smoothstep(.006,.085,delta)*(1.-smoothstep(.18,.84,delta));
 return max(mask.x,mask.y)*smoothstep(.005,.095,a+b);
}
#endif
void main(){
 float d=meters(coord);
 vec3 c=smoothEdge(texture2D(frame,coord).rgb,d);
 if(classic)c=min(c,vec3(1.));
 #ifndef ECONOMY
 #ifdef PHOTO
 if(d<44.) c*=groundVisibility(d);
 #else
 if(d<36.){
   vec2 r=pixel*clamp(56./d,2.,12.);
   float shade=occlusion(d,r*vec2(.55,.0))+occlusion(d,r*vec2(.0,.45))
              +occlusion(d,r*vec2(-.72,.72))+occlusion(d,r*vec2(.56,.56));
   c*=1.-.136*shade*(1.-smoothstep(13.,36.,d));
 }
 #endif
 vec4 glow=texture2D(lightBuffer,coord);
 if(classic){
   c+=glow.rgb*vec3(.21,.17,.123)+vec3(.53,.323,.146)*glow.a;
 }else{
   // A broad, warm halo around bright surfaces. Only sample the small
   // scatter buffer here so adding diffusion costs no extra scene pass.
   vec2 t=pixel*8.;
   vec3 haze=glow.rgb*.32+.17*(
       texture2D(lightBuffer,coord+t).rgb+texture2D(lightBuffer,coord-t).rgb+
       texture2D(lightBuffer,coord+vec2(t.x,-t.y)).rgb+texture2D(lightBuffer,coord+vec2(-t.x,t.y)).rgb);
   #ifdef PHOTO
   c+=haze*.043+glow.a*vec3(.15,.143,.12);
   #else
   c+=haze*(cinema?vec3(.215,.156,.103):vec3(.12,.112,.104));
   c+=vec3(.4,.263,.134)*glow.a;
   if(cinema){
     // Thin, backlit haze between the camera and the midground. Fade
     // into the existing atmospheric perspective of the panorama.
     vec2 v=(sun.xy-coord)*vec2(pixel.y/pixel.x,1.);
     float forward=sun.z/(1.+3.6*dot(v,v));
     float air=smoothstep(5.,53.,d)*(1.-smoothstep(58.,155.,d));
     c=mix(c,vec3(.28,.36,.46)+forward*vec3(.74,.36,.09),air*(.052+.138*forward));
   }
   #endif
 }
 #endif
 vec2 uv=coord-.5;
 if(weather.x>0.){
   vec3 dir=normalize(skyRay*vec3(uv*2.,-1.));
   float distant=smoothstep(105.,260.,d);
   float veil=1.-exp(-weather.y*min(205.,d)*.01);
   vec3 mist=vec3(.365,.434,.496)*(1.-.27*weather.w);
   c=mix(c,vec3(luma(c)),weather.x*(.21+.51*distant));
   c*=mix(vec3(1.),vec3(.84,.94,1.02),weather.x);
   c=mix(c,mist,veil*(1.-.32*distant));
   if(distant>0.){
     // Project a continuous cloud deck above both panoramas. Let the
     // photographic shoreline and mountain silhouettes show through.
     vec2 p=dir.xz/(.18+max(0.,dir.y));
     float n=.52*textureLod(clouds,p*.037,0.).r+.31*textureLod(clouds,p*.112,0.).r
       +.17*textureLod(clouds,p*.29,0.).r;
     vec3 deck=mist*(1.48+.64*(n-.5)-.48*dir.y);
     float cover=smoothstep(.0,.21,dir.y);
     c=mix(c,deck,distant*weather.x*mix(.12,1.,cover));
   }
 }
 #ifdef PHOTO
 if(cinema){
   // Expose for the road. Keep a neutral white point and roll the bright sky
   // toward white without the warm diffusion of the standard Cinema look.
   c*=mix(.94,1.12,weather.x)*(1.-.25*dot(uv,uv));
   float lum=luma(c);
   vec3 exposed=c*(2.32*c+.25)/(c*(2.19*c+.74)+.355);
   float neutral=lum*(2.32*lum+.25)/(lum*(2.19*lum+.74)+.355);
   vec3 chroma=(c-lum)*neutral/max(.0001,lum);
   vec3 photo=mix(exposed,vec3(neutral)+chroma*(1.-smoothstep(.58,1.,neutral)),.37);
   float leaf=smoothstep(.01,.16,c.g-max(c.b,c.r));
   photo=mix(vec3(neutral),photo,.88-.27*leaf);
   photo+=vec3(.003,.005,.008)*(1.-smoothstep(.02,.28,neutral));
   gl_FragColor=vec4(clamp(photo,0.,1.),1.);
   #include <colorspace_fragment>
   return;
 }
 #endif
 if(!classic){
   c*=cinema?1.05-.64*dot(uv,uv):1.02-.23*dot(uv,uv);
   vec3 shaped=sqrt(c/(c+${shaper}));
   vec3 rgb=texture(filmCube,(shaped*${cubeSize - 1}.+.5)/${cubeSize}.).rgb;
   // Stationary sub-code-value dither suppresses banding without flicker.
   float noise=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.00584))));
   gl_FragColor=vec4(rgb+(noise-.5)/255.,1.);
   return;
 }
 // Warm direct light and a cool toe, with a soft roll-off on snow.
 float y=luma(c);
 c=mix(vec3(y),c,.972);
 c=max(vec3(0.),c);
 vec3 grade=c*(2.51*c+.24)/(c*(1.95*c+.82)+.49);
 grade+=vec3(.008,.014,.022)*(1.-smoothstep(.0,.22,y));
 grade*=mix(vec3(.91,.99,1.055),vec3(1.04,1.,.945),smoothstep(.045,.54,y));
 grade*=1.04-.39*dot(uv,uv);
 gl_FragColor=vec4(grade,1.);
 #include <colorspace_fragment>
}`

export function optics(renderer: T.WebGLRenderer, weather: T.Vector4) {
  const noise = new Uint8Array(128 * 128)
  let seed = 405
  for (let i = 0; i < noise.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    noise[i] = seed >>> 24
  }
  const clouds = new T.DataTexture(noise, 128, 128, T.RedFormat)
  clouds.wrapS = clouds.wrapT = T.RepeatWrapping
  clouds.minFilter = clouds.magFilter = T.LinearFilter
  clouds.needsUpdate = true
  const skyRay = new T.Matrix3()
  // Packed HDR retains bright reflections at four bytes per pixel, the
  // same storage as RGBA8. WebGL 2 without float targets keeps sRGB8.
  const hdr = renderer.extensions.has('EXT_color_buffer_float')
  const frame = new T.WebGLRenderTarget(1, 1, {
    ...(hdr
      ? { format: T.RGBFormat, type: T.UnsignedInt101111Type }
      : { colorSpace: T.SRGBColorSpace }),
    depthTexture: new T.DepthTexture(1, 1),
  })
  const light = new T.WebGLRenderTarget(1, 1, { depthBuffer: false })
  const pixel = new T.Vector2(),
    sun = new T.Vector3()
  const clip = new T.Vector2()
  let look = readLook(localStorage.getItem('look'))
  const cubes = new Map<Look, T.Data3DTexture>()
  function cube(name: Look) {
    if (name === 'Classic') return null
    const cached = cubes.get(name)
    if (cached) return cached
    const texture = new T.Data3DTexture(bakeLook(name), cubeSize, cubeSize, cubeSize)
    texture.minFilter = texture.magFilter = T.LinearFilter
    texture.needsUpdate = true
    cubes.set(name, texture)
    return texture
  }
  const uniforms = {
    weather: { value: weather },
    clouds: { value: clouds },
    skyRay: { value: skyRay },
    classic: { value: look === 'Classic' },
    cinema: { value: look === 'Cinema' },
    filmCube: { value: cube(look) },
    clip: { value: clip },
    pixel: { value: pixel },
    sun: { value: sun },
    frame: { value: frame.texture },
    depthBuffer: { value: frame.depthTexture },
    lightBuffer: { value: light.texture },
  }
  const pass = (glsl: string) =>
    new T.ShaderMaterial({
      vertexShader,
      fragmentShader: inputs + glsl,
      uniforms,
      depthTest: false,
      depthWrite: false,
    })
  const rays = pass(scatter),
    final = pass(resolve)
  const triangle = new T.BufferGeometry()
  triangle.setAttribute(
    'position',
    new T.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3),
  )
  const mesh = new T.Mesh(triangle, final),
    ortho = new T.OrthographicCamera(-1, 1, 1, -1)
  mesh.frustumCulled = false
  let economy = false
  return {
    get look() {
      return look
    },
    setLook(name: Look) {
      look = name
      uniforms.classic.value = look === 'Classic'
      uniforms.cinema.value = look === 'Cinema'
      uniforms.filmCube.value = cube(name)
    },
    resize(x: number, y: number, eco: boolean) {
      frame.setSize(x, y)
      pixel.set(1 / x, 1 / y)
      light.setSize(eco ? 1 : Math.ceil(x / 4), eco ? 1 : Math.ceil(y / 4))
      if (eco !== economy) {
        economy = eco
        final.defines = eco ? { ECONOMY: 1 } : {}
        final.needsUpdate = true
      }
    },
    draw(scene: T.Scene, camera: T.PerspectiveCamera, direction: T.Vector3) {
      clip.set(camera.near, 1 - camera.near / camera.far)
      renderer.setRenderTarget(frame)
      renderer.render(scene, camera)
      skyRay.setFromMatrix4(camera.matrixWorld)
      const projection = camera.projectionMatrix.elements
      for (let i = 0; i < 3; i++) {
        skyRay.elements[i] /= projection[0]
        skyRay.elements[i + 3] /= projection[5]
      }
      if (!economy) {
        sun.copy(direction).add(camera.position).applyMatrix4(camera.matrixWorldInverse)
        if (sun.z < -0.01) {
          sun.applyMatrix4(camera.projectionMatrix)
          sun.set(0.5 * sun.x + 0.5, 0.5 * sun.y + 0.5, 1 - weather.x)
        } else sun.set(0, 0, 0)
        renderer.setRenderTarget(light)
        mesh.material = rays
        renderer.render(mesh, ortho)
      }
      renderer.setRenderTarget(null)
      mesh.material = final
      renderer.render(mesh, ortho)
    },
  }
}
