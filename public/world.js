// Deterministic city: every player builds exactly the same world.
'use strict';
function buildWorld() {
  const S = SHARED, P = S.PITCH, lists = { box: [], sphere: [], cyl: [], cone: [] }, solids = [];
  let seed = 1337;
  const rnd = (a = 1, b = 0) => { seed = (seed * 48271) % 2147483647; return b + (seed / 2147483647) * (a - b); };
  const pick = a => a[Math.floor(rnd(a.length))];
  const put = (mesh, ...a) => Renderer.put(lists[mesh], ...a);
  const box = (x, y, z, sx, sy, sz, color, mat = 0, yaw = 0) => put('box', x, y, z, sx, sy, sz, color, mat, yaw);
  const solid = (x, z, sx, sz, h = 50) => solids.push({ x0: x - sx/2, x1: x + sx/2, z0: z - sz/2, z1: z + sz/2, h });
  const building = (x, z, w, d, h, color) => {
    box(x, h/2, z, w, h, d, color, 1); solid(x, z, w, d, h);
    box(x, h + .35, z, w + .6, .7, d + .6, 0x55585e);
    for (let i = 0; i < 3; i++) box(x + rnd(w*.3, -w*.3), h + 1.3, z + rnd(d*.3, -d*.3), rnd(4, 1.5), rnd(2.2, 1), rnd(4, 1.5), 0x70757c);
    if (h > 55) { put('cyl', x, h + 8, z, .35, 16, .35, 0x999999); put('sphere', x, h + 16, z, .9, .9, .9, 0xff3020, 5); }
  };
  const tree = (x, z, s = 1) => {
    put('cyl', x, 1.4*s, z, .45*s, 2.8*s, .45*s, 0x4a3526);
    const g = pick([0x2f5a2a, 0x3b6b30, 0x466f2c]);
    put('sphere', x, 3.7*s, z, 3.2*s, 2.8*s, 3.2*s, g, 6);
    put('sphere', x + .8*s, 4.6*s, z + .4*s, 2.2*s, 2*s, 2.2*s, g, 6);
    solid(x, z, .5, .5, 3);
  };
  const palm = (x, z) => {
    put('cyl', x, 3, z, .4, 6, .4, 0x7a5c3c);
    for (let i = 0; i < 6; i++) { const a = i * 1.047; put('sphere', x + Math.sin(a)*1.5, 6, z + Math.cos(a)*1.5, .7, .25, 3.4, 0x3f7a34, 6, a, .3); }
    solid(x, z, .5, .5, 6);
  };
  const lamp = (x, z, dx) => {
    put('cyl', x, 3, z, .2, 6, .2, 0x2b2e33);
    box(x + dx*.7, 6, z, 1.6, .14, .2, 0x2b2e33); box(x + dx*1.4, 5.9, z, .7, .18, .4, 0xffd9a0, 5);
    solid(x, z, .3, .3, 6);
  };
  const labels = [];
  const sign = (x, y, z, w, color) => box(x, y, z, w, 1.1, .3, color, 5);

  // terrain, sea and beach (south = +z)
  box(0, -1.05, -200, 1100, 2, 1150, 0x4d6b38, 6);
  box(0, -1.0, 400, 1100, 2, 50, 0xd6bd88, 6);
  box(0, -1.6, 900, 2400, 2, 950, 0x0a4a66, 3);
  for (let x = -360; x <= 360; x += 26) palm(x + rnd(6, -6), rnd(412, 390));
  // port with containers, piers and boats
  for (const px of [180, 250, 320]) {
    box(px, -.2, 470, 9, .8, 95, 0x8a7356);
    put('box', px + 16, .1, 480, 6, 1.6, 15, 0xe8e8ec, 4); put('box', px + 16, 1.4, 478, 3.6, 1.2, 5, 0x1c2a3a, 7);
  }
  for (let i = 0; i < 40; i++) {
    const x = 160 + (i % 8) * 24, z = 394 + (i % 2) * 8;
    for (let k = 0; k <= Math.floor(rnd(3)); k++) box(x, 1.3 + k*2.6, z, 12, 2.6, 3, pick([0xa63d2f, 0x2e5f8a, 0xc08a2d, 0x3f7a55]));
    solid(x, z, 12, 3, 8);
  }
  // roads
  const len = P * S.N + S.ROAD;
  for (let i = 0; i <= S.N; i++) {
    box(S.line(i), -.02, 0, S.ROAD, .1, len, 0x222222, 2);
    box(0, -.025, S.line(i), len, .1, S.ROAD, 0x222222, 2);
  }
  // blocks
  for (let i = 0; i < S.N; i++) for (let j = 0; j < S.N; j++) {
    const [cx, cz] = S.block(i, j), inner = P - S.ROAD;
    box(cx, .02, cz, inner, .2, inner, 0x8d8a85, 8);
    for (const s of [-1, 1]) {
      lamp(cx + s * (inner/2 - .7), cz - 14, s); lamp(cx + s * (inner/2 - .7), cz + 14, s);
    }
    const downtown = Math.hypot(i - 4.5, j - 4.5);
    const bizKey = Object.keys(S.BUSINESSES).find(k => S.BUSINESSES[k].pos[0] === cx && S.BUSINESSES[k].pos[1] === cz);
    if (bizKey) {
      const col = { truck: 0xffa030, diner: 0xff3b5c, ware: 0x30c0ff, club: 0xc040ff, pent: 0x40ffb0 }[bizKey];
      const h = bizKey === 'pent' ? 62 : bizKey === 'truck' ? 4 : 11;
      const w = bizKey === 'truck' ? 8 : 34;
      building(cx, cz, w, bizKey === 'truck' ? 4 : 30, h, bizKey === 'ware' ? 0x6d7780 : 0x3a3440);
      for (const s of [-1, 1]) box(cx + s*(w/2 + .2), Math.min(h - 1, 5), cz, .3, 1.2, w > 10 ? 20 : 3, col, 5);
      sign(cx, Math.min(h - 1, 5), cz + (bizKey === 'truck' ? 2.2 : 15.2), w * .7, col);
      labels.push([S.BUSINESSES[bizKey].name, cx, h + 4, cz]);
      tree(cx - 24, cz - 24); tree(cx + 24, cz + 24);
    } else if (i === 5 && j === 5) { // central park with basketball court
      box(cx, .14, cz, 54, .1, 54, 0x3f6e33, 6);
      box(cx + 8, .22, cz - 8, 24, .06, 15, 0xa85a38, 8);
      for (const s of [-1, 1]) { put('cyl', cx + 8 + s*11.5, 1.6, cz - 8, .2, 3.2, .2, 0x333333); box(cx + 8 + s*11.3, 3.3, cz - 8, .15, 1.1, 1.8, 0xffffff); put('cyl', cx + 8 + s*10.8, 3, cz - 8, .8, .08, .8, 0xff6a20); }
      put('cyl', cx - 14, .6, cz + 12, 10, 1, 10, 0xb9b4aa); put('cyl', cx - 14, 1.15, cz + 12, 9, .1, 9, 0x2a6a90, 3); put('cyl', cx - 14, 2.2, cz + 12, 1, 3, 1, 0xb9b4aa);
      solid(cx - 14, cz + 12, 8, 8, 1.2);
      for (let k = 0; k < 18; k++) tree(cx + rnd(25, -25), cz + (k % 2 ? rnd(27, 16) : -rnd(27, 19)), rnd(1.2, .8));
    } else if (downtown < 2.6) { // skyscrapers
      for (const [dx, dz] of [[-14,-14],[14,-14],[-14,14],[14,14]]) {
        const h = rnd(95, 28) * (1.15 - downtown * .14);
        const w = rnd(24, 17), d = rnd(24, 17), c = pick([0x8696a8, 0xb4ada0, 0x5d6a7c, 0x9b8777, 0x46525f, 0xc9c6c0]);
        building(cx + dx, cz + dz, w, d, h, c);
        if (rnd() > .6) building(cx + dx, cz + dz, w*.6, d*.6, h + rnd(20, 8), c);
      }
    } else if (i >= 7 && j >= 7) { // industrial
      for (const dz of [-14, 14]) {
        building(cx - 4, cz + dz, 40, 20, rnd(10, 7), pick([0x7b7f84, 0x8a6a55, 0x5f6b70]));
        put('cyl', cx + 22, 7, cz + dz, 4, 14, 4, 0x8b8f93); solid(cx + 22, cz + dz, 4, 4, 14);
      }
    } else if (i <= 2 && j <= 2) { // villas with pools
      box(cx, .14, cz, 52, .1, 52, 0x4a7d3a, 6);
      building(cx - 6, cz - 10, 22, 14, rnd(9, 7), pick([0xf0ebe0, 0xe0d2bc, 0xd8dde2]));
      box(cx + 10, .22, cz + 12, 14, .1, 8, 0x1d86a8, 3); box(cx + 10, .2, cz + 12, 16, .06, 10, 0xe8e4da);
      for (let k = -2; k <= 2; k++) palm(cx + k*11, cz + 24);
      tree(cx - 20, cz + 8); tree(cx + 20, cz - 18);
    } else if (i <= 1 || j <= 1 || i >= 8) { // suburbs
      for (const [dx, dz] of [[-14,-14],[14,-14],[-14,14],[14,14]]) {
        const h = rnd(6, 4), c = pick([0xc9b59a, 0x9db0bd, 0xbd8f7b, 0xd9d3c4, 0x8fa58c]);
        building(cx + dx, cz + dz, 13, 11, h, c);
        put('cone', cx + dx, h + 2.8, cz + dz, 19, 4.2, 16, pick([0x7a3b2e, 0x3d3f46, 0x5a4636]), 0, Math.PI/4);
        tree(cx + dx + (dx > 0 ? 10 : -10), cz + dz, rnd(1, .7));
      }
    } else { // mixed city blocks
      for (const [dx, dz] of [[-13,-13],[13,-13],[-13,13],[13,13]]) {
        const h = rnd(26, 9), c = pick([0x9a5b45, 0xb39a7c, 0x74777c, 0x86503c, 0xa8a29a]);
        building(cx + dx, cz + dz, 22, 22, h, c);
        if (rnd() > .5) sign(cx + dx, 3.6, cz + dz + (dz > 0 ? 11.2 : -11.2), rnd(12, 6), pick([0xff4466, 0x33ddff, 0xffcc33, 0x66ff88]));
      }
    }
  }
  // gas station north-west of the centre
  const [gx, gz] = [S.line(2) + 16, S.line(5) + 16];
  labels.push(['Tankstelle / Werkstatt', gx, 8, gz]);
  // countryside and mountains
  for (let k = 0; k < 500; k++) {
    const x = rnd(540, -540), z = rnd(370, -560);
    if (Math.abs(x) < 390 && z > -390) continue;
    tree(x, z, rnd(1.6, .8));
  }
  for (let k = 0; k < 34; k++) {
    const x = -760 + k * 46 + rnd(20, -20), z = rnd(-640, -780), h = rnd(210, 90);
    put('cone', x, h/2 - 4, z, h*1.9, h, h*1.6, pick([0x55604f, 0x4a5548, 0x61665c]), 6, rnd(6));
    if (h > 150) put('cone', x, h*.86 - 4, z, h*.54, h*.285, h*.46, 0xe8ecf0, 0, 0);
  }
  // spatial hash for collision
  const grid = new Map(), key = (a, b) => a + ',' + b;
  for (const s of solids) for (let a = Math.floor(s.x0/24); a <= Math.floor(s.x1/24); a++) for (let b = Math.floor(s.z0/24); b <= Math.floor(s.z1/24); b++) {
    if (!grid.has(key(a, b))) grid.set(key(a, b), []);
    grid.get(key(a, b)).push(s);
  }
  // push a circle out of all solids; returns how hard it hit
  function collide(p, r) {
    let hit = null;
    for (const s of grid.get(key(Math.floor(p.x/24), Math.floor(p.z/24))) || []) {
      if (p.y > s.h) continue;
      const nx = Math.max(s.x0, Math.min(p.x, s.x1)), nz = Math.max(s.z0, Math.min(p.z, s.z1));
      let dx = p.x - nx, dz = p.z - nz, d = Math.hypot(dx, dz);
      if (d >= r) continue;
      if (d < 1e-4) { dx = p.x - (s.x0 + s.x1)/2; dz = p.z - (s.z0 + s.z1)/2; d = Math.hypot(dx, dz) || 1; p.x += dx/d*r; p.z += dz/d*r; }
      else { p.x += dx/d*(r - d); p.z += dz/d*(r - d); }
      hit = [dx/d, dz/d];
    }
    p.x = Math.max(-540, Math.min(540, p.x)); p.z = Math.max(-560, Math.min(420, p.z));
    return hit;
  }
  return { lists, collide, labels, solids, gas: [gx, gz] };
}
