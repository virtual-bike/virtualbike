import * as T from 'three'

export const photoreal = new URLSearchParams(globalThis.location?.search).get('photoreal') === 'on'

// Solar disk in the 2048 x 1024 Kloofendal panorama at (1218, 239).
// Use Three's equirectangular convention for the dome, water and environment.
const yaw = 0.84
export const daylightDirection = new T.Vector3(0.553, 0.743, 0.376)
  .normalize()
  .applyAxisAngle(new T.Vector3(0, 1, 0), yaw)
export const sunGLSL = daylightDirection.toArray().join(',')
export const skyLight = {
  photoSky: { value: null as T.Texture | null },
  skyReady: { value: false },
}

export async function lightFromSky(scene: T.Scene, renderer: T.WebGLRenderer) {
  const { HDRLoader } = await import('three/examples/jsm/loaders/HDRLoader.js')
  const texture = await new HDRLoader().loadAsync(
    '/art/kloofendal_48d_partly_cloudy_puresky_2k.hdr',
  )
  texture.mapping = T.EquirectangularReflectionMapping
  scene.environmentRotation.y = yaw
  texture.wrapS = T.RepeatWrapping
  skyLight.photoSky.value = texture
  skyLight.skyReady.value = true
  // Leave the sky visible on devices that cannot filter a floating-point
  // environment into a radiance map for rough materials.
  if (renderer.extensions.has('EXT_color_buffer_float')) scene.environment = texture
}

export const skySampling = photoreal
  ? `
 uniform sampler2D photoSky;
 uniform bool skyReady;
 vec3 skyRadiance(vec3 d) {
   vec2 uv = vec2(.5+(atan(d.z,d.x)+${yaw})/6.2831853,.5+asin(clamp(d.y,-1.,1.))/3.14159265);
   return min(textureLod(photoSky,uv,0.).rgb * 1.24, vec3(16.));
 }
`
  : ''

// Integrate the two visible horizon arcs in each view-space slice. Reuse the
// scene depth, choosing the nearest neighbour on each axis at silhouettes.
export const groundOcclusion = `
vec3 cameraPoint(vec2 uv,float depth) {
  return vec3((2.*uv-1.)*vec2(length(skyRay[0]),length(skyRay[1])),-1.)*depth;
}
vec3 closestEdge(vec3 p,vec2 stepUV) {
  vec3 a=cameraPoint(coord+stepUV,meters(coord+stepUV))-p;
  vec3 b=p-cameraPoint(coord-stepUV,meters(coord-stepUV));
  return abs(a.z)<abs(b.z)?a:b;
}
float horizonCos(vec3 p,vec3 view,vec2 dir,float radius){
  float horizon=-1.;
  for(int j=1;j<=5;j++){
    vec2 offset=round(dir*(1.+radius*float(j*j)*.04))*pixel;
    vec2 uv=coord+offset;
    if(any(lessThan(uv,vec2(0.)))||any(greaterThan(uv,vec2(1.)))) break;
    vec3 v=cameraPoint(uv,meters(uv))-p;
    float dist2=max(dot(v,v),1.e-7);
    float c=dot(v,view)*inversesqrt(dist2);
    horizon=max(horizon,mix(c,-1.,smoothstep(.015,.36,dist2)));
  }
  return clamp(horizon,-1.,1.);
}
float groundVisibility(float d) {
  vec3 p=cameraPoint(coord,d), view=normalize(-p);
  vec3 n=cross(closestEdge(p,vec2(pixel.x,0.)),closestEdge(p,vec2(0.,pixel.y)));
  if(dot(n,n)<1.e-14)return 1.;
  n=normalize(n);
  // Rotate the slice basis spatially to avoid streaks around wheels and spokes.
  float jitter=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.00584))));
  float radius=clamp(.235/(length(skyRay[1])*pixel.y*d),3.,40.);
  float sum=0.;
  for(int i=0;i<4;i++) {
    float a=(float(i)+jitter)*.78539816;
    vec2 dir=vec2(cos(a),sin(a));
    vec3 axis=normalize(cross(vec3(dir,0.),view));
    vec3 tangent=cross(view,axis);
    vec2 projected=vec2(dot(n,view),dot(n,tangent));
    float tilt=atan(projected.y,max(.0001,projected.x));
    float left=max(-acos(horizonCos(p,view,-dir,radius)),tilt-1.5707963);
    float right=min(acos(horizonCos(p,view,dir,radius)),tilt+1.5707963);
    sum+=.25*(2.*projected.x+2.*(left+right)*projected.y
      -length(projected)*(cos(2.*left-tilt)+cos(2.*right-tilt)));
  }
  return 1.-.74*clamp(.96-sum*.25,0.,.63)*(1.-smoothstep(15.,44.,d));
}
`
