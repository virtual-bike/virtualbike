import * as T from 'three'
import type { createGrove } from './landscape.ts'
import { Surface } from './surface.ts'
import type { Terrain, RoadIndex } from './geography.ts'

// The first edge of a four-corner footprint carries the rectified photo.
// Keep the roof and sides opaque so a side view never sees through the building.
export function frontages(
  footprints: Terrain['buildings'],
  nearest: RoadIndex,
  photo: ImageBitmap,
  grove: ReturnType<typeof createGrove>,
) {
  const faces = new Surface(),
    shell = new Surface()
  const light = new T.Color(0.82, 0.82, 0.82),
    shade = new T.Color(0.53, 0.53, 0.53)
  const plaster = new T.Color('#c3b59f'),
    trim = new T.Color('#534e48')
  const up = (v: T.Vector3, h: number) => v.clone().add(new T.Vector3(0, h, 0))
  for (const { ring, height, frontUV } of footprints) {
    if (!frontUV || ring.some(([x, z]) => nearest(x, z).edge < 0.85)) continue
    const [u, v, r, b] = frontUV
    const base = ring.map(([x, z]) => new T.Vector3(x, nearest(x, z).y, z))
    const [a1, a2, a3, a4] = base.map((p) => up(p, height))
    const [p1, p2] = base
    const axis = p2.clone().sub(p1).setY(0).normalize()
    const out = p1.clone().sub(base[3]).setY(0).normalize()
    const place = (t: number, depth: number, dy: number) =>
      up(p1.clone().lerp(p2, t).addScaledVector(out, depth), dy)
    const box = (center: T.Vector3, width: number, depth: number, tall: number, tint: T.Color) => {
      const bottom = [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ].map(([dx, dz]) =>
        center
          .clone()
          .addScaledVector(axis, width * dx * 0.5)
          .addScaledVector(out, depth * dz * 0.5),
      )
      const top = bottom.map((p) => up(p, tall))
      for (let j = 0; j < 4; j++) {
        const k = (j + 1) % 4
        shell.quad(bottom[j], bottom[k], top[k], top[j], tint)
      }
      shell.quad(top[0], top[1], top[2], top[3], tint)
    }
    // Coarse roof and garden details are synthetic. No duplicate photo windows.
    const seed = Math.sin(p1.z * 17.3 + p1.x * 2.4)
    if (height >= 4 && seed > -0.35) {
      const stack = place(0.5 + seed * 0.28, -2.7, height + 0.75)
      box(stack, 0.62, 0.62, 2.17, plaster)
      box(up(stack, 2.17), 0.72, 0.72, 0.13, trim)
    }
    // Occlusions are concentrated near the ground. A low masonry plinth
    // masks broken pixels at pavement level without moving the facade.
    const skirt = Math.min(0.88, height * 0.19)
    const stone = new T.Color('#85796d').multiplyScalar(0.81 + 0.16 * seed)
    shell.quad(
      place(0, 0.045, -0.2),
      place(1, 0.045, -0.2),
      place(1, 0.045, skirt),
      place(0, 0.045, skirt),
      stone,
    )
    shell.quad(
      place(0, 0.045, skirt),
      place(1, 0.045, skirt),
      place(1, 0, skirt),
      place(0, 0, skirt),
      trim,
    )
    box(place(0.015, 0.078, 0), 0.092, 0.11, height, trim)
    if (seed < 0.85 && nearest(p1.x, p1.z).edge > 2) {
      const middle = 0.49 + seed * 0.18
      const width = Math.min(4.6 + 1.6 * seed, p1.distanceTo(p2) * 0.52)
      box(place(middle, 0.49, -0.28), width, 0.94, 0.69, new T.Color('#896451'))
      box(place(middle, 0.49, 0.41), width + 0.06, 1, 0.075, new T.Color('#ae9982'))
      for (let j = 0; j < 8; j++) {
        const pt = place(middle, 0.55, 0.41).addScaledVector(axis, width * (j / 8 - 0.44))
        const scale = 0.83 + 0.29 * Math.sin(8.1 * j + seed * 2)
        grove.tree(pt, scale, 1.56 * scale, j + seed, new T.Color(0.6, 0.76, 0.44), 'shrub', true)
      }
    }
    for (const [p, c, x, y] of [
      [p1, shade, u, b],
      [p2, shade, r, b],
      [a1, light, u, v],
      [p2, shade, r, b],
      [a2, light, r, v],
      [a1, light, u, v],
    ] as const)
      faces.vertex(p.x, p.y, p.z, c, x, y)
    for (let i = 0; i < 4; i++) {
      const p = base[i],
        q = base[(i + 1) % 4]
      shell.quad(up(p, -0.75), up(q, -0.75), q, p, trim)
      if (i) shell.quad(p, q, up(q, height), up(p, height), plaster)
    }
    const ridge = (a: T.Vector3, b: T.Vector3) =>
      up(a.clone().lerp(b, 0.5), Math.min(height * 0.43, a.distanceTo(b) * 0.36))
    const l = ridge(a1, a4),
      h = ridge(a2, a3)
    const roof = new T.Color('#774837').multiplyScalar(0.72 + 0.28 * Math.sin(p1.z * 24))
    shell.quad(a1, a2, h, l, roof)
    shell.quad(l, h, a3, a4, roof)
    if (height >= 4 && seed < 0.4) {
      for (const t of [0.29, 0.73]) {
        const face = place(t, -0.67, height + 0.37)
        box(face, 1.48, 1.06, 0.92, plaster)
        box(up(face, 0.92), 1.7, 1.22, 0.12, roof)
        box(up(face, 0.12).addScaledVector(out, 0.54), 1.09, 0.07, 0.64, new T.Color('#334352'))
        box(up(face, 0.12).addScaledVector(out, 0.59), 0.062, 0.045, 0.64, plaster)
      }
    }
    shell.quad(a1, l, a4, a4, plaster)
    shell.quad(a2, h, a3, a3, plaster)
    const overhang = (p: T.Vector3, q: T.Vector3) =>
      p.clone().addScaledVector(q.clone().sub(p).normalize(), -0.23)
    const e1 = overhang(a1, l),
      e2 = overhang(a2, h)
    shell.quad(e1, e2, a2, a1, roof)
    shell.quad(e1, e2, up(e2, -0.12), up(e1, -0.12), trim)
  }
  const atlas = new T.Texture(photo)
  atlas.flipY = false
  atlas.colorSpace = T.SRGBColorSpace
  atlas.anisotropy = 8
  atlas.needsUpdate = true
  atlas.addEventListener('dispose', () => photo.close())
  const group = new T.Group()
  const walls = faces.mesh(atlas)
  walls.material.onBeforeCompile = (shader) => {
    // The KITTI photographs already include illumination. Limit the second
    // application of direct sun and lift the shadowed side of the street.
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      `
      vec3 baked=pow(diffuseColor.rgb,vec3(.76));
      outgoingLight=outgoingLight*.30+baked*.62;
      #include <opaque_fragment>
    `,
    )
  }
  for (const mesh of [walls, shell.mesh()]) {
    mesh.castShadow = true
    group.add(mesh)
  }
  return group
}
