import type { Activity, RecordPoint } from './ride.ts'
import { validBpm } from './heart.ts'

export type StravaRide = {
  id: string
  name: string
  start: number
  distance: number
  seconds: number
  gain: number
}
type Reading = {
  time: number
  distance?: number
  speed?: number
  watts?: number
  rpm?: number
  bpm?: number
  height?: number
  lat?: number
  lon?: number
}
const valid = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n)
const hasGPS = (p: Reading) =>
  valid(p.lon) && valid(p.lat) && Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180

// Rebase at the first sample. Preserve elapsed time including recorded stops.
export function activityFromReadings(
  name: string,
  source: NonNullable<Activity['source']>,
  raw: Reading[],
  id: string = crypto.randomUUID(),
): Activity {
  if (raw.length < 2 || raw.length > 150000) throw Error('Expected 2–150,000 timed samples.')
  const points: RecordPoint[] = [],
    track: (number | null)[][] = []
  const start = raw[0].time
  const absolute = raw.every((p) => valid(p.distance))
  let gain = 0,
    work = 0,
    distance = 0,
    hasPower = false,
    hasCadence = false
  for (let i = 0; i < raw.length; i++) {
    const p = raw[i],
      prev = raw[i - 1],
      last = points.at(-1)
    const t = (p.time - start) / 1000,
      dt = t - (last?.t ?? 0)
    if (!valid(t) || t > 7 * 86400 || dt < 0) throw Error('Invalid activity timestamps.')
    if (last && dt === 0) continue
    if (hasGPS(p)) track.push([p.lon!, p.lat!, valid(p.height) ? p.height : null])
    if (absolute) distance = p.distance! - raw[0].distance!
    else if (prev && hasGPS(p) && hasGPS(prev)) {
      const dx = (p.lon! - prev.lon!) * Math.cos((p.lat! * Math.PI) / 180)
      distance += 111195 * Math.hypot(dx, p.lat! - prev.lat!)
    } else if (valid(p.speed) && p.speed >= 0) distance += p.speed * dt
    if (!valid(distance) || distance < 0 || distance > 2e6 || distance < (last?.distance ?? 0) - 1)
      throw Error('Invalid activity distances.')
    distance = Math.max(distance, last?.distance ?? 0)
    const height = valid(p.height) ? p.height : (last?.height ?? 0)
    const watts = valid(p.watts) && p.watts >= 0 && p.watts <= 5000 ? p.watts : undefined
    const rpm = valid(p.rpm) && p.rpm >= 0 && p.rpm <= 254 ? p.rpm : undefined
    if (watts !== undefined) hasPower = true
    if (rpm !== undefined) hasCadence = true
    if (last) {
      gain += Math.max(0, height - last.height)
      work += dt * last.watts
    }
    points.push({
      t,
      distance,
      speed: dt ? (distance - last!.distance) / dt : 0,
      watts: watts ?? 0,
      rpm: rpm ?? 0,
      bpm: validBpm(p.bpm) ? p.bpm : undefined,
      height,
    })
  }
  if (points.length < 2 || distance < 1)
    throw Error(
      'No timed distance or usable GPS track. For a route without timestamps, use Routes → GPX.',
    )
  return {
    id,
    source,
    name: name.slice(0, 100),
    start,
    points,
    gain,
    avg: Math.round(work / points.at(-1)!.t),
    hasPower,
    hasCadence,
    ...(track.length >= 2 ? { track } : {}),
  }
}

type Streams = {
  time?: number[]
  distance?: number[]
  watts?: number[]
  cadence?: number[]
  heartrate?: number[]
  altitude?: number[]
  velocity_smooth?: number[]
  latlng?: number[][]
}
export function fromStrava({ ride, streams: s }: { ride: StravaRide; streams: Streams }) {
  if (!s.time?.length || s.time.length > 150000)
    throw Error('Strava did not return usable time samples.')
  const data = activityFromReadings(
    ride.name,
    'Strava',
    s.time.map((t, i) => ({
      time: valid(t) ? ride.start + t * 1000 : NaN,
      distance: s.distance?.[i],
      height: s.altitude?.[i],
      watts: s.watts?.[i],
      rpm: s.cadence?.[i],
      bpm: s.heartrate?.[i],
      speed: s.velocity_smooth?.[i],
      lat: s.latlng?.[i]?.[0],
      lon: s.latlng?.[i]?.[1],
    })),
    'strava-' + ride.id,
  )
  if (valid(ride.gain) && ride.gain >= 0) data.gain = ride.gain
  return data
}

async function readFIT(bytes: ArrayBuffer): Promise<Reading[]> {
  const { readFitMessages, fitTimestampToUnixMilliseconds } = await import('fit-file-parser/raw')
  const { messages } = readFitMessages(bytes, { messageNumbers: [20] })
  return messages
    .filter((m) => m.timestamp !== undefined)
    .map((m) => {
      const field = (n: number, signed = false) => {
        const f = m.fields.find((f) => f.fieldNumber === n)
        if (!f) return
        const v = new DataView(f.bytes.buffer, f.bytes.byteOffset, f.size)
        const x =
          f.size === 1
            ? v.getUint8(0)
            : f.size === 2
              ? v.getUint16(0, m.littleEndian)
              : signed
                ? v.getInt32(0, m.littleEndian)
                : v.getUint32(0, m.littleEndian)
        return x === 2 ** (8 * f.size - Number(signed)) - 1 ? undefined : x
      }
      const scale = (n: number | undefined, factor: number, offset = 0) =>
        n === undefined ? undefined : n * factor + offset
      return {
        time: fitTimestampToUnixMilliseconds(m.timestamp!),
        distance: scale(field(5), 0.01),
        watts: field(7),
        rpm: field(4),
        bpm: field(3),
        height: scale(field(78) ?? field(2), 0.2, -500),
        speed: scale(field(73) ?? field(6), 0.001),
        lat: scale(field(0, true), 180 / 2 ** 31),
        lon: scale(field(1, true), 180 / 2 ** 31),
      }
    })
}

export async function importFile(file: File) {
  if (file.size > 20e6) throw Error('Activity exceeds 20 MB.')
  const name = file.name.replace(/\.[^.]+$/, '')
  if (/\.fit$/i.test(file.name)) {
    const raw = await readFIT(await file.arrayBuffer()).catch(() => {
      throw Error('Invalid FIT file. Check the file and its checksum.')
    })
    return activityFromReadings(name, 'FIT', raw)
  }
  const gpx = /\.gpx$/i.test(file.name)
  if (!gpx && !/\.tcx$/i.test(file.name)) throw Error('Choose a FIT, GPX or TCX activity.')
  const text = await file.text()
  if (/<!DOCTYPE/i.test(text)) throw Error('XML document types are unsupported.')
  const doc = new DOMParser().parseFromString(text, 'application/xml')
  if (doc.querySelector('parsererror')) throw Error('Invalid activity XML.')
  const tags = doc.getElementsByTagNameNS('*', gpx ? 'trkpt' : 'Trackpoint')
  if (tags.length > 150000) throw Error('Too many track points.')
  const raw = Array.from(tags, (p) => {
    const get = (key: string) => p.getElementsByTagNameNS('*', key)[0]?.textContent?.trim()
    const num = (key: string) => Number(get(key) || NaN)
    return {
      time: Date.parse(get(gpx ? 'time' : 'Time') ?? ''),
      distance: num('DistanceMeters'),
      lat: gpx ? Number(p.getAttribute('lat') ?? NaN) : num('LatitudeDegrees'),
      lon: gpx ? Number(p.getAttribute('lon') ?? NaN) : num('LongitudeDegrees'),
      height: num(gpx ? 'ele' : 'AltitudeMeters'),
      rpm: num(gpx ? 'cad' : 'Cadence'),
      bpm: num(gpx ? 'hr' : 'HeartRateBpm'),
      watts: num(gpx ? 'power' : 'Watts'),
      speed: num('Speed'),
    }
  })
  return activityFromReadings(name, gpx ? 'GPX' : 'TCX', raw)
}
