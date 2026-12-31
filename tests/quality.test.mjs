import { test } from 'node:test'
import assert from 'node:assert/strict'
import { desktopResolution, FrameBudget, qualitySetting } from '../src/quality.ts'

test('DPR and quality caps apply to the scene independently of the interface', () => {
  const budget = new FrameBudget(qualitySetting('bad'))
  assert.equal(budget.quality, 'auto')
  assert.equal(budget.pixelRatio(3840, 2160, 2), 0.5)
  assert.equal(budget.pixelRatio(640, 360, 1), 1)
  assert.equal(budget.fps, 60)
  budget.set('eco')
  assert.equal(budget.fps, 30)
  assert.equal(budget.shadowSize, 768)
  const ratio = budget.pixelRatio(1600, 900, 2)
  assert.ok(Math.abs(1600 * 900 * ratio ** 2 - 960000) < 1)
  for (let i = 0; i < 140; i++) assert.equal(budget.observe(0.055), false)
  budget.set('high')
  assert.equal(budget.shadowSize, 2048)
  assert.ok(budget.pixelRatio(3840, 2160, 2) > 0.5)
})

test('adaptive rendering tolerates hitches, then lowers detail and recovers slowly', () => {
  const budget = new FrameBudget('auto')
  for (let i = 0; i < 120; i++) budget.observe(i === 11 ? 0.18 : 1 / 60)
  assert.equal(budget.scale, 1)
  for (let i = 0; i < 220; i++) budget.observe(1 / 20)
  assert.equal(budget.scale, 0.65)
  for (let i = 0; i < 300; i++) budget.observe(1 / 60)
  assert.equal(budget.scale, 0.65)
  for (let i = 0; i < 270; i++) budget.observe(1 / 60)
  assert.ok(budget.scale > 0.65 && budget.scale < 0.8)
  budget.set('eco')
  assert.equal(budget.scale, 1)
})

test('ThreeRT defaults to Full HD and restricts saved resolution to known frame sizes', () => {
  for (const invalid of [null, '', '0', '-1080', '8192', '1440foo', {}, '2160x3840']) {
    assert.deepEqual(desktopResolution(invalid), { width: 1920, height: 1080 })
  }
  for (const [width, height] of [
    [1280, 720],
    [1920, 1080],
    [2560, 1440],
    [3840, 2160],
  ]) {
    assert.deepEqual(desktopResolution(String(height)), { width, height })
  }
})
