import { bindLabels, t } from './i18n.ts'

// Power moves evenly from `from` to `to`. A steady segment has the same value
// in both. Cadence is optional.
export type Segment = { seconds: number; from: number; to: number; rpm?: number }
export type Workout = { id: string; name: string; segments: Segment[] }

// ERG targets move in 5 W steps, also during a ramp.
const snap = (watts: number) => Math.round(watts / 5) * 5

export const powerLabel = ({ from, to }: Segment) => (from === to ? from : from + ' → ' + to) + ' W'
export const duration = (w: Workout) => w.segments.reduce((n, s) => n + s.seconds, 0)

export function workoutAt({ segments }: Workout, time: number) {
  let start = 0
  for (let index = 0; index < segments.length; index++) {
    const segment = segments[index]
    const done = time - start
    if (done < segment.seconds) {
      const target = segment.from + ((segment.to - segment.from) * done) / segment.seconds
      return { index, segment, target: snap(target), left: segment.seconds - done }
    }
    start += segment.seconds
  }
}

const within = (n: unknown, low: number, high: number) =>
  typeof n === 'number' && Number.isFinite(n) && n >= low && n <= high
export function checkWorkout(w: Workout) {
  if (!w.name.trim()) throw Error('Name your workout.')
  if (!w.segments.length || w.segments.length > 100) throw Error('Add 1–100 segments.')
  for (const s of w.segments) {
    if (!within(s.seconds, 15, 10800)) throw Error('Segments last 0.25–180 minutes.')
    if (!within(s.from, 50, 600) || !within(s.to, 50, 600))
      throw Error('Segment power must be 50–600 W.')
    if (s.from % 5 || s.to % 5) throw Error('Set power in 5 W steps.')
    if (s.rpm !== undefined && !within(s.rpm, 40, 130))
      throw Error('Choose 40–130 rpm, or leave cadence empty.')
  }
}

export function savedWorkouts(): Workout[] {
  try {
    const list: Workout[] = JSON.parse(localStorage.getItem('workouts') ?? '[]')
    return list.filter((w) => {
      try {
        checkWorkout(w)
        return true
      } catch {
        return false
      }
    })
  } catch {
    return []
  }
}
export function storeWorkout(w: Workout) {
  const list = savedWorkouts()
  const i = list.findIndex((saved) => saved.id === w.id)
  if (i < 0) list.push(w)
  else list[i] = w
  localStorage.setItem('workouts', JSON.stringify(list))
}
export function deleteWorkout(id: string) {
  localStorage.setItem('workouts', JSON.stringify(savedWorkouts().filter((w) => w.id !== id)))
}
export const newWorkout = (): Workout => ({
  id: crypto.randomUUID(),
  name: t('My workout'),
  segments: [
    { seconds: 600, from: 100, to: 180 },
    { seconds: 1200, from: 200, to: 200, rpm: 90 },
    { seconds: 300, from: 150, to: 100 },
  ],
})

function chart(w: Workout) {
  const total = duration(w) || 1
  const top = Math.max(...w.segments.flatMap((s) => [s.from, s.to]), 1)
  let x = 0
  const shapes = w.segments.map((s) => {
    const left = x,
      right = (x += (400 * s.seconds) / total)
    const y = (watts: number) => 60 - (56 * watts) / top
    const points = [left + ',60', left + ',' + y(s.from), right + ',' + y(s.to), right + ',60']
    return `<polygon points="${points.join(' ')}"${s.rpm ? ' class="spin"' : ''}/>`
  })
  return `<svg viewBox="0 0 400 60" preserveAspectRatio="none" aria-hidden="true">${shapes.join('')}</svg>`
}

// Edits the draft in place.
export function workoutEditor(root: HTMLElement, w: Workout, icons: () => void) {
  root.innerHTML = `
    <div class="line"><label for="workoutName">Name</label><input id="workoutName" maxlength="60"></div>
    <div class="workout-chart"></div>
    <div class="segments head"><span>Minutes</span><span>Start W</span><span>End W</span><span>rpm</span></div>
    <div class="segment-list"></div>
    <div class="line">
      <button class="outline" id="addWarmup">+ Warm-up</button>
      <button class="outline" id="addSteady">+ Steady</button>
      <button class="outline" id="addCooldown">+ Cool-down</button>
    </div>
    <small>Leave End W empty for steady power, or set it to ramp. Leave rpm empty to ride at any cadence.</small>`
  bindLabels(root)
  const name = root.querySelector<HTMLInputElement>('#workoutName')!
  name.value = w.name
  name.oninput = () => (w.name = name.value)
  const list = root.querySelector<HTMLElement>('.segment-list')!
  const preview = root.querySelector<HTMLElement>('.workout-chart')!
  const draw = () => (preview.innerHTML = chart(w))
  function render() {
    list.innerHTML = w.segments
      .map(
        () => `<div class="segments">
        <input type="number" data-key="minutes" aria-label="Minutes" min="0.25" max="180" step="0.25">
        <input type="number" data-key="from" aria-label="Start power" min="50" max="600" step="5">
        <input type="number" data-key="to" aria-label="End power" min="50" max="600" step="5" placeholder="Same">
        <input type="number" data-key="rpm" aria-label="Cadence" min="40" max="130" placeholder="Any">
        <button data-act="up" aria-label="Move up"><i data-lucide="move-up"></i></button>
        <button data-act="copy" aria-label="Duplicate"><i data-lucide="copy"></i></button>
        <button data-act="remove" aria-label="Remove"><i data-lucide="x"></i></button>
      </div>`,
      )
      .join('')
    bindLabels(list)
    w.segments.forEach((s, i) => {
      const row = list.children[i]
      const field = (key: string) => row.querySelector<HTMLInputElement>(`[data-key="${key}"]`)!
      const [minutes, from, to, rpm] = ['minutes', 'from', 'to', 'rpm'].map(field)
      minutes.value = String(s.seconds / 60)
      from.value = String(s.from)
      to.value = s.to === s.from ? '' : String(s.to)
      rpm.value = String(s.rpm ?? '')
      const read = () => {
        s.seconds = Math.round(Number(minutes.value) * 60)
        s.from = Number(from.value)
        s.to = to.value ? Number(to.value) : s.from
        s.rpm = rpm.value ? Number(rpm.value) : undefined
        draw()
      }
      for (const input of [minutes, from, to, rpm]) input.oninput = read
      for (const input of [from, to])
        input.onchange = () => {
          if (input.value) input.value = String(snap(Number(input.value)))
          read()
        }
      const act = (key: string, change: () => void) => {
        row.querySelector<HTMLButtonElement>(`[data-act="${key}"]`)!.onclick = () => {
          change()
          render()
        }
      }
      act('up', () => i && w.segments.splice(i - 1, 2, s, w.segments[i - 1]))
      act('copy', () => w.segments.splice(i + 1, 0, { ...s }))
      act('remove', () => w.segments.splice(i, 1))
    })
    draw()
    icons()
  }
  const add = (id: string, segment: Segment) => {
    root.querySelector<HTMLButtonElement>('#' + id)!.onclick = () => {
      w.segments.push({ ...segment })
      render()
    }
  }
  add('addWarmup', { seconds: 600, from: 100, to: 180 })
  add('addSteady', { seconds: 300, from: 200, to: 200 })
  add('addCooldown', { seconds: 300, from: 150, to: 100 })
  render()
}
