import * as T from 'three/webgpu'
import type { Terrain } from '../src/geography.ts'
import { clamp } from '../src/world.ts'

export function variation(x: number, z: number) {
  const seed = Math.imul(Math.round(x * 100), 73856093) ^ Math.imul(Math.round(z * 100), 19349663)
  const n = Math.imul(seed ^ (seed >>> 16), 0x7feb352d)
  return ((n ^ (n >>> 15)) >>> 0) / 4294967296
}

// Bake crown shade onto the terrain grid once, independently of the
// representation used for each tree as it moves through the distance bands.
export function groundColors(t: Terrain) {
  const shade = new Float32Array(t.heights.length)
  for (const [x, z, h] of t.trees) {
    const radius = clamp(h * 0.36, 1.8, 9) / t.step
    const u = (x - t.x) / t.step,
      v = (z - t.z) / t.step
    for (
      let row = Math.max(0, Math.ceil(v - radius));
      row <= Math.min(t.rows - 1, v + radius);
      row++
    ) {
      for (
        let col = Math.max(0, Math.ceil(u - radius));
        col <= Math.min(t.cols - 1, u + radius);
        col++
      ) {
        const f = 1 - ((col - u) ** 2 + (row - v) ** 2) / radius ** 2
        if (f > 0) shade[row * t.cols + col] += f * f
      }
    }
  }
  const result = new T.BufferAttribute(new Float32Array(t.heights.length * 3), 3)
  for (let i = 0; i < shade.length; i++) {
    const col = i % t.cols,
      row = Math.floor(i / t.cols)
    const x = t.x + col * t.step,
      z = t.z + row * t.step
    const field =
      0.5 +
      0.2 * Math.sin(x * 0.09 + z * 0.13) +
      0.17 * Math.sin(z * 0.54 - x * 0.11) +
      0.13 * Math.cos(z * 0.35 + x * 0.37)
    const canopy = Math.min(0.6, shade[i] * 0.37)
    const meadow = t.cover?.[i] === 2 || t.heights[i] > 1250
    const intensity = (0.74 + field * 0.43) * (1 - canopy)
    result.setXYZ(
      i,
      intensity * (meadow ? 1.12 : 0.75 + field * 0.21),
      intensity * (1.07 + field * 0.12),
      intensity * (0.64 + field * 0.16),
    )
  }
  return result
}

// A tileable ripple normal field gives still lake water a broken reflection.
// Integer wave counts match on opposite sides of the texture.
export function ripples() {
  const n = 256,
    pixels = new Uint8Array(n * n * 4)
  const waves = Array.from({ length: 14 }, (_, i) => [
    Math.round(Math.sin(i * 1.71) * (0.35 * i + 2)),
    3 + i * 2,
    i * 0.83,
  ])
  for (let i = 0; i < n * n; i++) {
    const u = ((i % n) * 2 * Math.PI) / n,
      v = (Math.floor(i / n) * 2 * Math.PI) / n
    let dx = 0,
      dy = 0
    for (const [a, b, phase] of waves) {
      const f = Math.cos(u * a + v * b + phase + Math.sin(3 * u + v)) * 0.009
      dx += a * f
      dy += b * f
    }
    const r = 127 / Math.hypot(dx, dy, 1)
    pixels.set([128 + r * dx, 128 + r * dy, 128 + r, 255], 4 * i)
  }
  const t = new T.DataTexture(pixels, n, n)
  t.wrapS = t.wrapT = T.RepeatWrapping
  t.magFilter = T.LinearFilter
  t.minFilter = T.LinearMipMapLinearFilter
  t.generateMipmaps = true
  t.repeat.set(700, 700)
  t.needsUpdate = true
  return t
}
