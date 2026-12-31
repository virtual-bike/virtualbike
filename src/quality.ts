// The offscreen host, socket reader and compositor must agree on frame size.
export const desktopResolutions = [
  { width: 1280, height: 720 },
  { width: 1920, height: 1080 },
  { width: 2560, height: 1440 },
  { width: 3840, height: 2160 },
] as const
export const desktopResolution = (value: unknown) =>
  desktopResolutions.find(({ height }) => String(height) === value) ?? desktopResolutions[1]

export type Quality = 'auto' | 'eco' | 'high'
export const qualitySetting = (s: string | null): Quality =>
  s === 'eco' || s === 'high' ? s : 'auto'

// Limit the 3D buffer independently of the CSS HUD. The slow and fast
// windows are asymmetric so a single junction never causes oscillation.
export class FrameBudget {
  quality: Quality
  scale = 1
  private elapsed = 0
  private frames = 0
  private slow = 0
  constructor(setting: Quality) {
    this.quality = setting
  }
  set(setting: Quality) {
    this.quality = setting
    this.scale = 1
    this.reset()
  }
  private reset() {
    this.frames = this.slow = this.elapsed = 0
  }
  get fps() {
    return this.quality === 'eco' ? 30 : 60
  }
  get shadowSize() {
    return this.quality === 'eco' ? 768 : this.quality === 'high' ? 2048 : 1536
  }
  pixelRatio(w: number, h: number, dpr: number) {
    const cap = this.quality === 'eco' ? 960000 : this.quality === 'high' ? 3686400 : 2073600
    return Math.min(dpr, Math.sqrt(cap / Math.max(1, w * h))) * this.scale
  }
  observe(dt: number) {
    if (this.quality !== 'auto' || dt <= 0 || dt > 0.5) {
      this.reset()
      return false
    }
    this.elapsed += dt
    this.frames++
    if (dt > 1 / 44) this.slow++
    if (this.elapsed < 2) return false
    const old = this.scale
    if (this.slow > this.frames * 0.38) {
      this.scale = Math.max(0.65, this.scale - 0.12)
      this.reset()
    } else if (this.elapsed >= 8) {
      if (this.slow < this.frames * 0.05) this.scale = Math.min(1, this.scale + 0.06)
      this.reset()
    }
    return old !== this.scale
  }
}
