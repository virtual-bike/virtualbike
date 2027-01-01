import { test } from 'node:test'
import assert from 'node:assert/strict'
import { bikeColor, bikeColors, RidingPose, effortRatio } from '../src/cycling.ts'
import { alpine, coast } from '../src/world.ts'
import { shoreLots } from '../native/shore.ts'
import { Session } from '../native/session.ts'

test('frame colors accept RGB only and recover from invalid saved values', () => {
  for (const [, hex] of bikeColors) assert.equal(bikeColor(hex), hex)
  assert.equal(bikeColor('#10C2Dd'), '#10c2dd')
  for (const invalid of ['#xyz', '#ffffff22', 'red', null])
    assert.equal(bikeColor(invalid), bikeColors[0][1])
})

test('stance responds to relative effort, pedalling, slope and speed', () => {
  assert.equal(effortRatio(240, 0, 75), 1)
  assert.equal(effortRatio(240, 160, 75), 1.5)
  const pose = new RidingPose()
  pose.update(5, 1, 80, 10, 0)
  assert.equal(pose.standing + pose.tuck, 0)
  pose.update(5, 1, 80, 4, 10)
  assert.ok(pose.standing > 0.3)
  pose.update(5, 2, 0, 4, -7)
  assert.ok(pose.standing + pose.tuck < 0.001)
  pose.update(5, 0, 0, 14, -7)
  assert.ok(pose.tuck > 0.99)
  pose.update(0.15, 1.6, 85, 14, -7)
  assert.ok(pose.tuck > 0.5 && pose.standing > 0.2 && pose.tuck + pose.standing <= 1)
  pose.update(5, 1.6, 85, 14, -7)
  assert.ok(pose.standing > 0.99 && pose.tuck < 0.001)
})

test('linked rider honors controller effort and freezes posture on pause', () => {
  const s = new Session(alpine())
  const frame = { distance: 33, watts: 170, effort: 1.6, speed: 9, rpm: 90, running: true }
  s.follow(frame, 0.2)
  const initial = s.posture.standing
  assert.ok(initial > 0 && initial < 1)
  s.follow({ ...frame, running: false, rpm: 0 }, 0.2)
  assert.equal(s.posture.standing, initial)
  s.key('KeyR')
  assert.equal(s.posture.standing, 0)
})

test('shore districts return in the same locations when the road streams in again', () => {
  const c = coast()
  const start = shoreLots(c, -160, 530)
  assert.ok(start.length > 20)
  assert.deepEqual(shoreLots(c, 100, 530), start.slice(5))
  assert.equal(shoreLots(c, 750, 4250).length, 0)
  assert.ok(shoreLots(c, 4320, c.length).length > 25)
  assert.ok(shoreLots(alpine(), 360, 720).length > 10)
})
