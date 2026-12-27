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
    return { value, zone: ready ? zone(value, target, Math.max(20, target * 0.1)) : undefined }
  }
  cadence(target: number, now: number) {
    const value = this.average('rpm')
    const ready = now - this.started >= 3000
    return { value, zone: ready ? zone(value, target, cadenceRange) : undefined }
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
    label: t(power ? 'Power' : 'Cadence'),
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
