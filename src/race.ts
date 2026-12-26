import { jerseys } from './group.ts'
import { t } from './i18n.ts'
import { raceCourse, raceCourses, type Racer, type RaceState } from './race-course.ts'
import type { Course } from './world.ts'

type Hooks = {
  profile: () => { kg: number; trainer: boolean }
  reading: (countdown: boolean) => { watts: number; rpm: number; paused: boolean }
  prepare: (course: Course) => void
  update: (me: Racer, state: RaceState) => void
  stop: (reason?: string) => void
  time: (seconds: number) => string
}
const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
const input = (id: string) => el<HTMLInputElement>(id)
const button = (id: string) => el<HTMLButtonElement>(id)
const local = (url: URL) => ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)

function serverURL(value: string) {
  const url = new URL(value)
  if (
    !(url.protocol === 'https:' || (url.protocol === 'http:' && local(url))) ||
    url.username ||
    url.password ||
    url.pathname !== '/' ||
    url.search ||
    url.hash
  )
    throw Error()
  return url
}

// A user can configure a third-party host. Bound the clock, rider array and
// geometry inputs before feeding them to the activity logger and renderer.
function validState(s: RaceState) {
  const bounded = (n: number, max: number) => Number.isFinite(n) && n >= 0 && n <= max
  return (
    typeof s.course === 'string' &&
    Object.hasOwn(raceCourses, s.course) &&
    Number.isSafeInteger(s.revision) &&
    s.revision >= 0 &&
    /^[A-Z2-9]{6}$/.test(s.code) &&
    (s.elapsed === null || bounded(s.elapsed + 10, 43211)) &&
    Array.isArray(s.riders) &&
    s.riders.length <= 4 &&
    new Set(s.riders.map((p) => p.slot)).size === s.riders.length &&
    s.riders.every(
      (p) =>
        Number.isInteger(p.slot) &&
        bounded(p.slot, 3) &&
        typeof p.name === 'string' &&
        p.name.length <= 24 &&
        bounded(p.distance, 100000) &&
        bounded(p.speed, 32) &&
        bounded(p.gain, 100000) &&
        bounded(p.work, 2e8) &&
        bounded(p.rpm, 260) &&
        bounded(p.watts, 4000) &&
        (p.finish === null || bounded(p.finish, s.elapsed ?? 0)),
    )
  )
}

export function raceClient(hooks: Hooks) {
  const dialog = el<HTMLDialogElement>('raceDialog')
  const course = el<HTMLSelectElement>('raceCourse')
  for (const [id, title] of Object.entries(raceCourses)) course.add(new Option(title, id))
  const name = input('raceName'),
    code = input('joinCode'),
    server = input('raceServer')
  const ready = button('readyRace'),
    start = button('startRace')
  const invite = input('invite'),
    error = el('raceError')
  const setup = el('raceSetup'),
    room = el('raceRoom'),
    board = el('raceBoard'),
    clock = el('countdown')
  let socket: WebSocket | undefined
  let consent = false,
    changing = false
  let slot = -1,
    state: RaceState | undefined,
    route: Course | undefined
  let timeout = 0,
    interval = 0,
    trainer = false,
    prepared = false
  const mine = () => state?.riders.find((p) => p.slot === slot)
  const send = (msg: object) => {
    if (socket?.readyState === WebSocket.OPEN && socket.bufferedAmount < 4096)
      socket.send(JSON.stringify(msg))
  }
  function busy(value: boolean) {
    for (const b of setup.querySelectorAll('button,input,select'))
      (b as HTMLInputElement).disabled = value
  }
  function close(reason?: string) {
    clearTimeout(timeout)
    clearInterval(interval)
    socket?.close()
    socket = undefined
    state = route = undefined
    slot = -1
    changing = false
    consent = false
    board.hidden = clock.hidden = room.hidden = true
    setup.hidden = false
    busy(false)
    if (prepared) {
      prepared = false
      hooks.stop(reason)
    }
    if (!reason && location.hash.startsWith('#race='))
      history.replaceState(null, '', location.pathname + location.search)
    if (reason && dialog.open) error.textContent = t(reason)
    else dialog.close()
  }
  function open() {
    name.value = localStorage.getItem('raceName') || ''
    const invited = new URLSearchParams(location.hash.slice(1)).get('race')
    code.value = invited || ''
    button('createRace').hidden = !!invited
    button('joinRace').className = invited ? 'primary' : 'outline'
    server.value =
      (invited
        ? location.origin
        : localStorage.getItem('raceServer') || import.meta.env.VITE_RACE_SERVER) || location.origin
    el<HTMLDetailsElement>('raceOptions').open = server.value !== location.origin
    el('raceSource').textContent = hooks.profile().trainer
      ? t('Trainer paired')
      : t('Simulator · Pair a trainer before joining to use real power.')
    error.textContent = ''
    dialog.showModal()
    name.focus()
  }
  function standings(s: RaceState, me: Racer, lobby: boolean) {
    const rows = s.riders.map((p, i) => {
      const row = document.createElement('div')
      row.className = 'racer' + (p === me ? ' mine' : '')
      const dot = document.createElement('i')
      dot.style.background = p === me ? 'var(--acid)' : jerseys[p.slot < slot ? p.slot : p.slot - 1]
      const label = document.createElement('b'),
        status = document.createElement('span')
      label.textContent = p.name
      if (lobby) {
        status.textContent = [
          p.slot === s.host ? t('Host') : '',
          t(p.trainer ? 'Trainer' : 'Simulator'),
          t(p.ready ? 'Ready' : 'Waiting'),
        ]
          .filter(Boolean)
          .join(' · ')
      } else {
        row.append(String(i + 1))
        const gap = Math.round(p.distance - me.distance)
        status.textContent =
          p.finish !== null
            ? hooks.time(p.finish)
            : p.left
              ? t('DNF')
              : p.paused
                ? t('Paused')
                : p === me
                  ? Math.round(p.watts) + ' W'
                  : (gap > 0 ? '+' : '') + gap + ' m'
      }
      row.append(dot, label, status)
      return row
    })
    const target = lobby ? el('roster') : board
    target.replaceChildren(...rows)
  }
  function render(s: RaceState) {
    state = s
    const me = mine()
    if (!me) return close('Lost connection to the race.')
    setup.hidden = true
    room.hidden = s.elapsed !== null
    clock.hidden = s.elapsed === null || s.elapsed >= 0
    if (s.elapsed === null) {
      if (prepared) {
        prepared = false
        hooks.stop()
      }
      el('hostCourse').hidden = slot !== s.host
      el('roomCourse').hidden = slot === s.host
      el('roomCourse').textContent = raceCourses[s.course]
      if (!changing) course.value = s.course
      course.disabled = changing
      el('roomCode').textContent = s.code
      invite.value = server.value + '/#race=' + s.code
      el('localInvite').hidden = !local(new URL(server.value))
      standings(s, me, true)
      ready.disabled = changing || !route
      ready.textContent = t(me.ready ? 'Cancel ready' : 'Ready')
      start.hidden = slot !== s.host
      start.disabled = changing || s.riders.length < 2 || !s.riders.every((p) => p.ready)
      el('roomTip').textContent = t(
        changing || !route
          ? 'Loading course…'
          : s.riders.length < 2
            ? 'Invite up to three friends.'
            : !me.ready
              ? 'Ready when you are.'
              : start.hidden
                ? 'Waiting for the host.'
                : start.disabled
                  ? 'Wait for all riders to be ready.'
                  : 'Everyone is ready.',
      )
      return
    }
    if (!route || !me.ready || !consent) return close('Could not load the race course.')
    if (!prepared) {
      prepared = true
      hooks.prepare(route)
    }
    if (s.elapsed < 0) {
      clock.textContent = String(Math.ceil(-s.elapsed))
      return
    }
    if (dialog.open) dialog.close()
    board.hidden = false
    standings(s, me, false)
    hooks.update(me, s)
  }
  function power() {
    if (!state || state.elapsed === null) return
    if (trainer !== hooks.profile().trainer)
      return close('Power source changed. You left the race.')
    const sample = hooks.reading(state.elapsed < 0)
    send({ type: 'power', ...sample })
  }
  function connect(join: boolean) {
    error.textContent = ''
    if (!name.value.trim()) {
      error.textContent = t('Enter a name of up to 24 characters.')
      name.focus()
      return
    }
    const key = code.value.trim().toUpperCase()
    if (join && !/^[A-Z2-9]{6}$/.test(key)) {
      error.textContent = t('Enter a six-character room code.')
      return
    }
    let url: URL, ws: WebSocket
    try {
      url = serverURL(server.value.trim())
      server.value = url.origin
      ws = new WebSocket((url.protocol === 'https:' ? 'wss://' : 'ws://') + url.host + '/race')
    } catch {
      el<HTMLDetailsElement>('raceOptions').open = true
      error.textContent = t('Enter an HTTPS server address or localhost.')
      return
    }
    socket = ws
    const profile = hooks.profile()
    trainer = profile.trainer
    busy(true)
    error.textContent = t('Connecting…')
    function watch(ms: number) {
      clearTimeout(timeout)
      timeout = window.setTimeout(() => close('Lost connection to the race.'), ms)
    }
    watch(45000)
    ws.onopen = () => {
      if (socket === ws)
        send({
          ...(join ? { type: 'join', code: key } : { type: 'create', course: 'sprint' }),
          name: name.value.trim(),
          ...profile,
        })
    }
    ws.onclose = () => {
      if (socket === ws) close('Lost connection to the race.')
    }
    ws.onmessage = async (event) => {
      if (socket !== ws) return
      try {
        const msg = JSON.parse(event.data)
        if (msg.error) {
          if (typeof msg.error !== 'string') throw Error()
          if (!state) return close(msg.error)
          changing = false
          render(state)
          error.textContent = t(msg.error)
        } else if (msg.slot !== undefined) {
          if (slot !== -1 || !Number.isInteger(msg.slot) || msg.slot < 0 || msg.slot > 3)
            throw Error()
          error.textContent = ''
          slot = msg.slot
          invite.hidden = true
          button('copyInvite').textContent = t('Copy invite link')
          localStorage.setItem('raceName', name.value.trim())
          localStorage.setItem('raceServer', url.origin)
          interval = window.setInterval(power, 200)
        } else if (msg.state) {
          const s: RaceState = msg.state
          if (
            !validState(s) ||
            (state?.elapsed != null &&
              state.elapsed >= 0 &&
              (s.elapsed === null || s.elapsed < state.elapsed))
          )
            throw Error()
          if (s.elapsed === null) clearTimeout(timeout)
          else watch(5000)
          if (state?.revision === s.revision) {
            if (state.course !== s.course) throw Error()
            return render(s)
          }
          if (s.elapsed !== null) throw Error()
          changing = consent = false
          route = undefined
          error.textContent = ''
          render(s)
          const current = () => socket === ws && state?.revision === s.revision
          try {
            const loaded = await raceCourse(s.course)
            if (!current() || !state) return
            route = loaded
            render(state)
          } catch {
            if (current()) close('Could not load the race course.')
          }
        }
      } catch {
        if (socket === ws) close('Could not load the race course.')
      }
    }
  }
  button('createRace').onclick = () => connect(false)
  button('joinRace').onclick = () => connect(true)
  button('copyInvite').onclick = async () => {
    try {
      await navigator.clipboard.writeText(invite.value)
      button('copyInvite').textContent = t('Link copied')
    } catch {
      invite.hidden = false
      invite.select()
    }
  }
  course.onchange = () => {
    if (!state || state.host !== slot || state.elapsed !== null || course.value === state.course)
      return
    changing = true
    error.textContent = ''
    send({ type: 'course', course: course.value })
    render(state)
  }
  ready.onclick = () => {
    consent = !mine()?.ready
    send({ type: 'ready', ready: consent, revision: state?.revision })
  }
  start.onclick = () => send({ type: 'start' })
  button('leaveRace').onclick = button('raceClose').onclick = () => close()
  dialog.oncancel = (e) => {
    e.preventDefault()
    close()
  }
  window.addEventListener('pagehide', () => close())
  return {
    open,
    close,
    get active() {
      return !!socket
    },
    get dialogOpen() {
      return dialog.open
    },
  }
}
