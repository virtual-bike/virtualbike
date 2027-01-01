import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { WebSocketServer } from 'ws'

// Control messages use the ThreeRT WebSocket API. Offscreen RGBA8 frames
// arrive on a private Unix socket in a directory accessible only to this user.
export function openDisplay(dir, { width, height }, status, present) {
  const path = '/' + randomUUID()
  const server = new WebSocketServer({ host: '127.0.0.1', port: 0, path, maxPayload: 64 })
  const output = createServer()
  let child,
    socket,
    stream,
    temp,
    stopped = false
  let waiting = false,
    drawing = false,
    shown = false
  let timeout
  function watch() {
    clearTimeout(timeout)
    timeout = setTimeout(() => close('error'), 45000)
  }
  function close(result = 'closed') {
    if (stopped) return
    stopped = true
    clearTimeout(timeout)
    socket?.terminate()
    server.close()
    output.close()
    stream?.destroy()
    if (child?.exitCode === null) child.kill()
    if (temp) rmSync(temp, { recursive: true, force: true })
    status(result)
  }
  output.on('connection', (client) => {
    if (stopped || stream) return client.destroy()
    stream = client
    client.on('error', () => close('error'))
    client.on('close', () => close('error'))
    const size = width * height * 4
    // read(n) returns exactly n bytes or null until a complete frame is ready.
    client.on('readable', () => {
      let frame
      while ((frame = client.read(size)) !== null) {
        if (frame.length !== size || stopped) return
        watch()
        if (drawing) continue
        drawing = true
        present(frame, width, height)
      }
    })
  })
  output.on('error', () => close('error'))
  server.on('error', () => close('error'))
  server.on('listening', () => {
    if (stopped) return server.close()
    try {
      temp = mkdtempSync(join(tmpdir(), 'vb-'))
      const url = 'ws://127.0.0.1:' + server.address().port + path
      const script = join(temp, 'ride.js')
      const pipe = join(temp, 'frames')
      symlinkSync(join(dir, '_assets'), join(temp, '_assets'), 'dir')
      writeFileSync(
        script,
        'globalThis.rideSocket=' +
          JSON.stringify(url) +
          ';\n' +
          readFileSync(join(dir, 'sample.js'), 'utf8'),
      )
      output.listen(pipe, () => {
        if (stopped) return output.close()
        child = spawn(
          join(dir, 'virtualbike-renderer'),
          [
            '--script',
            script,
            '--live',
            '--size',
            width + 'x' + height,
            '--frames',
            '2147483647',
            '--timeout',
            'Infinity',
          ],
          { cwd: dir, stdio: 'inherit', env: { ...process.env, VB_PRESENT: pipe } },
        )
        child.once('error', () => close('error'))
        child.once('exit', () => close('error'))
      })
    } catch (err) {
      console.error(err)
      close('error')
    }
  })
  server.on('connection', (ws) => {
    if (stopped || socket) return ws.terminate()
    socket = ws
    socket.on('error', () => close('error'))
    socket.on('close', () => close('error'))
    socket.on('message', (data) => {
      const value = data.toString()
      if (value === 'next') waiting = false
      if (value === 'hybrid' || value === 'raster' || value.startsWith('tile:')) status(value)
    })
    status('ready')
  })
  watch()
  status('starting')
  return {
    close,
    presented() {
      if (!drawing) return
      drawing = false
      if (!shown) status('rendered')
      shown = true
    },
    send(packet) {
      if (socket?.readyState !== 1) return
      if (!packet.road && packet.tile === undefined) {
        if (waiting || drawing) return
        waiting = true
      }
      socket.send(JSON.stringify(packet))
    },
  }
}
