import * as T from 'three'

// Cloud cover, optical depth per 100 metres, road wetness and precipitation.
export const forecasts = {
  clear: { label: 'Clear', icon: 'sun', values: [0, 0, 0, 0] },
  overcast: { label: 'Overcast', icon: 'cloud', values: [0.86, 0.16, 0, 0] },
  'light-rain': { label: 'Light rain', icon: 'cloud-drizzle', values: [0.93, 0.42, 0.76, 0.36] },
  rain: { label: 'Rain', icon: 'cloud-rain', values: [1, 0.85, 1, 1] },
  fog: { label: 'Fog', icon: 'cloud-fog', values: [0.84, 2.25, 0.28, 0] },
}
export type Weather = keyof typeof forecasts
export const conditions = Object.keys(forecasts) as Weather[]
export function readWeather(value: string | null): Weather {
  return conditions.find((key) => key === value) ?? 'clear'
}

export function weatherState(initial: Weather) {
  const target = new T.Vector4().fromArray(forecasts[initial].values)
  const values = target.clone(),
    delta = new T.Vector4()
  return {
    values,
    set(name: Weather) {
      target.fromArray(forecasts[name].values)
    },
    get active() {
      return values.w > 0 || !values.equals(target)
    },
    advance(dt: number) {
      values.lerp(target, 1 - Math.exp(-dt * 3))
      if (delta.copy(target).sub(values).lengthSq() < 1e-6) values.copy(target)
    },
  }
}

// One depth-tested batch. Wrap the volume in world space so riding through
// the rain creates parallax, including when looking sideways or cornering.
export function precipitation() {
  const count = 10000
  const seeds = new Float32Array(count * 6)
  let seed = 8721
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  for (let i = 0; i < seeds.length; i += 6) {
    for (let j = 0; j < 3; j++) seeds[i + j] = seeds[i + 3 + j] = random()
  }
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.BufferAttribute(seeds, 3))
  const uniforms = {
    time: { value: 0 },
    intensity: { value: 0 },
    velocity: { value: new T.Vector3() },
  }
  const material = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms,
    vertexShader: `
    uniform float time,intensity;
    uniform vec3 velocity;
    varying float opacity;
    void main(){
      vec3 span=vec3(24.,16.,24.);
      vec3 fall=vec3(1.4,-6.5-position.z*2.,.58);
      vec3 p=mod(position*span+fall*time-mod(cameraPosition,span),span)-.5*span;
      float rangeM=length(p);
      float tail=float(gl_VertexID%2);
      opacity=(.19+.16*intensity)*(.55+.45*position.y)*smoothstep(.7,2.3,rangeM)*(1.-smoothstep(6.,12.,rangeM))*(1.-.83*tail);
      p-=(fall-velocity)*tail*(.011+.009*position.x);
      gl_Position=projectionMatrix*vec4(mat3(viewMatrix)*p,1.);
    }`,
    fragmentShader: `
    varying float opacity;
    void main(){gl_FragColor=vec4(.72,.83,.94,opacity);}`,
  })
  const drops = new T.LineSegments(geometry, material)
  drops.frustumCulled = false
  drops.renderOrder = 10
  return {
    drops,
    update(rain: number, dt: number, eco: boolean, forward: T.Vector3, speed: number) {
      drops.visible = rain > 0
      if (!drops.visible) return
      geometry.setDrawRange(0, 2 * Math.ceil(count * rain * (eco ? 0.5 : 1)))
      uniforms.time.value += dt
      uniforms.intensity.value = rain
      uniforms.velocity.value.copy(forward).multiplyScalar(speed)
    },
  }
}
