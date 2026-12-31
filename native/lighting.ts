import * as T from 'three/webgpu'

// The brightest point in each equirectangular photograph locates its key
// light. Rotate the sky and its reflections by the same bearing.
export const presets = [
  {
    name: 'DAYLIGHT',
    file: 'kloofendal_48d_partly_cloudy_puresky_2k.hdr',
    azimuth: -1.82,
    u: 1218 / 2048,
    v: 239 / 1024,
    color: 0xffead0,
    strength: 3.08,
    sky: 0.79,
    fill: 0.82,
    haze: 0xc1d3e4,
    density: 0.0019,
  },
  {
    name: 'LOW SUN',
    file: 'evening_road_01_puresky.hdr',
    azimuth: -2.51,
    u: 622 / 1024,
    v: 229 / 512,
    color: 0xffb475,
    strength: 4.4,
    sky: 0.46,
    fill: 0.4,
    haze: 0xe4b892,
    density: 0.0024,
  },
  {
    name: 'OVERCAST',
    file: 'kloofendal_overcast_puresky.hdr',
    azimuth: -1.82,
    u: 595 / 1024,
    v: 190 / 512,
    color: 0xe6efff,
    strength: 0.46,
    sky: 0.45,
    fill: 0.64,
    haze: 0xbed0da,
    density: 0.0032,
  },
]
export function daylight(scene: T.Scene, skies: T.DataTexture[]) {
  const sun = new T.DirectionalLight()
  const ambient = new T.HemisphereLight(0xb8d8ff, 0xa48a69, 0.92)
  scene.add(sun, sun.target, ambient)
  sun.castShadow = true
  sun.shadow.mapSize.set(2048, 2048)
  Object.assign(sun.shadow.camera, {
    left: -36,
    right: 36,
    top: 36,
    bottom: -36,
    near: 1,
    far: 175,
  })
  sun.shadow.camera.updateProjectionMatrix()
  sun.shadow.normalBias = 0.025
  const direction = new T.Vector3()
  const fog = new T.FogExp2(0xc1d3e4)
  scene.fog = fog
  let index = 0
  function apply() {
    const p = presets[index]
    const elevation = (0.5 - p.v) * Math.PI
    const horizontal = Math.cos(elevation)
    direction.set(
      horizontal * Math.cos(p.azimuth),
      Math.sin(elevation),
      horizontal * Math.sin(p.azimuth),
    )
    const sky = skies[index]
    sky.mapping = T.EquirectangularReflectionMapping
    scene.background = scene.environment = sky
    scene.environmentRotation.y = scene.backgroundRotation.y = (p.u - 0.5) * 2 * Math.PI - p.azimuth
    scene.backgroundIntensity = p.sky
    scene.environmentIntensity = p.fill
    sun.color.setHex(p.color)
    sun.intensity = p.strength
    fog.color.setHex(p.haze)
    fog.density = p.density
    return p.name
  }
  apply()
  return {
    weather(name: string) {
      const target = name === 'clear' ? 0 : 2
      if (index !== target) {
        index = target
        apply()
      }
      fog.density =
        name === 'fog'
          ? 0.017
          : name === 'rain'
            ? 0.007
            : name === 'light-rain'
              ? 0.0045
              : presets[index].density
    },
    next() {
      index = (index + 1) % presets.length
      return apply()
    },
    follow(position: T.Vector3) {
      sun.target.position.copy(position)
      sun.position.copy(position).addScaledVector(direction, 84)
    },
  }
}
