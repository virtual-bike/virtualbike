// Bake the colour transform once per look. The cube stores display sRGB,
// so the GPU can interpolate smoothly even near the bottom of the curve.
export const looks = ['Cinema', 'Natural', 'Classic'] as const
export type Look = (typeof looks)[number]
export const readLook = (s: string | null) => looks.find((v) => v === s) ?? 'Cinema'
export const cubeSize = 33
export const shaper = 0.6

function smooth(low: number, high: number, x: number) {
  const t = Math.max(0, Math.min(1, (x - low) / (high - low)))
  return t * t * (3 - 2 * t)
}
function display(x: number) {
  const c = Math.min(1, Math.max(0, x))
  return Math.round(255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055))
}

export function bakeLook(look: Exclude<Look, 'Classic'>) {
  const film = look === 'Cinema'
  const n = cubeSize
  const data = new Uint8Array(n ** 3 * 4)
  // Inverse of the GPU's sqrt(x / (x + shaper)). The last slice
  // represents the upper end of the highlight shoulder.
  const curve = (x: number) => 1 / (1 + ((film ? 0.435 : 0.485) / x) ** (film ? 1.57 : 1.44))
  const scale = Array.from({ length: n }, (_, i) => {
    const t = (i / (n - 1)) ** 2
    const value = (shaper * t) / Math.max(0.03, 1 - t)
    return { value, response: curve(value) }
  })
  let k = 0
  for (const { value: b, response: cb } of scale)
    for (const { value: g, response: cg } of scale)
      for (const { value: r, response: cr } of scale) {
        const y = 0.2126 * r + 0.7152 * g + 0.0722 * b
        const mid = curve(y)
        const shadow = 1 - smooth(0.01, 0.24, mid)
        const sun = smooth(0.12, 0.7, mid)
        // Reduce oversaturated foliage and blue skies without muting the
        // jersey or warming the rider's skin a second time.
        const leaf =
          smooth(0, 0.5, (g - b) / (y + 0.03)) * smooth(-0.22, 0.14, (g - r) / (y + 0.03))
        const sky = smooth(0, 0.95, (b - r) / (y + 0.03))
        const sat = film ? 0.91 - 0.21 * leaf - 0.15 * sky : 1 - 0.12 * leaf
        const slope = mid / Math.max(1e-6, y)
        const channel = (v: number, response: number) => {
          // Blend per-channel film response with a chromaticity-preserving
          // luminance curve. Converge toward white for very bright surfaces.
          const color = 0.56 * (response - mid) + 0.44 * (v - y) * slope
          return mid + sat * color * (1 - 0.92 * smooth(0.59, 1, mid))
        }
        let red = channel(r, cr),
          green = channel(g, cg),
          blue = channel(b, cb)
        if (film) {
          red = red * (1 - 0.1 * shadow + 0.045 * sun) + 0.003 * shadow
          green = green * (1 + 0.09 * sky - 0.025 * leaf) + 0.006 * shadow
          blue = blue * (1 + 0.08 * shadow - 0.088 * sun) + 0.01 * shadow
        }
        data[k++] = display(red)
        data[k++] = display(green)
        data[k++] = display(blue)
        data[k++] = 255
      }
  return data
}
