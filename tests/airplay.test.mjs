import { readFileSync } from 'node:fs'
import { createContext, runInContext } from 'node:vm'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { airplayDisplays } from '../server/airplay.mjs'
import { localApi } from '../server/api.mjs'

test('Bonjour results include only unique remote mirroring displays, with readable names', () => {
  const zone = String.raw`
Browsing for _airplay._tcp.local.
Living\032Room._airplay._tcp SRV 0 0 7000 tv.local.
Living\032Room._airplay._tcp TXT "features=0x4A7FDFD5,0x3C177FDE"
Living\032Room._airplay._tcp TXT "features=0x80"
Office._airplay._tcp SRV 0 0 7000 mac.local.
Office._airplay._tcp TXT "features=0x80"
Speaker._airplay._tcp SRV 0 0 7000 speaker.local.
Speaker._airplay._tcp TXT "features=0x40,0x80"
客厅\.TV._airplay._tcp TXT "model=TV" "features=128"
客厅\.TV._airplay._tcp SRV 0 0 7000 another.local.
Incomplete._airplay._tcp TXT "features=0x80"
`
  assert.deepEqual(airplayDisplays(zone, 'Mac.local'), ['Living Room', '客厅.TV'])
  assert.deepEqual(airplayDisplays('', 'mac'), [])
})

test('AirPlay discovery is restricted to local app requests', async () => {
  const handler = localApi()
  for (const headers of [{}, { 'x-virtualbike': '1', origin: 'https://example.org' }]) {
    let status
    await handler(
      {
        url: '/api/airplay',
        method: 'GET',
        headers: { host: 'localhost:5173', ...headers },
        socket: { remoteAddress: '127.0.0.1' },
      },
      {
        writeHead(code) {
          status = code
        },
        end() {},
      },
    )
    assert.equal(status, 403)
  }
})

test('cast requires POST from the local origin and rejects unlisted receivers', async () => {
  const api = localApi()
  const origin = 'http://localhost:5173'
  for (const [method, source, expected] of [
    ['POST', undefined, 403],
    ['POST', 'https://example.org', 403],
    ['GET', origin, 405],
    ['POST', origin, process.platform === 'darwin' ? 400 : 501],
  ]) {
    let status
    await api(
      {
        method,
        url: '/api/cast?mode=airplay&display=unlisted',
        headers: { origin: source, 'x-virtualbike': '1', host: 'localhost:5173' },
        socket: { remoteAddress: '127.0.0.1' },
      },
      {
        writeHead(code) {
          status = code
        },
        end() {},
      },
    )
    assert.equal(status, expected)
  }
})

test('macOS helper only selects the exact AirPlay device or its Choose Content action', () => {
  // Execute the actual JXA decision logic against an accessibility tree, without a desktop.
  const context = createContext({ ObjC: { import() {}, bindFunction() {} } })
  runInContext(readFileSync(new URL('../server/cast.js', import.meta.url), 'utf8'), context)
  context.get = (row, key) => row[key]
  const action = (rows) => context.airplayAction({ Children: rows }, 'Den')
  const tv = {
    Role: 'AXCheckBox',
    Identifier: 'screen-mirroring-device-AirPlay:1',
    Description: 'Den',
    Value: 0,
  }
  const other = { ...tv, Identifier: 'screen-mirroring-device-AirPlay:2' }
  const connected = { ...tv, Role: 'AXDisclosureTriangle', Value: 1 }
  const disconnect = { ...tv, Role: 'AXButton', Description: 'Disconnect' }
  const share = { ...disconnect, Description: 'Choose Content' }
  assert.equal(action([tv]), tv)
  assert.equal(action([tv, other]), null)
  assert.equal(action([{ ...tv, Description: 'Den TV' }]), null)
  assert.equal(action([{ ...tv, Identifier: 'screen-mirroring-device-Sidecar:1' }]), null)
  assert.ok(!action([{ ...tv, Value: 1 }, disconnect]))
  assert.ok(!action([connected, disconnect, { ...share, Identifier: other.Identifier }]))
  assert.equal(action([connected, disconnect, share]), share)
})
