import { zipSync } from 'fflate'
import { bindLabels } from './i18n.ts'

export type View = 'side' | 'wide' | 'chase' | 'current'
export type RidePhoto = { image: Blob; time: number; distance: number; view: View }

const milestones = [
  { time: 9, fraction: 1, view: 'side' },
  { time: 180, fraction: 0.25, view: 'wide' },
  { time: 600, fraction: 0.5, view: 'chase' },
  { time: 1200, fraction: 0.75, view: 'side' },
] as const

// Keep one roll per ride. JPEG encoders may finish out of order, even after Finish.
export class RidePhotos {
  private pending: Promise<RidePhoto | undefined>[] = []
  private next = 0
  private lastTime = -Infinity
  private lastDistance = -Infinity
  private capture: (view: View) => Promise<Blob>
  constructor(capture: (view: View) => Promise<Blob>) {
    this.capture = capture
  }
  get full() {
    return this.pending.length >= 12
  }
  automatic(time: number, distance: number, length: number, finish = false) {
    if (this.full || distance < 1 || time - this.lastTime < 20 || distance - this.lastDistance < 25)
      return
    const target = milestones[this.next]
    if (finish) {
      void this.take('chase', time, distance)
    } else if (target && (time >= target.time || distance / length >= target.fraction)) {
      this.next++
      void this.take(target.view, time, distance)
    }
  }
  take(view: View, time: number, distance: number) {
    if (this.full) throw Error('This ride already has 12 photos.')
    this.lastTime = time
    this.lastDistance = distance
    const encode = async () => {
      try {
        return { image: await this.capture(view), time, distance, view }
      } catch {
        // Capture must never interrupt the ride or prevent a FIT export.
        return undefined
      }
    }
    const shot = encode()
    this.pending.push(shot)
    return shot
  }
  async collect() {
    const photos = await Promise.all(this.pending)
    return photos.filter((photo) => photo !== undefined)
  }
}

export function photoName(photo: RidePhoto, index: number) {
  return 'ride-' + String(index + 1).padStart(2, '0') + '-' + Math.round(photo.distance) + 'm.jpg'
}

export async function photoZip(photos: RidePhoto[]) {
  const files: Record<string, Uint8Array> = {}
  for (const [i, photo] of photos.entries())
    files[photoName(photo, i)] = new Uint8Array(await photo.image.arrayBuffer())
  // JPEGs are compressed already.
  return new Blob([zipSync(files, { level: 0 }) as Uint8Array<ArrayBuffer>], {
    type: 'application/zip',
  })
}

export function download(file: Blob, name: string) {
  if (window.bikeIOS) {
    void window.bikeIOS.share(file,name).catch(e=>window.alert(e.message))
    return
  }
  const link = document.createElement('a')
  link.href = URL.createObjectURL(file)
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 30000)
}

export function gallery(
  el: HTMLElement,
  photos: RidePhoto[],
  caption: (photo: RidePhoto) => string,
  error: (e: unknown) => void,
) {
  el.innerHTML = `<div class="photo-view"><img alt="Ride photo">
    <button aria-label="Previous photo" ${photos.length === 1 ? 'hidden' : ''}>‹</button>
    <button aria-label="Next photo" ${photos.length === 1 ? 'hidden' : ''}>›</button></div>
    <small aria-live="polite"></small>
    <div class="line"><button class="outline" id="jpg">Save JPEG</button>
    <button class="outline" id="zip" ${photos.length === 1 ? 'hidden' : ''}>Save all (ZIP)</button></div>
    <small>Photos stay in this browser. To add them on Strava, open the activity and choose Edit → Media.</small>`
  bindLabels(el)
  let index = 0,
    url = ''
  const image = el.querySelector('img')!
  const [prev, next, save, all] = el.querySelectorAll('button')
  function show(i: number) {
    index = (i + photos.length) % photos.length
    if (url) URL.revokeObjectURL(url)
    url = URL.createObjectURL(photos[index].image)
    image.src = url
    el.querySelector('small')!.textContent =
      `${index + 1} / ${photos.length} · ${caption(photos[index])}`
  }
  prev.onclick = () => show(index - 1)
  next.onclick = () => show(index + 1)
  save.onclick = () => download(photos[index].image, photoName(photos[index], index))
  all.onclick = async () => {
    all.disabled = true
    try {
      download(await photoZip(photos), 'virtualbike-photos.zip')
    } catch (e) {
      error(e)
    } finally {
      all.disabled = false
    }
  }
  show(0)
  return () => URL.revokeObjectURL(url)
}
