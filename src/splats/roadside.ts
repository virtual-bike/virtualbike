import type { openRideSplat } from '../ridesplat.ts'
import type { Scene, PerspectiveCamera } from 'three'
import { reconstruction } from './reconstruction.ts'

type Corridor = NonNullable<Awaited<ReturnType<typeof openRideSplat>>>
type Page = Awaited<ReturnType<Corridor['read']>>
type Draw = {
  dispose: () => void
  draw: (camera: PerspectiveCamera, order: number) => void
}

// Decode at most two pages concurrently. Only active pages get GPU textures.
// An in-flight request can be reused across a seek, but a stale result never mounts.
export function pageWindow(
  index: Corridor,
  mount: (page: Page) => Draw,
  invalidate: () => void,
  onError: () => void,
) {
  const mounted = new Map<number, Draw>()
  const pending = new Set<number>()
  const failed = new Set<number>()
  const ready = new Map<number, Page>()
  let active: number[] = []
  let wanted: number[] = []
  let stopped = false

  function pump() {
    if (stopped) return
    for (const id of wanted) {
      if (mounted.has(id) || pending.has(id) || failed.has(id)) continue
      const page = ready.get(id)
      if (page) {
        if (active.includes(id)) {
          ready.delete(id)
          try {
            mounted.set(id, mount(page))
            invalidate()
          } catch {
            failed.add(id)
            onError()
          }
        }
        continue
      }
      if (pending.size >= 2) continue
      pending.add(id)
      void index
        .read(id)
        .then(
          (data) => {
            if (wanted.includes(id)) ready.set(id, data)
          },
          () => {
            if (wanted.includes(id)) {
              failed.add(id)
              onError()
            }
          },
        )
        .finally(() => {
          pending.delete(id)
          pump()
        })
    }
  }

  return {
    seek(s: number) {
      if (stopped) return
      const plan = index.at(s)
      active = plan.active
      wanted = active.concat(plan.prefetch.slice(0, 1))
      for (const [id, item] of mounted) {
        if (active.includes(id)) continue
        mounted.delete(id)
        item.dispose()
      }
      for (const cache of [ready, failed])
        for (const id of cache.keys()) if (!wanted.includes(id)) cache.delete(id)
      pump()
    },
    draw(camera: PerspectiveCamera) {
      // Slabs are listed near to far. Draw transparent pages in reverse
      // order regardless of which download finished first.
      active.forEach((id, rank) => mounted.get(id)?.draw(camera, -10 - rank))
    },
    dispose() {
      stopped = true
      wanted = []
      mounted.forEach((layer) => layer.dispose())
      mounted.clear()
      ready.clear()
      failed.clear()
    },
  }
}

export function roadside(
  index: Corridor,
  scene: Scene,
  canvas: HTMLCanvasElement,
  invalidate: () => void,
  warn: (message: string) => void,
) {
  let warned = false
  return pageWindow(
    index,
    (page) => {
      const cloud = reconstruction(page.points, 'roadside')
      cloud.mesh.name = page.path
      cloud.mesh.position.fromArray(page.positionM)
      cloud.mesh.quaternion.fromArray(page.rotation)
      scene.add(cloud.mesh)
      return {
        draw(camera, order) {
          cloud.mesh.renderOrder = order
          cloud.update(camera, canvas, false)
        },
        dispose: cloud.dispose,
      }
    },
    invalidate,
    () => {
      if (!warned) warn('Some roadside scenery is unavailable. The road is still rideable.')
      warned = true
    },
  )
}
