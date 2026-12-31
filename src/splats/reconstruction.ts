import * as T from 'three'

// A trained Gaussian has a full rotation. Keep the parameters on the GPU and
// update only the order of the visible points as the camera moves.
const vertexShader = `
uniform highp sampler2D points;
uniform vec2 pixel;
uniform float scale;
attribute float pointId;
varying vec2 delta;
varying vec4 paint;
void main() {
  int id = int(pointId);
  ivec2 uv = ivec2((id % 512)*4,id/512);
  vec3 centre = texelFetch(points,uv,0).xyz;
  vec3 sigma = texelFetch(points,uv+ivec2(1,0),0).xyz;
  vec4 q = normalize(texelFetch(points,uv+ivec2(2,0),0));
  paint = texelFetch(points,uv+ivec2(3,0),0);
  float w=q.x, x=q.y, y=q.z, z=q.w;
  mat3 axes = mat3(modelViewMatrix) * mat3(
    vec3(1.-2.*(y*y+z*z),2.*(x*y+w*z),2.*(x*z-w*y))*sigma.x,
    vec3(2.*(x*y-w*z),1.-2.*(x*x+z*z),2.*(y*z+w*x))*sigma.y,
    vec3(2.*(x*z+w*y),2.*(y*z-w*x),1.-2.*(x*x+y*y))*sigma.z
  );
  vec4 p = modelViewMatrix*vec4(centre,1.);
  vec4 clip = projectionMatrix*p;
  vec3 jx=vec3(1.,0.,-p.x/p.z)*axes*projectionMatrix[0][0]*scale;
  vec3 jy=vec3(0.,1.,-p.y/p.z)*axes*projectionMatrix[1][1]*scale;
  vec2 blur=pixel*clip.w*1.09545;
  float a=sqrt(dot(jx,jx)+blur.x*blur.x);
  float b=dot(jx,jy)/a;
  float c=sqrt(max(0.,dot(jy,jy)-b*b)+blur.y*blur.y);
  delta=position.xy*3.25;
  clip.xy+=mat2(a,b,0.,c)*delta;
  #ifdef ROADSIDE
    // The source camera only sees the fronts of the houses. Fade the layer
    // before the camera passes them and before distant pages enter the window.
    paint.a*=smoothstep(7.,16.,-p.z)*(1.-smoothstep(54.,72.,-p.z));
    paint.rgb=.78*pow(paint.rgb,vec3(2.2));
    paint.rgb=mix(paint.rgb,vec3(.35,.46,.55),.17*smoothstep(25.,75.,-p.z));
  #endif
  #ifdef HORIZON
    // Preserve the projected ellipse while bringing its depth inside the far plane.
    float rangeM=length(p.xyz);
    float depth=330.+1660.*rangeM/(rangeM+4800.);
    clip.z=(-projectionMatrix[2][2]+projectionMatrix[3][2]/depth)*clip.w;
    paint.a*=smoothstep(135.,215.,rangeM);
    float air=.065+.70*(1.-exp(-rangeM*.000030));
    paint.rgb=mix(paint.rgb,vec3(.30,.465,.675),air);
  #endif
  gl_Position=clip;
}`
const fragmentShader = `
varying vec2 delta;
varying vec4 paint;
void main(){
  float alpha=paint.a*exp(-.5*dot(delta,delta));
  if(alpha<.00392) discard;
  gl_FragColor=vec4(paint.rgb,min(alpha,.999));
}`

export function reconstruction(data: Uint8Array, mode: boolean | 'roadside' = false) {
  const horizon = mode === true
  const roadside = mode === 'roadside'
  const n = data.length / 32
  const floats = new Float32Array(data.buffer)
  const rows = Math.ceil(n / 512)
  const params = new Float32Array(rows * 2048 * 4)
  for (let i = 0; i < n; i++) {
    const a = 16 * i
    for (let k = 0; k < 3; k++) {
      params[a + k] = floats[i * 8 + k]
      params[a + 4 + k] = floats[i * 8 + k + 3]
    }
    for (let k = 0; k < 4; k++) {
      params[a + 8 + k] = (data[i * 32 + 28 + k] - 128) / 127
      params[a + 12 + k] = data[i * 32 + 24 + k] / 255
    }
  }
  const points = new T.DataTexture(params, 2048, rows, T.RGBAFormat, T.FloatType)
  points.needsUpdate = true
  const geometry = new T.InstancedBufferGeometry()
  const quad = new T.PlaneGeometry(2, 2)
  geometry.setIndex(quad.index)
  geometry.setAttribute('position', quad.attributes.position)
  const ids = new T.InstancedBufferAttribute(new Float32Array(n), 1).setUsage(T.DynamicDrawUsage)
  geometry.setAttribute('pointId', ids)
  const uniforms = {
    points: { value: points },
    scale: { value: 1 },
    pixel: { value: new T.Vector2() },
  }
  const mesh = new T.Mesh(
    geometry,
    new T.ShaderMaterial({
      uniforms,
      defines: horizon ? { HORIZON: 1 } : roadside ? { ROADSIDE: 1 } : {},
      vertexShader,
      fragmentShader,
      transparent: true,
      depthWrite: false,
    }),
  )
  // KITTI cameras look along +Z with Y down. Three.js uses -Z with Y up.
  if (!horizon && !roadside) mesh.rotation.x = Math.PI
  mesh.frustumCulled = false
  mesh.renderOrder = -10
  const next = new Int32Array(n)
  const bins = new Int32Array(32768)
  const mv = new T.Matrix4()
  const lastPosition = new T.Vector3()
  const lastRotation = new T.Quaternion()
  const lastProjection = new T.Matrix4()
  let sorted = false
  function update(camera: T.PerspectiveCamera, canvas: HTMLCanvasElement, dots: boolean) {
    camera.updateMatrixWorld()
    mesh.updateMatrixWorld()
    const e = mv.multiplyMatrices(camera.matrixWorldInverse, mesh.matrixWorld).elements
    uniforms.pixel.value.set(1 / canvas.width, 1 / canvas.height)
    uniforms.scale.value = dots ? 0.18 : 1
    // Only the conservative draw list is cached. The shader uses the current
    // camera every frame, so a rider still gets continuous parallax.
    if (horizon) {
      if (
        sorted &&
        lastPosition.distanceToSquared(camera.position) < 2.25 &&
        lastRotation.angleTo(camera.quaternion) < 0.005 &&
        lastProjection.equals(camera.projectionMatrix)
      )
        return geometry.instanceCount
      sorted = true
      lastPosition.copy(camera.position)
      lastRotation.copy(camera.quaternion)
      lastProjection.copy(camera.projectionMatrix)
    }
    const px = camera.projectionMatrix.elements[0],
      py = camera.projectionMatrix.elements[5]
    bins.fill(-1)
    for (let i = 0; i < n; i++) {
      const a = i * 16,
        x = params[a],
        y = params[a + 1],
        z = params[a + 2]
      const d = -(x * e[2] + y * e[6] + z * e[10] + e[14])
      if (horizon ? d < 70 || d > 190000 : d < 1 || d > camera.far) continue
      if (roadside && (d <= 7 || d >= 72)) continue
      // Reject highly elongated, off-axis outliers before their projection
      // can cover the image as the bicycle passes their centres.
      const radius = Math.max(params[a + 4], params[a + 5], params[a + 6])
      if (radius > d * 0.35) continue
      const edge = Math.min(4 * radius, d * 0.17) + (horizon ? 2 + d * 0.02 : 0)
      if (
        Math.abs(x * e[0] + y * e[4] + z * e[8] + e[12]) > d / px + edge ||
        Math.abs(x * e[1] + y * e[5] + z * e[9] + e[13]) > d / py + edge
      )
        continue
      const bin = horizon
        ? Math.floor((32767 * d) / (d + 3600))
        : Math.min(bins.length - 1, Math.floor(d < 40 ? d * 600 : 24000 + (d - 40) * 45))
      next[i] = bins[bin]
      bins[bin] = i
    }
    let count = 0
    for (let j = bins.length - 1; j >= 0; j--)
      for (let i = bins[j]; i >= 0; i = next[i]) ids.array[count++] = i
    ids.clearUpdateRanges()
    ids.addUpdateRange(0, count)
    ids.needsUpdate = true
    geometry.instanceCount = count
    return count
  }
  function dispose() {
    mesh.removeFromParent()
    points.dispose()
    geometry.dispose()
    mesh.material.dispose()
  }
  return { mesh, update, dispose }
}
