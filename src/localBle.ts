// Each local device owns its stream and heartbeat. Closing a monitor must leave
// trainer telemetry and slope control running.
type Packet = {
  id?: string
  ready?: boolean
  control?: boolean
  erg?: boolean
  warning?: string
  error?: string
  cps?: number[]
  data?: number[]
  reply?: number[]
  heart?: number[]
}
type Send = (cmd?: BufferSource) => Promise<void>

export async function localStream(
  sensor: 'trainer' | 'heart',
  id: string,
  controller: AbortController,
  receive: (packet: Packet, send: Send) => void,
  lost: (reason: string) => void,
) {
  const options = { headers: { 'X-VirtualBike': '1' }, method: 'POST', signal: controller.signal }
  const suffix = sensor === 'heart' ? '&sensor=heart' : ''
  const response = await fetch('/api/ble/ride?id=' + encodeURIComponent(id) + suffix, options)
  if (!response.ok || !response.body)
    throw Error(
      sensor === 'heart'
        ? 'Heart rate monitor unavailable. Scan again.'
        : 'Trainer unavailable. Try scanning again.',
    )
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
  let session = '',
    buffer = '',
    ready = false
  const send: Send = async (cmd) => {
    const data = cmd ? '&cmd=' + Array.from(cmd as Uint8Array).join(',') : ''
    const r = await fetch('/api/ble/send?id=' + session + suffix + data, options)
    if (!r.ok) throw Error('The local Bluetooth service closed the connection. Scan again.')
  }
  const heartbeat = setInterval(() => {
    if (session) send().catch(() => controller.abort())
  }, 2400)
  controller.signal.addEventListener('abort', () => clearInterval(heartbeat), { once: true })
  async function read() {
    const { done, value } = await reader.read()
    if (done) throw Error('The local Bluetooth service closed the connection. Scan again.')
    if (controller.signal.aborted) return
    buffer += value
    const lines = buffer.split('\n')
    buffer = lines.pop()!
    for (const line of lines) {
      const msg: Packet = JSON.parse(line)
      if (msg.id) session = msg.id
      if (msg.error) throw Error(msg.error)
      receive(msg, send)
      if (msg.ready) ready = true
    }
  }
  try {
    while (!ready && !controller.signal.aborted) await read()
  } catch (err) {
    controller.abort()
    throw err
  }
  void (async () => {
    try {
      while (!controller.signal.aborted) await read()
    } catch (err) {
      lost(err instanceof Error ? err.message : String(err))
    } finally {
      controller.abort()
    }
  })()
}
