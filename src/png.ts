import type { Source } from './world.ts'

export async function readPng(path: string, source: Source) {
  const data = await source(path)
  const head = new DataView(data.buffer, data.byteOffset, data.byteLength)
  if (
    data.length < 33 ||
    head.getUint32(0) !== 0x89504e47 ||
    head.getUint32(4) !== 0x0d0a1a0a ||
    head.getUint32(8) !== 13 ||
    head.getUint32(12) !== 0x49484452 ||
    head.getUint32(16) > 4096 ||
    head.getUint32(20) > 2048
  )
    throw Error('Invalid background PNG.')
  return createImageBitmap(new Blob([data.slice()], { type: 'image/png' }), {
    colorSpaceConversion: 'none',
  })
}
