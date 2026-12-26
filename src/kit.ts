import * as T from 'three'

export function dress(mesh: T.SkinnedMesh, jersey?: string) {
  const fit = mesh.geometry.attributes._fit ?? mesh.geometry.attributes.fit
  if (!fit) throw Error('Expected fitted race kit')
  mesh.geometry.setAttribute('fit', fit)
  mesh.geometry.deleteAttribute('_fit')
  const material = mesh.material as T.MeshStandardMaterial
  material.roughnessMap = null
  material.metalnessMap = null
  material.roughness = 0.66
  material.normalScale.set(0.74, 0.74)
  material.onBeforeCompile = (shader) => {
    shader.uniforms.jersey = { value: new T.Color(jersey ?? 0xffffff) }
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
      'uniform vec3 jersey; varying vec4 vFit;\n' +
      helpers +
      shader.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\n' + fabric)
  }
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
// The fourth component identifies the pattern piece baked by tools/rider.
const fabric = `
 float part=vFit.w;
 float x=abs(vFit.x),y=vFit.y,z=vFit.z;
 float arm=x-y;
 vec3 original=vec3(.332,.158,.082), ink=vec3(.009,.013,.024), pearl=vec3(.9,.868,.78), ember=vec3(1.,.079,.023);
 vec3 cloth=ink;
 if(part<.5){
   float beard=(1.-smoothstep(-.043,-.011,y))*smoothstep(.016,.074,z);
   cloth=original*mix(vec3(1.),vec3(.46,.52,.61),beard);
   cloth*=.48+.52*smoothstep(-.099,-.038,y);
   float lip=length(vec2(x*.63,y+.034));
   if(z>.083)cloth=mix(cloth,vec3(.25,.071,.051),1.-smoothstep(.008,.019,lip));
   cloth*=1.-.4*smoothstep(.01,.04,y);
 }else if(part<1.5){
   cloth=original;
   if(arm>.956&&arm<1.184){
     cloth=mix(ink,vec3(.041,.049,.07),smoothstep(.98,1.16,arm));
     cloth=mix(cloth,pearl,band(arm-1.019,.005));
   }
 }else if(part<2.5){
   cloth=original;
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
   if(y>-.145 && x<.127)cloth*=.84+.16*smoothstep(-.145,-.105,y);
 }else if(part<7.5)cloth=vec3(.031,.017,.013);
 else {
    cloth=mix(vec3(.58,.044,.018),ink,smoothstep(.14,.22,y));
    cloth=mix(cloth,pearl,band(y-.82,.042));
    if(z>1.)cloth=ink;
 }
 if(jersey.r+jersey.g+jersey.b<2.99 && part>4.5 && part<5.5){
   float panel=smoothstep(.04,.18,cloth.r-cloth.b);
   cloth=mix(cloth,jersey*(.21+.91*cloth.r),panel);
 }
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
