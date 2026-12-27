import { raceVersion, roomSize } from '../src/race-config.ts'
import { randomInt } from 'node:crypto'
import { WebSocketServer, WebSocket } from 'ws'
import { roadSpeed } from '../src/ride.ts'
import { sample } from '../src/world.ts'
import { raceCourses, raceCourse } from '../src/race-course.ts'

const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const number = (n, max) => Number.isFinite(n) && n >= 0 && n <= max
const send = (ws, msg) => {
  if (ws.readyState === WebSocket.OPEN && ws.bufferedAmount < 65536) ws.send(JSON.stringify(msg))
}
const fail = (ws, error) => send(ws, { error })

// A room owns the clock, physics and finish order. Only watts, cadence and
// pause state are accepted during a race, never a client position or time.
export function advance(room, now) {
  if (room.start === null || now < room.start) return
  const target = (now - room.start) / 1000
  while (room.elapsed < target) {
    const dt = Math.min(0.05, target - room.elapsed)
    for (const { data: p, kg, seen } of room.players) {
      if (p.left || p.finish !== null) continue
      if (now - seen > 2000) p.paused = true
      if (p.paused) {
        p.speed = p.watts = p.rpm = 0
        continue
      }
      const ground = sample(room.route, p.distance)
      p.speed = roadSpeed(p.speed, ground, p.watts, kg, dt, room.route)
      const remaining = room.route.length - p.distance
      const step = p.speed * dt >= remaining ? remaining / p.speed : dt
      p.work += p.watts * step
      if (p.speed * dt >= remaining) {
        p.distance = room.route.length
        p.finish = room.elapsed + step
      } else p.distance += p.speed * step
      p.gain += Math.max(0, sample(room.route, p.distance).y - ground.y)
    }
    room.elapsed += dt
  }
}
function snapshot(room, now) {
  const riders = room.players
    .map((p) => p.data)
    .sort(
      (a, b) =>
        (a.finish ?? Infinity) - (b.finish ?? Infinity) ||
        (a.finish !== null
          ? a.slot - b.slot
          : Number(a.left) - Number(b.left) || b.distance - a.distance || a.slot - b.slot),
    )
  const elapsed = room.start === null ? null : (now - room.start) / 1000
  return {
    code: room.code,
    revision: room.revision,
    course: room.course,
    host: room.players[0].data.slot,
    elapsed,
    ends: room.ends,
    riders,
  }
}

export function attachRaces(
  server,
  { local = false, origins = [], countdown = 5000, load = raceCourse } = {},
) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 1024, perMessageDeflate: false })
  const rooms = new Map(),
    courses = new Map()
  function upgrade(req, socket, head) {
    if (req.url !== '/race') {
      if (!local) socket.destroy()
      return
    }
    // Allow same-host browsers and the loopback app used for Linux Bluetooth.
    let origin
    try {
      origin = new URL(req.headers.origin)
    } catch {
      return socket.destroy()
    }
    const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname)
    if (
      !['http:', 'https:'].includes(origin.protocol) ||
      (local &&
        (!loopback ||
          !['::1', '127.0.0.1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress))) ||
      (!loopback && origin.host !== req.headers.host && !origins.includes(origin.origin)) ||
      wss.clients.size >= 256
    )
      return socket.destroy()
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws))
  }
  server.on('upgrade', upgrade)
  function broadcast(room) {
    const now = performance.now()
    advance(room, now)
    const state = snapshot(room, now)
    const payload = JSON.stringify({ state })
    for (const p of room.players)
      if (!p.data.left && p.ws.readyState === WebSocket.OPEN && p.ws.bufferedAmount < 65536)
        p.ws.send(payload)
  }
  wss.on('connection', (ws) => {
    send(ws, { version: raceVersion })
    let room,
      player,
      pending = false,
      budget = 30,
      last = performance.now()
    const idle = setTimeout(() => {
      if (!room) ws.close(1008)
    }, 45000)
    ws.on('error', () => ws.terminate())
    ws.on('pong', () => {
      ws.alive = true
    })
    ws.on('close', () => {
      clearTimeout(idle)
      if (!room || rooms.get(room.code) !== room) return
      if (room.start === null || performance.now() < room.start) {
        room.players = room.players.filter((p) => p !== player)
        room.start = null
        for (const p of room.players) {
          p.data.watts = p.data.rpm = 0
          p.seen = -Infinity
        }
      } else {
        player.data.left = true
        player.data.speed = player.data.rpm = player.data.watts = 0
      }
      if (room.players.every((p) => p.data.left)) rooms.delete(room.code)
      else broadcast(room)
    })
    async function getCourse(id) {
      if (typeof id !== 'string' || !Object.hasOwn(raceCourses, id)) {
        fail(ws, 'Unknown course.')
        return
      }
      pending = true
      try {
        if (!courses.has(id)) courses.set(id, load(id))
        const route = await courses.get(id)
        if (ws.readyState === WebSocket.OPEN) return route
      } catch {
        courses.delete(id)
        fail(ws, 'Could not load the race course.')
      } finally {
        pending = false
      }
    }
    ws.on('message', async (raw, binary) => {
      const now = performance.now()
      budget = Math.min(30, budget + (now - last) * 0.015) - 1
      last = now
      if (budget < 0 || binary) return ws.close(1008)
      let m
      try {
        m = JSON.parse(raw.toString())
      } catch {
        return ws.close(1007)
      }
      if (!m || typeof m !== 'object' || pending) return
      if (!room) {
        if (m.version !== raceVersion) {
          fail(ws, 'Version mismatch. Refresh the game or update your server.')
          return ws.close(1008, 'Version mismatch')
        }
        if (
          !['create', 'join'].includes(m.type) ||
          typeof m.name !== 'string' ||
          !m.name.trim() ||
          m.name.length > 24 ||
          /[\x00-\x1f\x7f]/.test(m.name) ||
          !number(m.kg, 220) ||
          m.kg < 30
        )
          return fail(ws, 'Enter a name of up to 24 characters.')
        let next
        if (m.type === 'create') {
          if (![60, 120].includes(m.minutes)) return fail(ws, 'Invalid duration.')
          const route = await getCourse(m.course)
          if (!route) return
          if (rooms.size >= 64) return fail(ws, 'Race server is full.')
          let code
          do {
            code = Array.from({ length: 6 }, () => alphabet[randomInt(alphabet.length)]).join('')
          } while (rooms.has(code))
          next = {
            code,
            route,
            course: m.course,
            revision: 0,
            players: [],
            start: null,
            elapsed: 0,
            ends: Date.now() + m.minutes * 60000,
          }
          rooms.set(code, next)
        } else {
          next = rooms.get(m.code)
          if (!next) return fail(ws, 'Room not found. Check the code.')
          if (next.start !== null) return fail(ws, 'This race has already started.')
          if (next.players.length >= roomSize) return fail(ws, 'This room is full.')
          if (next.players.some((p) => p.data.name === m.name.trim()))
            return fail(ws, 'This name is already in use.')
        }
        room = next
        const slot = Array.from({ length: roomSize }, (_, i) => i).find((n) =>
          room.players.every((p) => p.data.slot !== n),
        )
        player = {
          ws,
          kg: m.kg,
          seen: -Infinity,
          data: {
            slot,
            name: m.name.trim(),
            trainer: m.trainer === true,
            ready: false,
            paused: false,
            left: false,
            distance: 0,
            speed: 0,
            watts: 0,
            rpm: 0,
            gain: 0,
            work: 0,
            finish: null,
          },
        }
        room.players.push(player)
        clearTimeout(idle)
        send(ws, { slot })
        broadcast(room)
        return
      }
      if (m.type === 'course') {
        if (player !== room.players[0]) return fail(ws, 'Only the host can change the course.')
        if (room.start !== null) return fail(ws, 'This race has already started.')
        if (m.course === room.course) return broadcast(room)
        const route = await getCourse(m.course)
        if (!route || player !== room.players[0] || room.start !== null) return
        room.route = route
        room.course = m.course
        room.revision++
        for (const rider of room.players) rider.data.ready = false
        broadcast(room)
      } else if (m.type === 'ready' && room.start === null) {
        // A delayed click for the previous map cannot ready a rider on this one.
        if (m.revision !== room.revision) return broadcast(room)
        player.data.ready = m.ready === true
        broadcast(room)
      } else if (m.type === 'start' && room.start === null && player === room.players[0]) {
        if (
          m.revision !== room.revision ||
          room.players.length < 2 ||
          !room.players.slice(1).every((p) => p.data.ready)
        )
          return fail(ws, 'Wait for all riders to be ready.')
        player.data.ready = true
        room.start = now + countdown
        broadcast(room)
      } else if (
        m.type === 'power' &&
        room.start !== null &&
        player.data.finish === null &&
        number(m.watts, 4000) &&
        number(m.rpm, 260) &&
        typeof m.paused === 'boolean'
      ) {
        advance(room, now)
        if (player.data.finish !== null) return
        player.seen = now
        Object.assign(player.data, { watts: m.watts, rpm: m.rpm, paused: m.paused })
      }
    })
  })
  const tick = setInterval(() => {
    const now = performance.now()
    for (const room of rooms.values()) {
      const expired = Date.now() >= room.ends
      if (expired) {
        for (const p of room.players) p.ws.close(1001, 'Room expired')
        rooms.delete(room.code)
      } else if (room.start !== null) broadcast(room)
    }
  }, 100)
  const ping = setInterval(() => {
    for (const ws of wss.clients) {
      if (ws.alive === false) ws.terminate()
      else {
        ws.alive = false
        ws.ping()
      }
    }
  }, 10000)
  const close = () => {
    server.off('close', close)
    clearInterval(tick)
    clearInterval(ping)
    server.off('upgrade', upgrade)
    for (const ws of wss.clients) ws.terminate()
    wss.close()
  }
  server.once('close', close)
  return close
}
