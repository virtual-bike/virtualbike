import type { Activity, Balance, RecordPoint } from './ride.ts'
import { validBpm } from './heart.ts'
import { rideStats } from './summary.ts'
import { clamp } from './world.ts'

export function crc(data: Uint8Array) {
  let value = 0
  for (const byte of data) {
    value ^= byte
    for (let b = 0; b < 8; b++) value = value & 1 ? (value >>> 1) ^ 0xa001 : value >>> 1
  }
  return value
}

const epoch = 631065600
const Enum = 0,
  U8 = 2,
  Text = 7,
  Bytes = 13,
  I16 = 131,
  U16 = 132,
  I32 = 133,
  U32 = 134,
  Serial = 140
const sizes: Record<number, number> = { [I16]: 2, [U16]: 2, [I32]: 4, [U32]: 4, [Serial]: 4 }
const missing: Record<number, number> = {
  [I16]: 0x7fff,
  [U16]: 0xffff,
  [I32]: 0x7fffffff,
  [U32]: 0xffffffff,
  [Serial]: 0,
}
const semicircles = (degrees?: number) =>
  degrees === undefined ? undefined : (degrees * 2 ** 31) / 180

// Normalized power: the fourth-power mean of a 30 s rolling average.
function normalized(points: RecordPoint[]) {
  if (points.length < 30) return
  let sum = 0,
    total = 0
  points.forEach((p, i) => {
    sum += p.watts - (points[i - 30]?.watts ?? 0)
    if (i >= 29) total += (sum / 30) ** 4
  })
  return (total / (points.length - 29)) ** 0.25
}

// Weight by power, so that soft pedaling barely moves the average.
function averageBalance(points: RecordPoint[]) {
  let watts = 0,
    share = 0,
    right: boolean | undefined
  for (const { balance, watts: w } of points) {
    if (!balance || w <= 0) continue
    right ??= balance.right
    if (balance.right !== right) return
    watts += w
    share += w * balance.percent
  }
  return watts ? (right ? 0x8000 : 0) + Math.round((100 * share) / watts) : undefined
}
const balanceByte = (b?: Balance) => b && (b.right ? 0x80 : 0) + Math.round(b.percent)

// FIT activity with little-endian messages. Each field is [number, base type,
// value], or [number, Text, value, bytes]. Undefined becomes FIT's "invalid".
type Field = [number, number, number | string | undefined, number?]
export function encodeFit(activity: Activity) {
  const parts: number[] = []
  const put = (value: number, size: number) => {
    for (let i = 0; i < size; i++) parts.push((value >>> (8 * i)) & 255)
  }
  const write = (type: number, value: Field[2], size: number) => {
    if (type === Text || type === Bytes) {
      const text = new TextEncoder().encode(String(value ?? '')).slice(0, size - 1)
      for (let i = 0; i < size; i++) parts.push(text[i] ?? 0)
    } else put(value === undefined ? (missing[type] ?? 255) : Math.round(Number(value)), size)
  }
  const layouts: string[] = []
  // Define a layout on first use. Developer fields use the same base types.
  function message(id: number, fields: Field[], developer: Field[] = []) {
    const bytes = ([, type, , size]: Field) => size ?? sizes[type] ?? 1
    const layout = [...fields, ...developer].map((f) => [f[0], f[1], bytes(f)])
    const key = id + ':' + developer.length + ':' + layout.join()
    let local = layouts.indexOf(key)
    if (local < 0) {
      local = layouts.push(key) - 1
      parts.push((developer.length ? 0x60 : 0x40) + local, 0, 0)
      put(id, 2)
      parts.push(fields.length, ...layout.slice(0, fields.length).flatMap(([n, t, s]) => [n, s, t]))
      if (developer.length)
        parts.push(
          developer.length,
          ...layout.slice(fields.length).flatMap(([n, , size]) => [n, size, 0]),
        )
    }
    parts.push(local)
    for (const f of [...fields, ...developer]) write(f[1], f[2], bytes(f))
  }

  const { points } = activity,
    first = points[0],
    last = points.at(-1)!
  const start = Math.floor(activity.start / 1000) - epoch,
    end = start + Math.round(last.t)
  const has = (key: keyof RecordPoint) => points.some((p) => p[key] !== undefined)
  const optional = (present: boolean, ...fields: Field[]) => (present ? fields : [])
  const gps = has('lat'),
    grade = has('grade'),
    heart = points.some((p) => validBpm(p.bpm)),
    pedals = has('balance'),
    target = has('target')

  message(0, [
    [0, Enum, 4], // Activity
    [1, U16, 255], // Development manufacturer. VirtualBike has no registered ID.
    [2, U16, 1],
    [3, Serial, (activity.start % 4294967294) + 1],
    [4, U32, start],
    [8, Text, 'VirtualBike', 12],
  ])
  if (target) {
    message(207, [
      [1, Bytes, 'VirtualBike', 16],
      [3, U8, 0],
    ])
    message(206, [
      [0, U8, 0],
      [1, U8, 0],
      [2, U8, U16],
      [3, Text, 'target_power', 16],
      [8, Text, 'watts', 8],
      [14, U16, 20],
    ])
  }
  const event = (time: number, type: number) =>
    message(21, [
      [253, U32, time],
      [0, Enum, 0],
      [1, Enum, type],
    ])
  event(start, 0)
  points.forEach((p, i) => {
    // The final reading may fall in the same second as the previous record.
    const time = Math.round(p.t),
      next = points[i + 1]
    if (next && Math.round(next.t) === time) return
    message(
      20,
      [
        [253, U32, start + time],
        ...optional(gps, [0, I32, semicircles(p.lat)], [1, I32, semicircles(p.lon)]),
        [5, U32, p.distance * 100],
        [6, U16, p.speed * 1000],
        [2, U16, clamp((p.height + 500) * 5, 0, 65534)],
        ...optional(grade, [9, I16, p.grade === undefined ? undefined : p.grade * 100]),
        [7, U16, p.watts],
        [4, U8, clamp(p.rpm, 0, 254)],
        ...optional(heart, [3, U8, validBpm(p.bpm) ? p.bpm : undefined]),
        ...optional(pedals, [30, U8, balanceByte(p.balance)]),
      ],
      target ? [[0, U16, p.target]] : [],
    )
  })
  event(end, 4)

  const stats = rideStats(activity)
  const joules = activity.avg * last.t
  const totals: Field[] = [
    [253, U32, end],
    [2, U32, start],
    [3, I32, semicircles(first.lat)],
    [4, I32, semicircles(first.lon)],
    [7, U32, last.t * 1000],
    [8, U32, last.t * 1000],
    [9, U32, last.distance * 100],
    // Human efficiency of about 24% makes a kilojoule at the pedals cost 1 kcal.
    [11, U16, joules / 1000],
  ]
  // Laps and sessions share this block in the same order, one number apart.
  const summary = (n: number): Field[] => [
    [n, U16, last.t ? (last.distance / last.t) * 1000 : 0],
    [n + 1, U16, (stats.speed?.[1] ?? 0) / 0.0036],
    [n + 2, U8, stats.heart?.[0]],
    [n + 3, U8, stats.heart?.[1]],
    [n + 4, U8, stats.cadence?.[0]],
    [n + 5, U8, stats.cadence && clamp(stats.cadence[1], 0, 254)],
    [n + 6, U16, activity.avg],
    [n + 7, U16, stats.power?.[1]],
    [n + 8, U16, activity.gain],
    [n + 9, U16, Math.max(0, activity.gain - last.height + first.height)],
  ]
  const np = normalized(points),
    balance = averageBalance(points)
  message(19, [
    ...totals,
    [254, U16, 0],
    [0, Enum, 9],
    [1, Enum, 1],
    [5, I32, semicircles(last.lat)],
    [6, I32, semicircles(last.lon)],
    ...summary(13),
    [24, Enum, 7], // Ended with the session
    [25, Enum, 2], // Cycling
    [33, U16, np],
    [34, U16, balance],
    [39, Enum, 58], // Virtual activity
    [41, U32, joules],
  ])
  const lats = gps ? points.map((p) => p.lat!) : [],
    lons = gps ? points.map((p) => p.lon!) : []
  const extreme = (values: number[], pick: (a: number, b: number) => number) =>
    semicircles(values.length ? values.reduce((a, b) => pick(a, b)) : undefined)
  message(18, [
    ...totals,
    [254, U16, 0],
    [0, Enum, 8],
    [1, Enum, 1],
    [5, Enum, 2], // Cycling
    [6, Enum, 58], // Virtual activity
    ...summary(14),
    [25, U16, 0],
    [26, U16, 1],
    [28, Enum, 0],
    [29, I32, extreme(lats, Math.max)],
    [30, I32, extreme(lons, Math.max)],
    [31, I32, extreme(lats, Math.min)],
    [32, I32, extreme(lons, Math.min)],
    [34, U16, np],
    [37, U16, balance],
    [48, U32, joules],
  ])
  message(34, [
    [253, U32, end],
    [0, U32, last.t * 1000],
    [1, U16, 1],
    [2, Enum, 0],
    [3, Enum, 26],
    [4, Enum, 1],
    // Strava may otherwise take the time zone from a virtual location.
    [5, U32, end - new Date(activity.start).getTimezoneOffset() * 60],
  ])

  const data = new Uint8Array(parts.length + 16),
    view = new DataView(data.buffer)
  data.set([14, 32, 0, 8, 0, 0, 0, 0, 46, 70, 73, 84])
  view.setUint32(4, parts.length, true)
  view.setUint16(12, crc(data.subarray(0, 12)), true)
  data.set(parts, 14)
  view.setUint16(data.length - 2, crc(data.subarray(0, -2)), true)
  return data
}
