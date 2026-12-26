import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import { forecasts, precipitation, readWeather, weatherState } from '../src/weather.ts'

test('weather blends continuously in simulation time, even after a change of plan', () => {
  for (const invalid of [null, 'constructor', 'unknown'])
    assert.equal(readWeather(invalid), 'clear')
  const state = weatherState('clear')
  assert.ok(!state.active)
  state.set('light-rain')
  assert.ok(state.active)
  state.advance(0.2)
  const rate = state.values.w
  assert.ok(rate > 0 && rate < forecasts['light-rain'].values[3])
  const other = weatherState('clear')
  other.set('light-rain')
  for (let i = 0; i < 12; i++) other.advance(1 / 60)
  assert.ok(Math.abs(rate - other.values.w) < 1e-6)
  state.set('fog')
  state.advance(0.1)
  assert.ok(state.values.w < rate)
  for (let i = 0; i < 240; i++) state.advance(1 / 60)
  assert.deepEqual(state.values.toArray(), forecasts.fog.values)
  assert.equal(state.active, false)
  assert.equal(weatherState('rain').active, true)
})

test('rain shares one geometry, respects the frame budget and stops drawing in dry weather', () => {
  const { drops, update } = precipitation()
  const frame = (rain, eco = false) => update(rain, 1 / 60, eco, new Vector3(0, 0, -1), 8)
  frame(1)
  const count = drops.geometry.drawRange.count
  assert.equal(count, drops.geometry.attributes.position.count)
  assert.equal(drops.material.depthWrite, false)
  assert.ok(drops.material.depthTest)
  frame(1, true)
  assert.equal(drops.geometry.drawRange.count, count / 2)
  frame(forecasts['light-rain'].values[3])
  assert.ok(drops.geometry.drawRange.count < count / 2)
  frame(0)
  assert.equal(drops.visible, false)
})
