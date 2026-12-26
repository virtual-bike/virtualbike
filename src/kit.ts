import * as T from 'three'

const { smoothstep: smooth, lerp: mix } = T.MathUtils
// Mesh islands in the shipped tevy LOD0, including vertices duplicated at
// texture seams. Keep the source file untouched and retain the original UVs.
const Face = 0,
  Arm = 1,
  Leg = 2,
  Bib = 3,
  Shoe = 4,
  Jersey = 5,
  Helmet = 6,
  Hair = 7
const islands = [
  [120, Bib],
  [2364, Face],
  [5058, Arm],
  [5876, Leg],
  [6491, Face],
  [8600, Shoe],
  [11078, Bib],
  [15077, Jersey],
  [17042, Helmet],
  [19134, Hair],
  [19546, Face],
  [19657, Arm],
  [19661, Leg],
  [19664, Shoe],
  [19712, Bib],
  [19727, Jersey],
  [19736, Helmet],
  [19748, Hair],
]
function clothingMap(count: number) {
  if (count !== islands.at(-1)![0]) throw Error('Expected cyclist LOD0 geometry')
  const parts = new Uint8Array(count)
  let from = 0
  for (const [to, id] of islands) {
    parts.fill(id, from, to)
    from = to
  }
  return parts
}

export function dress(mesh: T.SkinnedMesh, head: T.Object3D) {
  const g = mesh.geometry
  const { position, skinIndex, skinWeight } = g.attributes
  const parts = clothingMap(position.count)
  const headIndex = mesh.skeleton.bones.indexOf(head as T.Bone)
  const bind = mesh.skeleton.boneInverses[headIndex]
  const hipIndex = mesh.skeleton.bones.findIndex((b) => b.name === 'hips')
  const fromHead = bind.clone().invert()
  const fit = new Float32Array(position.count * 4)
  const point = new T.Vector3()
  // Blend towards one bone, preserving relative weights of the others.
  function pin(i: number, bone: number, amount: number) {
    if (amount <= 0) return
    let slot = 0
    for (let j = 0; j < 4; j++) {
      if (skinIndex.getComponent(i, j) === bone) {
        slot = j
        break
      }
      if (skinWeight.getComponent(i, j) < skinWeight.getComponent(i, slot)) slot = j
    }
    skinIndex.setComponent(i, slot, bone)
    for (let j = 0; j < 4; j++)
      skinWeight.setComponent(i, j, mix(skinWeight.getComponent(i, j), +(j === slot), amount))
  }
  const idx = g.index!.array
  const triangles: number[] = []
  for (let i = 0; i < idx.length; i += 3) {
    if (parts[idx[i]] !== Helmet) triangles.push(idx[i], idx[i + 1], idx[i + 2])
  }
  g.setIndex(triangles)

  for (let i = 0; i < position.count; i++) {
    point.fromBufferAttribute(position, i).applyMatrix4(bind)
    const { x, y, z } = point
    const side = Math.sign(x),
      a = Math.abs(x),
      id = parts[i]
    fit.set([x, y, z, id], i * 4)
    if (id === Face && y > -0.102 && z > 0.017 && y < 0.005 && a < 0.07) {
      pin(i, headIndex, smooth(y, -0.102, -0.061) * smooth(z, 0.017, 0.057))
    }
    if ((id === Bib || id === Jersey) && y < -0.465 && y > -0.8) {
      const hem = smooth(-y, 0.465, 0.58) * (1 - smooth(-y, 0.665, 0.8))
      pin(i, hipIndex, hem * (1 - smooth(z, -0.05, 0.071)) * 0.86)
    }
    if (id === Leg && y < -1.385) {
      // Keep the cuff inside the shoe collar as the foot rotates.
      const taper = smooth(-y, 1.385, 1.433)
      point.y -= 0.036 * taper
      point.x = mix(x, 0.103 * side, 0.3 * taper)
      point.z = mix(z, 0.006, 0.26 * taper)
    }
    if ((id === Face || id === Hair) && y > 0.053) {
      point.y -= 0.027 * smooth(y, 0.053, 0.16)
    }
    if (id === Hair) {
      // Tuck loose hair underneath the retention cradle.
      const w = smooth(-z, 0.077, 0.113)
      point.z = mix(z, -0.083 + (z + 0.115) * 0.42, w)
      point.y += w * 0.74 * Math.max(0.034 - y, 0)
    }
    if (id === Jersey || id === Bib) {
      const waist = smooth(-y, 0.26, 0.43) * (1 - smooth(-y, 0.54, 0.68))
      const seat = smooth(-y, 0.48, 0.66) * (1 - smooth(-y, 0.71, 0.91))
      point.x *= 1 + waist * 0.065 - seat * 0.118
      point.z += seat * 0.014 * smooth(-z, 0, 0.1)
      if (id === Jersey) {
        const front = smooth(z, 0.04, 0.155) * (1 - smooth(a, 0.11, 0.16))
        point.z -= 0.034 * front
        const pocket =
          smooth(-y, 0.424, 0.445) * (1 - smooth(-y, 0.547, 0.581)) * smooth(-z, 0.014, 0.063)
        point.z -= 0.014 * pocket
        const belt = smooth(-y, 0.3, 0.47) * (1 - smooth(-y, 0.57, 0.615))
        point.z += 0.0034 * belt * Math.sin(158 * y + 6 * Math.sin(a * 19))
        point.z -= 0.005 * smooth(-z, 0.02, 0.1) * smooth(-y, 0.48, 0.58)
        if (a > 0.18) {
          const ease = smooth(a - y, 0.412, 0.511)
          const d = (a + y) * 0.5
          point.x += side * d * 0.112 * ease
          point.y += d * 0.112 * ease
          point.z += (z - 0.016) * 0.12 * ease
        }
      }
    }
    if (id === Arm) {
      if (a - y < 0.55) {
        point.x -= side * (a + y) * 0.043
        point.y -= (a + y) * 0.043
        point.z -= (z - 0.016) * 0.09
      }
      const strength = smooth(a - y, 0.561, 0.613) * (1 - smooth(a - y, 0.66, 0.74))
      const taper = smooth(a - y, 0.7, 0.774) * (1 - smooth(a - y, 0.83, 0.91))
      const axis = (a + y) * 0.5
      point.x += side * axis * (0.196 * strength - 0.104 * taper)
      point.y += axis * (0.196 * strength - 0.104 * taper)
      point.z += (z - 0.021) * (0.164 * strength - 0.11 * taper)
    }
    point.applyMatrix4(fromHead)
    position.setXYZ(i, point.x, point.y, point.z)
  }
  g.setAttribute('fit', new T.BufferAttribute(fit, 4))
  refineLimbs(g)
  mesh.normalizeSkinWeights()
  g.computeBoundingSphere()
  const material = mesh.material as T.MeshStandardMaterial
  material.roughnessMap = null
  material.metalnessMap = null
  material.roughness = 0.66
  material.normalScale.set(0.74, 0.74)
  material.onBeforeCompile = (shader) => {
    shader.vertexShader =
      'attribute vec4 fit;varying vec4 vFit;\n' +
      shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvFit=fit;')
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      `
    float rim=1.-clamp(dot(normal,normalize(vViewPosition)),0.,1.);
    float key=.16+.84*max(.0,dot(normal,normalize(vec3(-.75,.64,.27))));
    vec3 edging=vec3(1.,.72,.46)*.26*key*rim*rim;
    outgoingLight+=edging;
    #include <opaque_fragment>
   `,
    )
    shader.fragmentShader =
      'varying vec4 vFit;\n' +
      helpers +
      shader.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\n' + fabric)
  }
}

// Round the elbows and knees once in bind space. Split each shared edge
// only once, with the midpoint offset derived from its two tangent planes.
// Hands and shoe soles keep their original contact surfaces.
function refineLimbs(g: T.BufferGeometry) {
  const src = g.attributes,
    count = src.position.count
  const index = g.index!.array,
    edges = new Map<number, number>()
  const faces: number[] = []
  const split = (a: number, b: number) => {
    const key = Math.min(a, b) * count + Math.max(a, b)
    let i = edges.get(key)
    if (i === undefined) {
      i = count + edges.size
      edges.set(key, i)
    }
    return i
  }
  for (let i = 0; i < index.length; i += 3) {
    const a = index[i],
      b = index[i + 1],
      c = index[i + 2]
    const partId = src.fit.getW(a)
    if (partId !== Arm && partId !== Leg) {
      faces.push(a, b, c)
      continue
    }
    const ab = split(a, b),
      bc = split(b, c),
      ca = split(c, a)
    faces.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca)
  }
  const size = count + edges.size
  const attr = (key: string, n: number) => {
    const original = src[key]
    const a = new T.BufferAttribute(
      key === 'skinIndex' ? new Uint16Array(size * n) : new Float32Array(size * n),
      n,
    )
    for (let i = 0; i < count; i++)
      for (let j = 0; j < n; j++) a.setComponent(i, j, original.getComponent(i, j))
    return a
  }
  const position = attr('position', 3),
    normal = attr('normal', 3),
    uv = attr('uv', 2),
    fit = attr('fit', 4)
  const skinIndex = attr('skinIndex', 4),
    skinWeight = attr('skinWeight', 4)
  const p = new T.Vector3(),
    q = p.clone(),
    n = p.clone(),
    m = p.clone(),
    delta = p.clone()
  for (const [key, i] of edges) {
    const a = Math.floor(key / count),
      b = key % count
    for (const data of [uv, fit])
      for (let j = 0; j < data.itemSize; j++)
        data.setComponent(i, j, (data.getComponent(a, j) + data.getComponent(b, j)) * 0.5)
    p.fromBufferAttribute(position, a)
    q.fromBufferAttribute(position, b)
    n.fromBufferAttribute(normal, a)
    m.fromBufferAttribute(normal, b)
    delta.subVectors(q, p)
    p.lerp(q, 0.5)
    const lift =
      fit.getW(i) === Leg
        ? 0.125
        : 0.125 * (1 - smooth(Math.abs(fit.getX(i)) - fit.getY(i), 0.88, 0.995))
    p.addScaledVector(n, -lift * n.dot(delta)).addScaledVector(m, lift * m.dot(delta))
    position.setXYZ(i, p.x, p.y, p.z)
    n.add(m).normalize()
    normal.setXYZ(i, n.x, n.y, n.z)
    const bones = new Map<number, number>()
    for (const j of [a, b])
      for (let k = 0; k < 4; k++) {
        const bone = skinIndex.getComponent(j, k),
          weight = skinWeight.getComponent(j, k)
        if (weight) bones.set(bone, (bones.get(bone) ?? 0) + weight * 0.5)
      }
    Array.from(bones)
      .sort((l, r) => r[1] - l[1])
      .slice(0, 4)
      .forEach(([bone, weight], k) => {
        skinIndex.setComponent(i, k, bone)
        skinWeight.setComponent(i, k, weight)
      })
  }
  for (const [name, data] of Object.entries({ position, normal, uv, fit, skinIndex, skinWeight }))
    g.setAttribute(name, data)
  g.setIndex(faces)
}

const helpers = `
float band(float x,float radius){
 float w=clamp(.65*fwidth(x),.00015,.006);
 return 1.-smoothstep(radius-w,radius+w,abs(x));
}
float stitch(float d){
 return 1.-.34*band(d,.0017)+.19*band(d+.0022,.0009);
}
float mark(vec2 p){
 float x=-p.x,y=p.y;
 float right=band(x-.29-y*.58,.113);
 float left=band(x+.29+y*.58,.125);
 float tail=band(x-.604-y*.58,.091)*smoothstep(-.32,-.25,y);
 return max(max(right,left)*step(-.506+.90*abs(x),y),tail)*step(y,.34);
}
`
// The fourth channel of vFit carries the mesh island ID defined above.
const fabric = `
 float part=vFit.w;
 float x=abs(vFit.x),y=vFit.y,z=vFit.z;
 float arm=x-y;
 vec3 original=diffuseColor.rgb, ink=vec3(.009,.013,.024), pearl=vec3(.9,.868,.78), ember=vec3(1.,.079,.023);
 vec3 cloth=ink;
 if(part<.5){
   cloth=original*vec3(1.39,1.27,1.22)+vec3(.015,.006,.003);
 }else if(part<1.5){
   cloth=original*vec3(1.39,1.27,1.22)+vec3(.015,.006,.003);
   if(arm>1.0&&arm<1.184){
     cloth=mix(ink,vec3(.041,.049,.07),smoothstep(.98,1.16,arm));
     cloth=mix(cloth,pearl,band(arm-1.019,.005));
   }
 }else if(part<2.5){
   cloth=original*vec3(1.39,1.27,1.22)+vec3(.015,.006,.003);
   if(y< -1.20){
    float rib=atan(z,x-.095)*36.;
    float detail=cos(rib)*(1.-smoothstep(.75,3.,fwidth(rib)));
    cloth=pearl*stitch(y+1.238)*(1.+.052*detail);
    cloth=mix(cloth,ink,band(y+1.237,.008)+band(y+1.254,.003));
    cloth=mix(cloth,ember,band(y+1.219,.004));
   }
 }else if(part<3.5){
   float panel=x+.022*sin(7.*(y+.78))-.135;
   cloth=mix(ink,vec3(.024,.031,.045),smoothstep(-.004,.005,panel))*stitch(panel);

   if(y<-.947)cloth=ink;
   cloth=mix(cloth,vec3(.24,.26,.27),band(y+.956,.0018));
   if(x>.14&&y<-.812&&y>-.912){
     vec2 p=vec2(z-.01,y+.862);
     cloth=mix(cloth,pearl,.86*mark(p/.059));
   }
 }else if(part<4.5){
   cloth=mix(ink,pearl,smoothstep(-1.504,-1.493,y));
   if(z<-.034)cloth=ink;
   if(z<-.055)cloth=mix(cloth,ember,band(y+1.459,.014));
   if(x>.14&&y>-1.49){
     float offset=z+.64*(y+1.45);
     cloth=mix(cloth,ink,band(offset-.084,.006)+band(offset-.103,.003));
     float buckle=length(vec2(z-.073,y+1.453));
     cloth=mix(cloth,ink,band(buckle,.011));
     cloth=mix(cloth,pearl,band(buckle-.006,.001));
   }
 }else if(part<5.5){
   float u=-y+.36*x;
   cloth=mix(vec3(1.,.205,.044),vec3(.78,.017,.029),smoothstep(.10,.52,u));
   cloth=mix(cloth,vec3(.25,.013,.027),smoothstep(.39,.65,u));
   float sidePanel=x-.127+.012*cos(y*14.);
   cloth*=mix(1.,stitch(sidePanel),.32);
   if(x>.171&&arm>.386){
     // Ribbed sleeve and bonded cuff.
     cloth=mix(cloth,vec3(.62,.019,.014),smoothstep(.386,.52,arm));
     cloth=mix(cloth,pearl,band(arm-.505,.032));
     cloth=mix(cloth,ink,smoothstep(.536,.54,arm));
     cloth*=stitch(arm-.469);
   }else if(z<-.018){
     // Raglan construction, reflective chest mark and three back pockets.
     float raglan=x+.34*y-.051;
     cloth*=mix(1.,stitch(raglan),.41);
     float back=-y+.20*x;
     cloth=mix(cloth,pearl,mark(vec2(vFit.x,y+.26-.075*x)/.108));
     if(back>.426&&back<.566){
       cloth*=.82*stitch(x-.045);
       cloth=mix(cloth,ink,band(back-.433,.006));
       cloth=mix(cloth,pearl,band(back-.44,.0017));
       if(x<.031)cloth=mix(cloth,pearl,band(y+.51,.003));
     }
   }else if(z>.045){
     cloth=mix(cloth,ink,band(x,.0039));
     if(vFit.x>.017)cloth=mix(cloth,pearl,mark(vec2(vFit.x-.073,y+.211)/.055));
   }
   if(y<-.564)cloth=ink;
 }else cloth=original;
 // Fine knit, curved side panels and tension lines at the waist.
 if((part>2.5&&part<3.5)||(part>4.5&&part<5.5)){
    float fold=178.*y+7.*sin(15.*x)+14.*z;
    float waist=smoothstep(.31,.52,-y)*(1.-smoothstep(.55,.615,-y));
    cloth*=1.+(.064*cos(fold)+.029*sin(fold*1.67))*waist;
    float lines=1450.*(y+.11*x+.16*z);
    float weave=sin(lines)*(1.-smoothstep(.75,3.,fwidth(lines)));
    cloth*=1.+.059*weave;
    float panelLight=smoothstep(.085,.13,x)*(1.-smoothstep(.15,.19,x));
    cloth*=1.-.15*panelLight;
 }
 diffuseColor.rgb=max(vec3(.001),cloth);
`
