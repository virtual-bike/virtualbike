import { MeshoptEncoder } from 'meshoptimizer/meshopt_encoder.module.js'

// Keep the original bind matrices and node hierarchy, dropping unused
// animations, materials and textures. Each attribute is compressed once.
export async function writeMesh(source, skeleton, geometry) {
  await MeshoptEncoder.ready
  const extension = 'EXT_meshopt_compression'
  const skin = { ...source.skins[0] }
  // Flatten the identity wrapper so the skinned mesh is a scene root.
  const root = source.nodes.pop()
  if (root.name !== 'skeleton' || root.matrix || root.translation || root.scale || root.rotation)
    throw Error('Unexpected skeleton wrapper')
  const gltf = {
    asset: { version: '2.0', generator: 'VirtualBike / MakeHuman and tevy' },
    nodes: source.nodes,
    skins: [skin],
    scenes: [{ nodes: root.children }],
    scene: 0,
    extensionsUsed: [extension],
    extensionsRequired: [extension],
    accessors: [],
    bufferViews: [],
  }
  let compressed = 0,
    raw = 0
  const parts = []
  function stream(array, type, width, indices = false) {
    const size = width * array.BYTES_PER_ELEMENT
    const count = array.length / width
    const mode = indices ? 'TRIANGLES' : 'ATTRIBUTES'
    const encoded = MeshoptEncoder.encodeGltfBuffer(new Uint8Array(array.buffer), count, size, mode)
    gltf.bufferViews.push({
      buffer: 1,
      target: type === 'MAT4' ? undefined : indices ? 34963 : 34962,
      byteOffset: raw,
      byteLength: array.byteLength,
      extensions: {
        [extension]: {
          buffer: 0,
          byteOffset: compressed,
          byteLength: encoded.length,
          count,
          byteStride: size,
          mode,
        },
      },
    })
    const padding = (4 - (encoded.length % 4)) % 4
    parts.push(encoded, Buffer.alloc(padding))
    compressed += encoded.length + padding
    raw += array.byteLength
    const componentType =
      array instanceof Float32Array
        ? 5126
        : array instanceof Uint8Array
          ? 5121
          : array instanceof Uint32Array
            ? 5125
            : 5123
    return (
      gltf.accessors.push({ bufferView: gltf.bufferViews.length - 1, type, count, componentType }) -
      1
    )
  }
  const matrices = skeleton.boneInverses.flatMap((m) => m.elements)
  skin.inverseBindMatrices = stream(new Float32Array(matrices), 'MAT4', 16)
  const attributes = {}
  for (const [key, semantic] of Object.entries({
    position: 'POSITION',
    normal: 'NORMAL',
    skinWeight: 'WEIGHTS_0',
    skinIndex: 'JOINTS_0',
    fit: '_FIT',
  })) {
    const { array, itemSize } = geometry.attributes[key]
    const index = stream(array, 'VEC' + itemSize, itemSize)
    if (key === 'position') {
      geometry.computeBoundingBox()
      gltf.accessors[index].min = geometry.boundingBox.min.toArray()
      gltf.accessors[index].max = geometry.boundingBox.max.toArray()
    }
    attributes[semantic] = index
  }
  const indices = stream(new Uint32Array(geometry.index.array), 'SCALAR', 1, true)
  gltf.meshes = [{ name: 'cyclist', primitives: [{ attributes, indices, material: 0 }] }]
  gltf.materials = [
    { name: 'Race suit', pbrMetallicRoughness: { metallicFactor: 0, roughnessFactor: 0.62 } },
  ]
  gltf.buffers = [
    { byteLength: compressed },
    { byteLength: raw, extensions: { [extension]: { fallback: true } } },
  ]
  const meta = Buffer.from(JSON.stringify(gltf))
  const pad = Buffer.alloc((4 - (meta.length % 4)) % 4, 32)
  const word = (n) => {
    const b = Buffer.alloc(4)
    b.writeUInt32LE(n)
    return b
  }
  return Buffer.concat([
    Buffer.from('glTF'),
    word(2),
    word(28 + meta.length + pad.length + compressed),
    word(meta.length + pad.length),
    Buffer.from('JSON'),
    meta,
    pad,
    word(compressed),
    Buffer.from('BIN\0'),
    ...parts,
  ])
}
