'use strict';
// Isometric drawing of the shop, people and overlays.
const Render = (() => {
  const TW = 32, TH = 16, WALL = 74;
  let cv, ctx, width = 0, height = 0, dpr = 1, zoom = 1, camX = 0, camY = 0, placed = false;
  const iso = (x, y, z = 0) => [(x - y) * TW, (x + y) * TH - z];

  function init(canvas) { cv = canvas; ctx = cv.getContext('2d'); resize(); addEventListener('resize', resize); }
  function resize() {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    width = innerWidth; height = innerHeight;
    cv.width = width * dpr; cv.height = height * dpr;
    zoom = Math.max(0.85, Math.min(1.75, Math.min(width, height) / 440));
  }

  function poly(pts, fill, stroke) {
    ctx.beginPath();
    pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 1; ctx.stroke(); }
  }
  const quadL = (Y, x0, x1, z0, z1) => [iso(x0, Y, z0), iso(x1, Y, z0), iso(x1, Y, z1), iso(x0, Y, z1)];
  const quadR = (X, y0, y1, z0, z1) => [iso(X, y0, z0), iso(X, y1, z0), iso(X, y1, z1), iso(X, y0, z1)];
  const quadT = (x0, y0, x1, y1, z) => [iso(x0, y0, z), iso(x1, y0, z), iso(x1, y1, z), iso(x0, y1, z)];
  function box(x, y, w, d, h, top, left, right, z = 0) {
    poly(quadL(y + d, x, x + w, z, z + h), left);
    poly(quadR(x + w, y, y + d, z, z + h), right);
    poly(quadT(x, y, x + w, y + d, z + h), top);
  }
  function oval(x, y, rx, ry, fill) { ctx.fillStyle = fill; ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, 7); ctx.fill(); }
  function rounded(x, y, w, h, r, fill) {
    ctx.fillStyle = fill; ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r);
    ctx.fill();
  }
  function label(text, x, y, color, bg, size = 10) {
    ctx.font = `800 ${size}px system-ui, sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    if (bg) rounded(x - ctx.measureText(text).width / 2 - 5, y - size * 0.8, ctx.measureText(text).width + 10, size * 1.6, size * 0.7, bg);
    ctx.fillStyle = color; ctx.fillText(text, x, y + 0.5);
  }

  function room(shop, W_, H_, t) {
    const lit = shop.upgrades.lighting;
    for (let y = 0; y < H_; y++) for (let x = 0; x < W_; x++) {
      poly(quadT(x, y, x + 1, y + 1, 0), (x + y) % 2 ? '#b7875a' : '#ad7e52', '#00000018');
    }
    poly(quadL(H_, 0, W_, -12, 0), '#5b3d27');
    poly(quadR(W_, 0, H_, -12, 0), '#4b3220');
    poly(quadL(0, 0, W_, 0, WALL), lit ? '#5a5fa8' : '#474b88');
    poly(quadR(0, 0, H_, 0, WALL), lit ? '#4e5295' : '#3c4077');
    poly(quadL(0, 0, W_, 0, 8), '#2a2d55'); poly(quadR(0, 0, H_, 0, 8), '#262950');
    poly(quadL(0, 0, W_, WALL, WALL + 6), '#e9b872'); poly(quadR(0, 0, H_, WALL, WALL + 6), '#cf9f5e');
    for (let x = 8; x < W_ - 1; x += 4) { poly(quadL(0, x + 0.1, x + 1.9, 24, 60), '#141a3c'); poly(quadL(0, x + 0.25, x + 1.75, 28, 56), '#2e4a7d'); oval(...iso(x + 1.4, 0, 49), 4, 4, '#fdf3c0'); }
    // shop name painted on the back wall
    const [sx, sy] = iso(3, 0, 50);
    ctx.save(); ctx.translate(sx, sy); ctx.transform(1, 0.5, 0, 1, 0, 0);
    ctx.font = '900 15px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillStyle = '#ffd98a'; ctx.fillText(shop.name.slice(0, 18), 0, 0); ctx.restore();
    // door with its sign
    const d = World.DOOR.y;
    poly(quadR(0, d - 0.05, d + 1.05, 0, 62), '#e9b872');
    poly(quadR(0, d + 0.05, d + 0.95, 0, 57), shop.open ? '#9fd8ef' : '#283052');
    const [dx, dy] = iso(0, d + 0.5, 72);
    label(shop.open ? 'OPEN' : 'CLOSED', dx + 10, dy, '#fff', shop.open ? '#1f9d5b' : '#b73848', 10);
    poly(quadT(0.1, World.DELIVERY.y + 0.1, 0.9, World.DELIVERY.y + 0.9, 0), '#ffffff22', '#ffffff55');
    if (lit >= 1) for (let x = 2; x < W_; x += 4) { const [lx, ly] = iso(x, 0.4, WALL); oval(lx, ly, 10, 5, '#fff6c8'); oval(lx, ly + 6, 22, 14, '#fff6c822'); }
  }

  function flat(f) {
    if (f.kind === 'rug') { poly(quadT(f.x + 0.04, f.y + 0.04, f.x + 0.96, f.y + 0.96, 0), '#b23a55'); poly(quadT(f.x + 0.18, f.y + 0.18, f.x + 0.82, f.y + 0.82, 0), '#e06a5a'); poly(quadT(f.x + 0.38, f.y + 0.38, f.x + 0.62, f.y + 0.62, 0), '#ffd98a'); }
  }
  function wallItem(f, t) {
    // Items on the y = 0 wall face forward; items on the x = 0 wall face right.
    const q = (a, b, z0, z1) => (f.y === 0 ? quadL(0.01, f.x + a, f.x + b, z0, z1) : quadR(0.01, f.y + a, f.y + b, z0, z1));
    if (f.kind === 'poster') { poly(q(0.12, 0.88, 22, 66), '#fff7e3'); poly(q(0.2, 0.8, 28, 60), '#ff7a45'); poly(q(0.35, 0.65, 34, 52), '#ffd23f'); }
    else {
      const glow = 0.6 + Math.sin(t * 4) * 0.4;
      poly(q(0.08, 0.92, 30, 62), '#151233');
      ctx.globalAlpha = glow; poly(q(0.16, 0.84, 36, 56), '#ff4fd8'); poly(q(0.3, 0.7, 41, 51), '#5ff5ff'); ctx.globalAlpha = 1;
    }
  }

  function shelf(f, shop) {
    const x = f.x + 0.08, y = f.y + 0.14, w = 0.84, d = 0.72, prod = Catalog.PRODUCTS[f.product];
    oval(...iso(f.x + 0.5, f.y + 0.5), 28, 13, '#0000002e');
    box(x, y, w, d, 46, '#c89460', '#8a5c36', '#704928');
    const cap = Catalog.SHELF_CAPACITY[shop.upgrades.shelves], fill = f.count ? Math.max(1, Math.round(f.count / cap * 12)) : 0;
    let n = 0;
    for (let row = 2; row >= 0; row--) {
      const z = 5 + row * 13.5;
      poly(quadL(y + d, x + 0.04, x + w - 0.04, z, z + 11), '#3a2415');
      poly(quadR(x + w, y + 0.05, y + d - 0.05, z, z + 11), '#2e1c10');
      for (let i = 0; i < 4; i++, n++) {
        if (n >= fill) continue;
        const u = x + 0.07 + i * 0.185;
        poly(quadL(y + d + 0.001, u, u + 0.14, z, z + 9.5), prod.color);
        poly(quadL(y + d + 0.002, u + 0.02, u + 0.12, z + 3.5, z + 6), '#ffffffaa');
        const v = y + 0.09 + i * 0.14;
        poly(quadR(x + w + 0.001, v, v + 0.1, z, z + 9), prod.color);
      }
    }
    const [tx, ty] = iso(f.x + 0.5, f.y + 0.5, 56);
    if (prod) label(f.count ? `$${shop.prices[f.product]}` : 'EMPTY', tx, ty, '#2b1a00', f.count ? '#ffe2a8' : '#ff9aa5', 9);
    else label('set up', tx, ty, '#fff', '#6668', 9);
  }

  function counter(tile, shop) {
    const x = tile, y = World.COUNTER.y;
    box(x, y + 0.14, 1, 0.72, 25, '#e4b57c', '#8f5b3a', '#77472c');
    poly(quadL(y + 0.861, x + 0.1, x + 0.9, 5, 19), '#a56c45');
    if (tile === World.COUNTER.x) {
      box(x + 0.25, y + 0.3, 0.5, 0.36, 9, '#4a4f7a', '#333760', '#282c50', 25);
      box(x + 0.33, y + 0.36, 0.34, 0.1, 11, '#7df0c0', '#1d2140', '#1d2140', 34);
    } else {
      box(x + 0.3, y + 0.34, 0.3, 0.24, 5, '#ff7a45', '#c9552a', '#a8431f', 25);
      oval(...iso(x + 0.75, y + 0.6, 28), 5, 3.5, '#ffd54a');
    }
  }

  function display(tile, shop) {
    const x = tile, y = World.DISPLAY.y, half = tile - World.DISPLAY.x;
    box(x, y + 0.1, 1, 0.75, 17, '#2a2f5c', '#7b5133', '#66412a');
    const slots = Catalog.DISPLAY_SLOTS[shop.upgrades.display], per = slots / 2;
    shop.display.slice(half * per, (half + 1) * per).forEach((d, i) => {
      const c = Catalog.card(d.card), cols = per > 5 ? 4 : 3, u = x + 0.08 + (i % cols) * (0.86 / cols), z = 19 + Math.floor(i / cols) * (per > 5 ? 9 : 13);
      poly(quadL(y + 0.5, u, u + 0.7 / cols, z, z + (per > 5 ? 8 : 11)), Catalog.ELEMENTS[c.element].color, c.rank >= 3 || c.foil ? '#fff' : '#0004');
    });
    ctx.globalAlpha = 0.22;
    box(x, y + 0.1, 1, 0.75, 24, '#dff6ff', '#9fd8ff', '#7fc0ee', 17);
    ctx.globalAlpha = 1;
    poly(quadT(x, y + 0.1, x + 1, y + 0.85, 41), null, '#e7f7ff99');
  }

  function decor(f, t) {
    const x = f.x, y = f.y, mid = iso(x + 0.5, y + 0.5);
    oval(mid[0], mid[1], 22, 11, '#0000002e');
    if (f.kind === 'plant') {
      box(x + 0.32, y + 0.32, 0.36, 0.36, 14, '#5a3a24', '#c2673e', '#a5522e');
      for (const [dx, dy, r] of [[0, -26, 11], [-9, -19, 9], [9, -20, 9], [-4, -33, 8], [6, -32, 7]]) oval(mid[0] + dx + Math.sin(t + dx) * 0.6, mid[1] + dy, r, r, dy < -25 ? '#5ccf72' : '#3aa85a');
    } else if (f.kind === 'bench') {
      box(x + 0.25, y + 0.25, 0.1, 0.1, 16, '#754', '#543', '#432'); box(x + 0.65, y + 0.65, 0.1, 0.1, 16, '#754', '#543', '#432');
      box(x + 0.12, y + 0.12, 0.76, 0.76, 4, '#2f8f6a', '#1f6449', '#18503a', 16);
      poly(quadT(x + 0.25, y + 0.35, x + 0.45, y + 0.65, 21), '#fff'); poly(quadT(x + 0.55, y + 0.3, x + 0.75, y + 0.6, 21), '#ffb347');
    } else if (f.kind === 'tank') {
      box(x + 0.14, y + 0.2, 0.72, 0.6, 16, '#333', '#2b2f4a', '#22253c');
      ctx.globalAlpha = 0.75; box(x + 0.14, y + 0.2, 0.72, 0.6, 24, '#aee6ff', '#3a9bd9', '#2c7fb8', 16); ctx.globalAlpha = 1;
      for (let i = 0; i < 3; i++) { const p = iso(x + 0.3 + (Math.sin(t * (0.7 + i * 0.3) + i * 2) + 1) * 0.2, y + 0.8, 22 + i * 6); oval(p[0], p[1], 4, 2.5, ['#ffb347', '#ff6b7a', '#ffe14a'][i]); }
    } else if (f.kind === 'statue') {
      box(x + 0.18, y + 0.18, 0.64, 0.64, 14, '#cfd3e8', '#9ea2c0', '#868aa8');
      oval(mid[0], mid[1] - 27, 12, 14, '#f0b63a'); oval(mid[0], mid[1] - 46, 10, 9, '#ffc94d');
      poly([[mid[0] - 9, mid[1] - 50], [mid[0] - 14, mid[1] - 66], [mid[0] - 2, mid[1] - 54]], '#ffc94d'); poly([[mid[0] + 9, mid[1] - 50], [mid[0] + 14, mid[1] - 66], [mid[0] + 2, mid[1] - 54]], '#ffc94d');
      poly([[mid[0] - 10, mid[1] - 32], [mid[0] - 28, mid[1] - 48], [mid[0] - 12, mid[1] - 20]], '#e0a020'); poly([[mid[0] + 10, mid[1] - 32], [mid[0] + 28, mid[1] - 48], [mid[0] + 12, mid[1] - 20]], '#e0a020');
      oval(mid[0] - 4, mid[1] - 47, 1.6, 2, '#432'); oval(mid[0] + 4, mid[1] - 47, 1.6, 2, '#432');
    } else if (f.kind === 'arcade') {
      box(x + 0.2, y + 0.2, 0.6, 0.6, 56, '#8d4fd1', '#6b33ad', '#55278e');
      poly(quadL(y + 0.801, x + 0.28, x + 0.72, 30, 48), '#0b1030');
      poly(quadL(y + 0.802, x + 0.32 + (Math.sin(t * 3) + 1) * 0.12, x + 0.42 + (Math.sin(t * 3) + 1) * 0.12, 34, 40), '#7dffa0');
      poly(quadL(y + 0.801, x + 0.25, x + 0.75, 20, 26), '#ffb347');
    }
  }

  function parcel(n) {
    const y = World.DELIVERY.y;
    box(0.2, y + 0.2, 0.6, 0.6, 18, '#d9a86a', '#b98246', '#9c6b36');
    poly(quadT(0.44, y + 0.2, 0.56, y + 0.8, 18.5), '#efe1c4');
    if (n > 1) box(0.3, y + 0.28, 0.45, 0.45, 13, '#e3b77c', '#c08c50', '#a8743c', 18);
  }

  function person(a, t) {
    const [x, y] = iso(a.x, a.y), moving = a.moving, look = a.look;
    const swing = moving ? Math.sin(t * 13 + a.phase) * 3.5 : 0;
    const jump = a.anim === 'cheer' ? Math.abs(Math.sin(t * 11)) * 6 : 0;
    const bob = moving ? Math.abs(Math.sin(t * 13 + a.phase)) * 1.8 : Math.sin(t * 2 + a.phase) * 0.6;
    const up = bob + jump, dir = a.face ? 1 : -1;
    oval(x, y, 11, 5, '#00000045');
    if (a.ring) { ctx.strokeStyle = a.ring; ctx.lineWidth = 2; ctx.beginPath(); ctx.ellipse(x, y, 14, 7, 0, 0, 7); ctx.stroke(); }
    ctx.fillStyle = '#2c3157';
    ctx.fillRect(x - 6, y - 12 - jump, 5, 11 - Math.max(0, swing)); ctx.fillRect(x + 1, y - 12 - jump, 5, 11 - Math.max(0, -swing));
    rounded(x - 9, y - 29 - up, 18, 19, 6, look.shirt);
    ctx.strokeStyle = look.skin; ctx.lineWidth = 4; ctx.lineCap = 'round';
    for (const s of [-1, 1]) {
      let hx = x + s * 11, hy = y - 15 - up + s * swing;
      if (a.anim === 'cheer') { hx = x + s * 15; hy = y - 40 - up; }
      else if (a.anim === 'work' || a.anim === 1) { hx = x + dir * 13 + s * 3; hy = y - 24 - up + Math.sin(t * 18 + s) * 4; }
      ctx.beginPath(); ctx.moveTo(x + s * 8, y - 25 - up); ctx.lineTo(hx, hy); ctx.stroke();
    }
    oval(x, y - 37 - up, 9.5, 9.5, look.skin);
    ctx.fillStyle = look.hair; ctx.beginPath(); ctx.arc(x, y - 38 - up, 10, Math.PI, 0); ctx.lineTo(x + 10, y - 36 - up); ctx.quadraticCurveTo(x, y - 46 - up, x - 10, y - 36 - up); ctx.fill();
    if (look.hat) { rounded(x - 10, y - 49 - up, 20, 8, 4, look.shirt); ctx.fillStyle = look.shirt; ctx.fillRect(x + dir * 5 - 6, y - 43 - up, 12, 3); }
    oval(x + dir * 1.5 - 3, y - 36 - up, 1.4, 1.8, '#231a2e'); oval(x + dir * 1.5 + 3, y - 36 - up, 1.4, 1.8, '#231a2e');
    if (a.bag) { rounded(x + dir * 9 - 5, y - 17 - up, 11, 11, 2, '#f4d58d'); label(String(a.bag), x + dir * 9 + 0.5, y - 11 - up, '#2b1a00', null, 8); }
  }

  function overheads(a) {
    const [x, y] = iso(a.x, a.y);
    if (a.name) label(a.name, x, y - 58, a.nameColor || '#fff', '#12142bd0', 10);
    if (a.bubble) label(a.bubble, x, y - (a.name ? 74 : 56), '#1a1a2e', '#fffffff0', 10);
    if (a.emote) { ctx.font = '22px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.fillText(a.emote.e, x, y - 76 - a.emote.age * 10); }
  }

  const look = (i) => ({ skin: ['#f2c9a0', '#d79c6e', '#9c6644', '#f6d7b8'][i % 4], shirt: ['#8d99ae', '#c77dff', '#6a994e', '#e76f51', '#457b9d', '#f4a261', '#e5989b', '#2a9d8f'][i % 8], hair: ['#2b1d14', '#7a4b27', '#d9b26f', '#444'][(i * 3) % 4], hat: i === 5 });

  // view: { shop, actors, ghost, focus: {x, y}, t, dt, marks }
  function draw(view) {
    const { shop, t } = view;
    const { W, H } = World.size(shop);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const bg = ctx.createLinearGradient(0, 0, 0, height);
    bg.addColorStop(0, '#1b1e42'); bg.addColorStop(1, '#0d0f24');
    ctx.fillStyle = bg; ctx.fillRect(0, 0, width, height);
    const focus = iso(view.focus.x, view.focus.y), centre = iso(W / 2, H / 2);
    const tx = focus[0] * 0.75 + centre[0] * 0.25, ty = focus[1] * 0.75 + centre[1] * 0.25 - 24;
    const k = placed ? Math.min(1, view.dt * 6) : 1;
    camX += (tx - camX) * k; camY += (ty - camY) * k; placed = true;
    ctx.translate(width / 2, height / 2 - 14); ctx.scale(zoom, zoom); ctx.translate(-camX, -camY);

    room(shop, W, H, t);
    for (const f of shop.fixtures) if (f.type === 'decor' && World.layerOf(f) === 'floor') flat(f);
    for (const f of shop.fixtures) if (f.type === 'decor' && World.layerOf(f) === 'wall') wallItem(f, t);

    const items = [];
    for (let i = 0; i < 2; i++) {
      items.push({ d: World.COUNTER.x + i + World.COUNTER.y + 1, draw: () => counter(World.COUNTER.x + i, shop) });
      items.push({ d: World.DISPLAY.x + i + World.DISPLAY.y + 1, draw: () => display(World.DISPLAY.x + i, shop) });
    }
    for (const f of shop.fixtures) {
      if (f.type === 'shelf') items.push({ d: f.x + f.y + 1, draw: () => shelf(f, shop) });
      else if (World.layerOf(f) === 'solid') items.push({ d: f.x + f.y + 1, draw: () => decor(f, t) });
    }
    const arrived = (shop.deliveries || []).filter((d) => d.arrived).length;
    if (arrived) items.push({ d: World.DELIVERY.y + 1, draw: () => parcel(arrived) });
    for (const a of view.actors) items.push({ d: a.x + a.y, draw: () => person(a.look ? a : Object.assign(a, { look: look(a.tint) }), t) });
    items.sort((a, b) => a.d - b.d);
    for (const it of items) it.draw();

    if (view.ghost) for (const g of view.ghost) poly(quadT(g.x + 0.05, g.y + 0.05, g.x + 0.95, g.y + 0.95, 1), g.ok ? '#4fd18b77' : '#ff6b7a55', g.ok ? '#eafff2' : '#ffd5da');
    for (const a of view.actors) overheads(a);
    // Alerts stay on screen: if the spot is out of view they stick to the edge and can be tapped.
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    shownMarks = view.marks.map((m) => {
      const p = toScreen(m.x, m.y, m.z);
      const x = Math.max(52, Math.min(width - 52, p.x)), y = Math.max(120, Math.min(height - 215, p.y)) + Math.sin(t * 5) * 3;
      label(m.text, x, y, '#2b1a00', '#ffd54a', 13);
      return { kind: m.kind, x, y };
    });
  }
  let shownMarks = [];
  const markAt = (px, py) => { const m = shownMarks.find((k) => Math.abs(k.x - px) < 48 && Math.abs(k.y - py) < 22); return m ? m.kind : null; };

  // Screen point to shop floor coordinates (z = height above the floor).
  function toWorld(px, py, z = 0) {
    const sx = (px - width / 2) / zoom + camX, sy = (py - (height / 2 - 14)) / zoom + camY + z;
    return { x: (sx / TW + sy / TH) / 2, y: (sy / TH - sx / TW) / 2 };
  }
  function toScreen(x, y, z = 0) {
    const [sx, sy] = iso(x, y, z);
    return { x: (sx - camX) * zoom + width / 2, y: (sy - camY) * zoom + height / 2 - 14 };
  }

  return { init, draw, toWorld, toScreen, markAt, marks: () => shownMarks };
})();
