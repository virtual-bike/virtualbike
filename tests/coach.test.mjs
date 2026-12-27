import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Coach, PowerMatch, cue } from '../src/coach.ts'
import { checkWorkout, workoutAt } from '../src/workout.ts'

const ride = (coach, from, to, watts, rpm) => {
  for (let t = from; t <= to; t += 200) coach.record(t, watts, rpm)
}
test('prompts wait to settle, allow ±5 rpm and ±15% power, and smooth out spikes', () => {
  const coach = new Coach()
  coach.restart(0)
  ride(coach, 0, 2800, 100, 70)
  assert.equal(coach.power(200, 2800).zone, undefined)
  assert.equal(coach.cadence(90, 2800).zone, undefined)
  ride(coach, 3000, 6000, 100, 70)
  assert.equal(coach.power(200, 6000).zone, 'low')
  assert.equal(coach.cadence(90, 6000).zone, 'low')
  ride(coach, 6200, 10000, 205, 94)
  // Both limits are inclusive.
  assert.equal(coach.power(175, 10000).zone, 'ok')
  assert.equal(coach.cadence(89, 10000).zone, 'ok')
  coach.record(10200, 280, 104)
  assert.equal(coach.power(200, 10200).zone, 'ok')
  assert.equal(coach.cadence(90, 10200).zone, 'ok')
  ride(coach, 10400, 14000, 231, 96)
  assert.equal(coach.power(200, 14000).zone, 'high')
  assert.equal(coach.cadence(90, 14000).zone, 'high')
  // Above 200 W the range grows with the target.
  assert.equal(coach.power(202, 14000).zone, 'ok')
  coach.adjusting(14000)
  assert.equal(coach.power(300, 15000).zone, undefined)
  assert.equal(coach.power(300, 19000).zone, 'low')
})

test('prompts name the correction', () => {
  assert.equal(cue('power', 200, { value: 180, zone: 'low' }).hint, 'Push harder')
  assert.equal(cue('power', 200, { value: 230, zone: 'high' }).hint, 'Ease off')
  assert.equal(cue('cadence', 90, { value: 80, zone: 'low' }).hint, 'Spin faster')
  assert.deepEqual(cue('cadence', 90, { value: 99, zone: 'high' }), {
    label: 'Cadence',
    value: '99 / 90 rpm',
    hint: 'Spin slower',
    zone: 'high',
  })
})

test('workouts ramp evenly, keep cadence optional and end after the last segment', () => {
  const plan = {
    id: 'a',
    name: 'Threshold',
    segments: [
      { seconds: 600, from: 100, to: 200 },
      { seconds: 300, from: 250, to: 250, rpm: 90 },
      { seconds: 300, from: 150, to: 100 },
    ],
  }
  checkWorkout(plan)
  assert.equal(workoutAt(plan, 0).target, 100)
  assert.equal(workoutAt(plan, 300).target, 150)
  // 101.7 W, 102.5 W and 162 W all land on a 5 W step.
  assert.deepEqual(
    [10, 15, 372].map((s) => workoutAt(plan, s).target),
    [100, 105, 160],
  )
  assert.equal(workoutAt(plan, 599.9).target, 200)
  const steady = workoutAt(plan, 600)
  assert.deepEqual(
    [steady.index, steady.target, steady.left, steady.segment.rpm],
    [1, 250, 300, 90],
  )
  assert.equal(workoutAt(plan, 1050).target, 125)
  assert.equal(workoutAt(plan, 1050).segment.rpm, undefined)
  assert.equal(workoutAt(plan, 1200), undefined)
  for (const bad of [
    { seconds: 5 },
    { from: 20 },
    { from: 162 },
    { to: 900 },
    { rpm: 200 },
    { seconds: NaN },
  ])
    assert.throws(() => checkWorkout({ ...plan, segments: [{ ...plan.segments[0], ...bad }] }))
  assert.throws(() => checkWorkout({ ...plan, segments: [] }))
})

test('ERG settles with the pedals on target when the two meters disagree', () => {
  // The trainer holds its command on its own meter. The pedals read 15% more.
  const settle = (ratio, target = 180) => {
    const match = new PowerMatch()
    let trainer = target
    for (let t = 0; t <= 60000; t += 200) {
      const noise = 12 * Math.sin(t / 700)
      trainer += (match.target(target) - trainer) / 5
      match.record(t, trainer * ratio + noise, trainer)
    }
    return { pedals: trainer * ratio, command: match.target(target) }
  }
  const high = settle(1.15)
  assert.ok(Math.abs(high.pedals - 180) < 5, `${high.pedals}`)
  assert.ok(high.command < 165)
  assert.ok(Math.abs(settle(1).pedals - 180) < 4)
  // A broken reading can ease the trainer, but barely make it harder.
  assert.equal(settle(3).command, 126)
  assert.equal(settle(0.3).command, 198)
  const idle = new PowerMatch()
  for (let t = 0; t < 20000; t += 200) idle.record(t, 0, 150)
  assert.equal(idle.target(180), 180)
})
