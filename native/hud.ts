import * as T from 'three/webgpu'
import { sample } from '../src/world.ts'
import type { Session } from './session.ts'

// A GPU overlay works in the Linux window and in offscreen captures.
export function hud() {
  // A second Scene would replace ThreeRT's current world and invalidate its ray cache.
  const scene = new T.Group()
  const camera = new T.OrthographicCamera(-1, 1, 1, -1, 0, 2)
  camera.position.z = 1
  const canvas = document.createElement('canvas')
  canvas.width = 1280
  canvas.height = 104
  const g = canvas.getContext('2d')!
  const texture = new T.CanvasTexture(canvas)
  texture.colorSpace = T.SRGBColorSpace
  texture.generateMipmaps = false
  texture.minFilter = T.LinearFilter
  const plane = new T.Mesh(
    new T.PlaneGeometry(2, 2),
    new T.MeshBasicMaterial({
      map: texture,
      transparent: true,
      depthWrite: false,
      depthTest: false,
      toneMapped: false,
    }),
  )
  scene.add(plane)
  let profileFor: Session | undefined
  let profile: number[] = []
  let last = ''
  function draw(session: Session, mode: string) {
    plane.scale.y = ((canvas.height / canvas.width) * innerWidth) / innerHeight
    plane.position.y = 1 - plane.scale.y
    const { ride, watts } = session
    const { route, distance, speed } = ride
    if (profileFor !== session) {
      profileFor = session
      const heights = Array.from(
        { length: 184 },
        (_, i) => sample(route, (route.length * i) / 183).y,
      )
      const min = Math.min(...heights)
      const range = Math.max(10, Math.max(...heights) - min)
      profile = heights.map((y) => Math.round(4 + ((y - min) * 30) / range))
    }
    const p = sample(route, distance)
    const info = [
      [(speed * 3.6).toFixed(1), 'KM/H'],
      [String(watts), 'WATTS'],
      [p.grade.toFixed(1) + '%', 'GRADE'],
      [(distance / 1000).toFixed(2), 'KM'],
    ]
    const state = session.finished
      ? session.frame
        ? 'FINISH'
        : 'FINISH   R  RESTART'
      : session.paused
        ? 'PAUSED   SPACE  RESUME'
        : mode
    const key = route.name + state + info.join()
    if (key === last) return
    last = key
    g.clearRect(0, 0, 1280, 104)
    g.fillStyle = 'rgba(9,19,26,0.89)'
    g.fillRect(24, 18, 630, 72)
    g.fillRect(895, 18, 361, 72)
    g.fillRect(670, 18, 209, 72)
    g.fillStyle = '#c2ff47'
    g.fillRect(24, 18, 5, 72)
    function text(s: string, x: number, y: number, px: number, color = '#ffffff') {
      g.fillStyle = color
      g.font = 'bold ' + px + 'px sans-serif'
      g.fillText(s, x, y)
    }
    for (const [i, [value, label]] of info.entries()) {
      text(value, 50 + 151 * i, 59, 36, i === 1 ? '#c2ff47' : '#ffffff')
      text(label, 51 + 151 * i, 78, 13, '#bbced3')
    }
    if (session.paused && !session.frame) {
      text('N  ROUTE     C  CAMERA', 683, 43, 14)
      text('F6  RT          R  RESTART', 683, 68, 14)
    } else {
      const marker = Math.round((183 * distance) / route.length)
      for (let i = 0; i < profile.length; i++) {
        g.fillStyle = i <= marker ? '#c2ff47' : '#68828b'
        g.fillRect(683 + i, 61 - profile[i], 1, profile[i])
      }
      g.fillStyle = '#ffffff'
      g.fillRect(683 + marker, 27, 2, 34)
      text(Math.round(p.y) + ' M', 683, 79, 13)
      text('ELEVATION', 789, 79, 13, '#bbced3')
    }
    text(route.name.slice(0, 30), 915, 50, 20)
    text(state, 915, 74, 14, '#c2ff47')
    text((route.length / 1000).toFixed(1) + ' KM', 1157, 74, 14, '#bbced3')
    g.fillStyle = '#c2ff47'
    g.fillRect(895, 87, (361 * distance) / route.length, 3)
    texture.needsUpdate = true
  }
  return { scene, camera, draw }
}
