import { t } from './i18n.ts'

export type Zone = 'low' | 'high' | 'ok'
export type Cue = { label: string; value: string; hint: string; zone?: Zone | 'info' }

export const cadenceRange = 5
const zone = (value: number, target: number, range: number): Zone =>
  value < target - range ? 'low' : value > target + range ? 'high' : 'ok'

// Judge a three-second average, so that one uneven pedal stroke stays quiet.
export class Coach {
  private samples: { at: number; watts: number; rpm: number }[] = []
  private started = 0
  private changed = 0
  restart(now: number) {
    this.samples = []
    this.started = this.changed = now
  }
  // Resistance is still moving toward a new target. Hold back power prompts.
  adjusting(now: number) {
    this.changed = now
  }
  record(now: number, watts: number, rpm: number) {
    this.samples.push({ at: now, watts, rpm })
    while (this.samples[0].at < now - 3000) this.samples.shift()
  }
  private average(key: 'watts' | 'rpm') {
    const sum = this.samples.reduce((n, s) => n + s[key], 0)
    return Math.round(sum / (this.samples.length || 1))
  }
  power(target: number, now: number) {
    const value = this.average('watts')
    const ready = now - this.changed >= 5000
    // Power always wavers around an ERG target. Only a clear drift needs a prompt.
    return { value, zone: ready ? zone(value, target, Math.max(30, target * 0.15)) : undefined }
  }
  cadence(target: number, now: number) {
    const value = this.average('rpm')
    const ready = now - this.started >= 3000
    return { value, zone: ready ? zone(value, target, cadenceRange) : undefined }
  }
}

// The trainer holds a target on its own meter, which can disagree with the
// pedals. Shift its target by the average gap, so that the pedals read the
// rider's target. The gap is measured, not accumulated, so it cannot run away.
export class PowerMatch {
  private samples: { at: number; gap: number }[] = []
  private started = 0
  private trimmed = 0
  private trim = 0
  reset() {
    this.samples = []
    this.trim = 0
  }
  record(now: number, pedals: number, trainer: number) {
    // Coasting and starting up say nothing about the two meters.
    if (pedals < 40 || trainer < 40) return
    const last = this.samples.at(-1)
    if (!last || now - last.at > 2000) {
      this.samples = []
      this.started = this.trimmed = now
    }
    this.samples.push({ at: now, gap: trainer - pedals })
    while (this.samples[0].at < now - 8000) this.samples.shift()
    if (now - this.started < 8000 || now - this.trimmed < 4000) return
    const gap = this.samples.reduce((n, s) => n + s.gap, 0) / this.samples.length
    if (Math.abs(gap - this.trim) < 3) return
    this.trim = gap
    this.trimmed = now
  }
  // Ease off by up to 30%, but add at most 10%.
  target(watts: number) {
    return Math.round(watts + Math.min(watts * 0.1, Math.max(watts * -0.3, this.trim)))
  }
}

const hints = {
  power: { low: 'Push harder', high: 'Ease off', ok: 'On target' },
  cadence: { low: 'Spin faster', high: 'Spin slower', ok: 'On target' },
}
export function cue(
  kind: 'power' | 'cadence',
  target: number,
  { value, zone }: { value: number; zone?: Zone },
): Cue {
  const power = kind === 'power'
  return {
    label: t(power ? 'Power, 3 s average' : 'Cadence'),
    value: `${value} / ${target} ${power ? 'W' : 'rpm'}`,
    hint: t(zone ? hints[kind][zone] : 'Adjusting…'),
    zone,
  }
}

// Shared by the ride view and the TV window. Update text in place, so that
// screen readers only announce a prompt when it changes.
export function drawCues(el: HTMLElement, cues: Cue[]) {
  el.hidden = !cues.length
  while (el.childElementCount > cues.length) el.lastElementChild!.remove()
  while (el.childElementCount < cues.length) {
    const row = el.ownerDocument.createElement('div')
    row.innerHTML = '<span></span><b></b><em role="status"></em>'
    el.append(row)
  }
  cues.forEach((cue, i) => {
    const row = el.children[i] as HTMLElement
    row.dataset.zone = cue.zone ?? ''
    const texts = [cue.label, cue.value, cue.hint]
    texts.forEach((text, k) => {
      if (row.children[k].textContent !== text) row.children[k].textContent = text
    })
  })
}
