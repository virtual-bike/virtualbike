import { photoreal } from './photoreal.ts'
import * as T from 'three'

export const naturalFlora =
  photoreal || new URLSearchParams(globalThis.location?.search).get('flora') === 'on'

// The scene has one directional sun. At this point Three has already applied
// its shadow map to directLight, so transmission also fades in cloud and shade.
export const leafLight = `
  #include <lights_fragment_begin>
  #if NUM_DIR_LIGHTS > 0
    float backlit = saturate(dot(-geometryViewDir, directLight.direction));
    float thinLeaf = saturate(.5 - .5 * dot(normal, directLight.direction));
    reflectedLight.directDiffuse += BRDF_Lambert(diffuseColor.rgb) * directLight.color *
      vec3(1.,.91,.45) * thinLeaf * (.14 + .52 * backlit * backlit);
  #endif
`

// Each atlas slice has four independent corners. Bend their normals around
// the tree axis so both faces describe one crown, even on crossed planes.
export function crownMaterial(geometry: T.BufferGeometry, map: T.Texture, layered: boolean) {
  const points = geometry.getAttribute('position')
  const normals = new Float32Array(points.count * 3)
  const center = new T.Vector3(),
    v = new T.Vector3()
  const stride = layered ? 16 : 4
  for (let start = 0; start < points.count; start += stride) {
    center.set(0, 0, 0)
    for (let j = start; j < start + stride; j++) center.add(v.fromBufferAttribute(points, j))
    center.divideScalar(stride)
    for (let j = start; j < start + stride; j++) {
      v.fromBufferAttribute(points, j).sub(center)
      v.y = Math.sign(v.y) * Math.hypot(v.x, v.z) * 0.86
      v.normalize().toArray(normals, j * 3)
    }
  }
  geometry.setAttribute('normal', new T.BufferAttribute(normals, 3))
  const material = new T.MeshLambertMaterial({
    map,
    side: T.DoubleSide,
    alphaTest: layered ? 0.34 : 0.31,
    vertexColors: true,
  })
  material.customProgramCacheKey = () => (layered ? 'layered-crown' : 'distant-crown')
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <map_fragment>',
        `
        vec4 layer = texture2D(map,vMapUv,${layered ? '-.85' : '-1.6'});
        // Fade slices seen nearly edge-on before their mipmaps become streaks.
        layer.a *= 1. - smoothstep(.018,.042,fwidth(vMapUv.x));
        diffuseColor *= layer;`,
      )
      .replace(
        '#include <normal_fragment_begin>',
        `
        #include <normal_fragment_begin>
        normal = normalize(vNormal + viewMatrix[1].xyz*.19 + normalize(vViewPosition)*.48);`,
      )
      .replace('#include <lights_fragment_begin>', leafLight)
      .replace(
        '#include <lights_fragment_end>',
        `
        #include <lights_fragment_end>
        // The source bakes already contain some directional contrast.
        reflectedLight.directDiffuse *= .76;
        reflectedLight.indirectDiffuse *= 1.82;`,
      )
  }
  return material
}

// Project both the terrain and its narrow verge in the same world coordinates.
// The geographic material applies mineral cover and the snow line afterwards.
export function forestFloor(
  mesh: T.Mesh<T.BufferGeometry, T.MeshLambertMaterial>,
  soil: T.Texture,
  rock: T.Texture,
  shade?: Float32Array,
) {
  if (!naturalFlora) return mesh
  const g = mesh.geometry
  g.setAttribute(
    'shelter',
    new T.BufferAttribute(shade ?? new Float32Array(g.getAttribute('position').count), 1),
  )
  const mat = mesh.material
  const previous = mat.onBeforeCompile
  const key = mat.customProgramCacheKey()
  mat.customProgramCacheKey = () => key + '-forest-floor'
  mat.onBeforeCompile = (shader, renderer) => {
    previous.call(mat, shader, renderer)
    shader.uniforms.soilMap = { value: soil }
    shader.uniforms.rockMap = { value: rock }
    shader.vertexShader =
      'attribute float shelter; varying float canopyShade;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\ncanopyShade=min(1.,shelter);',
      )
    shader.fragmentShader =
      'varying float canopyShade; uniform sampler2D soilMap, rockMap;\n' +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        `
        #include <color_fragment>
        vec2 ground = (ray+cameraPosition).xz;
        float broad = noise2d(ground*.19);
        float fine = noise2d(ground*1.37);
        float fieldTone = .68*broad+.32*fine;
        float gradient = 1.-abs(dot(normalize(vNormal),viewMatrix[1].xyz));
        vec2 rotated = mat2(.8,.6,-.6,.8)*ground;
        vec3 soil = texture2D(soilMap,rotated*.42).rgb;
        vec3 rock = texture2D(rockMap,(ground+rotated)*.113).rgb;
        ${
          photoreal
            ? `
        // Blend the steep banks into vertical projections to keep rock scale.
        vec3 site = ray+cameraPosition;
        vec3 wn = abs(normalize(vNormal * mat3(viewMatrix)));
        vec3 walls = mix(texture2D(rockMap,site.xy*.21).rgb,texture2D(rockMap,site.zy*.21).rgb,
          wn.x / max(.001,wn.x + wn.z));
        rock = mix(rock,walls,smoothstep(.08,.62,gradient));`
            : ''
        }
        vec3 detail = texture2D(map,rotated*.66).rgb;
        float organic = smoothstep(.32,.97,canopyShade+.7*(fieldTone-.5)+1.5*(detail.g-.22));
        float exposed = smoothstep(.09,.39,gradient+.24*(fieldTone-.5)+.32*(rock.g-.15));
        vec3 grass = mix(diffuseColor.rgb,detail*vColor.rgb,.43);
        grass *= mix(vec3(.49,.92,.85),vec3(1.29,1.18,.89),smoothstep(.2,.83,fieldTone));
        ${photoreal ? 'grass *= vec3(.96,.84,.95)*(.69 + .44*fine + .66*soil.r);' : ''}
        vec3 mulch = mix(soil*vec3(.97,.89,.82),detail*vec3(.52,.46,.36),.34);
        grass = mix(grass,mulch*(1.-.38*canopyShade),organic);
        diffuseColor.rgb = mix(grass,rock*vec3(.87,.93,1.)*(.66+.59*fieldTone),exposed);
      `,
      )
  }
  return mesh
}
