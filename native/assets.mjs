// Decode the project's own compressed GLBs during packaging. JavaScriptCore
// then needs neither a WASM decoder nor a browser worker pool at run time.
import { readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { MeshoptDecoder } from 'meshoptimizer'

export async function prepareModels(sdk, destination) {
  const { PNG } = createRequire(sdk + '/package.json')('pngjs')
  const dir = 'node_modules/three/examples/jsm/libs/basis/'
  const basis = new Function(
    'require',
    '__dirname',
    readFileSync(dir + 'basis_transcoder.js', 'utf8') + '\nreturn BASIS;',
  )(createRequire(import.meta.url), dir)
  const api = await basis({ wasmBinary: readFileSync(dir + 'basis_transcoder.wasm') })
  api.initializeBasis()
  await MeshoptDecoder.ready
  for (const name of [
    'racer',
    'road-bicycle',
    'trees/aspen',
    'trees/young-spruce',
    'trees/silver-birch',
    'trees/norway-spruce',
  ]) {
    const file = readFileSync('public/art/' + name + '.glb')
    const size = file.readUInt32LE(12)
    const doc = JSON.parse(file.subarray(20, 20 + size))
    const bin = file.subarray(size + 28)
    const chunks = []
    let length = 0
    for (const [index, view] of doc.bufferViews.entries()) {
      const ext = view.extensions?.EXT_meshopt_compression
      const { byteOffset = 0, byteLength } = ext ?? view
      let data = bin.subarray(byteOffset, byteOffset + byteLength)
      if (ext) {
        const decoded = Buffer.alloc(ext.count * ext.byteStride)
        MeshoptDecoder.decodeGltfBuffer(
          decoded,
          ext.count,
          ext.byteStride,
          data,
          ext.mode,
          ext.filter,
        )
        data = decoded
        delete view.extensions
      }
      const image = doc.images?.find((i) => i.bufferView === index)
      if (image?.mimeType === 'image/ktx2') {
        const ktx = new api.KTX2File(data)
        try {
          // Decode the authored 1K mip for large tree sheets, retaining leaf alpha.
          const level =
            name.startsWith('trees/') &&
            ktx.getLevels() > 1 &&
            Math.max(ktx.getWidth(), ktx.getHeight()) > 1024
              ? 1
              : 0
          const width = ktx.getWidth() >> level,
            height = ktx.getHeight() >> level
          const pixels = Buffer.alloc(width * height * 4)
          if (!ktx.startTranscoding() || !ktx.transcodeImage(pixels, level, 0, 0, 13, 0, -1, -1))
            throw Error('Cannot decode ' + name)
          data = PNG.sync.write({ width, height, data: pixels })
          image.mimeType = 'image/png'
        } finally {
          ktx.close()
          ktx.delete()
        }
      }
      Object.assign(view, { buffer: 0, byteOffset: length, byteLength: data.length })
      const padding = (4 - (data.length % 4)) % 4
      chunks.push(data, Buffer.alloc(padding))
      length += data.length + padding
    }
    for (const tex of doc.textures ?? []) {
      if (tex.extensions?.KHR_texture_basisu) {
        tex.source = tex.extensions.KHR_texture_basisu.source
        delete tex.extensions.KHR_texture_basisu
      }
    }
    for (const key of ['extensionsUsed', 'extensionsRequired']) {
      const keep = doc[key]?.filter(
        (v) => !['KHR_texture_basisu', 'EXT_meshopt_compression'].includes(v),
      )
      if (keep?.length) doc[key] = keep
      else delete doc[key]
    }
    doc.buffers = [{ byteLength: length }]
    const json = Buffer.from(JSON.stringify(doc))
    const padded = (json.length + 3) & ~3
    const header = Buffer.alloc(28 + padded, 32)
    file.copy(header, 0, 0, 20)
    header.writeUInt32LE(header.length + length, 8)
    header.writeUInt32LE(padded, 12)
    json.copy(header, 20)
    header.writeUInt32LE(length, padded + 20)
    header.writeUInt32LE(0x004e4942, padded + 24)
    writeFileSync(
      destination + '/' + name.split('/').pop() + '.glb',
      Buffer.concat([header, ...chunks]),
    )
  }
}
