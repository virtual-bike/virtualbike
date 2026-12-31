// Optional route scenery. Keep this reader independent of Three.js and the trainer.
import { pathOK, type Course, type Point } from './world.ts'

type Page = {
  path: string
  count: number
  positionM: Point
  rotation: [number, number, number, number]
}
type Span = { endM: number; ids: number[] }
type Index = {
  version: 1
  layer?: 'horizon' | 'roadside'
  routeId: string
  lengthM: number
  loop: boolean
  pages: Page[]
  spans: Span[]
}

function check(ok: unknown): asserts ok {
  if (!ok) throw Error('Invalid RideSplat corridor.')
}
const vector = (v: unknown, n: number) =>
  Array.isArray(v) && v.length === n && v.every((x) => Number.isFinite(x) && Math.abs(x) < 1e7)

function parse(data: Uint8Array, routeId: string, length: number): Index {
  check(data.length <= 4 * 1024 * 1024)
  const index: Index = JSON.parse(new TextDecoder().decode(data))
  check(
    index?.version === 1 &&
      index.routeId === routeId &&
      Number.isFinite(index.lengthM) &&
      Math.abs(index.lengthM - length) <= 0.01 &&
      typeof index.loop === 'boolean',
  )
  const { pages, spans } = index
  check(
    Array.isArray(pages) &&
      pages.length > 0 &&
      pages.length <= 10000 &&
      Array.isArray(spans) &&
      spans.length > 0 &&
      spans.length <= 10000,
  )
  check(
    index.layer === undefined ||
      index.layer === 'roadside' ||
      (index.layer === 'horizon' && pages.length === 1 && spans.length === 1),
  )
  const paths = new Set<string>()
  for (const page of pages) {
    check(pathOK(page?.path) && page.path.endsWith('.rsp') && !paths.has(page.path))
    paths.add(page.path)
    check(
      Number.isInteger(page.count) &&
        page.count > 0 &&
        page.count <= 1_000_000 &&
        vector(page.positionM, 3) &&
        vector(page.rotation, 4) &&
        Math.abs(Math.hypot(...page.rotation) - 1) < 1e-4,
    )
  }
  let last = 0
  const used = new Set<number>()
  for (const row of spans) {
    check(
      Number.isFinite(row?.endM) &&
        row.endM > last &&
        Array.isArray(row.ids) &&
        row.ids.length > 0 &&
        row.ids.length <= 8 &&
        new Set(row.ids).size === row.ids.length,
    )
    let n = 0
    for (const id of row.ids) {
      check(Number.isInteger(id) && id >= 0 && id < pages.length)
      used.add(id)
      n += pages[id].count
    }
    check(n <= 1_500_000)
    last = row.endM
  }
  check(last === index.lengthM && used.size === pages.length)
  return index
}

// Decode to the 32-byte RideSplat source layout, keeping page transforms separate.
export function decodePage(data: Uint8Array, n: number) {
  check(
    Number.isInteger(n) &&
      n > 0 &&
      n <= 1_000_000 &&
      data.length === 32 + 24 * Math.ceil(n / 256) + 17 * n,
  )
  const v = new DataView(data.buffer, data.byteOffset, data.byteLength)
  check(v.getUint32(0, false) === 0x52535031 && v.getUint32(4, true) === n)
  function bounds(at: number, min: number, max: number) {
    const a = Array.from({ length: 6 }, (_, k) => v.getFloat32(at + 4 * k, true))
    for (let k = 0; k < 3; k++) check(a[k] >= min && a[k] <= a[k + 3] && a[k + 3] <= max)
    return a
  }
  const log = bounds(8, -19, 10)
  const result = new Uint8Array(n * 32)
  const f = new DataView(result.buffer)
  let p = 32
  for (let j = 0; j < n; j += 256) {
    const xyz = bounds(p, -1e5, 1e5)
    p += 24
    for (let i = j; i < Math.min(n, j + 256); i++, p += 17) {
      const at = i * 32
      for (let k = 0; k < 3; k++) {
        f.setFloat32(
          at + 4 * k,
          xyz[k] + ((xyz[k + 3] - xyz[k]) * v.getUint16(p + 2 * k, true)) / 65535,
          true,
        )
        f.setFloat32(
          at + 12 + 4 * k,
          Math.exp(log[k] + ((log[k + 3] - log[k]) * data[p + 6 + k]) / 255),
          true,
        )
      }
      check(
        data[p + 13] !== 128 ||
          data[p + 14] !== 128 ||
          data[p + 15] !== 128 ||
          data[p + 16] !== 128,
      )
      result.set(data.subarray(p + 9, p + 17), at + 24)
    }
  }
  return result
}

export async function openRideSplat(course: Course) {
  const { source, rideSplat } = course
  if (!source || !rideSplat) return undefined
  check(pathOK(rideSplat.index) && rideSplat.index.endsWith('.json'))
  const { spans, pages, loop, layer } = parse(
    await source(rideSplat.index),
    rideSplat.routeId,
    course.length,
  )
  return {
    layer,
    // This is a request plan, never an instruction to keep both spans on the GPU.
    at(s: number) {
      check(Number.isFinite(s))
      let a = 0,
        b = spans.length - 1
      while (a < b) {
        const m = (a + b) >> 1
        if (s < spans[m].endM) b = m
        else a = m + 1
      }
      const active = spans[a].ids
      const next = spans[a + 1] ?? (loop ? spans[0] : undefined)
      return {
        active: [...active],
        prefetch: next?.ids.filter((id) => !active.includes(id)) ?? [],
      }
    },
    async read(id: number) {
      check(Number.isInteger(id) && id >= 0 && id < pages.length)
      const page = pages[id]
      const points = decodePage(await source(page.path), page.count)
      return { ...page, points }
    },
  }
}
