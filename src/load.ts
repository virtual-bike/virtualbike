import { unzipSync } from 'fflate'
import { washingtonRelief } from './washington.ts'
import { manifest, pathOK, type Source } from './world.ts'
const MB = 1024 * 1024
async function bytes(response: Response, limit = 24 * MB) {
  if (!response.ok || !response.body)
    throw Error('File unavailable (' + response.status + '). Check the world address.')
  const reader = response.body.getReader(),
    chunks: Uint8Array[] = []
  let size = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    if ((size += value.length) > limit) {
      await reader.cancel()
      throw Error('File too large.')
    }
    chunks.push(value)
  }
  const data = new Uint8Array(size)
  let i = 0
  for (const c of chunks) {
    data.set(c, i)
    i += c.length
  }
  return data
}
const json = (data: Uint8Array) => JSON.parse(new TextDecoder().decode(data))
export async function openWorld(read: Source) {
  const w = json(await read('world.json'))
  if (!pathOK(w.roads)) throw Error('Invalid roads path.')
  const roads = json(await read(w.roads))
  const relief = washingtonRelief(w)
  if (relief) {
    w.environment.background = relief
    w.environment.attribution += ' · Mapzen Terrain Tiles'
    return manifest(w, roads, (path) =>
      path === relief.path ? bytesFetch('/terrain/washington.png') : read(path),
    )
  }
  return manifest(w, roads, read)
}
export const ridge = () => openWorld((p) => bytesFetch('/examples/worlds/ridge/' + p))
async function bytesFetch(url: string) {
  return bytes(await fetch(url, { credentials: 'omit', signal: AbortSignal.timeout(30000) }))
}
export async function hub(value: string) {
  const match =
    /^(?:https:\/\/huggingface\.co\/datasets\/)?([\w-]+\/[\w.-]+?)(?:@([a-f0-9]{40}))?\/?$/.exec(
      value.trim(),
    )
  if (!match || !pathOK(match[1]))
    throw Error('Enter owner/world or a public Hugging Face dataset URL.')
  const repo = match[1],
    base = 'https://huggingface.co/datasets/' + repo + '/resolve/'
  let rev = match[2]
  if (!rev) {
    const meta = json(await bytesFetch('https://huggingface.co/api/datasets/' + repo))
    rev = meta.sha
  }
  if (!/^[a-f0-9]{40}$/.test(rev)) throw Error('Could not pin the dataset revision.')
  return openWorld(async (path) => {
    if (!pathOK(path)) throw Error('Unsafe asset path.')
    return bytesFetch(base + rev + '/' + path.split('/').map(encodeURIComponent).join('/'))
  })
}
export async function localWorld(files: File[]) {
  if (files[0].name.endsWith('.vbike') && !files[0].webkitRelativePath) {
    if (files[0].size > 100 * MB) throw Error('Use a directory for archives over 100 MB.')
    let total = 0,
      count = 0
    const entries = unzipSync(new Uint8Array(await files[0].arrayBuffer()), {
      filter: (f) => {
        if (++count > 5000 || (total += f.originalSize) > 150 * MB || f.originalSize > 24 * MB)
          throw Error('World exceeds archive limits.')
        if (f.name.endsWith('/')) return false
        if (!pathOK(f.name)) throw Error('Unsafe archive path.')
        return /\.(json|glb|png|rsp)$/.test(f.name)
      },
    })
    return openWorld(async (p) => {
      if (!Object.hasOwn(entries, p)) throw Error('Missing world file.')
      return entries[p]
    })
  }
  const map = new Map(files.map((f) => [f.webkitRelativePath.split('/').slice(1).join('/'), f]))
  return openWorld(async (p) => {
    const f = map.get(p)
    if (!f || f.size > 24 * MB) throw Error('Missing or oversized ' + p)
    return new Uint8Array(await f.arrayBuffer())
  })
}
export async function api(path: string, body?: Blob, signal?: AbortSignal) {
  const r = await fetch('/api/' + path, {
    method: body ? 'POST' : 'GET',
    signal,
    headers: { 'X-VirtualBike': '1' },
    body,
  })
  if (!r.headers.get('Content-Type')?.includes('application/json'))
    throw Error('Start the local server with npm run dev for this integration.')
  const data = await r.json()
  if (!r.ok) throw Error(data.error)
  return data
}

export type LibraryItem = { id: string; name: string; geographic: boolean; count: number }
export async function library(): Promise<LibraryItem[]> {
  const list = await api('worlds')
  return list.filter((item: LibraryItem) => /^[\w-]{1,96}$/.test(item.id))
}

export function installed(id: string) {
  if (!/^[\w-]{1,96}$/.test(id)) throw Error('Invalid world name.')
  return openWorld(async (path) => {
    if (!pathOK(path)) throw Error('Invalid world path.')
    const url = '/api/worlds/' + id + '/' + path.split('/').map(encodeURIComponent).join('/')
    return bytes(
      await fetch(url, { headers: { 'X-VirtualBike': '1' }, signal: AbortSignal.timeout(15000) }),
    )
  })
}
