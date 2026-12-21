// Small WebGL2 renderer: instanced meshes, sun shadows, procedural materials, sky.
'use strict';
const M4 = {
  mul(a, b) { const o = new Float32Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c*4+r] = a[r]*b[c*4] + a[4+r]*b[c*4+1] + a[8+r]*b[c*4+2] + a[12+r]*b[c*4+3]; return o; },
  persp(f, a, n, fa) { const t = 1 / Math.tan(f / 2); return new Float32Array([t/a,0,0,0, 0,t,0,0, 0,0,(fa+n)/(n-fa),-1, 0,0,2*fa*n/(n-fa),0]); },
  ortho(s, n, f) { return new Float32Array([1/s,0,0,0, 0,1/s,0,0, 0,0,-2/(f-n),0, 0,0,-(f+n)/(f-n),1]); },
  look(e, t) {
    let z = norm([e[0]-t[0], e[1]-t[1], e[2]-t[2]]), x = norm(cross([0,1,0], z)), y = cross(z, x);
    return new Float32Array([x[0],y[0],z[0],0, x[1],y[1],z[1],0, x[2],y[2],z[2],0, -dot(x,e),-dot(y,e),-dot(z,e),1]);
  },
};
const dot = (a, b) => a[0]*b[0] + a[1]*b[1] + a[2]*b[2];
const cross = (a, b) => [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]];
const norm = a => { const l = Math.hypot(...a) || 1; return [a[0]/l, a[1]/l, a[2]/l]; };

// ---- meshes (unit size, centred, +z is forward) ----
function tri(out, a, b, c) {
  const n = norm(cross([b[0]-a[0], b[1]-a[1], b[2]-a[2]], [c[0]-a[0], c[1]-a[1], c[2]-a[2]]));
  for (const p of [a, b, c]) out.push(...p, ...n);
}
function quad(out, a, b, c, d) { tri(out, a, b, c); tri(out, a, c, d); }
function boxMesh() {
  const o = [], v = (x, y, z) => [x*.5, y*.5, z*.5];
  quad(o, v(-1,-1,1), v(1,-1,1), v(1,1,1), v(-1,1,1)); quad(o, v(1,-1,-1), v(-1,-1,-1), v(-1,1,-1), v(1,1,-1));
  quad(o, v(1,-1,1), v(1,-1,-1), v(1,1,-1), v(1,1,1)); quad(o, v(-1,-1,-1), v(-1,-1,1), v(-1,1,1), v(-1,1,-1));
  quad(o, v(-1,1,1), v(1,1,1), v(1,1,-1), v(-1,1,-1)); quad(o, v(-1,-1,-1), v(1,-1,-1), v(1,-1,1), v(-1,-1,1));
  return o;
}
function sphereMesh(seg = 14, ring = 9, squashTop = 1) {
  const o = [], p = (i, j) => { const a = i/seg*Math.PI*2, b = j/ring*Math.PI - Math.PI/2; return [Math.cos(b)*Math.sin(a)*.5, Math.sin(b)*.5*squashTop, Math.cos(b)*Math.cos(a)*.5]; };
  for (let i = 0; i < seg; i++) for (let j = 0; j < ring; j++)
    for (const [u, v] of [[i,j],[i+1,j],[i+1,j+1],[i,j],[i+1,j+1],[i,j+1]]) { const q = p(u, v); o.push(...q, ...norm(q)); }
  return o;
}
function cylMesh(seg = 12, top = .5, bottom = .5) {
  const o = [], p = (i, y) => { const a = i/seg*Math.PI*2, r = y > 0 ? top : bottom; return [Math.sin(a)*r, y, Math.cos(a)*r]; };
  for (let i = 0; i < seg; i++) {
    quad(o, p(i,-.5), p(i+1,-.5), p(i+1,.5), p(i,.5));
    if (top > 0) tri(o, [0,.5,0], p(i,.5), p(i+1,.5));
    tri(o, [0,-.5,0], p(i+1,-.5), p(i,-.5));
  }
  return o;
}
// extruded side profile with chamfered flanks: used for car bodies and cabins
function profileMesh(pts, inset) {
  const o = [], n = pts.length;
  const v = (i, x) => { const [z, y] = pts[i]; return [x, y, z]; };
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, w = k => .5 - (pts[k][1] > 0 ? inset : 0);
    quad(o, v(i, w(i)), v(i, -w(i)), v(j, -w(j)), v(j, w(j)));
  }
  for (let i = 1; i < n - 1; i++) {
    const w = k => .5 - (pts[k][1] > 0 ? inset : 0);
    tri(o, v(0, w(0)), v(i, w(i)), v(i+1, w(i+1)));
    tri(o, v(0, -w(0)), v(i+1, -w(i+1)), v(i, -w(i)));
  }
  return o;
}
const MESHES = {
  box: boxMesh, sphere: sphereMesh, cyl: cylMesh, cone: () => cylMesh(9, 0, .5), limb: () => cylMesh(9, .5, .36), torso: () => cylMesh(12, .5, .38),
  body: () => profileMesh([[-.5,-.3],[.45,-.3],[.5,-.1],[.47,.12],[.2,.28],[-.4,.32],[-.5,.2]], .07),
  cabin: () => profileMesh([[-.5,-.5],[.5,-.5],[.16,.5],[-.28,.5]], .11),
};

const COMMON = `#version 300 es
precision highp float; precision highp int;
`;
const VS = COMMON + `
layout(location=0) in vec3 aPos; layout(location=1) in vec3 aNor;
layout(location=2) in vec4 iPos;   // xyz, yaw
layout(location=3) in vec4 iSize;  // xyz, pitch
layout(location=4) in vec4 iColor; // rgb, material
uniform mat4 uVP, uSun;
out vec3 vW, vN, vL, vS; out vec4 vC, vSP;
void main(){
  float cy=cos(iPos.w), sy=sin(iPos.w), cp=cos(iSize.w), sp=sin(iSize.w);
  mat3 R = mat3(cy,0,-sy, 0,1,0, sy,0,cy) * mat3(1,0,0, 0,cp,sp, 0,-sp,cp);
  vec3 w = R*(aPos*iSize.xyz) + iPos.xyz;
  vW=w; vN=normalize(R*(aNor/max(iSize.xyz,vec3(.001)))); vL=aPos*iSize.xyz; vS=iSize.xyz; vC=iColor;
  vSP=uSun*vec4(w,1); gl_Position=uVP*vec4(w,1);
}`;
const FS = COMMON + `
uniform highp sampler2DShadow uShadow;
uniform vec3 uEye, uSunDir, uSunCol, uSky, uHorizon; uniform float uNight, uWet, uTime, uFog;
in vec3 vW, vN, vL, vS; in vec4 vC, vSP; out vec4 o;
float h(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(h(i),h(i+vec2(1,0)),f.x), mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x), f.y); }
vec3 skyAt(vec3 d){ return mix(uHorizon, uSky, pow(clamp(d.y,0.,1.),.55)); }
float shadow(vec3 n){
  vec3 p = vSP.xyz/vSP.w*.5+.5;
  if(p.x<0.||p.x>1.||p.y<0.||p.y>1.||p.z>1.) return 1.;
  float s=0., t=1./2048.; float bias=.0006+.002*(1.-max(dot(n,uSunDir),0.));
  for(int x=-1;x<=1;x++) for(int y=-1;y<=1;y++) s+=texture(uShadow, vec3(p.xy+vec2(x,y)*t*1.3, p.z-bias));
  return s/9.;
}
void main(){
  vec3 n=normalize(vN), V=normalize(uEye-vW), base=vC.rgb, emit=vec3(0);
  int m=int(vC.a+.5); float gloss=.04, pw=16., refl=0.;
  float far = clamp(1.-length(uEye-vW)/260.,0.,1.);
  if(m==1 && abs(n.y)<.5){ // building facade with window grid
    float u = abs(n.x)>.5 ? vL.z : vL.x; float y = vW.y;
    vec2 cell = vec2(floor(u/3.), floor(y/3.4)); vec2 f = fract(vec2(u/3., y/3.4));
    float win = step(.16,f.x)*step(f.x,.84)*step(.24,f.y)*step(f.y,.86)*step(3.4,y);
    float shop = step(y,3.0)*step(.5,y)*step(.08,fract(u/5.));
    float id = h(cell + floor(vW.xz/37.));
    float g = max(win,shop);
    base = mix(base*(.9+.2*noise(vec2(u,y)*1.7)), vec3(.03,.05,.08), g);
    gloss = mix(.04,.8,g); pw=90.; refl=.55*g;
    emit = g * uNight * (shop>0. ? vec3(1.,.75,.45)*.9 : step(.55,id)*mix(vec3(1.,.72,.36), vec3(.6,.75,1.), step(.88,id))*.95);
    base *= 1. - .25*step(f.y,.08)*(1.-g);
  } else if(m==2){ // asphalt with markings; vS tells the road direction
    bool alongZ = vS.z > vS.x; float across = alongZ ? vL.x : vL.z; float along = alongZ ? vW.z : vW.x;
    base = vec3(.075,.078,.085)*(.8+.35*noise(vW.xz*2.3)*far+.2*noise(vW.xz*.11));
    float w = abs(across);
    float inter = step(abs(mod(along+370.+37.,74.)-37.), 7.);
    float dash = step(w,.12)*step(fract(along/6.),.55);
    float edge = step(abs(w-6.2),.09);
    base = mix(base, vec3(.85,.65,.12), dash*(1.-inter));
    base = mix(base, vec3(.72), edge*(1.-inter));
    float zebra = step(abs(abs(mod(along+370.+37.,74.)-37.)-9.),1.4)*step(fract(across/1.4),.5)*step(w,6.);
    base = mix(base, vec3(.75), zebra);
    float puddle = uWet*smoothstep(.45,.75,noise(vW.xz*.23));
    base *= 1.-.45*uWet; gloss=.05+uWet*.7+puddle; pw=60.+puddle*300.; refl=.12*uWet+.6*puddle;
  } else if(m==3){ // water
    vec2 p=vW.xz*.18;
    float a=noise(p+uTime*.35), b=noise(p*2.3-uTime*.5);
    n=normalize(vec3((a-.5)*.5+(b-.5)*.3, 1., (noise(p.yx+uTime*.3)-.5)*.5));
    base=vec3(.008,.07,.11); gloss=1.2; pw=180.; refl=.75;
  } else if(m==4){ gloss=.9; pw=70.; refl=.3; }
  else if(m==5){ emit = base*(.25+1.6*uNight); }
  else if(m==6){ base *= .72+.4*noise(vW.xz*.35)+.25*noise(vW.xz*2.1)*far; }
  else if(m==7){ gloss=1.; pw=120.; refl=.5; }
  else if(m==8){ // paving slabs
    vec2 f=fract(vW.xz/2.); float gap=step(f.x,.03)+step(f.y,.03);
    base *= (.88+.2*h(floor(vW.xz/2.)) - .25*min(gap,1.)*far); base*=1.-.3*uWet; gloss+=uWet*.4; pw=50.; refl=.15*uWet; }
  float sh = shadow(n), nl=max(dot(n,uSunDir),0.);
  vec3 amb = mix(vec3(.16,.14,.13), uSky*.55+uHorizon*.25, n.y*.5+.5) + vec3(.035,.045,.085)*uNight;
  amb *= mix(.65, 1., clamp(vW.y/5.,0.,1.));
  vec3 col = base*(amb + uSunCol*nl*sh);
  col += uSunCol*pow(max(dot(n,normalize(uSunDir+V)),0.),pw)*gloss*sh;
  float fres = .15+.85*pow(1.-max(dot(n,V),0.),4.);
  col = mix(col, skyAt(reflect(-V,n)) + uNight*.04, refl*fres);
  col += emit;
  float d = length(uEye-vW);
  col = mix(col, uHorizon, 1.-exp(-d*d*uFog));
  col = (col*(2.51*col+.03))/(col*(2.43*col+.59)+.14); // filmic tone map
  o = vec4(pow(clamp(col,0.,1.), vec3(1./2.2)), 1);
}`;
const SKY_VS = COMMON + `out vec2 p; void main(){ p = vec2((gl_VertexID<<1)&2, gl_VertexID&2)*2.-1.; gl_Position=vec4(p,.99999,1); }`;
const SKY_FS = COMMON + `
uniform vec3 uFwd,uRight,uUp,uSunDir,uSunCol,uSky,uHorizon; uniform float uNight,uCloud,uTime; in vec2 p; out vec4 o;
float h(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x), mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x), f.y); }
float fbm(vec2 p){ float s=0.,a=.5; for(int i=0;i<5;i++){ s+=a*noise(p); p*=2.1; a*=.5; } return s; }
void main(){
  vec3 d=normalize(uFwd+p.x*uRight+p.y*uUp);
  vec3 col=mix(uHorizon,uSky,pow(clamp(d.y,0.,1.),.55));
  float s=max(dot(d,uSunDir),0.);
  col+=uSunCol*(pow(s,900.)*6.+pow(s,8.)*.18)*(1.-uCloud*.85);
  if(d.y>0.){
    vec2 uv=d.xz/(d.y+.12);
    float c=smoothstep(.72-uCloud*.45, .95-uCloud*.3, fbm(uv*1.4+uTime*.008));
    col=mix(col, uHorizon*.8+uSunCol*.25*(1.-uCloud), c*smoothstep(0.,.18,d.y));
    vec2 g=floor(d.xz/(d.y+.4)*260.);
    col+=uNight*(1.-uCloud)*step(.9975,h(g))*(1.-c)*.7;
  }
  col=(col*(2.51*col+.03))/(col*(2.43*col+.59)+.14);
  o=vec4(pow(clamp(col,0.,1.),vec3(1./2.2)),1);
}`;
const SHADOW_FS = COMMON + `void main(){}`;

class Renderer {
  constructor(canvas, lowQuality) {
    const gl = this.gl = canvas.getContext('webgl2', { antialias: !lowQuality, powerPreference: 'high-performance' });
    if (!gl) throw new Error('WebGL2 wird von diesem Browser nicht unterstützt.');
    this.canvas = canvas;
    this.shadowSize = 2048;
    const prog = (v, f) => {
      const p = gl.createProgram();
      for (const [t, src] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]]) {
        const s = gl.createShader(t); gl.shaderSource(s, src); gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
        gl.attachShader(p, s);
      }
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
      const u = {};
      for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) { const n = gl.getActiveUniform(p, i).name; u[n] = gl.getUniformLocation(p, n); }
      return { p, u };
    };
    this.main = prog(VS, FS); this.depth = prog(VS, SHADOW_FS); this.sky = prog(SKY_VS, SKY_FS);
    this.tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, this.shadowSize, this.shadowSize);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    this.fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.tex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.meshes = {};
    for (const k in MESHES) {
      const data = new Float32Array(MESHES[k]()), vb = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      this.meshes[k] = { vb, count: data.length / 6, stat: null, dyn: this.batch(vb), list: [] };
    }
  }
  batch(vb) {
    const gl = this.gl, vao = gl.createVertexArray(), ib = gl.createBuffer();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, vb);
    for (let i = 0; i < 2; i++) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 3, gl.FLOAT, false, 24, i * 12); }
    gl.bindBuffer(gl.ARRAY_BUFFER, ib);
    for (let i = 0; i < 3; i++) { gl.enableVertexAttribArray(2 + i); gl.vertexAttribPointer(2 + i, 4, gl.FLOAT, false, 48, i * 16); gl.vertexAttribDivisor(2 + i, 1); }
    gl.bindVertexArray(null);
    return { vao, ib, n: 0 };
  }
  // instance: mesh, position, size, colour, material, yaw, pitch
  static put(list, x, y, z, sx, sy, sz, color, mat = 0, yaw = 0, pitch = 0) {
    const lin = c => Math.pow(c / 255, 2.2);
    list.push(x, y, z, yaw, sx, sy, sz, pitch, lin(color >> 16 & 255), lin(color >> 8 & 255), lin(color & 255), mat);
  }
  setStatic(lists) {
    const gl = this.gl;
    for (const k in lists) {
      const m = this.meshes[k]; m.stat = this.batch(m.vb);
      gl.bindBuffer(gl.ARRAY_BUFFER, m.stat.ib); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(lists[k]), gl.STATIC_DRAW);
      m.stat.n = lists[k].length / 12;
    }
  }
  begin() { for (const k in this.meshes) this.meshes[k].list.length = 0; }
  add(mesh, ...a) { Renderer.put(this.meshes[mesh].list, ...a); }
  drawBatches() {
    const gl = this.gl;
    for (const k in this.meshes) {
      const m = this.meshes[k];
      for (const b of [m.stat, m.dyn]) if (b && b.n) { gl.bindVertexArray(b.vao); gl.drawArraysInstanced(gl.TRIANGLES, 0, m.count, b.n); }
    }
  }
  render(cam, env, scale) {
    const gl = this.gl, c = this.canvas;
    const w = Math.round(c.clientWidth * scale), h = Math.round(c.clientHeight * scale);
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    for (const k in this.meshes) {
      const m = this.meshes[k];
      gl.bindBuffer(gl.ARRAY_BUFFER, m.dyn.ib); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(m.list), gl.DYNAMIC_DRAW);
      m.dyn.n = m.list.length / 12;
    }
    // shadow pass, snapped to whole texels to avoid shimmering
    const R = 90, t = cam.target, sd = env.sunDir;
    const view = M4.look([t[0] + sd[0]*200, t[1] + sd[1]*200, t[2] + sd[2]*200], t);
    const snap = 2 * R / this.shadowSize;
    view[12] = Math.round(view[12] / snap) * snap; view[13] = Math.round(view[13] / snap) * snap;
    const sun = M4.mul(M4.ortho(R, 20, 420), view);
    gl.enable(gl.DEPTH_TEST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo); gl.viewport(0, 0, this.shadowSize, this.shadowSize);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.useProgram(this.depth.p); gl.uniformMatrix4fv(this.depth.u.uVP, false, sun); gl.uniformMatrix4fv(this.depth.u.uSun, false, sun);
    this.drawBatches();
    // colour pass
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, w, h);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const fov = cam.fov, asp = w / h;
    const vp = M4.mul(M4.persp(fov, asp, .3, 1500), M4.look(cam.eye, cam.target));
    const u = this.main.u;
    gl.useProgram(this.main.p);
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.uniformMatrix4fv(u.uVP, false, vp); gl.uniformMatrix4fv(u.uSun, false, sun); gl.uniform1i(u.uShadow, 0);
    const common = (u) => {
      for (const [n, v] of [['uSunDir', sd], ['uSunCol', env.sunCol], ['uSky', env.sky], ['uHorizon', env.horizon]]) if (u[n]) gl.uniform3fv(u[n], v);
      for (const [n, v] of [['uNight', env.night], ['uTime', env.time]]) if (u[n]) gl.uniform1f(u[n], v);
    };
    common(u);
    gl.uniform3fv(u.uEye, cam.eye); gl.uniform1f(u.uWet, env.rain); gl.uniform1f(u.uFog, env.fog);
    this.drawBatches();
    const s = this.sky.u;
    gl.useProgram(this.sky.p); gl.bindVertexArray(null);
    common(s); gl.uniform1f(s.uCloud, env.cloud);
    const f = norm([cam.target[0]-cam.eye[0], cam.target[1]-cam.eye[1], cam.target[2]-cam.eye[2]]);
    const r = norm(cross(f, [0,1,0])), up = cross(r, f), th = Math.tan(fov / 2);
    gl.uniform3fv(s.uFwd, f); gl.uniform3fv(s.uRight, r.map(x => x*th*asp)); gl.uniform3fv(s.uUp, up.map(x => x*th));
    gl.depthFunc(gl.LEQUAL); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.depthFunc(gl.LESS);
    this.vp = vp;
  }
}
