import type { Activity } from './ride.ts'
import { validBpm } from './heart.ts'

export function rideStats(a: Activity) {
  const last = a.points.at(-1)!
  let watts = a.peakPower ?? 0,
    speed = a.peakSpeed ?? 0,
    cadence = 0,
    heart = 0,
    rpmSum = 0,
    bpmSum = 0,
    beats = 0,
    samples = 0
  for (const p of a.points) {
    if (Number.isFinite(p.watts)) watts = Math.max(watts, p.watts)
    if (Number.isFinite(p.speed)) speed = Math.max(speed, p.speed)
    if (Number.isFinite(p.rpm)) {
      cadence = Math.max(cadence, p.rpm)
      rpmSum += p.rpm
      samples++
    }
    if (validBpm(p.bpm)) {
      heart = Math.max(heart, p.bpm)
      bpmSum += p.bpm
      beats++
    }
  }
  return {
    power: a.hasPower === false ? undefined : [a.avg, watts],
    heart: beats ? [bpmSum / beats, heart] : undefined,
    cadence: samples && a.hasCadence !== false ? [rpmSum / samples, cadence] : undefined,
    speed: last.t > 0 ? [(last.distance / last.t) * 3.6, speed * 3.6] : undefined,
  }
}

export function statsTable(a: Activity) {
  const stats = rideStats(a)
  function row(name: string, values: number[] | undefined, unit: string, decimals = 0) {
    const cell = (n: number) => (values ? values[n].toFixed(decimals) + ' ' + unit : '—')
    return `<tr><th scope="row">${name}</th><td>${cell(0)}</td><td>${cell(1)}</td></tr>`
  }
  return `<table class="ride-stats" aria-label="Ride statistics">
    <thead><tr><th scope="col">Metric</th><th scope="col">Average</th><th scope="col">Max</th></tr></thead>
    <tbody>${row('Power', stats.power, 'W')}${row('Heart rate', stats.heart, 'bpm')}
    ${row('Cadence', stats.cadence, 'rpm')}${row('Speed', stats.speed, 'km/h', 1)}</tbody>
  </table>${stats.heart ? '' : '<small>No heart rate recorded.</small>'}`
}
