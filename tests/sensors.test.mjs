import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Clicker, PowerMeter, decodeButtons } from '../src/sensors.ts'
import { Trainer, targetPower } from '../src/trainer.ts'
import { gearGrade, gears, neutralGear } from '../src/ride.ts'

const packet = (hex) => new DataView(Uint8Array.from(Buffer.from(hex, 'hex')).buffer)
// Frames recorded from Zwift Ride handlebars, which share the Click v2 format.
const idle = packet('2308ffffffff0f1a04080010001a0408011000')
const plus = packet('2308ffdfffff0f1a04080010001a0408011000')
const minus = packet('2308fffdffff0f1a04080010001a0408011000')
const b = packet('2308dfffffff0f1a04080010001a0408011000')

test('Click buttons shift once per press and ignore other messages', () => {
  const shifts = []
  const click = new Clicker(
    (step) => shifts.push(step),
    () => {},
  )
  for (const d of [idle, plus, plus, plus, idle, minus, idle, b, idle, plus]) click.read(d)
  assert.deepEqual(shifts, [1, -1, -1, 1])
  click.read(packet('2308eff7ffff0f')) // A and power do nothing.
  click.read(packet('1500'))
  click.read(packet('2308ff'))
  assert.equal(shifts.length, 4)
  assert.equal(decodeButtons(idle), 0)
})

test('power meter supplies watts, then cadence once cranks turn', () => {
  const meter = new PowerMeter(() => {})
  const data = new DataView(new ArrayBuffer(9))
  data.setUint16(0, 0x21, true) // pedal balance and cranks
  data.setInt16(2, 231, true)
  data.setUint16(5, 10, true)
  data.setUint16(7, 1000, true)
  meter.read(data, 100)
  assert.equal(meter.power, 231)
  assert.equal(meter.cadence, undefined)
  data.setUint16(5, 11, true)
  data.setUint16(7, 1683, true)
  meter.read(data, 800)
  assert.equal(Math.round(meter.cadence), 90)
  meter.read(data, 4000)
  assert.equal(meter.cadence, 0)
})

function controlled() {
  const t = new Trainer(() => {})
  const sent = []
  t.canSlope = t.canErg = true
  t.cp = {
    async writeValueWithResponse(data) {
      sent.push(Array.from(data))
      t.reply(new DataView(Uint8Array.of(128, data[0], 1).buffer))
    },
  }
  return { t, sent }
}

test('ERG ramps from the current effort, holds the target and releases to flat', async () => {
  const { t, sent } = controlled()
  await t.setPower(200)
  assert.deepEqual(sent, [])
  t.power = 160
  await t.enable('erg')
  await t.setGrade(5)
  assert.deepEqual(sent, [[0], [7]])
  await t.setPower(200)
  assert.equal(t.target, 185)
  await t.setPower(200)
  await t.setPower(200)
  assert.deepEqual(sent.slice(2), [
    [5, 185, 0],
    [5, 200, 0],
  ])
  await t.setPower(300)
  assert.deepEqual(sent.at(-1), [5, 225, 0])
  await t.disable()
  assert.deepEqual(
    sent.slice(-2).map((x) => x[0]),
    [17, 8],
  )
  assert.equal(t.active, false)
  assert.deepEqual([...targetPower(300)], [5, 44, 1])
})

test('gears keep the road grade in neutral and match the force of a real gear change', () => {
  const p = { grade: 6 }
  assert.ok(Math.abs(gearGrade(p, 5, 75, neutralGear) - 6) < 1e-9)
  let last = -Infinity
  for (let g = 1; g <= gears; g++) {
    const grade = gearGrade(p, 5, 75, g)
    assert.ok(grade > last)
    last = grade
  }
  // Stationary, force scales by the gear ratio alone.
  const ratio = (gearGrade(p, 0, 75, neutralGear + 1) + 0.4) / 6.4
  assert.ok(Math.abs(ratio - 1.09) < 1e-9)
})
