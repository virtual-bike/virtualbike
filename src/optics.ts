import * as T from 'three'

// One opaque scene, one quarter-resolution light buffer and one resolve.
// All textures are eight-bit. The depth attachment is reused for contact
// shading and light shafts without a second render of the landscape.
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
   light+=s*smoothstep(.42,.92,luma(s));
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
uniform sampler2D lightBuffer;
vec3 smoothEdge(vec3 center){
 // Directional edge filter. Leave low-contrast fabric and gravel alone.
 vec3 nw=texture2D(frame,coord+pixel*vec2(-1.,1.)).rgb;
 vec3 ne=texture2D(frame,coord+pixel).rgb;
 vec3 sw=texture2D(frame,coord-pixel).rgb;
 vec3 se=texture2D(frame,coord+pixel*vec2(1.,-1.)).rgb;
 vec4 corners=sqrt(vec4(luma(nw),luma(ne),luma(sw),luma(se)));
 float lo=min(min(corners.x,corners.y),min(corners.z,corners.w));
 float hi=max(max(corners.x,corners.y),max(corners.z,corners.w));
 float mid=sqrt(luma(center));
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
float occlusion(float d,vec2 offset){
 // Opposite taps cancel planar slopes. Reject distant silhouettes.
 float a=d-meters(coord+offset),b=d-meters(coord-offset);
 vec2 delta=vec2(a,b);
 vec2 mask=smoothstep(.006,.085,delta)*(1.-smoothstep(.18,.84,delta));
 return max(mask.x,mask.y)*smoothstep(.005,.095,a+b);
}
#endif
void main(){
 vec3 c=smoothEdge(texture2D(frame,coord).rgb);
 float d=meters(coord);
 #ifndef ECONOMY
 if(d<36.){
   vec2 r=pixel*clamp(56./d,2.,12.);
   float shade=occlusion(d,r*vec2(.55,.0))+occlusion(d,r*vec2(.0,.45))
              +occlusion(d,r*vec2(-.72,.72))+occlusion(d,r*vec2(.56,.56));
   c*=1.-.136*shade*(1.-smoothstep(13.,36.,d));
 }
 vec4 glow=texture2D(lightBuffer,coord);
 c+=glow.rgb*vec3(.21,.17,.123)+vec3(.53,.323,.146)*glow.a;
 #endif
 // Warm direct light and a cool toe, with a soft roll-off on snow.
 float y=luma(c);
 c=mix(vec3(y),c,.972);
 c=max(vec3(0.),c);
 vec3 grade=c*(2.51*c+.24)/(c*(1.95*c+.82)+.49);
 grade+=vec3(.008,.014,.022)*(1.-smoothstep(.0,.22,y));
 grade*=mix(vec3(.91,.99,1.055),vec3(1.04,1.,.945),smoothstep(.045,.54,y));
 vec2 uv=coord-.5;
 grade*=1.04-.39*dot(uv,uv);
 gl_FragColor=vec4(grade,1.);
 #include <colorspace_fragment>
}`

export function optics(renderer: T.WebGLRenderer) {
  const frame = new T.WebGLRenderTarget(1, 1, {
    colorSpace: T.SRGBColorSpace,
    depthTexture: new T.DepthTexture(1, 1),
  })
  const light = new T.WebGLRenderTarget(1, 1, { depthBuffer: false })
  const pixel = new T.Vector2(),
    sun = new T.Vector3()
  const clip = new T.Vector2()
  const uniforms = {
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
      if (!economy) {
        sun.copy(direction).add(camera.position).applyMatrix4(camera.matrixWorldInverse)
        if (sun.z < -0.01) {
          sun.applyMatrix4(camera.projectionMatrix)
          sun.set(0.5 * sun.x + 0.5, 0.5 * sun.y + 0.5, 1)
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
