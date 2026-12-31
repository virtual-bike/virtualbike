import * as T from 'three'
import type { Look } from './film.ts'

export type NativeFrame = { draw: () => void; width: number; height: number }

export function desktopPresentation(
  canvas: HTMLCanvasElement,
  renderer: T.WebGLRenderer,
  weather: T.Vector4,
  look: () => Look,
  show: (frame?: NativeFrame) => void,
) {
  // Present native pixels in the existing ride canvas, so TV capture, photos
  // and the DOM controls share the same view. Only the blit uses WebGL.
  const display = window.rideDisplay

  if (display?.present) {
    let image: T.DataTexture | undefined
    const crop = new T.Vector2(1, 1)
    const plane = new T.Mesh(
      new T.PlaneGeometry(2, 2),
      new T.ShaderMaterial({
        uniforms: {
          frame: { value: null as T.DataTexture | null },
          crop: { value: crop },
          style: { value: 0 },
          rain: { value: 0 },
          time: { value: 0 },
        },
        vertexShader:
          'uniform vec2 crop; varying vec2 v; void main(){ v = (uv-0.5)*crop+0.5; gl_Position = vec4(position.xy,0.,1.); }',
        fragmentShader: `
        uniform sampler2D frame;
        varying vec2 v;
        uniform float style, rain, time;
        void main(){
          vec3 rgb=texture2D(frame,v).rgb;
          if(style==1.) rgb=(rgb-.42)*1.045+.42+vec3(.009,.003,-.006);
          if(style==2.) rgb=mix(rgb,vec3(dot(rgb,vec3(.2126,.7152,.0722))),.12);
          if(rain>0.){
            vec2 q=vec2(v.x+v.y*.09,v.y+time*1.32)*vec2(410.,20.);
            vec2 cell=floor(q);
            float id=fract(sin(dot(cell,vec2(127.1,311.7)))*43758.54);
            vec2 f=fract(q)-.5;
            float streak=max(0.,1.-abs(f.x)*4.)*max(0.,1.-abs(f.y)*3.);
            rgb+=.28*streak*step(1.-rain*.095,id);
          }
          gl_FragColor=vec4(rgb,1.);
        }`,
        depthTest: false,
        depthWrite: false,
      }),
    )
    plane.frustumCulled = false
    const screen = new T.OrthographicCamera()
    display.present((pixels, width, height) => {
      if (pixels.length !== width * height * 4) return
      const uniforms = plane.material.uniforms
      const previous = image
      if (!image || image.image.width !== width || image.image.height !== height) {
        image?.dispose()
        image = new T.DataTexture(null, width, height)
        image.flipY = true
        image.magFilter = image.minFilter = T.LinearFilter
        uniforms.frame.value = image
      }
      image.image.data = pixels
      image.needsUpdate = true
      uniforms.style.value = look() === 'Cinema' ? 1 : look() === 'Natural' ? 2 : 0
      uniforms.rain.value = weather.w
      uniforms.time.value = performance.now() / 1000
      if (previous !== image) {
        canvas.dataset.resolution = width + 'x' + height
        show({
          width,
          height,
          draw: () => {
            const ratio = (canvas.width * height) / (Math.max(canvas.height, 1) * width)
            crop.set(Math.min(1, ratio), Math.min(1, 1 / ratio))
            renderer.render(plane, screen)
          },
        })
      } else renderer.render(plane, screen)
    })
    display.listen((state) => {
      if ((state === 'closed' || state === 'error') && image) {
        image.dispose()
        image = undefined
        plane.material.uniforms.frame.value = null
        delete canvas.dataset.resolution
        show()
      }
    })
  }
}
