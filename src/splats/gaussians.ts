import * as T from 'three'

// Upright anisotropic Gaussians. Each row stores centre, horizontal orientation,
// standard deviations in the local frame, linear colour and peak opacity.
const stride = 12
export class Cloud {
  data: number[] = []
  bounds = new T.Box3()
  range = Infinity
  opacity = 1
  add(
    p: T.Vector3,
    width: number,
    height: number,
    depth: number,
    color: T.Color,
    alpha: number,
    dx = 1,
    dz = 0,
  ) {
    this.bounds.expandByPoint(p)
    this.data.push(p.x, p.y, p.z, dx, width, height, depth, dz, color.r, color.g, color.b, alpha)
  }
}

const vertexShader = `
attribute vec4 centre, radii, tint;
varying vec4 paint;
varying vec2 local;
uniform float scale;
uniform vec2 pixel;
void main(){
  vec4 p=viewMatrix*vec4(centre.xyz,1.);
  vec4 clip=projectionMatrix*p;
  vec3 u=vec3(centre.w,0.,radii.w);
  vec3 v=vec3(0.,1.,0.);
  mat3 axes=mat3(viewMatrix)*mat3(u*radii.x,v*radii.y,cross(u,v)*radii.z);
  // Project the three principal axes using the perspective Jacobian.
  vec3 x=vec3(1.,0.,-p.x/p.z)*axes*projectionMatrix[0][0]*scale;
  vec3 y=vec3(0.,1.,-p.y/p.z)*axes*projectionMatrix[1][1]*scale;
  vec2 blur=pixel*clip.w*.78;
  // Cholesky factor of the 2D covariance, with a subpixel low-pass filter.
  float a=sqrt(dot(x,x)+blur.x*blur.x);
  float b=dot(x,y)/a;
  float c=sqrt(max(0.,dot(y,y)-b*b)+blur.y*blur.y);
  local=position.xy*2.8;
  clip.xy+=mat2(a,b,0.,c)*local;
  gl_Position=clip;
  paint=tint;
}`
const fragmentShader = `
varying vec4 paint;
varying vec2 local;
void main(){
  float r=dot(local,local);
  if(r>7.84) discard;
  gl_FragColor=vec4(paint.rgb,paint.a*exp(-.5*r));
}`

// Sort only visible samples. A linked list per depth bin avoids creating
// objects or sorting a JS array of points on every camera movement.
export class GaussianLayer {
  clouds = new Map<string, Cloud>()
  private geometry = new T.InstancedBufferGeometry()
  private material = new T.ShaderMaterial({
    vertexShader,
    fragmentShader,
    transparent: true,
    depthWrite: false,
    uniforms: { scale: { value: 1 }, pixel: { value: new T.Vector2() } },
  })
  mesh = new T.Mesh(this.geometry, this.material)
  private buffer = new T.InstancedInterleavedBuffer(new Float32Array(0), stride)
  private bins = new Int32Array(32768)
  private next = new Int32Array(0)
  private source: Cloud[] = []
  private offsets = new Int32Array(0)
  constructor() {
    const plane = new T.PlaneGeometry(2, 2)
    this.geometry.setAttribute('position', plane.attributes.position)
    this.geometry.setIndex(plane.index)
    this.mesh.frustumCulled = false
  }
  update(camera: T.PerspectiveCamera, canvas: HTMLCanvasElement, scale: number) {
    this.mesh.visible = scale > 0
    if (!scale) return 0
    camera.updateMatrixWorld()
    this.material.uniforms.pixel.value.set(1 / canvas.width, 1 / canvas.height)
    this.material.uniforms.scale.value = scale
    const view = camera.matrixWorldInverse
    const clip = new T.Matrix4().multiplyMatrices(camera.projectionMatrix, view)
    const frustum = new T.Frustum().setFromProjectionMatrix(clip)
    const visible = [...this.clouds.values()].filter((c) => {
      if (!frustum.intersectsBox(c.bounds)) return false
      // Let the normal building mesh take over as the facade recedes.
      const remaining = c.range - c.bounds.distanceToPoint(camera.position)
      c.opacity = T.MathUtils.smoothstep(remaining, 0, 30)
      return remaining > 0
    })
    const capacity = visible.reduce((n, c) => n + c.data.length / stride, 0)
    if (capacity > this.buffer.count) {
      const n = Math.ceil(capacity / 16384) * 16384
      this.geometry.dispose()
      this.buffer = new T.InstancedInterleavedBuffer(new Float32Array(n * stride), stride).setUsage(
        T.DynamicDrawUsage,
      )
      for (const [i, name] of ['centre', 'radii', 'tint'].entries()) {
        this.geometry.setAttribute(name, new T.InterleavedBufferAttribute(this.buffer, 4, i * 4))
      }
      this.next = new Int32Array(n)
      this.offsets = new Int32Array(n)
    }
    this.bins.fill(-1)
    let count = 0
    const e = view.elements
    const sx = camera.projectionMatrix.elements[0],
      sy = camera.projectionMatrix.elements[5]
    for (const cloud of visible) {
      const d = cloud.data
      for (let i = 0; i < d.length; i += stride) {
        const x = d[i],
          y = d[i + 1],
          z = d[i + 2]
        const depth = -(x * e[2] + y * e[6] + z * e[10] + e[14])
        if (depth < 1 || depth > camera.far) continue
        const margin = 3 * Math.max(d[i + 4], d[i + 5], d[i + 6])
        if (
          Math.abs(x * e[0] + y * e[4] + z * e[8] + e[12]) > depth / sx + margin ||
          Math.abs(x * e[1] + y * e[5] + z * e[9] + e[13]) > depth / sy + margin
        )
          continue
        // Centimetre precision for windows, coarser bins across the lake.
        const bin = Math.min(
          this.bins.length - 1,
          Math.floor(depth < 100 ? depth * 100 : 10000 + (depth - 100) * 7),
        )
        this.next[count] = this.bins[bin]
        this.bins[bin] = count
        this.source[count] = cloud
        this.offsets[count++] = i
      }
    }
    let w = 0
    const out = this.buffer.array
    for (let b = this.bins.length - 1; b >= 0; b--) {
      for (let i = this.bins[b]; i !== -1; i = this.next[i]) {
        const cloud = this.source[i],
          d = cloud.data,
          offset = this.offsets[i]
        for (let k = 0; k < stride; k++) out[w++] = d[offset + k]
        out[w - 1] *= cloud.opacity
      }
    }
    this.geometry.instanceCount = count
    this.mesh.visible = count > 0
    this.buffer.clearUpdateRanges()
    this.buffer.addUpdateRange(0, w)
    this.buffer.needsUpdate = true
    return count
  }
}
