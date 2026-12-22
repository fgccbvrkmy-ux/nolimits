'use strict';
// The street outside the shop: pavements, the houses, cars driving by and people out for a walk.
const City = (() => {
  const CEIL = 3.1, TAU = Math.PI * 2;
  const font = (px, weight = 900) => `${weight} ${px}px system-ui, -apple-system, "Segoe UI", sans-serif`;
  const seeded = (seed) => () => { seed = (seed * 16807 + 11) % 2147483647; return seed / 2147483647; };
  const flat = (m, x0, z0, x1, z1, y, colour, o) => m.quad([[x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1]], colour, o);
  const speckle = (g, w, h, n, alpha, seed) => {
    const r = seeded(seed);
    for (let i = 0; i < n; i++) { g.fillStyle = r() < 0.5 ? `rgba(0,0,0,${alpha})` : `rgba(255,255,255,${alpha})`; g.fillRect(r() * w, r() * h, 1 + r() * 2, 1 + r() * 2); }
  };

  // The holes in the shop's street wall: the doorway and the windows, measured along z.
  function openings(H) {
    const windows = [[3.2, 5.45]];
    for (let z = 7.75; z + 1.6 <= H - 0.25; z += 2.5) windows.push([z, Math.min(z + 2.2, H - 0.25)]);
    return { door: World.GAP, windows };
  }

  /* ---------- painted surfaces ---------- */
  const T = {
    asphalt: () => GL.texture('asphalt', 256, 256, (g) => { g.fillStyle = '#56585f'; g.fillRect(0, 0, 256, 256); speckle(g, 256, 256, 5200, 0.12, 41); }, true),
    paving: () => GL.texture('paving', 256, 256, (g) => {
      const r = seeded(17);
      for (let x = 0; x < 4; x++) for (let y = 0; y < 4; y++) {
        const v = 172 + Math.floor(r() * 26);
        g.fillStyle = `rgb(${v},${v - 3},${v - 10})`; g.fillRect(x * 64, y * 64, 64, 64);
      }
      speckle(g, 256, 256, 2600, 0.07, 23);
      g.fillStyle = 'rgba(70,66,60,.45)';
      for (let i = 0; i < 256; i += 64) { g.fillRect(i, 0, 2, 256); g.fillRect(0, i, 256, 2); }
    }, true),
    bricks: (base) => GL.texture('bricks' + base, 256, 256, (g) => {
      g.fillStyle = '#d8cfc2'; g.fillRect(0, 0, 256, 256);
      const r = seeded(9);
      for (let row = 0; row < 16; row++) for (let i = -1; i < 8; i++) {
        g.fillStyle = base; g.fillRect(i * 32 + (row % 2) * 16 + 1, row * 16 + 1, 30, 14);
        g.fillStyle = `rgba(0,0,0,${r() * 0.18})`; g.fillRect(i * 32 + (row % 2) * 16 + 1, row * 16 + 1, 30, 14);
      }
    }, true),
    // A whole house front. `name` puts a shop on the ground floor.
    house: (v, name) => GL.texture(`house:${v}:${name}`, 512, 512, (g) => {
      const wall = ['#b9604a', '#e6d3ae', '#7f97ad', '#9db592', '#d58a5c', '#c7b7d1'][v % 6];
      const trim = ['#f3ecdf', '#8b6b4a', '#eef3f7', '#f4f1e2', '#f7ead4', '#f6f1fa'][v % 6];
      g.fillStyle = wall; g.fillRect(0, 0, 512, 512);
      if (v % 3 === 0) { g.fillStyle = 'rgba(0,0,0,.12)'; for (let y = 0; y < 512; y += 12) g.fillRect(0, y, 512, 2); }
      speckle(g, 512, 512, 2500, 0.05, 61 + v);
      g.fillStyle = trim; g.fillRect(0, 0, 512, 22); g.fillStyle = 'rgba(0,0,0,.2)'; g.fillRect(0, 22, 512, 7);
      const r = seeded(100 + v * 7), floors = name ? 2 : 3;
      for (let f = 0; f < floors; f++) for (let i = 0; i < 4; i++) {
        const x = 34 + i * 120, y = 52 + f * 108;
        g.fillStyle = trim; g.fillRect(x - 7, y - 7, 90, 86);
        const glass = g.createLinearGradient(x, y, x + 76, y + 72);
        glass.addColorStop(0, '#9fc4e6'); glass.addColorStop(0.45, '#4d6c8e'); glass.addColorStop(1, '#2e435c');
        g.fillStyle = glass; g.fillRect(x, y, 76, 72);
        if (r() < 0.45) { g.fillStyle = ['#f2d7a0', '#e9a1a1', '#cfe3c2', '#ffffff'][Math.floor(r() * 4)]; g.fillRect(x, y, 22, 72); g.fillRect(x + 54, y, 22, 72); }
        g.fillStyle = trim; g.fillRect(x + 36, y, 4, 72); g.fillRect(x, y + 30, 76, 4);
        g.fillStyle = 'rgba(0,0,0,.22)'; g.fillRect(x - 9, y + 79, 94, 7);
      }
      if (name) {
        const awning = ['#c0392b', '#1f6f50', '#23507f', '#b86a1c', '#7a3f8f'][v % 5];
        g.fillStyle = '#2b2f38'; g.fillRect(20, 300, 472, 212);
        g.fillStyle = '#fdf3d8'; g.fillRect(20, 300, 472, 50);
        g.fillStyle = awning; g.font = font(40); g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(name, 256, 327, 440);
        for (let x = 20; x < 492; x += 39) { g.fillStyle = (x - 20) / 39 % 2 ? '#f6f1e6' : awning; g.fillRect(x, 350, 39.5, 38); g.beginPath(); g.arc(x + 19.5, 388, 19.5, 0, Math.PI); g.fill(); }
        for (const [x, w] of [[36, 150], [326, 150]]) {
          const glow = g.createLinearGradient(0, 414, 0, 500);
          glow.addColorStop(0, '#f8dc9a'); glow.addColorStop(1, '#a7743c');
          g.fillStyle = glow; g.fillRect(x, 414, w, 84);
          for (let i = 0; i < 6; i++) { g.fillStyle = ['#c0392b', '#2471a3', '#1e8449', '#8e44ad'][Math.floor(r() * 4)]; g.fillRect(x + 8 + i * 23, 470 - r() * 16, 17, 28); }
          g.fillStyle = '#20232b'; g.fillRect(x + w / 2 - 3, 414, 6, 84);
        }
        g.fillStyle = '#6d4a31'; g.fillRect(212, 410, 88, 102); g.fillStyle = '#bfe0f2'; g.fillRect(224, 422, 64, 54); g.fillStyle = '#e2b752'; g.beginPath(); g.arc(282, 482, 5, 0, TAU); g.fill();
      }
    }),
    sky: () => GL.texture('sky', 1024, 256, (g) => {
      const l = g.createLinearGradient(0, 0, 0, 256);
      l.addColorStop(0, '#8cc2f5'); l.addColorStop(0.55, '#b9daf7'); l.addColorStop(1, '#e8f3fb');
      g.fillStyle = l; g.fillRect(0, 0, 1024, 256);
      const r = seeded(5);
      g.fillStyle = 'rgba(255,255,255,.85)';
      for (let i = 0; i < 9; i++) {
        const x = 40 + r() * 940, y = 70 + r() * 70;
        for (let j = 0; j < 7; j++) { g.beginPath(); g.ellipse(x + j * 13 - 40, y - r() * 8, 14 + r() * 14, 7 + r() * 8, 0, 0, TAU); g.fill(); }
      }
      // Far-off roofs.
      for (let x = 0; x < 1024;) {
        const w = 22 + r() * 40, h = 20 + r() * 52;
        g.fillStyle = ['#a9bfd6', '#b7c9dc', '#9db5cf'][Math.floor(r() * 3)]; g.fillRect(x, 256 - h, w, h);
        g.fillStyle = 'rgba(255,255,255,.35)'; for (let y = 256 - h + 5; y < 250; y += 9) for (let k = x + 4; k < x + w - 5; k += 8) g.fillRect(k, y, 3, 4);
        x += w - 1;
      }
    }, true),
    stripes: () => GL.texture('stripes', 64, 256, (g) => { for (let i = 0; i < 16; i++) { g.fillStyle = i % 2 ? '#f7f0e2' : '#d2463b'; g.fillRect(0, i * 16, 64, 16); } }, true),
    chalk: () => GL.texture('chalk', 256, 256, (g) => {
      g.fillStyle = '#23302c'; g.fillRect(0, 0, 256, 256); g.strokeStyle = '#a5774c'; g.lineWidth = 16; g.strokeRect(0, 0, 256, 256);
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillStyle = '#ffe28a'; g.font = font(52); g.fillText('NEW', 128, 62); g.fillText('PACKS!', 128, 122);
      g.fillStyle = '#ffffff'; g.font = font(28, 800); g.fillText('come on in', 128, 176); g.font = font(40); g.fillText('✦ ✦ ✦', 128, 218);
    }),
    works: () => GL.texture('works', 256, 64, (g) => {
      for (let i = -2; i < 12; i++) { g.fillStyle = i % 2 ? '#f4f1e8' : '#e3562f'; g.beginPath(); g.moveTo(i * 32, 64); g.lineTo(i * 32 + 32, 64); g.lineTo(i * 32 + 64, 0); g.lineTo(i * 32 + 32, 0); g.fill(); }
    }),
    name: (text) => GL.texture(`facadename:${text}`, 1024, 128, (g) => {
      g.fillStyle = '#1c2436'; g.fillRect(0, 0, 1024, 128); g.strokeStyle = '#ffd98a'; g.lineWidth = 7; g.strokeRect(10, 10, 1004, 108);
      g.fillStyle = '#ffd98a'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = font(70); g.fillText('✦ ' + text + ' ✦', 512, 68, 960);
    }),
  };

  /* ---------- everything that stays put ---------- */
  function lampPost(m, x, z) {
    m.rod([x, 0, z], [x, 0.3, z], 0.09, 0.07, '#2d333d', { gloss: 0.6 });
    m.rod([x, 0.3, z], [x, 3.5, z], 0.045, 0.035, '#2d333d', { gloss: 0.6 });
    m.rbox(x - 0.16, 3.46, z - 0.16, x + 0.16, 3.56, z + 0.16, 0.04, '#2d333d', { gloss: 0.6 });
    m.ball([x, 3.38, z], 0.11, 0.1, 0.11, '#fff1c4', { glow: 0.7, seg: 8, ring: 6 });
  }
  function tree(m, x, z, seed) {
    const r = seeded(seed);
    flat(m, x - 0.3, z - 0.3, x + 0.3, z + 0.3, 0.012, '#5b4634');
    m.rod([x, 0, z], [x, 1.9, z], 0.11, 0.075, '#6e4d33', { seg: 8, caps: false });
    for (let i = 0; i < 9; i++) {
      const a = i * 2.4, out = i ? 0.3 + r() * 0.42 : 0, y = 2.25 + r() * 0.9;
      m.ball([x + Math.cos(a) * out, y, z + Math.sin(a) * out], 0.45 + r() * 0.2, 0.38 + r() * 0.16, 0.45 + r() * 0.2, ['#4d9a46', '#5fae50', '#3f8a3d', '#72bb58'][i % 4], { seg: 9, ring: 6 });
    }
  }
  function house(m, x, x1, z0, z1, h, v, name, facing) {
    const wall = ['#8f4a3a', '#b9a988', '#63788b', '#7b8f72', '#a86c46', '#9b8ea4'][v % 6];
    m.box(x, 0, z0, x1, h, z1, wall, { faces: { [facing]: T.house(v, name) } });
    const front = facing === 'px' ? x1 : x;
    m.rbox(front - 0.14, h, z0, front + 0.14, h + 0.18, z1, 0.03, '#ece5d6');
    // A downpipe between neighbours.
    m.rod([front + (facing === 'px' ? 0.04 : -0.04), 0, z1 - 0.08], [front + (facing === 'px' ? 0.04 : -0.04), h, z1 - 0.08], 0.035, 0.035, '#5a616c', { seg: 6, caps: false });
  }

  // part: 'rest' is the street itself; 'casters' is what throws a shadow onto it (the shop front, lamps and trees).
  function build(m, g, { H, name, part }) {
    const real = [m, g], junk = [new GL.Mesh(), new GL.Mesh()];
    [m, g] = part === 'casters' ? junk : real;
    const z0 = -36, z1 = H + 36, len = z1 - z0;
    const ground = (a, b, y, tex, tile, colour = '#ffffff') => flat(m, a, z0, b, z1, y, colour, { tex, uvs: [[0, 0], [(b - a) / tile, 0], [(b - a) / tile, len / tile], [0, len / tile]] });
    ground(-2.8, -0.12, 0, T.paving(), 2.4);
    ground(-8.25, -2.95, 0.001, T.asphalt(), 3);
    ground(-11.25, -8.4, 0, T.paving(), 2.4);
    for (const [a, b] of [[-2.95, -2.8], [-8.4, -8.25]]) m.rbox(a, -0.05, z0, b, 0.07, z1, 0.025, '#c9c6bd');
    for (let z = z0 + 1; z < z1; z += 3.4) if (z < 4.4 || z > 8.6) flat(m, -5.66, z, -5.54, z + 1.7, 0.006, '#eceadf');
    // A zebra crossing right in front of the door.
    for (let x = -8.05; x < -3.3; x += 0.82) flat(m, x, 5.4, x + 0.44, 7.6, 0.007, '#f2f0e6');

    // Over the road.
    const shops = ['BAKERY', 'CAFÉ', 'PIZZA', 'BOOKS', 'FLOWERS', 'TOYS', 'BARBER'];
    const heights = [6.6, 7.8, 6.2, 8.6, 7.2, 6.9];
    let i = 0;
    for (let z = z0; z < z1; z += 6.4, i++) house(m, -15, -11.25, z, z + 6.32, heights[i % 6], i % 6, shops[i % 7], 'px');
    // Our side: neighbours left and right of the shop, and the flats above it.
    i = 2;
    for (let z = -0.12; z > z0 + 1; z -= 6.6, i++) house(m, -0.12, 5, z - 6.55, z, heights[(i + 2) % 6], (i + 1) % 6, shops[(i + 3) % 7], 'nx');
    for (let z = H + 0.12; z < z1 - 1; z += 6.6, i++) house(m, -0.12, 5, z, z + 6.55, heights[(i + 4) % 6], (i + 3) % 6, shops[(i + 1) % 7], 'nx');
    m.box(-0.12, CEIL + 0.02, -0.1, 0.2, 6.4, H + 0.1, '#b9a988', { faces: { nx: T.house(1, '') } });
    m.rbox(-0.26, 6.4, -0.12, 0.2, 6.6, H + 0.12, 0.03, '#ece5d6');

    // The shop front: a sign, a striped awning and a board on the pavement.
    [m, g] = part === 'rest' ? junk : real;
    const signZ = Math.min(9.6, H - 0.2);
    m.box(-0.19, 2.86, 3.4, -0.12, 3.42, signZ, '#1c2436', { faces: { nx: T.name(name.slice(0, 24)) }, glow: 0.35 });
    const slope = [0.93, 0.368, 0], over = [-0.368, 0.93, 0], end = H - 0.15;
    m.obox([-0.56, 2.6, (3 + end) / 2], slope, over, [0, 0, 1], 0.94, 0.035, end - 3, 0, '#d2463b', { faces: { py: T.stripes(), ny: T.stripes() } });
    for (let z = 3; z < end - 0.05; z += 0.3) m.ball([-1.0, 2.41, z + 0.15], 0.012, 0.07, 0.145, Math.round((z - 3) / 0.3) % 2 ? '#f7f0e2' : '#d2463b', { seg: 6, ring: 5 });
    for (const z of [4.45, 4.95]) m.obox([-2.3, 0.42, z === 4.45 ? 4.56 : 4.84], [1, 0, 0], [0, 0.96, z === 4.45 ? 0.28 : -0.28], [0, z === 4.45 ? -0.28 : 0.28, 0.96], 0.42, 0.84, 0.035, 0, '#7a5433', { faces: { nz: T.chalk(), pz: T.chalk() } });

    lampPost(m, -2.45, -4.03); lampPost(m, -2.45, H + 3.57); lampPost(m, -8.83, 2); lampPost(m, -8.83, H - 1);
    [[-2.35, -1.5], [-2.35, H + 1.25], [-10.35, -5.05], [-10.35, 5.45], [-10.35, H + 4.25]].forEach(([x, z], n) => tree(m, x, z, 7 + n * 13));
    // Bin, bench, planters.
    [m, g] = part === 'casters' ? junk : real;
    m.loft([[0, 0.17, 0.17], [0.7, 0.2, 0.2], [0.74, 0.22, 0.22], [0.8, 0.2, 0.2], [0.81, 0.02, 0.02]], '#3d6b52', { x: -2.35, z: 8.95, seg: 12, gloss: 0.4 });
    for (let k = 0; k < 3; k++) m.rbox(-10.85 + k * 0.14, 0.42, 8.25, -10.73 + k * 0.14, 0.47, 9.85, 0.012, '#a5774c', { gloss: 0.3 });
    for (let k = 0; k < 2; k++) m.rbox(-10.93, 0.6 + k * 0.17, 8.25, -10.88, 0.73 + k * 0.17, 9.85, 0.012, '#a5774c', { gloss: 0.3 });
    for (const z of [8.35, 9.75]) m.rbox(-10.93, 0, z - 0.04, -10.45, 0.43, z + 0.04, 0.012, '#2d333d', { gloss: 0.5 });
    for (const z of [2.9, H - 0.02]) {
      if (z > 2.9 && H < 9.9) continue;
      m.rbox(-0.55, 0, z - 0.25, -0.18, 0.32, z + 0.2, 0.04, '#b9603c');
      for (let k = 0; k < 7; k++) m.ball([-0.37 + Math.cos(k * 2.3) * 0.09, 0.42 + (k % 3) * 0.05, z - 0.02 + Math.sin(k * 2.3) * 0.13], 0.12, 0.1, 0.12, ['#3f9b4f', '#58b463', '#e25c86'][k % 3], { seg: 7, ring: 5 });
    }
    // The ends of the street are closed off for road works.
    for (const z of [-World.STREET.end - 0.3, H + World.STREET.end + 0.3]) {
      for (const [a, b] of [[-2.75, -0.2], [-11.15, -8.45]]) {
        m.box(a, 0.55, z - 0.04, b, 0.95, z + 0.04, '#e3562f', { faces: { pz: T.works(), nz: T.works() } });
        for (const x of [a + 0.15, b - 0.15]) m.rod([x, 0, z], [x, 0.9, z], 0.04, 0.04, '#59606b', { seg: 6 });
      }
      for (const x of [-3.15, -8.05]) { m.rod([x, 0, z], [x, 0.55, z], 0.15, 0.03, '#ff6a2b', { seg: 10 }); m.rod([x, 0.24, z], [x, 0.33, z], 0.098, 0.078, '#f7f4ec', { seg: 10, caps: false }); }
    }
  }

  let dome = null, made = -1;
  function sky() {
    if (dome && made === GL.generation()) return dome;
    const m = new GL.Mesh(), tex = T.sky(), R = 56, N = 28;
    for (let i = 0; i < N; i++) {
      const a = i / N * TAU, b = (i + 1) / N * TAU;
      const p = (t, y) => [Math.cos(t) * R, y, Math.sin(t) * R];
      m.quad([p(a, 24), p(b, 24), p(b, -2), p(a, -2)], '#ffffff', { tex, unlit: true, uvs: [[i / N * 2, 0], [(i + 1) / N * 2, 0], [(i + 1) / N * 2, 1], [i / N * 2, 1]] });
    }
    made = GL.generation();
    dome = GL.freeze(m);
    return dome;
  }

  /* ---------- traffic ---------- */
  const LANES = [{ x: -4.25, dir: -1 }, { x: -6.95, dir: 1 }];
  const cars = [
    { lane: 0, z: -14, colour: '#d8453c', v: 5 }, { lane: 0, z: 19, colour: '#2f86d1', v: 5 },
    { lane: 1, z: -2, colour: '#f2b928', v: 5 }, { lane: 1, z: 31, colour: '#e9ebef', v: 5 },
  ];
  const meshes = new Map();
  function carMesh(colour) {
    const key = colour + GL.generation();
    let mesh = meshes.get(key);
    if (mesh) return mesh;
    const m = new GL.Mesh(), paint = { gloss: 1.1 }, glass = { gloss: 1.6 };
    m.rbox(-0.8, 0.3, -1.75, 0.8, 0.88, 1.75, 0.2, colour, paint);
    // Cabin: sloped pillars at both ends, a roof on top, glass all round.
    const side = (k, x, pts) => m.quad(pts.map(([y, z]) => [k * x, y, z]), '#34506b', { ...glass, n: [k, 0, 0] });
    m.rbox(-0.68, 1.36, -0.36, 0.68, 1.47, 0.86, 0.05, colour, paint);
    m.quad([[-0.64, 1.39, -0.36], [0.64, 1.39, -0.36], [0.72, 0.86, -0.72], [-0.72, 0.86, -0.72]], '#3d5d7c', { ...glass, n: [0, 0.56, -0.83] });
    m.quad([[0.64, 1.39, 0.86], [-0.64, 1.39, 0.86], [-0.72, 0.86, 1.16], [0.72, 0.86, 1.16]], '#2f4a66', { ...glass, n: [0, 0.49, 0.87] });
    for (const k of [-1, 1]) {
      side(k, 0.68, [[1.39, -0.36], [1.39, 0.86], [0.86, 1.16], [0.86, -0.72]]);
      for (const [a, b] of [[[0.7, 0.88, -0.72], [0.64, 1.39, -0.36]], [[0.69, 0.88, 0.25], [0.69, 1.39, 0.25]], [[0.7, 0.88, 1.16], [0.64, 1.39, 0.86]]]) m.rod([k * a[0], a[1], a[2]], [k * b[0], b[1], b[2]], 0.04, 0.04, colour, { ...paint, seg: 6 });
      for (const z of [-1.15, 1.15]) {
        m.ball([k * 0.76, 0.33, z], 0.13, 0.33, 0.33, '#191a1f', { seg: 16, ring: 10 });
        m.ball([k * 0.875, 0.33, z], 0.03, 0.17, 0.17, '#cdd1d9', { seg: 12, ring: 6, gloss: 1.2 });
        m.ball([k * 0.9, 0.33, z], 0.02, 0.055, 0.055, '#7d828d', { seg: 8, ring: 5 });
      }
      m.rbox(k * 0.55 - 0.15, 0.6, -1.775, k * 0.55 + 0.15, 0.73, -1.73, 0.02, '#fff6cc', { glow: 0.8 });
      m.rbox(k * 0.55 - 0.14, 0.6, 1.73, k * 0.55 + 0.14, 0.73, 1.775, 0.02, '#e5352f', { glow: 0.6 });
      m.rbox(k * 0.8 - 0.07, 0.94, -0.62, k * 0.8 + 0.07, 1.05, -0.5, 0.02, colour, paint);
    }
    m.rbox(-0.3, 0.45, -1.78, 0.3, 0.58, -1.74, 0.01, '#22242b');
    m.rbox(-0.82, 0.32, -1.78, 0.82, 0.45, -1.68, 0.03, '#2c2f38');
    m.rbox(-0.82, 0.32, 1.68, 0.82, 0.45, 1.78, 0.03, '#2c2f38');
    mesh = GL.freeze(m);
    meshes.set(key, mesh);
    return mesh;
  }
  // Cars brake for anyone standing in their lane, and queue behind each other.
  function drive(dt, H, people) {
    const from = -34, length = H + 68;
    for (const c of cars) {
      const lane = LANES[c.lane];
      let stop = people.some(([x, z]) => { const d = (z - c.z) * lane.dir; return Math.abs(x - lane.x) < 1.15 && d > 1.2 && d < 5; });
      for (const o of cars) {
        if (o === c || o.lane !== c.lane) continue;
        const d = (((o.z - c.z) * lane.dir) % length + length) % length;
        if (d < 5.2) stop = true;
      }
      c.v = stop ? Math.max(0, c.v - 16 * dt) : Math.min(5.2 + c.lane, c.v + 3 * dt);
      c.z = from + ((((c.z - from) + lane.dir * c.v * dt) % length) + length) % length;
    }
  }
  const traffic = () => cars.map((c) => ({ mesh: carMesh(c.colour), x: LANES[c.lane].x, z: c.z, yaw: LANES[c.lane].dir < 0 ? 0 : Math.PI, moving: c.v > 0.5 }));
  // Is a parked or passing car in the way here?
  const hits = (x, y) => cars.some((c) => Math.abs(x - LANES[c.lane].x) < 1.0 && Math.abs(y - c.z) < 1.95);

  /* ---------- people who just walk past ---------- */
  const STROLL = [
    { x: -9.35, dir: 1, v: 1.25, at: 3, shirt: '#e2704a', hair: '#221812', skin: '#e8b48c' },
    { x: -9.85, dir: -1, v: 1.0, at: 19, shirt: '#3aa864', hair: '#a5622a', skin: '#f6d7b8' },
    { x: -9.3, dir: -1, v: 1.45, at: 40, shirt: '#8e5bc0', hair: '#4a2f22', skin: '#9c6644' },
    { x: -9.7, dir: 1, v: 1.1, at: 55, shirt: '#3f8fd2', hair: '#e3c16f', skin: '#c98e62' },
    { x: -1.95, dir: 1, v: 1.15, at: 24, shirt: '#d6a62c', hair: '#8a8a96', skin: '#e8b48c' },
  ];
  // They step round you instead of walking through.
  function walkers(t, H, people) {
    const from = -20, length = H + 40;
    return STROLL.map((w, i) => {
      const y = from + ((((w.at + w.dir * w.v * t) % length) + length) % length);
      let x = w.x;
      for (const [px, py] of people) {
        const near = 1 - Math.abs(py - y) / 2.6;
        if (near > 0 && Math.abs(px - w.x) < 1) x += (px > w.x ? -1 : 1) * Math.min(1, near * 1.6) * (1 - Math.abs(px - w.x)) * 1.1;
      }
      return { x, y, yaw: w.dir > 0 ? Math.PI : 0, moving: true, phase: i * 1.7, seed: 1013 * (i + 3), look: { shirt: w.shirt, hair: w.hair, skin: w.skin } };
    });
  }

  return { build, sky, openings, drive, traffic, hits, walkers };
})();
