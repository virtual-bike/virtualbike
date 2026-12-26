import * as T from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

const V = (x: number, y: number, z: number) => new T.Vector3(x, y, z)
const mix = T.MathUtils.lerp
const smooth = T.MathUtils.smoothstep

// Parametric patches in head-local metres. Keep the joins on the same
// surface even as the ribs narrow into the tail of the helmet.
function patch(cols: number, rows: number, point: (u: number, v: number) => T.Vector3) {
  const xyz: number[] = [],
    index: number[] = []
  for (let j = 0; j <= rows; j++)
    for (let i = 0; i <= cols; i++) {
      const k = xyz.length / 3
      xyz.push(...point(i / cols, j / rows).toArray())
      if (i && j) index.push(k - cols - 2, k - cols - 1, k, k - cols - 2, k, k - 1)
    }
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(xyz, 3))
  g.setIndex(index)
  g.computeVertexNormals()
  return g
}

function helmetSurface(angle: number, t: number, inset: number) {
  const a = angle,
    s = Math.sin(t),
    c = Math.cos(t)
  const z = -0.018 + 0.124 * s
  const base = 0.052 + 0.022 * s + 0.008 * Math.cos(a) ** 2
  const h = 0.114 + 0.003 * s
  const w = 0.093 - 0.004 * s
  return V(Math.sin(a) * c * (w - inset), base + Math.cos(a) * c * (h - inset), z - inset * s)
}

export function headgear(head: T.Object3D) {
  const pearl: T.BufferGeometry[] = [],
    carbon: T.BufferGeometry[] = [],
    trim: T.BufferGeometry[] = []
  const pipe = (out: T.BufferGeometry[], points: T.Vector3[], radius: number) => {
    const tube = new T.TubeGeometry(
      new T.CatmullRomCurve3(points),
      Math.max(14, points.length),
      radius,
      7,
    )
    tube.deleteAttribute('uv')
    out.push(tube)
  }
  // A molded cradle wraps the rear of the head beneath the vents.
  const back = (u: number, w: number, offset: number) => {
    const a = mix(-1.26, 1.26, u)
    const k = Math.cos(a)
    return V(
      Math.sin(a) * (0.092 - 0.019 * w),
      0.071 - w * (0.05 + 0.016 * k),
      -0.015 - k * (0.121 - 0.038 * w + offset),
    )
  }
  carbon.push(patch(32, 5, (u, w) => back(u, w, 0)))
  pearl.push(patch(30, 4, (u, w) => back(u, 0.43 + 0.22 * w, 0.001)))
  trim.push(patch(20, 2, (u, w) => back(0.42 + u * 0.16, 0.76 + 0.105 * w, 0.002)))
  const arc = (sign: number, j: number, side: number, t: number) => {
    // Open the forward intakes and taper them shut near the ends.
    const vent =
      (0.07 + 0.021 * Math.cos(3 * t)) * smooth(t, -1.3, -0.95) * (1 - smooth(t, 1.12, 1.48))
    const seams = [0, 0.195, 0.53, 0.9, 1.25, 1.65]
    const a = seams[j + side]
    const gap = a === 0 || a === 1.65 ? 0 : side ? -vent : vent
    return sign * (a + gap + (a === 0 ? 0 : 0.07 * Math.sin(t * 2) * Math.sin(a * 2)))
  }
  const along = (v: number) => mix(-1.565, 1.565, v)
  carbon.push(patch(24, 28, (u, v) => helmetSurface(mix(-1.72, 1.72, u), along(v), 0.009)))
  for (const sign of [-1, 1]) {
    for (let j = 0; j < 5; j++) {
      const cap = (u: number, t: number, depth: number) =>
        helmetSurface(mix(arc(sign, j, 0, t), arc(sign, j, 1, t), u), t, depth)
      pearl.push(patch(4, 28, (u, v) => cap(u, along(v), 0.0006 * Math.pow(2 * u - 1, 6))))
      for (const edge of [0, 1])
        if (j || edge)
          carbon.push(patch(1, 28, (d, v) => cap(edge, along(v), mix(0.00055, 0.011, d))))
    }
    // Dark lower bead and a tapered accent along the shell.
    carbon.push(patch(2, 28, (u, v) => helmetSurface(sign * (1.645 + u * 0.075), along(v), 0.002)))
    trim.push(
      patch(2, 26, (u, v) =>
        helmetSurface(
          sign * (1.49 + u * 0.055 * Math.sin(v * Math.PI)),
          mix(-1.46, 0.35, v),
          -0.0002,
        ),
      ),
    )
    const p = (x: number, y: number, z: number) => V(sign * x, y, z)
    pipe(
      carbon,
      [
        p(0.073, 0.073, 0.05),
        p(0.078, 0.014, 0.034),
        p(0.065, -0.029, 0.038),
        p(0.031, -0.064, 0.064),
        p(0, -0.07, 0.065),
      ],
      0.0031,
    )
    pipe(
      carbon,
      [
        p(0.068, 0.072, -0.077),
        p(0.075, 0.019, -0.05),
        p(0.072, -0.007, -0.008),
        p(0.064, -0.029, 0.038),
      ],
      0.003,
    )
    pipe(
      carbon,
      [
        p(0.077, 0.053, 0.068),
        p(0.084, 0.05, 0.029),
        p(0.082, 0.045, -0.016),
        p(0.072, 0.029, -0.047),
      ],
      0.004,
    )
    pipe(trim, [p(0.08, 0.054, 0.061), p(0.086, 0.052, 0.035), p(0.086, 0.051, 0.022)], 0.00155)
  }
  // The shield curves around the temples. The reflection is evaluated in
  // world space, so the band of sky rolls with the rider's head.
  const visor = (u: number, w: number) => {
    const t = 2 * u - 1,
      x = t * 0.08
    const top = 0.071 - 0.01 * t * t
    const bottom = 0.012 + 0.023 * t ** 6 + 0.019 * Math.exp(-43 * t * t)
    return V(x, mix(bottom, top, w), 0.122 - 0.057 * t * t - 0.006 * (1 - w) ** 2)
  }
  const lens = patch(40, 8, visor)
  const shield = new T.Mesh(
    lens,
    new T.ShaderMaterial({
      side: T.DoubleSide,
      vertexShader: `varying vec3 n;varying vec3 eye;
  void main(){
    vec4 viewPos=modelViewMatrix*vec4(position,1.);
    n=normalize((vec4(normalMatrix*normal,0.)*viewMatrix).xyz);
    eye=(modelMatrix*vec4(position,1.)).xyz-cameraPosition;
    gl_Position=projectionMatrix*viewPos;
  }`,
      fragmentShader: `varying vec3 n;varying vec3 eye;
  void main(){
    vec3 r=reflect(normalize(eye),normalize(n));
    float fres=1.-abs(dot(normalize(eye),normalize(n)));
    float y=r.y+.49+.09*sin(r.x*4.);
    vec3 c=mix(vec3(.066,.018,.068),vec3(.93,.105,.018),smoothstep(-.78,.04,y));
    c=mix(c,vec3(1.,.55,.074),smoothstep(.015,.15,y));
    c=mix(c,vec3(.78,.061,.045),smoothstep(.15,.58,y));
    c=mix(c,vec3(.185,.025,.22),smoothstep(.13,.71,fres));
    c+=vec3(.65,.52,.19)*exp(-70.*abs(y-.14));
    gl_FragColor=vec4(c,1.);
    #include <colorspace_fragment>
  }`,
    }),
  )
  head.add(shield)
  pipe(
    carbon,
    Array.from({ length: 41 }, (_, i) => visor(i / 40, 1)),
    0.003,
  )
  pipe(carbon, [V(-0.021, 0.019, 0.114), V(0, 0.032, 0.118), V(0.021, 0.019, 0.114)], 0.0022)
  const part = (batch: T.BufferGeometry[], color: number, roughness: number) => {
    const m = new T.Mesh(
      mergeGeometries(batch),
      new T.MeshStandardMaterial({ color, roughness, side: T.DoubleSide }),
    )
    head.add(m)
  }
  part(pearl, 0xfff9ed, 0.31)
  part(carbon, 0x121625, 0.55)
  part(trim, 0xff4b20, 0.32)
}
