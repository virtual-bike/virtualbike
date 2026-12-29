// Summarize frame intervals from the same packaged host that a rider runs.
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import assert from 'node:assert/strict'

function measure() {
  const executable = join(process.env.VB_APP ?? '.local/VirtualBike', 'VirtualBike')
  const run = spawnSync(executable, ['--window-bench', '--frames', '1950', '--timeout', '90'], {
    encoding: 'utf8',
    maxBuffer: 8 * 1024 * 1024,
    timeout: 100000,
  })
  const log = run.stdout + run.stderr
  if (run.status !== 0) throw run.error ?? Error(log.slice(-800))
  return log
}
const log = process.argv[2] ? readFileSync(process.argv[2], 'utf8') : measure()
const timing = log.match(/\[present-us\] (\[.*\])/)
const swapchain = log.match(/\[swapchain\] (\S+) (\S+) drain_us=(\d+)/)
assert.ok(timing && swapchain, 'Expected a completed ThreeRT window benchmark')
const stats = log
  .split('\n')
  .filter((s) => s.includes('entry {'))
  .map((s) => JSON.parse(s.slice(s.indexOf('{'))))
  .at(-1)
const warmup = 60
const samples = JSON.parse(timing[1])
  .slice(warmup)
  .sort((a, b) => a - b)
assert.ok(samples.length, 'Benchmark needs more frames than the warmup')
const seconds = (samples.reduce((a, b) => a + b, 0) + Number(swapchain[3])) / 1e6
const quantile = (q) => samples[Math.ceil(q * samples.length) - 1] / 1000
console.log(
  JSON.stringify(
    {
      device: log.match(/\[hybrid\] (.+hardware ray queries: \w+)/)?.[1],
      display: swapchain[1],
      present: swapchain[2],
      hybrid: stats?.active ?? false,
      internal: stats?.renderWidth ? [stats.renderWidth, stats.renderHeight] : undefined,
      warmup,
      samples: samples.length,
      fps: Number((samples.length / seconds).toFixed(2)),
      frameMs: {
        median: quantile(0.5),
        p95: quantile(0.95),
        p99: quantile(0.99),
        max: quantile(1),
      },
    },
    null,
    2,
  ),
)
