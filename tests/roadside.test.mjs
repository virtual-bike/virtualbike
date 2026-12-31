import { test } from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate } from 'node:timers/promises'
import { pageWindow } from '../src/splats/roadside.ts'

function harness() {
  const reads = [],
    mounted = [],
    disposed = [],
    drawn = [],
    warnings = []
  const index = {
    at: (s) => ({ active: [s, s + 1], prefetch: [s + 2, s + 3] }),
    read: (id) =>
      new Promise((resolve, reject) => {
        reads.push({ id, resolve: () => resolve(id), reject })
      }),
  }
  const layers = pageWindow(
    index,
    (id) => {
      mounted.push(id)
      return {
        dispose: () => disposed.push(id),
        draw: (_, order) => drawn.push([id, order]),
      }
    },
    () => {},
    () => warnings.push('error'),
  )
  return { layers, reads, mounted, disposed, drawn, warnings }
}

test('two active reads, one CPU prefetch and stable rendering after out-of-order completion', async () => {
  const { layers, reads, mounted, drawn, disposed } = harness()
  layers.seek(1)
  layers.seek(1)
  assert.deepEqual(
    reads.map((r) => r.id),
    [1, 2],
  )
  reads[1].resolve()
  await setImmediate()
  reads[2].resolve()
  reads[0].resolve()
  await setImmediate()
  assert.deepEqual(mounted, [2, 1])
  layers.draw()
  assert.deepEqual(drawn, [
    [1, -10],
    [2, -11],
  ])
  layers.seek(2)
  assert.deepEqual(disposed, [1])
  assert.deepEqual(mounted, [2, 1, 3])
  assert.deepEqual(
    reads.map((r) => r.id),
    [1, 2, 3, 4],
  )
  layers.dispose()
  reads[3].resolve()
  await setImmediate()
  assert.deepEqual(disposed, [1, 2, 3])
  assert.deepEqual(mounted, [2, 1, 3])
})

test('seek drops stale data and warnings, failed pages retry only after leaving the window', async () => {
  const { layers, reads, mounted, warnings } = harness()
  layers.seek(1)
  layers.seek(10)
  reads[0].resolve()
  reads[1].reject()
  await setImmediate()
  assert.deepEqual(warnings, [])
  assert.deepEqual(mounted, [])
  reads[2].reject()
  reads[3].resolve()
  await setImmediate()
  layers.seek(10)
  assert.deepEqual(warnings, ['error'])
  assert.deepEqual(mounted, [11])
  assert.deepEqual(
    reads.map((r) => r.id),
    [1, 2, 10, 11, 12],
  )
  reads[4].resolve()
  await setImmediate()
  layers.seek(11)
  layers.seek(10)
  assert.equal(reads.at(-1).id, 10)
  layers.dispose()
})
