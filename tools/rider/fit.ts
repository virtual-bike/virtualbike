import * as T from 'three'

const { smoothstep: smooth, lerp: mix } = T.MathUtils
// Mesh islands in the shipped tevy LOD0, including vertices duplicated at
// texture seams. The table refers to the unmodified input file.
const Face = 0,
  Arm = 1,
  Leg = 2,
  Bib = 3,
  Shoe = 4,
  Jersey = 5,
  Helmet = 6,
  Hair = 7
const islands = [
  [120, Bib],
  [2364, Face],
  [5058, Arm],
  [5876, Leg],
  [6491, Face],
  [8600, Shoe],
  [11078, Bib],
  [15077, Jersey],
  [17042, Helmet],
  [19134, Hair],
  [19546, Face],
  [19657, Arm],
  [19661, Leg],
  [19664, Shoe],
  [19712, Bib],
  [19727, Jersey],
  [19736, Helmet],
  [19748, Hair],
]
function clothingMap(count: number) {
  if (count !== islands.at(-1)![0]) throw Error('Expected cyclist LOD0 geometry')
  const parts = new Uint8Array(count)
  let from = 0
  for (const [to, id] of islands) {
    parts.fill(id, from, to)
    from = to
  }
  return parts
}

export function tailor(mesh: T.SkinnedMesh, head: T.Object3D) {
  const g = mesh.geometry
  const { position, skinIndex, skinWeight } = g.attributes
  const parts = clothingMap(position.count)
  const headIndex = mesh.skeleton.bones.indexOf(head as T.Bone)
  const bind = mesh.skeleton.boneInverses[headIndex]
  const hipIndex = mesh.skeleton.bones.findIndex((b) => b.name === 'hips')
  const fromHead = bind.clone().invert()
  const fit = new Float32Array(position.count * 4)
  const point = new T.Vector3()
  // Blend towards one bone, preserving relative weights of the others.
  function pin(i: number, bone: number, amount: number) {
    if (amount <= 0) return
    let slot = 0
    for (let j = 0; j < 4; j++) {
      if (skinIndex.getComponent(i, j) === bone) {
        slot = j
        break
      }
      if (skinWeight.getComponent(i, j) < skinWeight.getComponent(i, slot)) slot = j
    }
    skinIndex.setComponent(i, slot, bone)
    for (let j = 0; j < 4; j++)
      skinWeight.setComponent(i, j, mix(skinWeight.getComponent(i, j), +(j === slot), amount))
  }
  for (let i = 0; i < position.count; i++) {
    point.fromBufferAttribute(position, i).applyMatrix4(bind)
    const { x, y, z } = point
    const side = Math.sign(x),
      a = Math.abs(x),
      id = parts[i]
    fit.set([x, y, z, id], i * 4)
    if ((id === Bib || id === Jersey) && y < -0.465 && y > -0.8) {
      const hem = smooth(-y, 0.465, 0.58) * (1 - smooth(-y, 0.665, 0.8))
      pin(i, hipIndex, hem * (1 - smooth(z, -0.05, 0.071)) * 0.86)
    }
    if (id === Hair && y > 0.053) {
      point.y -= 0.027 * smooth(y, 0.053, 0.16)
    }
    if (id === Hair) {
      // Tuck loose hair underneath the retention cradle.
      const w = smooth(-z, 0.077, 0.113)
      point.z = mix(z, -0.083 + (z + 0.115) * 0.42, w)
      point.y += w * 0.74 * Math.max(0.034 - y, 0)
    }
    if (id === Jersey || id === Bib) {
      const waist = smooth(-y, 0.26, 0.43) * (1 - smooth(-y, 0.54, 0.68))
      const seat = smooth(-y, 0.48, 0.66) * (1 - smooth(-y, 0.71, 0.91))
      point.x *= 1 + waist * 0.065 - seat * 0.118
      point.z += seat * 0.014 * smooth(-z, 0, 0.1)
      if (id === Jersey) {
        const front = smooth(z, 0.04, 0.155) * (1 - smooth(a, 0.11, 0.16))
        point.z -= 0.026 * front
        const chest = smooth(-y, 0.17, 0.27) * (1 - smooth(-y, 0.37, 0.45))
        const arc = 0.091 - 0.034 * (a / 0.13) ** 2
        point.z = mix(point.z, arc, smooth(z, 0.048, 0.107) * 0.94 * chest)
        point.x *= 1 + 0.065 * chest * (1 - smooth(a, 0.14, 0.18))
        const pocket =
          smooth(-y, 0.424, 0.445) * (1 - smooth(-y, 0.547, 0.581)) * smooth(-z, 0.014, 0.063)
        point.z -= 0.014 * pocket
        const belt = smooth(-y, 0.3, 0.47) * (1 - smooth(-y, 0.57, 0.615))
        point.z += 0.0034 * belt * Math.sin(158 * y + 6 * Math.sin(a * 19))
        point.z -= 0.005 * smooth(-z, 0.02, 0.1) * smooth(-y, 0.48, 0.58)
        const tuck = smooth(-y, 0.57, 0.65)
        point.x *= 1 - 0.105 * tuck
        point.z *= 1 - 0.19 * tuck
        if (a > 0.18) {
          const ease = smooth(a - y, 0.412, 0.511)
          const d = (a + y) * 0.5
          point.x += side * d * 0.112 * ease
          point.y += d * 0.112 * ease
          point.z += (z - 0.016) * 0.18 * ease
        }
      }
    }
    point.applyMatrix4(fromHead)
    position.setXYZ(i, point.x, point.y, point.z)
  }
  g.setAttribute('fit', new T.BufferAttribute(fit, 4))
  mesh.normalizeSkinWeights()
}

export function refineLimbs(g: T.BufferGeometry) {
  const src = g.attributes,
    count = src.position.count
  const index = g.index!.array,
    edges = new Map<number, number>()
  const faces: number[] = []
  const split = (a: number, b: number) => {
    const key = Math.min(a, b) * count + Math.max(a, b)
    let i = edges.get(key)
    if (i === undefined) {
      i = count + edges.size
      edges.set(key, i)
    }
    return i
  }
  for (let i = 0; i < index.length; i += 3) {
    const a = index[i],
      b = index[i + 1],
      c = index[i + 2]
    const partId = src.fit.getW(a)
    if (partId !== Arm && partId !== Leg) {
      faces.push(a, b, c)
      continue
    }
    const ab = split(a, b),
      bc = split(b, c),
      ca = split(c, a)
    faces.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca)
  }
  const size = count + edges.size
  const attr = (key: string, n: number) => {
    const original = src[key]
    const a = new T.BufferAttribute(
      key === 'skinIndex' ? new Uint16Array(size * n) : new Float32Array(size * n),
      n,
    )
    for (let i = 0; i < count; i++)
      for (let j = 0; j < n; j++) a.setComponent(i, j, original.getComponent(i, j))
    return a
  }
  const position = attr('position', 3),
    normal = attr('normal', 3),
    fit = attr('fit', 4)
  const skinIndex = attr('skinIndex', 4),
    skinWeight = attr('skinWeight', 4)
  const p = new T.Vector3(),
    q = p.clone(),
    n = p.clone(),
    m = p.clone(),
    delta = p.clone()
  for (const [key, i] of edges) {
    const a = Math.floor(key / count),
      b = key % count
    for (const data of [fit])
      for (let j = 0; j < data.itemSize; j++)
        data.setComponent(i, j, (data.getComponent(a, j) + data.getComponent(b, j)) * 0.5)
    p.fromBufferAttribute(position, a)
    q.fromBufferAttribute(position, b)
    n.fromBufferAttribute(normal, a)
    m.fromBufferAttribute(normal, b)
    delta.subVectors(q, p)
    p.lerp(q, 0.5)
    const lift =
      fit.getW(i) === Leg
        ? 0.125
        : 0.125 * (1 - smooth(Math.abs(fit.getX(i)) - fit.getY(i), 0.88, 0.995))
    p.addScaledVector(n, -lift * n.dot(delta)).addScaledVector(m, lift * m.dot(delta))
    position.setXYZ(i, p.x, p.y, p.z)
    n.add(m).normalize()
    normal.setXYZ(i, n.x, n.y, n.z)
    const bones = new Map<number, number>()
    for (const j of [a, b])
      for (let k = 0; k < 4; k++) {
        const bone = skinIndex.getComponent(j, k),
          weight = skinWeight.getComponent(j, k)
        if (weight) bones.set(bone, (bones.get(bone) ?? 0) + weight * 0.5)
      }
    Array.from(bones)
      .sort((l, r) => r[1] - l[1])
      .slice(0, 4)
      .forEach(([bone, weight], k) => {
        skinIndex.setComponent(i, k, bone)
        skinWeight.setComponent(i, k, weight)
      })
  }
  for (const [name, data] of Object.entries({ position, normal, fit, skinIndex, skinWeight }))
    g.setAttribute(name, data)
  g.setIndex(faces)
}
