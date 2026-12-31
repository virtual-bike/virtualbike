import { photoreal } from './photoreal.ts'
import * as T from 'three'

// Keep the lighter material available for devices with limited GPU resources.
export const scannedPavement =
  new URLSearchParams(globalThis.location?.search).get('pavement') !== 'off'

// Normal and ARM channels are linear data. Share the maps across route chunks.
let maps: { normalMap: T.Texture; roughnessMap: T.Texture } | undefined
function channel(name: string) {
  const map = new T.TextureLoader().load('/art/asphalt_01_' + name + '.jpg')
  map.wrapS = map.wrapT = T.RepeatWrapping
  map.repeat.setScalar(0.25)
  map.anisotropy = 8
  return map
}

export function scannedMaterial(map: T.Texture) {
  maps ??= { normalMap: channel('nor_gl'), roughnessMap: channel('arm') }
  return new T.MeshStandardMaterial({
    map,
    ...maps,
    normalScale: new T.Vector2(0.68, 0.68),
    side: T.DoubleSide,
  })
}

// p is local to the road chunk. Use continuous ride metres for the wear
// patterns. The scanned colour and material maps all repeat every 4 m.
export const weathering = `
 vec2 roadM=vec2(p.x,p.y+stationOrigin);
 float scaleAA=max(fwidth(p.x),.002);
 float patchGrain=texture2D(aggregate,p/vec2(1.5,3.)).g;
 float mottled=noise2d(roadM*vec2(.64,.26));
 float fleck=noise2d(roadM*vec2(4.,2.));
 float border=.12+.21*mottled+.16*fleck+.22*(grit-.19);
 float dirt=(1.-smoothstep(.02,border,edge))*(1.-roadProfile.y);
 float wearTrack=exp(-pow(abs(track)*2.55,2.));
 float stain=noise2d(roadM*vec2(.31,.045));
 // Broken, wandering lengthwise seal and a staggered transverse joint.
 float waviness=.095*(fleck-.5)+.041*(noise2d(roadM*16.)-.5);
 float lineShift=(noise2d(vec2(19.,roadM.y*.037))-.5)*3.8;
 float seam=abs(p.x-lineShift-.68*noise2d(vec2(3.,roadM.y*.28))-waviness);
 seam+=.25*(1.-smoothstep(.28,.49,noise2d(vec2(4.,roadM.y*.095))));
 float joint=abs(mod(roadM.y+1.1+.43*noise2d(roadM*1.3)+waviness,9.6)-4.8);
 float gap=min(seam,mix(2.,joint,smoothstep(.22,.45,mottled)));
 float crack=(1.-smoothstep(.004,.017+scaleAA,gap))*
   smoothstep(.23,.53,stain+.22*fleck)*(1.-smoothstep(.025,.12,scaleAA));
 // A repaired utility cut with chipped edges, offset along the route.
 float block=floor(roadM.y/23.);
 float lateral=(hash2(vec2(block,5.))-.5)*w*1.25;
 float patchDist=max(abs(p.x-lateral)-.28-.61*hash2(vec2(block,12.)),
   abs(mod(roadM.y,23.)-6.-10.*hash2(vec2(block,8.)))-.68-1.65*hash2(vec2(block,13.)));
 patchDist+=.08*(fleck-.5)+.16*(patchGrain-.2)+.13*(noise2d(p*4.5)-.5);
 float repair=(1.-smoothstep(-.012,.012+scaleAA,patchDist))*step(.38,hash2(vec2(block,7.)));
 float lip=1.-smoothstep(.005,.027+scaleAA,abs(patchDist));
 float age=1.-roadProfile.y;
 vec3 mineral=mix(vec3(.83,.93,1.09),vec3(.99,.98,.97),stain);
 vec3 mixTar=min(vec3(.32),vec3(.012+coarse*.84+grain*.31+grit*.052));
 mixTar*=mineral*(.8+.31*mottled+.33*patchGrain+.16*fleck);
 mixTar*=.88-.22*wearTrack+.14*stain;
 mixTar=mix(mixTar,vec3(.025,.028,.032)+grain*.39,repair*.57);
 mixTar*=1.-.72*crack-.26*lip*repair;
 base=mix(base,mixTar,age);
 base=mix(base,vec3(.19,.129,.074)*(.45+2.1*grit),dirt*.86);
`

export const roughness = `
 #include <roughnessmap_fragment>
 roughnessFactor=clamp(roughnessFactor+.15-${photoreal ? '.085' : '.24'}*wearTrack-.1*repair+.13*dirt,.38,.98);
 roughnessFactor=mix(roughnessFactor,.22+.19*fleck,weather.z*.9);
`
