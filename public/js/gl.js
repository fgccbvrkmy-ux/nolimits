'use strict';
// A small WebGL engine: smooth shapes, several lamps, one soft shadow map.
const GL = (() => {
  let gl, main, depth, white, aniso = null, maxAniso = 1, generation = 0;
  let shadow = null, shadowSize = 2048, shadowOn = true;
  const textures = new Map();
  const FLOATS = 14;

  const VS = `
    attribute vec3 p; attribute vec3 n; attribute vec4 c; attribute vec2 uv; attribute vec2 mt;
    uniform mat4 vp; uniform mat4 model; uniform mat4 sunM;
    varying vec3 wp; varying vec3 wn; varying vec4 vc; varying vec2 vuv; varying vec2 vm; varying vec4 sp;
    void main() {
      vec4 w = model * vec4(p, 1.0);
      wp = w.xyz;
      wn = mat3(model[0].xyz, model[1].xyz, model[2].xyz) * n;
      vc = c; vuv = uv; vm = mt;
      sp = sunM * vec4(w.xyz + wn * 0.025, 1.0);
      gl_Position = vp * w;
    }`;
  const FS = `
    #ifdef GL_FRAGMENT_PRECISION_HIGH
    precision highp float;
    #else
    precision mediump float;
    #endif
    varying vec3 wp; varying vec3 wn; varying vec4 vc; varying vec2 vuv; varying vec2 vm; varying vec4 sp;
    uniform sampler2D tex; uniform sampler2D shadowMap;
    uniform vec3 eye; uniform vec3 sunDir; uniform vec3 lamps[6]; uniform float power; uniform float shadows; uniform float texel;
    uniform vec3 room; uniform vec3 haze;
    float sunlit() {
      if (shadows < 0.5) return 1.0;
      vec3 q = sp.xyz / sp.w * 0.5 + 0.5;
      if (q.x <= 0.0 || q.x >= 1.0 || q.y <= 0.0 || q.y >= 1.0 || q.z >= 1.0) return 1.0;
      float s = 0.0;
      // Nine taps with soft edges: the light patches on the floor have no stair-steps.
      for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++)
        s += step(q.z - 0.0022, texture2D(shadowMap, q.xy + vec2(float(x), float(y)) * texel * 1.7).r);
      return s / 9.0;
    }
    // Filmic curve: highlights roll off instead of clipping.
    vec3 filmic(vec3 x) {
      x *= 0.92;
      return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
    }
    void main() {
      vec4 t = texture2D(tex, vuv);
      vec4 col = vec4(t.rgb * t.rgb, t.a) * vc;
      if (col.a < 0.02) discard;
      vec3 o = col.rgb;
      if (dot(wn, wn) > 0.1) {
        vec3 n = normalize(wn), v = normalize(eye - wp);
        float sun = sunlit();
        // Anything beyond the shop walls is out in the daylight.
        bool outdoors = wp.x < -0.03 || wp.z < -0.03 || wp.z > room.z + 0.03 || wp.y > room.y + 0.03;
        vec3 light; float spec = 0.0;
        float lift = n.y * 0.5 + 0.5;
        if (outdoors) {
          light = mix(vec3(0.34, 0.33, 0.33), vec3(0.56, 0.66, 0.88), lift);
          // Warm light thrown back up from the sunlit pavement.
          light += vec3(0.30, 0.26, 0.20) * (1.0 - lift) * 0.9;
          light += vec3(1.0, 0.88, 0.67) * max(dot(n, sunDir), 0.0) * sun * 1.3;
          spec = pow(max(dot(n, normalize(sunDir + v)), 0.0), 40.0) * sun * 0.7;
        } else {
          light = mix(vec3(0.27, 0.235, 0.22), vec3(0.42, 0.45, 0.52), lift);
          // The sun comes in through the windows only; where it does it is strong and warm.
          float patch = max(dot(n, sunDir), 0.0) * sun * step(0.5, shadows);
          light += vec3(1.0, 0.84, 0.6) * patch * 1.9;
          for (int i = 0; i < 6; i++) {
            vec3 L = lamps[i] - wp;
            float att = power / (1.0 + dot(L, L) * 0.42);
            L = normalize(L);
            light += vec3(1.0, 0.89, 0.70) * max(dot(n, L), 0.0) * att;
            spec += pow(max(dot(n, normalize(L + v)), 0.0), 40.0) * att;
          }
          spec += pow(max(dot(n, normalize(sunDir + v)), 0.0), 36.0) * sun * step(0.5, shadows) * 0.9;
          // Ambient occlusion: surfaces close to a wall, the ceiling or the floor and facing across it get less light.
          float dx = min(wp.x, room.x - wp.x), dz = min(wp.z, room.z - wp.z), dy = min(wp.y, room.y - wp.y);
          float occ = (1.0 - smoothstep(0.0, 0.85, dx)) * (1.0 - abs(n.x))
                    + (1.0 - smoothstep(0.0, 0.85, dz)) * (1.0 - abs(n.z))
                    + (1.0 - smoothstep(0.0, 0.7, dy)) * (1.0 - abs(n.y)) * 0.8;
          light *= 1.0 - 0.36 * clamp(occ, 0.0, 1.0);
        }
        // Corners near the floor get less light.
        light *= mix(0.74, 1.0, clamp(wp.y * 2.0 + max(n.y, 0.0), 0.0, 1.0));
        float rim = pow(1.0 - max(dot(n, v), 0.0), 3.0) * 0.12 * vm.x;
        o = col.rgb * light + vec3(spec * vm.x * (0.35 + 0.65 * sun)) + vec3(rim);
        o = mix(o, col.rgb * 1.15, vm.y);
        // A little summer haze down the street.
        if (outdoors) o = mix(o, haze, clamp((distance(eye, wp) - 14.0) / 46.0, 0.0, 0.55));
      }
      o = filmic(o);
      // Slightly cooler shadows and warmer lights.
      float lum = dot(o, vec3(0.3, 0.59, 0.11));
      o *= mix(vec3(0.97, 0.99, 1.04), vec3(1.04, 1.01, 0.96), lum);
      gl_FragColor = vec4(sqrt(clamp(o, 0.0, 1.0)), col.a);
    }`;
  const SVS = `attribute vec3 p; uniform mat4 sunM; uniform mat4 model; void main() { gl_Position = sunM * model * vec4(p, 1.0); }`;
  const SFS = `precision mediump float; void main() { gl_FragColor = vec4(1.0); }`;

  /* ---------- little matrix kit (column-major) ---------- */
  const M = {
    identity: () => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]),
    mul(a, b) {
      const o = new Float32Array(16);
      for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
      return o;
    },
    basis: (pos, ax, ay, az) => new Float32Array([ax[0], ax[1], ax[2], 0, ay[0], ay[1], ay[2], 0, az[0], az[1], az[2], 0, pos[0], pos[1], pos[2], 1]),
    at: (x, y, z) => M.basis([x, y, z], [1, 0, 0], [0, 1, 0], [0, 0, 1]),
    // Standing at (x, z) and facing `yaw`; local -z is forward.
    stand: (x, y, z, yaw) => { const c = Math.cos(yaw), s = Math.sin(yaw); return M.basis([x, y, z], [c, 0, s], [0, 1, 0], [-s, 0, c]); },
    // Turn about the sideways axis: a positive angle swings a hanging limb forward.
    swing: (x, y, z, a) => { const c = Math.cos(a), s = Math.sin(a); return M.basis([x, y, z], [1, 0, 0], [0, c, s], [0, -s, c]); },
    roll: (x, y, z, a) => { const c = Math.cos(a), s = Math.sin(a); return M.basis([x, y, z], [c, s, 0], [-s, c, 0], [0, 0, 1]); },
  };
  const IDENT = M.identity();

  const colours = new Map();
  function rgba(hex) {
    let v = colours.get(hex);
    if (!v) {
      const n = parseInt(hex.slice(1, 7), 16), lin = (x) => Math.pow(x / 255, 2);
      v = [lin(n >> 16 & 255), lin(n >> 8 & 255), lin(n & 255), hex.length > 7 ? parseInt(hex.slice(7, 9), 16) / 255 : 1];
      colours.set(hex, v);
    }
    return v;
  }

  /* ---------- shapes ---------- */
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  const scale = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
  const UV = [[0, 0], [1, 0], [1, 1], [0, 1]];
  const ZERO = [0, 0, 0], X = [1, 0, 0], Y = [0, 1, 0], Z = [0, 0, 1];
  const NONE = {};

  class Mesh {
    constructor() { this.parts = new Map(); this.buffers = null; this.empty = true; }
    list(tex) { let l = this.parts.get(tex); if (!l) this.parts.set(tex, l = []); return l; }
    vertex(l, p, n, c, u, v, gloss, glow) { l.push(p[0], p[1], p[2], n[0], n[1], n[2], c[0], c[1], c[2], c[3], u, v, gloss, glow); }
    tri(l, c, o, a, na, b, nb, d, nd) {
      const g = o.gloss || 0, e = o.glow || 0;
      this.vertex(l, a, na, c, 0, 0, g, e); this.vertex(l, b, nb, c, 0, 0, g, e); this.vertex(l, d, nd, c, 0, 0, g, e);
    }
    // Corners clockwise from the top left as you look at the face.
    quad(pts, colour, o = NONE) {
      const l = this.list(o.tex || null), c = rgba(colour);
      const n = o.unlit ? ZERO : o.n || norm(cross(sub(pts[3], pts[0]), sub(pts[1], pts[0])));
      const uvs = o.uvs || UV, g = o.gloss || 0, e = o.glow || 0;
      for (const i of [0, 1, 2, 0, 2, 3]) this.vertex(l, pts[i], n, c, uvs[i][0], uvs[i][1], g, e);
    }
    // A box with rounded edges around `at`. faces = { pz: textureKey, … } paints single sides.
    obox(at, ax, ay, az, sx, sy, sz, r, colour, o = NONE) {
      const h = [sx / 2, sy / 2, sz / 2], A = [ax, ay, az];
      r = Math.max(0, Math.min(r, h[0] * 0.95, h[1] * 0.95, h[2] * 0.95));
      const world = (v) => [at[0] + ax[0] * v[0] + ay[0] * v[1] + az[0] * v[2], at[1] + ax[1] * v[0] + ay[1] * v[1] + az[1] * v[2], at[2] + ax[2] * v[0] + ay[2] * v[1] + az[2] * v[2]];
      // The corner vertex that belongs to the face on `axis`.
      const corner = (axis, s) => world([0, 1, 2].map((i) => s[i] * (i === axis ? h[i] : h[i] - r)));
      const normal = (axis, s) => scale(A[axis], s[axis]);
      const c = rgba(colour);
      const faces = [['px', 0, 1, [[1, 1, 1], [1, 1, -1], [1, -1, -1], [1, -1, 1]]], ['nx', 0, -1, [[-1, 1, -1], [-1, 1, 1], [-1, -1, 1], [-1, -1, -1]]],
        ['py', 1, 1, [[-1, 1, -1], [1, 1, -1], [1, 1, 1], [-1, 1, 1]]], ['ny', 1, -1, [[-1, -1, 1], [1, -1, 1], [1, -1, -1], [-1, -1, -1]]],
        ['pz', 2, 1, [[-1, 1, 1], [1, 1, 1], [1, -1, 1], [-1, -1, 1]]], ['nz', 2, -1, [[1, 1, -1], [-1, 1, -1], [-1, -1, -1], [1, -1, -1]]]];
      for (const [name, axis, , corners] of faces) {
        const key = o.faces && o.faces[name];
        this.quad(corners.map((s) => corner(axis, s)), key ? '#ffffff' : colour, { tex: key || o.tex || null, n: normal(axis, corners[0]), gloss: o.gloss, glow: o.glow });
      }
      if (!r) return;
      const l = this.list(null);
      for (const [a, b, along] of [[0, 1, 2], [1, 2, 0], [2, 0, 1]]) {
        for (const sa of [-1, 1]) for (const sb of [-1, 1]) {
          const s0 = [0, 0, 0], s1 = [0, 0, 0];
          s0[a] = s1[a] = sa; s0[b] = s1[b] = sb; s0[along] = -1; s1[along] = 1;
          this.tri(l, c, o, corner(a, s0), normal(a, s0), corner(a, s1), normal(a, s1), corner(b, s1), normal(b, s1));
          this.tri(l, c, o, corner(a, s0), normal(a, s0), corner(b, s1), normal(b, s1), corner(b, s0), normal(b, s0));
        }
      }
      for (const sx2 of [-1, 1]) for (const sy2 of [-1, 1]) for (const sz2 of [-1, 1]) {
        const s = [sx2, sy2, sz2];
        this.tri(l, c, o, corner(0, s), normal(0, s), corner(1, s), normal(1, s), corner(2, s), normal(2, s));
      }
    }
    // Axis-aligned, given by two opposite corners.
    rbox(x0, y0, z0, x1, y1, z1, r, colour, o) { this.obox([(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2], X, Y, Z, x1 - x0, y1 - y0, z1 - z0, r, colour, o); }
    box(x0, y0, z0, x1, y1, z1, colour, o) { this.rbox(x0, y0, z0, x1, y1, z1, 0, colour, o); }

    // A surface from rows of points, with smooth normals. rows[i][j] = point; each row closes on itself.
    grid(rows, colour, o = NONE, outward) {
      const c = rgba(colour), l = this.list(null), R = rows.length, N = rows[0].length;
      const normals = rows.map((row, i) => row.map((p, j) => {
        const up = rows[Math.min(R - 1, i + 1)][j], down = rows[Math.max(0, i - 1)][j];
        let n = norm(cross(sub(row[(j + 1) % N], row[(j + N - 1) % N]), sub(up, down)));
        if (!n[0] && !n[1] && !n[2]) n = norm(sub(p, outward));
        const out = sub(p, outward);
        return n[0] * out[0] + n[1] * out[1] + n[2] * out[2] < 0 ? scale(n, -1) : n;
      }));
      for (let i = 0; i < R - 1; i++) for (let j = 0; j < N; j++) {
        const k = (j + 1) % N;
        this.tri(l, c, o, rows[i][j], normals[i][j], rows[i][k], normals[i][k], rows[i + 1][k], normals[i + 1][k]);
        this.tri(l, c, o, rows[i][j], normals[i][j], rows[i + 1][k], normals[i + 1][k], rows[i + 1][j], normals[i + 1][j]);
      }
    }
    // Ellipsoid. o.axes turns it.
    ball(at, rx, ry, rz, colour, o = NONE) {
      const seg = o.seg || 12, ring = o.ring || 8, [ax, ay, az] = o.axes || [X, Y, Z], c = rgba(colour), l = this.list(null);
      const point = (i, j) => {
        const th = (i / ring) * Math.PI, ph = (j / seg) * Math.PI * 2;
        const u = [Math.sin(th) * Math.cos(ph), Math.cos(th), Math.sin(th) * Math.sin(ph)];
        const p = [0, 1, 2].map((k) => at[k] + ax[k] * u[0] * rx + ay[k] * u[1] * ry + az[k] * u[2] * rz);
        const n = norm([0, 1, 2].map((k) => ax[k] * u[0] / rx + ay[k] * u[1] / ry + az[k] * u[2] / rz));
        return [p, n];
      };
      for (let i = 0; i < ring; i++) for (let j = 0; j < seg; j++) {
        const a = point(i, j), b = point(i, j + 1), d = point(i + 1, j + 1), e = point(i + 1, j);
        this.tri(l, c, o, a[0], a[1], b[0], b[1], d[0], d[1]);
        this.tri(l, c, o, a[0], a[1], d[0], d[1], e[0], e[1]);
      }
    }
    // Rounded rod from a to b with radius r0 at a and r1 at b.
    rod(a, b, r0, r1, colour, o = NONE) {
      const d = norm(sub(b, a)), side = norm(cross(d, Math.abs(d[1]) > 0.9 ? X : Y)), other = cross(d, side), seg = o.seg || 10;
      const c = rgba(colour), l = this.list(null);
      for (let j = 0; j < seg; j++) {
        const n0 = add(scale(side, Math.cos(j / seg * 6.2832)), scale(other, Math.sin(j / seg * 6.2832)));
        const n1 = add(scale(side, Math.cos((j + 1) / seg * 6.2832)), scale(other, Math.sin((j + 1) / seg * 6.2832)));
        const p0 = add(a, scale(n0, r0)), p1 = add(a, scale(n1, r0)), q0 = add(b, scale(n0, r1)), q1 = add(b, scale(n1, r1));
        this.tri(l, c, o, p0, n0, p1, n1, q1, n1);
        this.tri(l, c, o, p0, n0, q1, n1, q0, n0);
      }
      if (o.caps !== false) {
        if (r0 > 0.002) this.ball(a, r0, r0, r0, colour, { seg, ring: 6, gloss: o.gloss, glow: o.glow });
        if (r1 > 0.002) this.ball(b, r1, r1, r1, colour, { seg, ring: 6, gloss: o.gloss, glow: o.glow });
      }
    }
    // Stacked ellipses: [height, half width, half depth, depth offset].
    loft(rings, colour, o = NONE) {
      const seg = o.seg || 16, x = o.x || 0, z = o.z || 0;
      const rows = rings.map(([y, rx, rz, dz = 0]) => Array.from({ length: seg }, (_, j) => {
        const a = j / seg * Math.PI * 2;
        return [x + Math.cos(a) * rx, y, z + dz + Math.sin(a) * rz];
      }));
      this.grid(rows, colour, o, [x, (rings[0][0] + rings[rings.length - 1][0]) / 2, z]);
    }
  }

  function freeze(mesh) {
    mesh.buffers = [];
    for (const [tex, list] of mesh.parts) {
      if (!list.length) continue;
      const buffer = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(list), gl.STATIC_DRAW);
      mesh.buffers.push({ tex, buffer, count: list.length / FLOATS });
    }
    mesh.parts = new Map();
    return mesh;
  }
  function destroy(mesh) { if (mesh && mesh.buffers) for (const b of mesh.buffers) gl.deleteBuffer(b.buffer); }

  /* ---------- textures ---------- */
  const pot = (n) => Math.min(1024, 2 ** Math.round(Math.log2(n)));
  function upload(source, repeat) {
    const t = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, maxAniso));
    gl.generateMipmap(gl.TEXTURE_2D);
    return t;
  }
  // Painted on a 2D canvas the first time a key is used.
  function texture(key, w, h, paint, repeat) {
    if (!textures.has(key)) {
      if (textures.size > 420) { for (const t of textures.values()) gl.deleteTexture(t); textures.clear(); generation++; }
      const cv = document.createElement('canvas');
      cv.width = pot(w); cv.height = pot(h);
      const g = cv.getContext('2d');
      g.scale(cv.width / w, cv.height / h);
      paint(g, w, h);
      textures.set(key, upload(cv, repeat));
    }
    return key;
  }

  /* ---------- drawing ---------- */
  function program(vs, fs, attribs) {
    const shader = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
    const p = gl.createProgram();
    gl.attachShader(p, shader(gl.VERTEX_SHADER, vs));
    gl.attachShader(p, shader(gl.FRAGMENT_SHADER, fs));
    attribs.forEach((name, i) => gl.bindAttribLocation(p, i, name));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    return p;
  }
  function makeShadow() {
    if (!gl.getExtension('WEBGL_depth_texture')) return null;
    shadowSize = Math.min(2048, gl.getParameter(gl.MAX_TEXTURE_SIZE));
    const tex = (format, type) => {
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, format, shadowSize, shadowSize, 0, format, type, null);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
      return t;
    };
    gl.activeTexture(gl.TEXTURE1);
    const colour = tex(gl.RGBA, gl.UNSIGNED_BYTE), z = tex(gl.DEPTH_COMPONENT, gl.UNSIGNED_INT), fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, colour, 0);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, z, 0);
    const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.activeTexture(gl.TEXTURE0);
    return ok ? { fb, z } : null;
  }

  function init(canvas) {
    gl = canvas.getContext('webgl', { antialias: true, alpha: false, powerPreference: 'high-performance' });
    if (!gl) return false;
    const names = ['p', 'n', 'c', 'uv', 'mt'];
    const prog = program(VS, FS, names);
    main = { prog };
    for (const u of ['vp', 'model', 'sunM', 'eye', 'sunDir', 'power', 'shadows', 'texel', 'tex', 'shadowMap', 'room', 'haze']) main[u] = gl.getUniformLocation(prog, u);
    main.lamps = gl.getUniformLocation(prog, 'lamps[0]');
    const sp = program(SVS, SFS, ['p']);
    depth = { prog: sp, sunM: gl.getUniformLocation(sp, 'sunM'), model: gl.getUniformLocation(sp, 'model') };
    aniso = gl.getExtension('EXT_texture_filter_anisotropic');
    if (aniso) maxAniso = gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    const w = document.createElement('canvas');
    w.width = w.height = 2;
    const g = w.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, 2, 2);
    white = upload(w, true);
    shadow = makeShadow();
    return true;
  }

  const useAttribs = (n) => { for (let i = 0; i < 5; i++) if (i < n) gl.enableVertexAttribArray(i); else gl.disableVertexAttribArray(i); };

  // Shadow pass: draw everything that should cast, then call beginScene.
  function beginShadow(sunM) {
    if (!shadow || !shadowOn) return false;
    gl.bindFramebuffer(gl.FRAMEBUFFER, shadow.fb);
    // Unbind the depth texture while writing it.
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, null); gl.activeTexture(gl.TEXTURE0);
    gl.viewport(0, 0, shadowSize, shadowSize);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.useProgram(depth.prog);
    useAttribs(1);
    gl.uniformMatrix4fv(depth.sunM, false, sunM);
    return true;
  }
  function cast(mesh, model = IDENT) {
    gl.uniformMatrix4fv(depth.model, false, model);
    for (const b of mesh.buffers) {
      gl.bindBuffer(gl.ARRAY_BUFFER, b.buffer);
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, FLOATS * 4, 0);
      gl.drawArrays(gl.TRIANGLES, 0, b.count);
    }
  }
  function beginScene(o) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, o.width, o.height);
    gl.clearColor(0.55, 0.76, 0.96, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.useProgram(main.prog);
    useAttribs(5);
    const lit = !!(shadow && shadowOn);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, lit ? shadow.z : white); gl.activeTexture(gl.TEXTURE0);
    gl.uniform1i(main.tex, 0);
    gl.uniform1i(main.shadowMap, 1);
    gl.uniformMatrix4fv(main.vp, false, o.vp);
    gl.uniformMatrix4fv(main.sunM, false, o.sunM);
    gl.uniform3fv(main.eye, o.eye);
    gl.uniform3fv(main.sunDir, o.sunDir);
    gl.uniform3fv(main.lamps, o.lamps);
    gl.uniform1f(main.power, o.power);
    gl.uniform1f(main.shadows, lit ? 1 : 0);
    gl.uniform1f(main.texel, 1 / shadowSize);
    gl.uniform3fv(main.room, o.room);
    gl.uniform3f(main.haze, 0.45, 0.62, 0.85);
  }
  function draw(mesh, model = IDENT) {
    gl.uniformMatrix4fv(main.model, false, model);
    for (const b of mesh.buffers) {
      gl.bindBuffer(gl.ARRAY_BUFFER, b.buffer);
      const s = FLOATS * 4;
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, s, 0);
      gl.vertexAttribPointer(1, 3, gl.FLOAT, false, s, 12);
      gl.vertexAttribPointer(2, 4, gl.FLOAT, false, s, 24);
      gl.vertexAttribPointer(3, 2, gl.FLOAT, false, s, 40);
      gl.vertexAttribPointer(4, 2, gl.FLOAT, false, s, 48);
      gl.bindTexture(gl.TEXTURE_2D, (b.tex && textures.get(b.tex)) || white);
      gl.drawArrays(gl.TRIANGLES, 0, b.count);
    }
  }
  const clearDepth = () => gl.clear(gl.DEPTH_BUFFER_BIT);
  const glass = (on) => { if (on) { gl.enable(gl.BLEND); gl.depthMask(false); } else { gl.disable(gl.BLEND); gl.depthMask(true); } };

  return {
    init, Mesh, M, texture, freeze, destroy, beginShadow, cast, beginScene, draw, clearDepth, glass,
    generation: () => generation, shadows: (on) => { shadowOn = on; }, hasShadows: () => !!(shadow && shadowOn),
  };
})();
