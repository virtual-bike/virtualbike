import type { Background } from './geography.ts'

// Each survey has its own origin in UTM 10N. Register only known surveys.
// The grid is centred on (553763, 5274576), the published loop's origin.
const surveys = [
  ['lake-washington-loop', -122.28447753001758, 47.62235559570322, 0, 0],
  ['lake-washington-loop', -122.30205746680723, 47.639433805753995, 1338, 1886],
  ['lake-washington', -122.27437471560182, 47.56953751804902, -814, -5863],
] as const

export function washingtonRelief(world: any): Background | undefined {
  const origin = world.origin
  if (
    world.environment?.kind !== 'geographic' ||
    typeof world.environment.attribution !== 'string' ||
    world.environment.background !== undefined ||
    origin?.verticalDatum !== 'NAVD88' ||
    origin.heightM !== 0
  )
    return
  const frame = surveys.find(
    ([id, lon, lat]) =>
      world.id === id &&
      Number.isFinite(origin.longitudeDeg) &&
      Number.isFinite(origin.latitudeDeg) &&
      Math.abs(origin.longitudeDeg - lon) < 1e-7 &&
      Math.abs(origin.latitudeDeg - lat) < 1e-7,
  )
  if (!frame) return
  return {
    kind: 'relief',
    path: 'terrain/washington.png',
    x: frame[3] - 110592,
    z: frame[4] - 110592,
    step: 108,
    baseM: 0,
    scaleM: 18,
    inset: { step: 20, baseM: 4.98, scaleM: 2.5 },
    rangeM: 110000,
    snowLineM: 1750,
  }
}
