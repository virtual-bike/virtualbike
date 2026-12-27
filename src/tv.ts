import styles from './tv.css?inline'
import { bindLabels, language, t } from './i18n.ts'
import { drawCues, type Cue } from './coach.ts'

type Readout = {
  status: string
  watts: string
  speed: string
  cadence: string
  grade: string
  time: string
  distance: string
  progress: number
  credit: string
  cues: Cue[]
}

export function tvDisplay(
  canvas: HTMLCanvasElement,
  read: () => Readout,
  redraw: () => void,
  toggleRide: () => void,
  notify: (message: string) => void,
) {
  let current:
    { signal: AbortSignal; win: Window; update: () => void; close: () => void } | undefined
  const button = document.getElementById('tv')!
  const supportsWindow = typeof canvas.captureStream === 'function'

  function open(separate: boolean, enterFullscreen = true) {
    if (current) return current.win.focus()
    const target = separate ? window.open('', '_blank', 'popup,width=1120,height=630') : window
    if (!target) throw Error('Allow pop-ups for VirtualBike, or choose Mirror this window.')
    const win = target
    const doc = win.document
    const view = doc.createElement('div')
    view.className = 'tv-view'
    view.innerHTML = `
      <div class="tv-clock"><span data-stat="status"></span><span data-stat="time"></span></div>
      <div class="tv-credit" data-stat="credit"></div>
      <div class="tv-controls">
        ${separate ? '' : '<button id="tvRide"></button>'}
        <button id="tvFull">Fullscreen</button>
        <button id="tvExit">Exit TV</button>
      </div>
      <div class="tv-coach" translate="no" hidden></div>
      <div class="tv-stats">
        <div>Power<div><b data-stat="watts"></b> W</div></div>
        <div>Speed<div><b data-stat="speed"></b> km/h</div></div>
        <div>Cadence<div><b data-stat="cadence"></b> rpm</div></div>
        <div>Grade<div><b data-stat="grade"></b></div></div>
        <div>Distance<div><b data-stat="distance"></b> km</div></div>
        <div class="tv-progress"></div>
      </div>`
    const refresh = bindLabels(view)
    let locale = ''
    const style = doc.createElement('style')
    style.textContent = styles
    view.append(style)
    const full = view.querySelector<HTMLButtonElement>('#tvFull')!
    const ride = view.querySelector<HTMLButtonElement>('#tvRide')
    const progress = view.querySelector<HTMLElement>('.tv-progress')!
    const coach = view.querySelector<HTMLElement>('.tv-coach')!
    const stats = view.querySelectorAll<HTMLElement>('[data-stat]')
    const events = new AbortController()
    const options = { signal: events.signal }
    let stream: MediaStream | undefined
    let timer = 0
    const alreadyFull = !!doc.fullscreenElement
    function leaveFullscreen() {
      if (!alreadyFull && doc.fullscreenElement) void doc.exitFullscreen().catch(() => {})
    }
    function update() {
      if (win.closed) return close()
      if (locale !== language) {
        locale = language
        if (separate) {
          doc.documentElement.lang = language
          doc.title = t('VirtualBike TV')
        }
        refresh()
        fullscreenChanged()
      }
      const values = read()
      stats.forEach((el) => {
        const value =
          el.dataset.stat === 'status'
            ? t(values.status)
            : values[el.dataset.stat as keyof Omit<Readout, 'cues'>]
        if (el.textContent !== value) el.textContent = String(value)
      })
      drawCues(coach, values.cues)
      progress.style.transform = 'scaleX(' + values.progress + ')'
      if (ride) {
        const label =
          values.status === 'Riding'
            ? 'Pause'
            : values.status === 'Paused'
              ? 'Resume'
              : 'Start ride'
        if (ride.textContent !== t(label)) ride.textContent = t(label)
        view.classList.toggle('tv-stopped', values.status !== 'Riding')
      }
    }
    function close() {
      if (events.signal.aborted) return
      events.abort()
      window.clearTimeout(timer)
      stream?.getTracks().forEach((track) => track.stop())
      view.remove()
      if (separate) {
        if (!win.closed) win.close()
      } else {
        doc.body.classList.remove('tv-mirror')
        leaveFullscreen()
      }
      button.classList.remove('active')
      current = undefined
    }
    function reveal() {
      view.classList.remove('tv-idle')
      window.clearTimeout(timer)
      timer = window.setTimeout(() => view.classList.add('tv-idle'), 3200)
    }
    function fullscreenChanged() {
      full.textContent = t(doc.fullscreenElement ? 'Windowed' : 'Fullscreen')
    }
    async function fullscreen() {
      try {
        if (doc.fullscreenElement) await doc.exitFullscreen()
        else {
          await doc.documentElement.requestFullscreen()
          // The rider can exit the TV layout while macOS is still entering fullscreen.
          if (events.signal.aborted && !separate) leaveFullscreen()
        }
      } catch {
        if (!events.signal.aborted) notify('Fullscreen unavailable. Use the Mac window controls.')
      }
    }
    full.hidden = !doc.fullscreenEnabled
    full.onclick = fullscreen
    fullscreenChanged()
    doc.addEventListener('fullscreenchange', fullscreenChanged, options)
    view.querySelector<HTMLButtonElement>('#tvExit')!.onclick = close
    if (ride) ride.onclick = toggleRide
    doc.addEventListener('pointermove', reveal, options)
    doc.addEventListener('pointerdown', reveal, options)
    doc.addEventListener('keydown', reveal, options)
    window.addEventListener('pagehide', close, options)
    if (separate) {
      doc.body.style.cssText = 'margin:0;background:#0b1416'
      win.addEventListener('pagehide', close, options)
      // Only the rendered scene crosses windows. Leave the trainer, dialogs and history on the Mac.
      const video = doc.createElement('video')
      video.muted = true
      video.playsInline = true
      view.prepend(video)
      try {
        stream = canvas.captureStream(30)
        video.srcObject = stream
        stream.getVideoTracks()[0].addEventListener('ended', close, options)
      } catch {
        close()
        throw Error('This browser cannot share the 3D view. Choose Mirror this window.')
      }
      void video.play().catch(() => {
        if (events.signal.aborted) return
        close()
        notify('TV playback blocked. Choose Mirror this window.')
      })
      // A paused scene skips unchanged frames, so request an initial frame for the TV.
      redraw()
    } else {
      doc.body.classList.add('tv-mirror')
      if (enterFullscreen && doc.fullscreenEnabled && !doc.fullscreenElement) void fullscreen()
    }
    doc.body.append(view)
    button.classList.add('active')
    current = { signal: events.signal, win, update, close }
    reveal()
    update()
  }

  return {
    supportsWindow,
    get signal() {
      return current?.signal
    },
    get active() {
      return !!current
    },
    get mirrored() {
      return current?.win === window
    },
    open,
    update: () => current?.update(),
    close: () => current?.close(),
  }
}
