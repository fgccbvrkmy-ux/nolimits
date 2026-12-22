'use strict';
// The shop seen through your own eyes. World x/z are the floor tiles, y is height in metres.
const Render = (() => {
  const EYE = 1.58, CEIL = 3.1, TAU = Math.PI * 2;
  // Low afternoon sun from the street side, so it falls in through the windows.
  const SUN = (() => { const v = [-0.7, 0.55, 0.3], l = Math.hypot(...v); return v.map((x) => x / l); })();
  const cast = [];
  let cv, lay, ctx, width = 0, height = 0, dpr = 1, maxDpr = 2, fovY = 1;
  let eye = [0, EYE, 0], fwd = [0, 0, -1], right = [1, 0, 0], up = [0, 1, 0], shift = 0;
  let roomW = 10, roomH = 10, sunM = null, lampSpots = [], targets = [], marksShown = [], ok = true;
  let slow = { since: 0, frames: 0, fixed: false };

  function init(canvas, labels) {
    cv = canvas; lay = labels; ctx = lay.getContext('2d');
    ok = GL.init(cv);
    resize();
    addEventListener('resize', resize);
    addEventListener('orientationchange', () => setTimeout(resize, 350));
    return ok;
  }
  function resize() {
    // Phones have very fine screens; drawing every dot of them costs battery for little gain.
    dpr = Math.min(maxDpr, window.devicePixelRatio || 1, Math.min(innerWidth, innerHeight) < 600 ? 1.75 : 2);
    width = innerWidth; height = innerHeight;
    for (const c of [cv, lay]) { c.width = Math.round(width * dpr); c.height = Math.round(height * dpr); }
    const a = width / height;
    // Landscape sees about 90 degrees sideways; an upright phone gets a taller view.
    fovY = a >= 1 ? Math.min(1.05, Math.max(0.86, 2 * Math.atan(1 / a))) : 1.4;
  }
  // 2 = everything, 1 = no shadows, 0 = no shadows and fewer pixels. Without a number it adapts by itself.
  function quality(level) {
    slow.fixed = level !== undefined;
    if (level === undefined) return;
    GL.shadows(level >= 2);
    maxDpr = level >= 1 ? 2 : 1;
    resize();
  }
  function adapt(now) {
    if (slow.fixed) return;
    if (!slow.since) { slow.since = now; slow.frames = 0; return; }
    slow.frames++;
    const span = now - slow.since;
    if (span < 3000) return;
    const fps = slow.frames * 1000 / span;
    slow.since = now; slow.frames = 0;
    if (document.hidden || fps > 26 || fps < 1) return;
    if (GL.hasShadows()) GL.shadows(false); else if (maxDpr > 1) { maxDpr = 1; resize(); }
  }

  /* ---------- painted textures ---------- */
  const font = (px, weight = 900) => `${weight} ${px}px system-ui, -apple-system, "Segoe UI", sans-serif`;
  // The same "random" numbers every time, so textures do not change between visits.
  const seeded = (seed) => () => { seed = (seed * 16807 + 11) % 2147483647; return seed / 2147483647; };
  function noise(g, w, h, n, alpha, seed = 5) {
    const r = seeded(seed);
    for (let i = 0; i < n; i++) { g.fillStyle = r() < 0.5 ? `rgba(0,0,0,${alpha})` : `rgba(255,255,255,${alpha})`; g.fillRect(r() * w, r() * h, 1 + r() * 2, 1 + r() * 2); }
  }
  function rounded(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }

  const T = {
    floor: () => GL.texture('floor', 512, 512, (g) => {
      const r = seeded(77);
      for (let row = 0; row < 12; row++) {
        const y = row * 512 / 12, h = 512 / 12;
        let x = -r() * 300;
        while (x < 512) {
          const len = 190 + r() * 200, base = ['#b08a63', '#a47e58', '#b99470', '#9d7752', '#ad875f', '#c09a74'][Math.floor(r() * 6)];
          for (const off of [0, 512]) {
            g.save(); g.beginPath(); g.rect(x + off, y, len, h); g.clip();
            g.fillStyle = base; g.fillRect(x + off, y, len, h);
            const s = seeded(Math.floor(r() * 1e6) + 3);
            for (let i = 0; i < 16; i++) {
              g.strokeStyle = `rgba(95,58,28,${0.07 + s() * 0.14})`; g.lineWidth = 0.6 + s() * 1.8;
              const gy = y + s() * h, amp = s() * 5;
              g.beginPath(); g.moveTo(x + off, gy);
              g.bezierCurveTo(x + off + len * 0.3, gy + amp, x + off + len * 0.6, gy - amp, x + off + len, gy + s() * 4 - 2);
              g.stroke();
            }
            if (s() < 0.25) { g.fillStyle = 'rgba(80,45,20,.35)'; g.beginPath(); g.ellipse(x + off + s() * len, y + h / 2, 7, 3.5, 0, 0, TAU); g.fill(); }
            g.restore();
          }
          g.fillStyle = 'rgba(50,28,12,.5)'; g.fillRect(x, y, 2, h);
          x += len;
        }
        g.fillStyle = 'rgba(50,28,12,.45)'; g.fillRect(0, y, 512, 1.6);
      }
    }, true),
    plaster: () => GL.texture('plaster', 256, 256, (g) => {
      g.fillStyle = '#f2f1ee'; g.fillRect(0, 0, 256, 256); noise(g, 256, 256, 3600, 0.045);
      // Roller marks and a few scuffs, so paint looks like paint.
      const r = seeded(14);
      for (let i = 0; i < 26; i++) { g.fillStyle = `rgba(${r() < 0.5 ? '0,0,0' : '255,255,255'},${0.012 + r() * 0.02})`; g.fillRect(r() * 256, 0, 8 + r() * 22, 256); }
      for (let i = 0; i < 9; i++) { g.fillStyle = `rgba(90,80,70,${0.04 + r() * 0.05})`; g.beginPath(); g.ellipse(r() * 256, r() * 256, 4 + r() * 14, 1 + r() * 3, r() * 3, 0, TAU); g.fill(); }
    }, true),
    ceiling: () => GL.texture('ceiling', 256, 256, (g) => {
      g.fillStyle = '#e9e8e4'; g.fillRect(0, 0, 256, 256); noise(g, 256, 256, 1800, 0.05, 9);
      g.fillStyle = '#b9b7b0'; g.fillRect(0, 0, 256, 4); g.fillRect(0, 0, 4, 256); g.fillRect(0, 126, 256, 3); g.fillRect(126, 0, 3, 256);
    }, true),
    pegboard: () => GL.texture('pegboard', 128, 128, (g) => {
      g.fillStyle = '#e7e5de'; g.fillRect(0, 0, 128, 128);
      g.fillStyle = '#9d9a90'; for (let x = 8; x < 128; x += 16) for (let y = 8; y < 128; y += 16) { g.beginPath(); g.arc(x, y, 2.6, 0, TAU); g.fill(); }
    }),
    cardboard: () => GL.texture('cardboard', 256, 256, (g) => {
      g.fillStyle = '#c99b66'; g.fillRect(0, 0, 256, 256); noise(g, 256, 256, 2400, 0.07, 3);
      g.fillStyle = 'rgba(245,232,200,.75)'; g.fillRect(104, 0, 48, 256);
      g.strokeStyle = 'rgba(90,60,30,.4)'; g.lineWidth = 5; g.strokeRect(2, 2, 252, 252);
    }),
    label: (id, n) => GL.texture(`label:${id}:${n}`, 256, 160, (g) => {
      const p = Catalog.PRODUCTS[id];
      g.fillStyle = '#c99b66'; g.fillRect(0, 0, 256, 160); noise(g, 256, 160, 900, 0.07, 3);
      g.fillStyle = '#fbf7ec'; rounded(g, 16, 18, 224, 124, 8); g.fill();
      g.fillStyle = p.color; g.fillRect(16, 18, 224, 26);
      g.fillStyle = '#221a12'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.font = font(25); g.fillText(p.name, 128, 74, 208);
      g.font = font(34); g.fillText(n ? `× ${n}` : '', 128, 114);
    }),
    // Packaging, with one of the set's own creatures on the front.
    pack: (id) => GL.texture('pack:' + id, 256, 384, (g) => paintPack(g, id)),
    card: (key) => GL.texture('card:' + key, 180, 252, (g) => CardArt.face(g, Catalog.card(key), 180, 252)),
    slab: (key, grade) => GL.texture(`slab:${key}:${grade}`, 180, 300, (g) => CardArt.slabFace(g, Catalog.card(key), grade, 180, 300)),
  };
  function paintPack(g, id) {
      const p = Catalog.PRODUCTS[id], set = id.startsWith('pack_') ? id.slice(5) : null;
      const bg = g.createLinearGradient(0, 0, 256, 384);
      bg.addColorStop(0, p.color); bg.addColorStop(0.55, '#2a2c5e'); bg.addColorStop(1, p.color);
      g.fillStyle = bg; g.fillRect(0, 0, 256, 384);
      g.fillStyle = 'rgba(255,255,255,.13)';
      for (let i = 0; i < 14; i++) { g.beginPath(); g.moveTo(128, 214); g.arc(128, 214, 320, i * TAU / 14, i * TAU / 14 + 0.2); g.fill(); }
      const art = CardArt.art(Catalog.card(set ? `${set}-${set === 'star' ? 23 : 24}` : { sleeves: 'tide-12', deckbox: 'ember-20', playmat: 'star-22', plush: 'ember-12' }[id] || 'ember-24'));
      g.save(); rounded(g, 26, 112, 204, 196, 18); g.clip(); g.drawImage(art, 26, 112, 204, 196); g.restore();
      g.strokeStyle = '#ffe28a'; g.lineWidth = 5; rounded(g, 26, 112, 204, 196, 18); g.stroke();
      g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
      const words = p.name.replace(' packs', '').split(' ');
      words.forEach((word, i) => {
        g.font = font(set ? 46 : 38); g.strokeStyle = '#1b1240'; g.lineWidth = 9;
        const y = (words.length > 1 ? 40 : 62) + i * 46;
        g.strokeText(word.toUpperCase(), 128, y, 232); g.fillStyle = '#fff3b0'; g.fillText(word.toUpperCase(), 128, y, 232);
      });
      g.fillStyle = '#ffffff'; g.font = font(24, 800);
      g.fillText(set ? 'BOOSTER · 5 CARDS' : 'FOIL & FRIENDS', 128, 340, 232);
      const shine = g.createLinearGradient(0, 0, 256, 200);
      shine.addColorStop(0.3, 'rgba(255,255,255,0)'); shine.addColorStop(0.45, 'rgba(255,255,255,.22)'); shine.addColorStop(0.6, 'rgba(255,255,255,0)');
      g.fillStyle = shine; g.fillRect(0, 0, 256, 384);
  }
  const art = new Map();
  function packImage(id) {
    if (!art.has(id)) {
      const c = document.createElement('canvas');
      c.width = 256; c.height = 384;
      const g = c.getContext('2d'), inner = document.createElement('canvas');
      inner.width = 256; inner.height = 384;
      paintPack(inner.getContext('2d'), id);
      const bg = g.createLinearGradient(0, 0, 0, 384);
      bg.addColorStop(0, Catalog.PRODUCTS[id].color); bg.addColorStop(0.5, '#2a2c5e'); bg.addColorStop(1, Catalog.PRODUCTS[id].color);
      g.fillStyle = bg; g.fillRect(0, 0, 256, 384);
      g.drawImage(inner, 17, 58, 222, 333);
      art.set(id, c.toDataURL('image/png'));
    }
    return art.get(id);
  }
  const signTex = (...a) => T.rawSign(...a);
  // Other floors than the oak planks. Each repeats seamlessly.
  const FLOORS = {
    walnut: (g) => {
      const r = seeded(31);
      for (let row = 0; row < 12; row++) for (let i = -1; i < 3; i++) {
        const y = row * 512 / 12, x = i * 256 + (row % 2) * 128;
        g.fillStyle = ['#6b4630', '#5e3c28', '#744d35', '#66422c'][(row * 7 + ((i + 3) % 2) * 3) % 4]; g.fillRect(x, y, 256, 43);
        const s = seeded(row * 31 + ((i + 2) % 2) * 7 + 5);
        for (let k = 0; k < 9; k++) { g.fillStyle = `rgba(20,8,2,${0.05 + s() * 0.12})`; g.fillRect(x, y + s() * 42, 256, 0.6 + s() * 1.6); }
        g.fillStyle = 'rgba(15,6,2,.6)'; g.fillRect(x, y, 2, 43); g.fillRect(x, y, 256, 1.6);
      }
      noise(g, 512, 512, 900, 0.03, 4); r();
    },
    tiles: (g) => { for (let x = 0; x < 4; x++) for (let y = 0; y < 4; y++) { g.fillStyle = (x + y) % 2 ? '#3a3d4a' : '#e4e3de'; g.fillRect(x * 128, y * 128, 128, 128); g.fillStyle = 'rgba(255,255,255,.08)'; g.fillRect(x * 128 + 6, y * 128 + 6, 116, 40); } noise(g, 512, 512, 2600, 0.04, 8); g.fillStyle = '#9a978f'; for (let i = 0; i < 512; i += 128) { g.fillRect(i, 0, 3, 512); g.fillRect(0, i, 512, 3); } },
    carpet: (g) => { g.fillStyle = '#34507e'; g.fillRect(0, 0, 512, 512); noise(g, 512, 512, 26000, 0.075, 12); g.fillStyle = 'rgba(255,214,120,.5)'; for (let x = 0; x < 4; x++) for (let y = 0; y < 4; y++) { const cx = x * 128 + 64, cy = y * 128 + 64; g.beginPath(); g.moveTo(cx, cy - 13); g.lineTo(cx + 9, cy); g.lineTo(cx, cy + 13); g.lineTo(cx - 9, cy); g.fill(); } },
    marble: (g) => {
      const r = seeded(19);
      g.fillStyle = '#eeece8'; g.fillRect(0, 0, 512, 512);
      for (let i = 0; i < 46; i++) { const x = r() * 512, y = r() * 512; for (const ox of [-512, 0, 512]) for (const oy of [-512, 0, 512]) { const q = seeded(i * 77 + 3); g.strokeStyle = `rgba(110,112,126,${0.05 + q() * 0.16})`; g.lineWidth = 0.6 + q() * 2.4; g.beginPath(); g.moveTo(x + ox, y + oy); g.bezierCurveTo(x + ox + q() * 120 - 30, y + oy + q() * 60, x + ox + q() * 160, y + oy + 40 + q() * 90, x + ox + 90 + q() * 120, y + oy + 90 + q() * 90); g.stroke(); } }
      g.fillStyle = 'rgba(120,118,112,.55)'; for (const i of [0, 256]) { g.fillRect(i, 0, 2, 512); g.fillRect(0, i, 512, 2); }
    },
  };
  const floorTex = (id) => (FLOORS[id] ? GL.texture('floor:' + id, 512, 512, FLOORS[id], true) : T.floor());

  Object.assign(T, {
    sign: (text, bg, fg, w = 512, h = 128, sub = '') => signTex(I18N.t(text), bg, fg, w, h, sub && I18N.t(sub)),
    rawSign: (text, bg, fg, w, h, sub) => GL.texture(`sign:${text}:${sub}:${bg}:${w}:${h}`, w, h, (g) => {
      g.fillStyle = bg; g.fillRect(0, 0, w, h);
      g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.font = font(h * (sub ? 0.44 : 0.58)); g.fillText(text, w / 2, h * (sub ? 0.38 : 0.54), w * 0.92);
      if (sub) { g.font = font(h * 0.26, 800); g.fillText(sub, w / 2, h * 0.77, w * 0.92); }
    }),
    tag: (price, name, empty) => GL.texture(`tag:${price}:${name}:${empty}`, 256, 128, (g) => {
      g.fillStyle = empty ? '#ffd7db' : '#fffaf0'; g.fillRect(0, 0, 256, 128);
      g.fillStyle = empty ? '#c0392b' : '#e8b53a'; g.fillRect(0, 0, 256, 14);
      g.fillStyle = '#1d1b2c'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.font = font(56); g.fillText(I18N.t(price), 128, 58, 240);
      g.font = font(24, 800); g.fillText(I18N.t(name), 128, 104, 240);
    }),
    screen: (stars) => GL.texture('screen' + stars, 256, 160, (g) => {
      g.fillStyle = '#0d2b33'; g.fillRect(0, 0, 256, 160);
      g.fillStyle = '#163f4a'; g.fillRect(10, 10, 160, 140); g.fillStyle = '#1f9d74'; g.fillRect(180, 10, 66, 40); g.fillStyle = '#c98a2b'; g.fillRect(180, 60, 66, 40); g.fillStyle = '#3b6ea8'; g.fillRect(180, 110, 66, 40);
      g.fillStyle = '#9ff5d0'; g.font = font(20, 800); g.textAlign = 'left'; g.fillText('REGISTER ' + '★'.repeat(stars), 20, 36);
      for (let i = 0; i < 5; i++) { g.fillStyle = '#ffffff55'; g.fillRect(20, 52 + i * 18, 90 + (i * 37) % 50, 7); g.fillRect(140, 52 + i * 18, 22, 7); }
    }),
    keys: () => GL.texture('keys', 256, 128, (g) => {
      g.fillStyle = '#24262e'; g.fillRect(0, 0, 256, 128);
      g.fillStyle = '#d9dbe2'; for (let y = 0; y < 4; y++) for (let x = 0; x < 11; x++) g.fillRect(8 + x * 22, 10 + y * 29, 18, 22);
    }),
    blob: () => GL.texture('blob', 128, 128, (g) => {
      const r = g.createRadialGradient(64, 64, 8, 64, 64, 64);
      r.addColorStop(0, 'rgba(0,0,0,.55)'); r.addColorStop(0.6, 'rgba(0,0,0,.3)'); r.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = r; g.fillRect(0, 0, 128, 128);
    }),
    fade: () => GL.texture('fade', 8, 128, (g) => {
      const l = g.createLinearGradient(0, 0, 0, 128);
      l.addColorStop(0, 'rgba(0,0,0,.45)'); l.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = l; g.fillRect(0, 0, 8, 128);
    }),
    // White vinyl lettering on a shop window.
    decal: (top, bottom) => GL.texture(`decal:${top}:${bottom}`, 512, 160, (g) => {
      g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#ffffff'; g.strokeStyle = '#ffffff';
      g.font = font(70); g.fillText(top, 256, 62, 480);
      g.lineWidth = 3; g.beginPath(); g.moveTo(40, 112); g.lineTo(472, 112); g.stroke();
      g.font = font(26, 800); g.fillText(bottom, 256, 138, 440);
    }),
    neon: (text) => GL.texture('neon:' + text, 512, 192, (g) => {
      g.fillStyle = '#17121f'; rounded(g, 4, 4, 504, 184, 26); g.fill();
      g.strokeStyle = '#2d2540'; g.lineWidth = 6; rounded(g, 4, 4, 504, 184, 26); g.stroke();
      g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
      for (const [blur, w, c] of [[26, 12, '#ff3d8b'], [10, 8, '#ff7ab0'], [0, 3, '#fff0f6']]) {
        g.shadowColor = '#ff3d8b'; g.shadowBlur = blur; g.strokeStyle = c; g.lineWidth = w;
        g.font = font(104); g.strokeText(text, 256, 84, 470);
        g.shadowColor = '#37e3ff'; g.strokeStyle = blur ? '#37e3ff' : '#e6fcff'; g.lineWidth = Math.max(2, w - 5);
        g.beginPath(); g.moveTo(90, 156); g.lineTo(422, 156); g.stroke();
      }
    }),
    clock: () => GL.texture('clock', 128, 128, (g) => {
      g.fillStyle = '#2b2d36'; g.beginPath(); g.arc(64, 64, 62, 0, TAU); g.fill();
      g.fillStyle = '#f7f4ea'; g.beginPath(); g.arc(64, 64, 55, 0, TAU); g.fill();
      g.strokeStyle = '#2b2d36'; g.lineCap = 'round';
      for (let i = 0; i < 12; i++) { const a = i / 12 * TAU; g.lineWidth = i % 3 ? 2 : 4; g.beginPath(); g.moveTo(64 + Math.sin(a) * 44, 64 - Math.cos(a) * 44); g.lineTo(64 + Math.sin(a) * 51, 64 - Math.cos(a) * 51); g.stroke(); }
      g.lineWidth = 5; g.beginPath(); g.moveTo(64, 64); g.lineTo(64 - 20, 64 - 12); g.stroke();
      g.lineWidth = 3; g.beginPath(); g.moveTo(64, 64); g.lineTo(64 + 26, 64 - 28); g.stroke();
      g.strokeStyle = '#d2463b'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(64, 74); g.lineTo(64 - 4, 64 - 40); g.stroke();
      g.fillStyle = '#2b2d36'; g.beginPath(); g.arc(64, 64, 4, 0, TAU); g.fill();
    }),
    cork: () => GL.texture('cork', 256, 192, (g) => {
      g.fillStyle = '#b98a58'; g.fillRect(0, 0, 256, 192); noise(g, 256, 192, 2600, 0.16, 21);
      const r = seeded(31);
      [['#ffffff', 'TOURNAMENT', 'Sat 4pm'], ['#ffe28a', 'WANTED', 'rare holos'], ['#ffc2d1', 'TRADE NIGHT', 'Fri'], ['#bfe6ff', 'LOST CARD', 'please ask']].forEach(([c, a, b], i) => {
        const x = 14 + (i % 2) * 122, y = 12 + Math.floor(i / 2) * 92, tilt = (r() - 0.5) * 0.12;
        g.save(); g.translate(x + 52, y + 38); g.rotate(tilt);
        g.fillStyle = 'rgba(0,0,0,.25)'; g.fillRect(-48, -32, 104, 76);
        g.fillStyle = c; g.fillRect(-52, -36, 104, 76);
        g.fillStyle = '#1d1b2c'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = font(15); g.fillText(a, 0, -12, 92);
        g.font = font(12, 700); g.fillText(b, 0, 6, 92);
        for (let k = 0; k < 3; k++) g.fillRect(-36, 18 + k * 6, 72 - k * 14, 2);
        g.fillStyle = '#d2463b'; g.beginPath(); g.arc(0, -32, 4, 0, TAU); g.fill();
        g.restore();
      });
      g.strokeStyle = '#7a5433'; g.lineWidth = 10; g.strokeRect(0, 0, 256, 192);
    }),
    rug: () => GL.texture('rug', 256, 256, (g) => {
      g.fillStyle = '#8e2f45'; g.fillRect(0, 0, 256, 256);
      for (const [i, c] of [[14, '#e8c37a'], [22, '#8e2f45'], [34, '#2e4a62'], [46, '#e8c37a'], [50, '#b5465a']]) { g.fillStyle = c; g.fillRect(i, i, 256 - i * 2, 256 - i * 2); }
      g.fillStyle = '#e8c37a'; g.beginPath(); g.moveTo(128, 70); g.lineTo(186, 128); g.lineTo(128, 186); g.lineTo(70, 128); g.fill();
      g.fillStyle = '#2e4a62'; g.beginPath(); g.arc(128, 128, 24, 0, TAU); g.fill();
      noise(g, 256, 256, 3000, 0.09, 13);
    }),
  });

  /* ---------- helpers for the room ---------- */
  const flat = (m, x0, z0, x1, z1, y, colour, o) => m.quad([[x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1]], colour, o);
  // A soft contact shadow under something.
  const shade = (g, x0, z0, x1, z1, pad = 0.16, y = 0.006) => flat(g, x0 - pad, z0 - pad, x1 + pad, z1 + pad, y, '#ffffff', { tex: T.blob(), unlit: true });
  // A flat picture on a wall. a..b runs left to right as you face it.
  function hang(m, side, a, b, y0, y1, colour, o = {}, depth = 0.012) {
    const W = roomW, H = roomH;
    const at = (u, y) => (side === 'back' ? [u, y, depth] : side === 'front' ? [W - u, y, H - depth] : side === 'left' ? [depth, y, H - u] : [W - depth, y, u]);
    const n = { back: [0, 0, 1], front: [0, 0, -1], left: [1, 0, 0], right: [-1, 0, 0] }[side];
    m.quad([at(a, y1), at(b, y1), at(b, y0), at(a, y0)], colour, { ...o, n });
  }
  // A moulding running along a wall.
  function trim(m, side, a, b, y0, y1, thick, colour, o) {
    const W = roomW, H = roomH;
    if (side === 'back') m.rbox(a, y0, 0, b, y1, thick, 0.01, colour, o);
    else if (side === 'front') m.rbox(W - b, y0, H - thick, W - a, y1, H, 0.01, colour, o);
    else if (side === 'left') m.rbox(0, y0, H - b, thick, y1, H - a, 0.01, colour, o);
    else m.rbox(W - thick, y0, a, W, y1, b, 0.01, colour, o);
  }

  // The stretches of a wall (0..len) that are left once the holes are cut out.
  function spans(len, holes) {
    const out = [];
    let at = 0;
    for (const [a, b] of [...holes].sort((x, y) => x[0] - y[0])) { if (a > at) out.push([at, a]); at = Math.max(at, b); }
    if (at < len) out.push([at, len]);
    return out;
  }
  const SILL = 0.98, LINTEL = 2.6, DOORTOP = 2.45, THICK = 0.12;

  function shell(m, g, s) {
    const W = roomW, H = roomH, lit = s.upgrades.lighting, { door, windows } = City.openings(H);
    flat(m, 0, 0, W, H, 0, '#ffffff', { tex: floorTex(s.style.floor), gloss: { carpet: 0.05, marble: 1.1, tiles: 0.9 }[s.style.floor] || 0.5, uvs: [[0, 0], [W / 2.4, 0], [W / 2.4, H / 2.4], [0, H / 2.4]] });
    flat(m, -THICK, door[0], 0, door[1], 0.001, '#b9b6ae', { tex: T.plaster(), gloss: 0.4 });
    flat(m, 0, 0, W, H, CEIL, '#ffffff', { tex: T.ceiling(), n: [0, -1, 0], glow: 0.12, uvs: [[0, 0], [W / 1.2, 0], [W / 1.2, H / 1.2], [0, H / 1.2]] });
    for (const [x, z] of lampSpots) {
      m.rbox(x - 0.66, CEIL - 0.06, z - 0.2, x + 0.66, CEIL, z + 0.2, 0.02, '#8d9096');
      flat(m, x - 0.6, z - 0.15, x + 0.6, z + 0.15, CEIL - 0.065, lit ? '#fffdf2' : '#f4f1e6', { n: [0, -1, 0], glow: 1 });
    }
    const paint = Catalog.STYLES.wall[s.style.wall] || Catalog.STYLES.wall.cream;
    const walls = { back: paint.accent, front: paint.color, left: paint.color, right: paint.color };
    for (const side of ['back', 'front', 'left', 'right']) {
      const len = side === 'back' || side === 'front' ? W : H, rep = (u, v) => [[0, 0], [u, 0], [u, v], [0, v]];
      // On the street wall u runs the other way: u = H - z.
      const way = side === 'left' ? [[H - door[1], H - door[0]]] : [];
      const glass = side === 'left' ? windows.map(([a, b]) => [H - b, H - a]) : [];
      const band = (y0, y1, holes, colour, repV) => { for (const [a, b] of spans(len, holes)) hang(m, side, a, b, y0, y1, colour, { tex: T.plaster(), uvs: rep((b - a) / 1.6, repV) }, 0.001); };
      band(0, SILL, way, '#8b6342', 1);
      band(SILL, DOORTOP, [...way, ...glass], walls[side], 1);
      band(DOORTOP, LINTEL, glass, walls[side], 0.2);
      band(LINTEL, CEIL, [], walls[side], 0.4);
      for (const [a, b] of spans(len, way)) {
        for (let u = a + 0.06; u < b - 0.3; u += 0.34) trim(m, side, u, u + 0.27, 0.16, 0.88, 0.018, '#9d724d', { gloss: 0.25 });
        trim(m, side, a, b, 0, 0.12, 0.035, '#5a3d28');
        trim(m, side, a, b, 0.94, 1.0, 0.04, '#c29468', { gloss: 0.4 });
      }
      trim(m, side, 0, len, CEIL - 0.12, CEIL, 0.05, '#f6f2e8');
    }

    // The same wall seen from the pavement: a painted timber shop front.
    const outer = (z0, z1, y0, y1, colour, o) => m.quad([[-THICK, y1, z0], [-THICK, y1, z1], [-THICK, y0, z1], [-THICK, y0, z0]], colour, { ...o, n: [-1, 0, 0] });
    for (const [a, b] of spans(H, [door])) {
      outer(a, b, 0, SILL, '#2f6a63', { tex: T.plaster(), gloss: 0.3 });
      for (let z = a + 0.1; z < b - 0.3; z += 0.62) m.rbox(-THICK - 0.02, 0.2, z, -THICK, 0.78, Math.min(b - 0.08, z + 0.48), 0.008, '#3b7d74', { gloss: 0.3 });
      m.rbox(-THICK - 0.03, 0, a, -THICK, 0.14, b, 0.008, '#1f4a45');
    }
    for (const [a, b] of spans(H, [door, ...windows])) outer(a, b, SILL, DOORTOP, '#2f6a63', { tex: T.plaster() });
    for (const [a, b] of spans(H, windows)) outer(a, b, DOORTOP, LINTEL, '#2f6a63', { tex: T.plaster() });
    outer(0, H, LINTEL, CEIL + 0.02, '#2f6a63', { tex: T.plaster() });

    // Windows: frames, a sill with a few things on show, and the glass.
    const white = '#f3eee2';
    windows.forEach(([a, b], w) => {
      m.rbox(-THICK - 0.04, SILL - 0.05, a - 0.05, 0.14, SILL + 0.01, b + 0.05, 0.01, '#c29468', { gloss: 0.4 });
      m.rbox(-THICK - 0.01, LINTEL - 0.02, a - 0.05, 0.04, LINTEL + 0.06, b + 0.05, 0.01, white, { gloss: 0.3 });
      for (const [z0, z1] of [[a - 0.06, a + 0.02], [b - 0.02, b + 0.06], [(a + b) / 2 - 0.025, (a + b) / 2 + 0.025]]) m.rbox(-THICK - 0.01, SILL, z0, 0.03, LINTEL, z1, 0.008, white, { gloss: 0.3 });
      ['pack_ember', 'pack_tide', 'pack_star'].forEach((id, i) => {
        const z = a + 0.22 + i * 0.2 + (w % 2) * 0.1;
        m.box(-0.02, SILL + 0.01, z, 0.015, SILL + 0.27, z + 0.16, Catalog.PRODUCTS[id].color, { faces: { px: T.pack(id), nx: T.pack(id) }, gloss: 0.8 });
      });
      g.quad([[-0.06, LINTEL, a], [-0.06, LINTEL, b], [-0.06, SILL, b], [-0.06, SILL, a]], '#bfe0ff18', { unlit: true });
      g.quad([[-0.055, LINTEL - 0.05, a + 0.25], [-0.055, LINTEL - 0.05, a + 0.55], [-0.055, SILL + 0.05, a + 0.12], [-0.055, SILL + 0.05, a + 0.02]], '#ffffff1e', { unlit: true });
    });
    // Sunbeams: faint warm light hanging in the air between each window and its patch on the floor.
    const d = SUN.map((v) => -v), wall = 0.02;
    const beamAt = (z, y) => [wall, y, z], through = (p, t) => [p[0] + d[0] * t, p[1] + d[1] * t, p[2] + d[2] * t];
    const sheet = (p0, p1, hi) => {
      const l = g.list(null), t0 = (p0[1] - 0.01) / -d[1], t1 = (p1[1] - 0.01) / -d[1], far = [through(p0, t0), through(p1, t1)];
      const col = (a) => [1, 0.72, 0.36, a];
      const vs = [[p0, hi], [p1, hi], [far[1], 0], [far[0], 0]];
      for (const i of [0, 1, 2, 0, 2, 3]) g.vertex(l, vs[i][0], [0, 0, 0], col(vs[i][1]), 0, 0, 0, 0);
    };
    for (const [a, b] of windows) {
      const y0 = SILL + 0.03, y1 = 1.66;
      for (let i = 0; i <= 5; i++) sheet(beamAt(a + (b - a) * i / 5, y0), beamAt(a + (b - a) * i / 5, y1), 0.05);
    }
    // Door frame and the sign you tap to open the shop.
    for (const z of [door[0], door[1]]) m.rbox(-THICK - 0.015, 0, z - 0.035, 0.03, DOORTOP, z + 0.035, 0.01, '#3c2c20', { gloss: 0.5 });
    m.rbox(-THICK - 0.015, DOORTOP, door[0] - 0.035, 0.03, DOORTOP + 0.09, door[1] + 0.035, 0.01, '#3c2c20', { gloss: 0.5 });
    const sign = T.sign(s.open ? 'OPEN' : 'CLOSED', s.open ? '#1f9d5b' : '#c0392b', '#ffffff', 256, 192, s.open ? 'tap to close' : 'tap to open');
    const z0 = door[1] + 0.07, z1 = door[1] + 0.53;
    m.rbox(-THICK - 0.03, 1.33, z0 - 0.03, 0.03, 1.77, z1 + 0.03, 0.012, '#2b2d36');
    m.quad([[0.033, 1.74, z1], [0.033, 1.74, z0], [0.033, 1.36, z0], [0.033, 1.36, z1]], '#ffffff', { tex: sign, glow: 0.6, n: [1, 0, 0] });
    m.quad([[-THICK - 0.033, 1.74, z0], [-THICK - 0.033, 1.74, z1], [-THICK - 0.033, 1.36, z1], [-THICK - 0.033, 1.36, z0]], '#ffffff', { tex: sign, glow: 0.6, n: [-1, 0, 0] });

    // Framed card art along the inner walls.
    for (const [side, len] of [['front', W], ['right', H]]) {
      let n = side === 'front' ? 0 : 3;
      for (let u = 0.8; u + 1.1 <= len - 0.3; u += 2.3, n++) {
        trim(m, side, u, u + 0.86, 1.24, 2.4, 0.035, '#2b2d36', { gloss: 0.5 });
        hang(m, side, u + 0.05, u + 0.81, 1.29, 2.35, '#ffffff', { tex: T.card(['ember-23', 'tide-21', 'star-20', 'ember-19', 'tide-24', 'star-23', 'ember-24', 'star-24'][n % 8]), glow: 0.12 }, 0.039);
        if (side === 'front' && u + 2.1 <= len - 0.3) {
          const x = W - (u + 1.6);
          trim(m, side, u + 1.25, u + 1.95, 1.5, 1.53, 0.2, '#c29468', { gloss: 0.4 });
          product(m, 'plush', x, 1.53, H - 0.11, 0.17, -1, n);
        }
      }
    }
    // Little things that make a room feel lived in.
    hang(m, 'back', W - 3.1, W - 0.9, 1.65, 2.5, '#ffffff', { tex: T.neon('CARDS'), glow: 1 }, 0.03);
    hang(m, 'back', 5.55, 6.35, 1.95, 2.75, '#ffffff', { tex: T.clock(), glow: 0.15 }, 0.03);
    hang(m, 'right', 1.85, 2.95, 1.3, 2.18, '#ffffff', { tex: T.cork() }, 0.02);
    trim(m, 'right', 1.8, 3.0, 1.26, 2.22, 0.02, '#7a5433', { gloss: 0.3 });
    hang(m, 'left', H - (door[1] + 0.02), H - (door[0] - 0.02), 2.5, 2.7, '#ffffff', { tex: T.sign('EXIT', '#0f8a4a', '#ffffff', 256, 64), glow: 0.9 }, 0.02);
    // Camera dome, smoke alarm, ceiling vents and a wall socket.
    m.ball([W - 0.4, CEIL - 0.005, 0.4], 0.1, 0.075, 0.1, '#16181f', { seg: 14, ring: 8, gloss: 1.5 });
    m.ball([W - 0.4, CEIL - 0.07, 0.4], 0.032, 0.018, 0.032, '#3a4a68', { seg: 8, ring: 5, gloss: 1.5 });
    m.ball([W / 2, CEIL - 0.004, H / 2 + 0.9], 0.075, 0.03, 0.075, '#f4f2ec', { seg: 12, ring: 5 });
    for (const [x, z] of lampSpots.slice(0, 4)) {
      const gx = x + 1.7, gz = z;
      if (gx > W - 0.5) continue;
      m.rbox(gx - 0.3, CEIL - 0.025, gz - 0.3, gx + 0.3, CEIL, gz + 0.3, 0.008, '#dcdad3');
      for (let i = -2; i <= 2; i++) m.rbox(gx - 0.26, CEIL - 0.035, gz + i * 0.1 - 0.015, gx + 0.26, CEIL - 0.025, gz + i * 0.1 + 0.015, 0.004, '#bdbab2');
    }
    trim(m, 'back', W - 0.9, W - 0.74, 0.28, 0.42, 0.014, '#f4f2ec');
    trim(m, 'back', W - 0.9, W - 0.74, 1.2, 1.34, 0.014, '#f4f2ec');
    // Lettering on the shop windows.
    [['TRADING CARDS', 'BUY · SELL · TRADE'], ['BOOSTER PACKS', 'NEW SETS EVERY WEEK'], ['SINGLES & SLEEVES', 'ASK AT THE COUNTER']].forEach(([top, bottom], i) => {
      if (i >= windows.length) return;
      const win = windows[i];
      const a = win[0] + 0.12, b = win[1] - 0.12;
      g.quad([[-0.064, 1.6, a], [-0.064, 1.6, b], [-0.064, 1.6 - (b - a) * 0.31, b], [-0.064, 1.6 - (b - a) * 0.31, a]], '#ffffffe0', { tex: T.decal(top, bottom), unlit: true });
    });
    // Shop name, lit from behind.
    trim(m, 'back', 0.6, 4.5, 2.1, 2.82, 0.05, '#1c2436', { gloss: 0.5 });
    hang(m, 'back', 0.68, 4.42, 2.16, 2.76, '#ffffff', { tex: T.sign(s.name.slice(0, 24), '#1c2436', '#ffd98a', 640, 112), glow: 0.85 }, 0.054);

    const z = World.DOOR.y;
    flat(m, 0.07, World.DELIVERY.y + 0.07, 0.93, World.DELIVERY.y + 0.93, 0.008, '#6d5844', { tex: T.plaster() });
    flat(m, 0.12, z + 0.08, 0.82, z + 0.92, 0.009, '#4a4038', { tex: T.plaster() });

    // Soft darkening where floor meets wall.
    const fade = { tex: T.fade(), unlit: true };
    g.quad([[0, 0.004, 0], [W, 0.004, 0], [W, 0.004, 0.45], [0, 0.004, 0.45]], '#ffffff', fade);
    g.quad([[W, 0.004, H], [0, 0.004, H], [0, 0.004, H - 0.45], [W, 0.004, H - 0.45]], '#ffffff', fade);
    for (const [a, b] of spans(H, [door])) g.quad([[0, 0.004, b], [0, 0.004, a], [0.45, 0.004, a], [0.45, 0.004, b]], '#ffffff', fade);
    g.quad([[W, 0.004, 0], [W, 0.004, H], [W - 0.45, 0.004, H], [W - 0.45, 0.004, 0]], '#ffffff', fade);
  }

  /* ---------- furniture ---------- */
  function counter(m, g, s) {
    const x = World.COUNTER.x, z = World.COUNTER.y;
    shade(g, x, z + 0.14, x + 2, z + 0.88);
    m.rbox(x + 0.04, 0.0, z + 0.22, x + 1.96, 0.1, z + 0.8, 0.01, '#2c2420');
    m.rbox(x + 0.02, 0.08, z + 0.18, x + 1.98, 0.9, z + 0.84, 0.025, '#9a6b45', { gloss: 0.3 });
    for (let u = 0.12; u < 1.82; u += 0.15) m.rbox(x + u, 0.16, z + 0.83, x + u + 0.1, 0.8, z + 0.865, 0.012, '#b58258', { gloss: 0.35 });
    m.rbox(x - 0.04, 0.9, z + 0.1, x + 2.04, 0.98, z + 0.92, 0.025, '#2e323d', { gloss: 0.9 });
    // Scanning area.
    flat(m, x + 1.08, z + 0.2, x + 1.94, z + 0.84, 0.981, '#454b5c', { gloss: 0.7 });
    // Screen on a stand, facing the seller.
    m.rbox(x + 0.3, 0.98, z + 0.52, x + 0.62, 1.0, z + 0.74, 0.01, '#14161c', { gloss: 0.6 });
    m.rod([x + 0.46, 0.99, z + 0.66], [x + 0.46, 1.2, z + 0.62], 0.022, 0.022, '#8d929c', { gloss: 1 });
    m.rbox(x + 0.14, 1.12, z + 0.56, x + 0.78, 1.52, z + 0.62, 0.018, '#171920', { gloss: 0.8 });
    m.quad([[x + 0.75, 1.49, z + 0.557], [x + 0.17, 1.49, z + 0.557], [x + 0.17, 1.15, z + 0.557], [x + 0.75, 1.15, z + 0.557]], '#ffffff', { tex: T.screen(s.upgrades.register), glow: 0.8, n: [0, 0, -1] });
    m.quad([[x + 0.19, 1.47, z + 0.623], [x + 0.73, 1.47, z + 0.623], [x + 0.73, 1.19, z + 0.623], [x + 0.19, 1.19, z + 0.623]], '#ffffff', { tex: T.sign('PAY HERE', '#1c2436', '#ffd98a', 256, 128), glow: 0.5, n: [0, 0, 1] });
    // Keyboard, card reader, scanner and receipt printer.
    m.rbox(x + 0.2, 0.98, z + 0.2, x + 0.7, 1.005, z + 0.4, 0.008, '#24262e', { faces: { py: T.keys() } });
    m.obox([x + 0.9, 1.04, z + 0.66], [1, 0, 0], [0, 0.94, -0.34], [0, 0.34, 0.94], 0.13, 0.05, 0.2, 0.018, '#2b2e38', { gloss: 0.6 });
    m.quad([[x + 0.855, 1.084, z + 0.6], [x + 0.945, 1.084, z + 0.6], [x + 0.945, 1.066, z + 0.65], [x + 0.855, 1.066, z + 0.65]], '#6ff0c0', { glow: 0.9 });
    m.rod([x + 0.98, 0.99, z + 0.28], [x + 1.0, 1.08, z + 0.26], 0.022, 0.028, '#1d1f27', { gloss: 0.6 });
    m.obox([x + 1.02, 1.11, z + 0.27], [0.94, 0.34, 0], [-0.34, 0.94, 0], [0, 0, 1], 0.14, 0.055, 0.06, 0.02, '#31343f', { gloss: 0.7 });
    m.rbox(x + 0.04, 0.98, z + 0.62, x + 0.2, 1.08, z + 0.8, 0.025, '#d9dbe0', { gloss: 0.5 });
    m.rbox(x + 0.07, 1.075, z + 0.68, x + 0.17, 1.15, z + 0.685, 0.002, '#ffffff');
  }

  function display(m, g, s) {
    const x = World.DISPLAY.x, z = World.DISPLAY.y;
    shade(g, x, z + 0.06, x + 2, z + 0.88);
    m.rbox(x + 0.04, 0, z + 0.1, x + 1.96, 0.09, z + 0.84, 0.008, '#2c2420');
    m.rbox(x + 0.02, 0.07, z + 0.08, x + 1.98, 0.8, z + 0.86, 0.025, '#7b5236', { gloss: 0.35 });
    for (let i = 0; i < 3; i++) {
      m.rbox(x + 0.09 + i * 0.62, 0.14, z + 0.855, x + 0.67 + i * 0.62, 0.72, z + 0.875, 0.01, '#8d6142', { gloss: 0.35 });
      m.rod([x + 0.3 + i * 0.62, 0.62, z + 0.895], [x + 0.46 + i * 0.62, 0.62, z + 0.895], 0.01, 0.01, '#d9b25a', { gloss: 1 });
    }
    m.rbox(x, 0.79, z + 0.05, x + 2, 0.84, z + 0.89, 0.012, '#d8a876', { gloss: 0.6 });
    flat(m, x + 0.05, z + 0.1, x + 1.95, z + 0.84, 0.842, '#38214a', { tex: T.plaster() });
    const slots = Catalog.DISPLAY_SLOTS[s.upgrades.display], cols = slots / 2, w = Math.min(0.24, 1.82 / cols - 0.04);
    s.display.filter((d) => !d.at).slice(0, slots).forEach((d, i) => {
      const u = x + 0.1 + (i % cols) * (1.82 / cols), row = Math.floor(i / cols), v = z + 0.16 + row * 0.34, y0 = 0.856, y1 = row ? 0.93 : 1.01;
      m.quad([[u, y1, v], [u + w, y1, v], [u + w, y0, v + 0.27], [u, y0, v + 0.27]], '#ffffff', { tex: d.grade ? T.slab(d.card, d.grade) : T.card(d.card), glow: 0.3 });
      m.quad([[u + 0.02, 0.875, v + 0.275], [u + w - 0.02, 0.875, v + 0.275], [u + w - 0.02, 0.845, v + 0.31], [u + 0.02, 0.845, v + 0.31]], '#ffffff', { tex: T.sign('$' + d.price, '#fffaf0', '#1d1b2c', 128, 64), glow: 0.3 });
    });
    m.rbox(x + 0.03, 1.19, z + 0.08, x + 1.97, 1.215, z + 0.13, 0.008, '#c8ccd4', { gloss: 1 });
    flat(m, x + 0.06, z + 0.09, x + 1.94, z + 0.12, 1.188, '#ffffff', { n: [0, -1, 0], glow: 1 });
    for (const [a, b] of [[0.02, 0.07], [0.02, 0.87], [1.98, 0.07], [1.98, 0.87]]) m.rod([x + a, 0.84, z + b], [x + a, 1.21, z + b], 0.011, 0.011, '#c8ccd4', { gloss: 1, caps: false });
    for (const [a, b] of [[[0.02, 0.87], [1.98, 0.87]], [[0.02, 0.07], [0.02, 0.87]], [[1.98, 0.07], [1.98, 0.87]]]) m.rod([x + a[0], 1.21, z + a[1]], [x + b[0], 1.21, z + b[1]], 0.01, 0.01, '#c8ccd4', { gloss: 1 });
    g.quad([[x + 0.02, 1.21, z + 0.87], [x + 1.98, 1.21, z + 0.87], [x + 1.98, 0.84, z + 0.87], [x + 0.02, 0.84, z + 0.87]], '#cfe8ff22', { unlit: true });
    flat(g, x + 0.02, z + 0.07, x + 1.98, z + 0.87, 1.211, '#dff0ff1c', { unlit: true });
    g.quad([[x + 0.25, 1.205, z + 0.873], [x + 0.42, 1.205, z + 0.873], [x + 0.2, 0.845, z + 0.873], [x + 0.03, 0.845, z + 0.873]], '#ffffff26', { unlit: true });
  }

  const PLUSH = ['#f2a35e', '#6fcf97', '#6aa8ff', '#f7d154'];
  // One piece of stock standing on a shelf. front = +1 or -1 (which way it faces).
  function product(m, id, cx, y, cz, iw, front, n) {
    const p = Catalog.PRODUCTS[id], art = { [front > 0 ? 'pz' : 'nz']: T.pack(id) };
    if (id.startsWith('pack')) {
      const h = 0.3, d = 0.035;
      m.box(cx - iw / 2, y + 0.018, cz - d / 2, cx + iw / 2, y + h - 0.018, cz + d / 2, p.color, { faces: art, gloss: 0.9 });
      m.box(cx - iw / 2, y, cz - 0.004, cx + iw / 2, y + 0.018, cz + 0.004, '#d8dae6', { gloss: 1 });
      m.box(cx - iw / 2, y + h - 0.018, cz - 0.004, cx + iw / 2, y + h, cz + 0.004, '#d8dae6', { gloss: 1 });
    } else if (id === 'playmat') {
      m.rod([cx, y + 0.045, cz], [cx, y + 0.34, cz], 0.045, 0.045, p.color, { gloss: 0.3 });
      m.rod([cx, y + 0.12, cz], [cx, y + 0.24, cz], 0.047, 0.047, '#f4f1e8', { caps: false });
    } else if (id === 'plush') {
      const c = PLUSH[n % 4], o = { seg: 9, ring: 6 }, s = Math.min(1, iw / 0.17);
      m.ball([cx, y + 0.075 * s, cz], 0.075 * s, 0.078 * s, 0.065 * s, c, o);
      m.ball([cx, y + 0.19 * s, cz], 0.07 * s, 0.062 * s, 0.06 * s, c, o);
      for (const k of [-1, 1]) {
        m.ball([cx + k * 0.045 * s, y + 0.25 * s, cz], 0.02 * s, 0.038 * s, 0.015 * s, c, { seg: 7, ring: 5 });
        m.ball([cx + k * 0.027 * s, y + 0.2 * s, cz + front * 0.056 * s], 0.012 * s, 0.015 * s, 0.008 * s, '#1c1726', { seg: 6, ring: 4, gloss: 1 });
        m.ball([cx + k * 0.05 * s, y + 0.02 * s, cz + front * 0.045 * s], 0.026 * s, 0.022 * s, 0.035 * s, c, { seg: 7, ring: 5 });
      }
      m.ball([cx, y + 0.07 * s, cz + front * 0.045 * s], 0.045 * s, 0.048 * s, 0.026 * s, '#fdf3dc', o);
    } else {
      const h = id === 'sleeves' ? 0.21 : 0.19, d = id === 'sleeves' ? 0.07 : 0.15;
      m.box(cx - iw / 2, y, cz - d / 2, cx + iw / 2, y + h, cz + d / 2, p.color, { faces: art, gloss: 0.6 });
    }
  }

  // A two-sided shop shelf; every item on it is one real unit of stock.
  function shelf(m, g, f, s) {
    const x = f.x + 0.07, z = f.y + 0.18, w = 0.86, d = 0.64, p = f.product && Catalog.PRODUCTS[f.product];
    const metal = { gloss: 0.55 };
    shade(g, x, z, x + w, z + d, 0.2);
    m.rbox(x, 0, z, x + w, 0.12, z + d, 0.02, '#3a3d46', metal);
    for (const px of [x + 0.012, x + w - 0.042]) m.rbox(px, 0.1, z + d / 2 - 0.035, px + 0.03, 1.62, z + d / 2 + 0.035, 0.008, '#cfd2d8', metal);
    m.box(x + 0.035, 0.12, z + d / 2 - 0.008, x + w - 0.035, 1.56, z + d / 2 + 0.008, '#ffffff', { faces: { pz: T.pegboard(), nz: T.pegboard() } });
    const boards = [0.14, 0.61, 1.08];
    boards.forEach((y, i) => {
      m.rbox(x + 0.02, y, z + 0.01, x + w - 0.02, y + 0.028, z + d - 0.01, 0.008, '#f2f1ec', metal);
      for (const [a, b] of [[z, z + 0.018], [z + d - 0.018, z + d]]) m.rbox(x + 0.02, y - 0.014, a, x + w - 0.02, y + 0.034, b, 0.006, p ? p.color : '#9aa0ac', metal);
      if (i) for (const side of [-1, 1]) for (const px of [x + 0.03, x + w - 0.04]) m.rod([px, y - 0.13, z + d / 2], [px, y, z + d / 2 + side * 0.24], 0.008, 0.008, '#b9bcc4', { seg: 5, caps: false });
    });
    const cap = Catalog.SHELF_CAPACITY[s.upgrades.shelves], per = Math.ceil(cap / 6), step = 0.8 / per;
    const iw = Math.min(step - 0.01, f.product && f.product.startsWith('pack') ? 0.17 : 0.2);
    for (let n = 0; n < f.count && n < cap && p; n++) {
      const row = Math.floor(n / (per * 2)), back = Math.floor(n / per) % 2 === 1, col = n % per;
      const depth = f.product === 'deckbox' ? 0.13 : 0.21;
      product(m, f.product, x + 0.03 + col * step + step / 2, boards[Math.min(2, row)] + 0.029, z + d / 2 + (back ? -depth : depth), iw, back ? -1 : 1, n);
    }
    m.rbox(x + 0.08, 1.5, z + d / 2 - 0.035, x + w - 0.08, 1.84, z + d / 2 + 0.035, 0.015, '#2c303c', metal);
    const tag = p ? T.tag(f.count ? `$${s.prices[f.product]}` : 'EMPTY', p.name, !f.count) : T.tag('NEW', 'put a carton here', false);
    for (const side of [1, -1]) {
      const zz = z + d / 2 + side * 0.037, a = side > 0 ? x + 0.12 : x + w - 0.12, b = side > 0 ? x + w - 0.12 : x + 0.12;
      m.quad([[a, 1.81, zz], [b, 1.81, zz], [b, 1.53, zz], [a, 1.53, zz]], '#ffffff', { tex: tag, n: [0, 0, side], glow: 0.35 });
    }
  }

  function carton(m, at, sx, sy, sz, label) {
    const tape = { gloss: 0.15, faces: { py: T.cardboard(), ...label } };
    m.rbox(at[0] - sx / 2, at[1], at[2] - sz / 2, at[0] + sx / 2, at[1] + sy, at[2] + sz / 2, 0.012, '#c99b66', tape);
  }

  // Metal storage rack on the left wall: take a carton from here to fill a shelf.
  function rack(m, g, s) {
    shade(g, 0, 1.05, 0.34, 2.95, 0.14);
    for (const z of [1.07, 2.93]) for (const x of [0.04, 0.32]) m.rod([x, 0, z], [x, 1.78, z], 0.018, 0.018, '#5d6270', { gloss: 0.9 });
    const levels = [0.08, 0.66, 1.24];
    for (const y of levels) m.rbox(0.02, y, 1.05, 0.34, y + 0.035, 2.95, 0.006, '#777d8c', { gloss: 0.7 });
    Object.keys(Catalog.PRODUCTS).filter((k) => s.storage[k] > 0).slice(0, 9).forEach((k, i) => {
      const z = 2.6 - (i % 3) * 0.61, y = levels[[1, 0, 2][Math.floor(i / 3)]] + 0.036;
      carton(m, [0.18, y, z], 0.28, 0.34, 0.5, { px: T.label(k, s.storage[k]) });
    });
    m.rbox(0.0, 1.88, 1.45, 0.04, 2.14, 2.55, 0.012, '#1c2436', { faces: { px: T.sign('STORAGE', '#1c2436', '#ffd98a', 384, 96) } });
  }

  function parcels(m, g, list) {
    const z = World.DELIVERY.y;
    shade(g, 0.08, z + 0.1, 0.94, z + 0.9, 0.12, 0.012);
    list.slice(0, 5).forEach((d, i) => {
      const id = Object.keys(d.items)[0], y = 0.012 + (i < 2 ? 0 : i < 4 ? 0.34 : 0.68);
      const cx = 0.3 + (i % 2) * 0.42 + (i > 1 ? 0.03 : 0), cz = z + 0.34 + (i % 2) * 0.26;
      carton(m, [cx, y, cz], 0.4, 0.33, 0.46, { px: T.label(id, d.items[id]), pz: T.label(id, d.items[id]) });
    });
  }

  // A free-standing glass cabinet with real cards in it, to be looked at from both sides.
  function vitrine(m, g, f, cards) {
    const x = f.x + 0.5, z = f.y + 0.5, wood = { gloss: 0.5 }, steel = { gloss: 1.1, caps: false };
    shade(g, x - 0.44, z - 0.3, x + 0.44, z + 0.3, 0.2);
    m.rbox(x - 0.42, 0, z - 0.27, x + 0.42, 0.08, z + 0.27, 0.01, '#1c1d25');
    m.rbox(x - 0.44, 0.07, z - 0.29, x + 0.44, 0.52, z + 0.29, 0.02, '#4a3326', wood);
    for (const k of [-1, 1]) { m.rbox(x - 0.36, 0.14, z + k * 0.29 - 0.006, x + 0.36, 0.45, z + k * 0.29 + 0.006, 0.006, '#5d4231', wood); m.ball([x, 0.3, z + k * 0.305], 0.016, 0.016, 0.012, '#d9b25a', { gloss: 1.4 }); }
    m.rbox(x - 0.44, 1.76, z - 0.29, x + 0.44, 1.84, z + 0.29, 0.015, '#24262f', { gloss: 0.7 });
    flat(m, x - 0.38, z - 0.04, x + 0.38, z + 0.04, 1.757, '#fff6dc', { n: [0, -1, 0], glow: 1 });
    for (const [a, b] of [[-0.425, -0.275], [0.425, -0.275], [-0.425, 0.275], [0.425, 0.275]]) m.rod([x + a, 0.52, z + b], [x + a, 1.77, z + b], 0.012, 0.012, '#c8ccd4', steel);
    flat(m, x - 0.42, z - 0.27, x + 0.42, z + 0.27, 0.524, '#3b1f52', { tex: T.plaster() });
    m.rbox(x - 0.42, 1.12, z - 0.26, x + 0.42, 1.135, z + 0.26, 0.003, '#dfeaf2', { gloss: 1.2, glow: 0.12 });
    // Four on each level: two to the front, two to the back, leaning on a little stand.
    cards.slice(0, 8).forEach((d, i) => {
      const level = i < 4 ? 1.14 : 0.53, side = i % 4 < 2 ? 1 : -1, cx = x + (i % 2 ? 0.2 : -0.2) * side, w = d.grade ? 0.29 : 0.32, h = d.grade ? 0.485 : 0.45;
      const z0 = z + side * 0.15, z1 = z + side * 0.07, y0 = level + 0.055;
      m.quad([[cx - side * w / 2, y0 + h, z1], [cx + side * w / 2, y0 + h, z1], [cx + side * w / 2, y0, z0], [cx - side * w / 2, y0, z0]], '#ffffff', { tex: d.grade ? T.slab(d.card, d.grade) : T.card(d.card), glow: 0.38, gloss: 0.5 });
      m.quad([[cx - side * 0.1, y0 - 0.002, z0 + side * 0.03], [cx + side * 0.1, y0 - 0.002, z0 + side * 0.03], [cx + side * 0.1, level + 0.004, z0 + side * 0.055], [cx - side * 0.1, level + 0.004, z0 + side * 0.055]], '#ffffff', { tex: T.sign('$' + d.price, '#fffaf0', '#1d1b2c', 128, 64), glow: 0.4 });
    });
    for (const k of [-1, 1]) {
      g.quad([[x - 0.42, 1.76, z + k * 0.28], [x + 0.42, 1.76, z + k * 0.28], [x + 0.42, 0.53, z + k * 0.28], [x - 0.42, 0.53, z + k * 0.28]], '#cfe8ff1c', { unlit: true });
      g.quad([[x + k * 0.43, 1.76, z - 0.27], [x + k * 0.43, 1.76, z + 0.27], [x + k * 0.43, 0.53, z + 0.27], [x + k * 0.43, 0.53, z - 0.27]], '#cfe8ff1c', { unlit: true });
      g.quad([[x - 0.3, 1.74, z + k * 0.283], [x - 0.16, 1.74, z + k * 0.283], [x - 0.3, 0.55, z + k * 0.283], [x - 0.4, 0.55, z + k * 0.283]], '#ffffff1e', { unlit: true });
    }
  }

  function decor(m, g, f, H) {
    const x = f.x + 0.5, z = f.y + 0.5;
    if (more[f.kind]) return more[f.kind](m, g, x, z, f, H);
    if (f.kind === 'plant') {
      shade(g, x - 0.22, z - 0.22, x + 0.22, z + 0.22);
      m.loft([[0, 0.14, 0.14], [0.05, 0.16, 0.16], [0.34, 0.215, 0.215], [0.38, 0.235, 0.235], [0.42, 0.22, 0.22], [0.4, 0.18, 0.18]], '#b9603c', { x, z, gloss: 0.3 });
      flat(m, x - 0.14, z - 0.14, x + 0.14, z + 0.14, 0.4, '#3b2a1c');
      const r = seeded(f.x * 31 + f.y * 7 + 3);
      for (let i = 0; i < 46; i++) {
        const a = r() * TAU, lift = r(), out = 0.06 + r() * 0.24 * (1 - lift * 0.5), y = 0.52 + lift * 0.66;
        const tip = [x + Math.cos(a) * out, y, z + Math.sin(a) * out], ax = [Math.cos(a) * 0.8, 0.6, Math.sin(a) * 0.8], ay = [-Math.cos(a) * 0.6, 0.8, -Math.sin(a) * 0.6];
        m.ball(tip, 0.11, 0.012, 0.055, ['#3f9b4f', '#2f7d3f', '#58b463'][i % 3], { axes: [ax, ay, [-Math.sin(a), 0, Math.cos(a)]], seg: 6, ring: 4, gloss: 0.4 });
        if (i % 4 === 0) m.rod([x, 0.4, z], tip, 0.008, 0.004, '#4a6b32', { seg: 4, caps: false });
      }
    } else if (f.kind === 'rug') {
      flat(m, f.x + 0.02, f.y + 0.02, f.x + 0.98, f.y + 0.98, 0.012, '#ffffff', { tex: T.rug() });
    } else if (f.kind === 'poster' || f.kind === 'neon') {
      const side = f.y === 0 ? 'back' : 'left', a = f.y === 0 ? f.x : H - f.y - 1;
      if (f.kind === 'poster') {
        trim(m, side, a + 0.12, a + 0.88, 1.08, 2.1, 0.035, '#2b2d36', { gloss: 0.5 });
        hang(m, side, a + 0.17, a + 0.83, 1.13, 2.05, '#ffffff', { tex: T.card(['ember-24', 'tide-24', 'star-24', 'ember-22'][(f.x + f.y) % 4]), glow: 0.15 }, 0.039);
      } else {
        trim(m, side, a + 0.03, a + 0.97, 1.86, 2.46, 0.04, '#151233', { gloss: 0.6 });
        hang(m, side, a + 0.07, a + 0.93, 1.9, 2.42, '#ffffff', { tex: T.sign('✦ RIP IT ✦', '#151233', '#ff6fe0', 384, 224, 'pull the rare!'), glow: 1 }, 0.045);
      }
    } else if (f.kind === 'bench') {
      shade(g, x - 0.42, z - 0.42, x + 0.42, z + 0.42);
      m.rod([x, 0.02, z], [x, 0.7, z], 0.05, 0.04, '#3a3d46', { gloss: 0.6 });
      m.loft([[0, 0.24, 0.24], [0.03, 0.22, 0.22], [0.05, 0.05, 0.05]], '#3a3d46', { x, z, gloss: 0.6 });
      m.loft([[0.69, 0.02, 0.02], [0.7, 0.4, 0.4], [0.73, 0.43, 0.43], [0.755, 0.41, 0.41], [0.756, 0.01, 0.01]], '#b07b4f', { x, z, seg: 24, gloss: 0.7 });
      flat(m, x - 0.3, z - 0.22, x + 0.3, z + 0.22, 0.758, '#2f7f62', { tex: T.plaster() });
      for (const [dx, dz, key] of [[-0.22, -0.13, 'ember-18'], [0.06, -0.05, 'tide-19']]) flat(m, x + dx, z + dz, x + dx + 0.14, z + dz + 0.2, 0.762, '#ffffff', { tex: T.card(key) });
      for (const k of [-1, 1]) {
        m.rod([x + k * 0.36, 0.02, z + 0.22 * k], [x + k * 0.36, 0.42, z + 0.22 * k], 0.03, 0.025, '#3a3d46', { gloss: 0.6 });
        m.loft([[0.42, 0.02, 0.02], [0.43, 0.13, 0.13], [0.47, 0.14, 0.14], [0.485, 0.02, 0.02]], '#c0503f', { x: x + k * 0.36, z: z + k * 0.22, gloss: 0.4 });
      }
    } else if (f.kind === 'tank') {
      shade(g, x - 0.4, z - 0.32, x + 0.4, z + 0.32);
      m.rbox(x - 0.4, 0, z - 0.3, x + 0.4, 0.66, z + 0.3, 0.025, '#2b2f3d', { gloss: 0.4 });
      flat(m, x - 0.37, z - 0.27, x + 0.37, z + 0.27, 0.668, '#cbb27c', { tex: T.plaster() });
      for (const [dx, y, dz, c] of [[-0.16, 0.86, 0.04, '#ff9a3c'], [0.12, 1.0, -0.08, '#ff5d73'], [0.18, 0.8, 0.1, '#ffd93c']]) {
        m.ball([x + dx, y, z + dz], 0.075, 0.042, 0.026, c, { gloss: 0.8, glow: 0.2 });
        m.ball([x + dx + 0.09, y, z + dz], 0.028, 0.045, 0.006, c, { gloss: 0.8, glow: 0.2 });
        m.ball([x + dx - 0.045, y + 0.008, z + dz + 0.024], 0.007, 0.007, 0.005, '#111111');
      }
      for (let i = 0; i < 9; i++) m.ball([x - 0.28 + (i % 3) * 0.05, 0.72 + i * 0.02, z - 0.16 + (i % 2) * 0.04], 0.018, 0.09, 0.008, '#3f9b4f', { seg: 6, ring: 4 });
      m.rbox(x - 0.4, 1.2, z - 0.3, x + 0.4, 1.28, z + 0.3, 0.02, '#2b2f3d', { gloss: 0.4 });
      for (const [a, b] of [[-0.39, -0.29], [0.39, -0.29], [-0.39, 0.29], [0.39, 0.29]]) m.rod([x + a, 0.66, z + b], [x + a, 1.2, z + b], 0.012, 0.012, '#c8ccd4', { gloss: 1, caps: false });
      g.box(x - 0.39, 0.67, z - 0.29, x + 0.39, 1.14, z + 0.29, '#4fb4e855', { gloss: 1 });
    } else if (f.kind === 'statue') {
      shade(g, x - 0.34, z - 0.34, x + 0.34, z + 0.34);
      m.rbox(x - 0.3, 0, z - 0.3, x + 0.3, 0.08, z + 0.3, 0.02, '#cfd1dc', { gloss: 0.6 });
      m.rbox(x - 0.24, 0.08, z - 0.24, x + 0.24, 0.5, z + 0.24, 0.02, '#e7e8ef', { gloss: 0.6 });
      const gold = { gloss: 1.6, seg: 14, ring: 10 };
      m.ball([x, 0.74, z], 0.2, 0.24, 0.17, '#e8ae34', gold);
      m.ball([x, 1.08, z], 0.19, 0.16, 0.16, '#f1bd45', gold);
      for (const k of [-1, 1]) {
        m.rod([x + k * 0.1, 1.18, z], [x + k * 0.19, 1.45, z], 0.055, 0.008, '#f1bd45', gold);
        m.ball([x + k * 0.07, 1.1, z + 0.145], 0.028, 0.035, 0.02, '#3b2312', { gloss: 1 });
        m.rod([x + k * 0.15, 0.82, z], [x + k * 0.36, 1.0, z], 0.045, 0.02, '#e8ae34', gold);
        m.ball([x + k * 0.11, 0.55, z + 0.08], 0.085, 0.055, 0.11, '#d79a22', gold);
      }
    } else if (f.kind === 'arcade') {
      shade(g, x - 0.34, z - 0.32, x + 0.34, z + 0.46);
      m.rbox(x - 0.32, 0, z - 0.3, x + 0.32, 0.86, z + 0.3, 0.035, '#6b3fb0', { gloss: 0.6 });
      m.rbox(x - 0.32, 0.86, z - 0.3, x + 0.32, 1.78, z + 0.14, 0.035, '#6b3fb0', { gloss: 0.6 });
      m.quad([[x - 0.25, 1.46, z + 0.142], [x + 0.25, 1.46, z + 0.142], [x + 0.25, 1.02, z + 0.142], [x - 0.25, 1.02, z + 0.142]], '#ffffff', { tex: T.sign('PACK DASH', '#0d2b33', '#7dffa0', 256, 224, 'insert coin'), glow: 1, n: [0, 0, 1] });
      m.quad([[x - 0.3, 1.74, z + 0.143], [x + 0.3, 1.74, z + 0.143], [x + 0.3, 1.54, z + 0.143], [x - 0.3, 1.54, z + 0.143]], '#ffffff', { tex: T.sign('ARCADE', '#ffb347', '#2b1a00', 256, 96), glow: 0.9, n: [0, 0, 1] });
      m.obox([x, 0.9, z + 0.3], [1, 0, 0], [0, 0.96, 0.28], [0, -0.28, 0.96], 0.62, 0.06, 0.28, 0.02, '#2c2f3b', { gloss: 0.6 });
      m.rod([x - 0.15, 0.93, z + 0.3], [x - 0.15, 1.02, z + 0.3], 0.008, 0.008, '#c8ccd4', { gloss: 1 });
      m.ball([x - 0.15, 1.035, z + 0.3], 0.03, 0.03, 0.03, '#ff4d5e', { gloss: 1.4 });
      for (let i = 0; i < 3; i++) m.ball([x + 0.02 + i * 0.09, 0.935, z + 0.33], 0.028, 0.015, 0.028, ['#ffd23f', '#4fd18b', '#5fc8ff'][i], { gloss: 1.2 });
    }
  }

  // Furniture added later, one small builder each.
  const more = {
    lamp(m, g, x, z) {
      shade(g, x - 0.18, z - 0.18, x + 0.18, z + 0.18);
      m.loft([[0, 0.17, 0.17], [0.025, 0.16, 0.16], [0.04, 0.03, 0.03]], '#2b2d36', { x, z, gloss: 0.9 });
      m.rod([x, 0.03, z], [x, 1.45, z], 0.014, 0.014, '#c9a45a', { gloss: 1.3 });
      m.loft([[1.36, 0.2, 0.2], [1.38, 0.205, 0.205], [1.68, 0.13, 0.13], [1.69, 0.01, 0.01]], '#ffe9bd', { x, z, glow: 0.85, seg: 22 });
      m.ball([x, 1.42, z], 0.06, 0.07, 0.06, '#fffbe8', { glow: 1 });
    },
    sofa(m, g, x, z) {
      const c = '#a8433f', o = { gloss: 0.25 };
      shade(g, x - 0.4, z - 0.38, x + 0.4, z + 0.4);
      for (const [a, b] of [[-0.32, -0.3], [0.32, -0.3], [-0.32, 0.3], [0.32, 0.3]]) m.rod([x + a, 0, z + b], [x + a * 0.96, 0.14, z + b * 0.96], 0.018, 0.026, '#4a2f1f', { gloss: 0.5 });
      m.rbox(x - 0.4, 0.13, z - 0.36, x + 0.4, 0.34, z + 0.38, 0.05, darker(c, 0.85), o);
      m.rbox(x - 0.29, 0.31, z - 0.2, x + 0.29, 0.47, z + 0.4, 0.065, c, o);
      m.rbox(x - 0.36, 0.3, z - 0.4, x + 0.36, 0.95, z - 0.18, 0.09, c, o);
      for (const k of [-1, 1]) { m.rbox(x + k * 0.35 - 0.075, 0.2, z - 0.34, x + k * 0.35 + 0.075, 0.6, z + 0.39, 0.06, darker(c, 0.93), o); for (let i = 0; i < 2; i++) m.ball([x + k * 0.13, 0.55 + i * 0.2, z - 0.175], 0.014, 0.014, 0.01, darker(c, 0.6)); }
      m.obox([x - 0.12, 0.6, z - 0.08], [0.9, 0.2, 0], [-0.2, 0.9, -0.3], [0, 0.3, 0.95], 0.3, 0.28, 0.1, 0.045, '#e8c37a', o);
    },
    gumball(m, g, x, z) {
      shade(g, x - 0.2, z - 0.2, x + 0.2, z + 0.2);
      m.loft([[0, 0.19, 0.19], [0.03, 0.18, 0.18], [0.06, 0.05, 0.05], [0.62, 0.045, 0.045], [0.66, 0.15, 0.15], [0.9, 0.17, 0.17], [0.93, 0.12, 0.12]], '#c8262f', { x, z, gloss: 1 });
      m.rbox(x - 0.05, 0.7, z + 0.13, x + 0.05, 0.82, z + 0.185, 0.01, '#d5d9e0', { gloss: 1.4 });
      m.rod([x, 0.79, z + 0.19], [x + 0.045, 0.79, z + 0.19], 0.009, 0.009, '#8b8f99', { gloss: 1 });
      const r = seeded(9), c = ['#ff5d73', '#ffd23f', '#4fd18b', '#5fc8ff', '#b197fc', '#ff9a3c'];
      for (let i = 0; i < 70; i++) { const a = r() * TAU, y = r(), q = Math.sqrt(r()) * 0.17 * Math.sqrt(1 - (y * 1.5 - 0.85) ** 2 * 0.85); m.ball([x + Math.cos(a) * q, 0.98 + y * 0.26, z + Math.sin(a) * q], 0.026, 0.026, 0.026, c[i % 6], { seg: 7, ring: 5, gloss: 0.9 }); }
      m.loft([[1.32, 0.12, 0.12], [1.36, 0.11, 0.11], [1.39, 0.03, 0.03], [1.42, 0.03, 0.03], [1.43, 0.002, 0.002]], '#c8262f', { x, z, gloss: 1 });
      g.ball([x, 1.12, z], 0.215, 0.215, 0.215, '#dff2ff2c', { gloss: 1.6, seg: 18, ring: 12 });
    },
    tv(m, g, x, z, f, H) {
      const side = f.y === 0 ? 'back' : 'left', a = f.y === 0 ? f.x : H - f.y - 1;
      trim(m, side, a + 0.02, a + 0.98, 1.5, 2.1, 0.05, '#101118', { gloss: 1 });
      const tex = GL.texture('tv', 512, 300, (c, w, h) => {
        const b = c.createLinearGradient(0, 0, w, h); b.addColorStop(0, '#1b1f5e'); b.addColorStop(1, '#7a1f6e'); c.fillStyle = b; c.fillRect(0, 0, w, h);
        c.fillStyle = 'rgba(255,255,255,.08)'; for (let i = 0; i < 12; i++) { c.beginPath(); c.moveTo(w / 2, h * 0.52); c.arc(w / 2, h * 0.52, 420, i * TAU / 12, i * TAU / 12 + 0.24); c.fill(); }
        ['ember-24', 'neon-24', 'tide-29'].forEach((k, i) => { c.save(); c.translate(w / 2 + (i - 1) * 132, h * 0.52); c.rotate((i - 1) * 0.14); CardArt.face((c.translate(-54, -78), c), Catalog.card(k), 108, 151); c.restore(); });
        c.fillStyle = '#d2263b'; c.fillRect(0, h - 40, w, 40); c.fillStyle = '#fff'; c.font = font(24); c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('LIVE  ·  CARD CHAMPIONSHIP', w / 2, h - 19);
      });
      hang(m, side, a + 0.05, a + 0.95, 1.54, 2.07, '#ffffff', { tex, glow: 1 }, 0.055);
    },
    trophy(m, g, x, z) {
      shade(g, x - 0.38, z - 0.25, x + 0.38, z + 0.25);
      m.rbox(x - 0.4, 0, z - 0.24, x + 0.4, 0.12, z + 0.24, 0.015, '#3a2519', { gloss: 0.6 });
      for (const k of [-1, 1]) m.rbox(x + k * 0.385 - 0.015, 0.1, z - 0.24, x + k * 0.385 + 0.015, 1.7, z + 0.24, 0.006, '#4b3021', { gloss: 0.6 });
      m.rbox(x - 0.4, 0.1, z - 0.24, x + 0.4, 1.7, z - 0.22, 0.004, '#2a3550'); m.rbox(x - 0.42, 1.68, z - 0.26, x + 0.42, 1.76, z + 0.26, 0.015, '#3a2519', { gloss: 0.6 });
      flat(m, x - 0.35, z - 0.05, x + 0.35, z + 0.03, 1.675, '#fff2cc', { n: [0, -1, 0], glow: 1 });
      for (const y of [0.13, 0.66, 1.18]) {
        if (y > 0.2) m.rbox(x - 0.38, y - 0.02, z - 0.22, x + 0.38, y, z + 0.22, 0.004, '#5d3d2a', { gloss: 0.5 });
        [-0.22, 0, 0.22].forEach((dx, i) => {
          const c = [['#f1bd45', '#dfe3ea', '#c98a55'], ['#dfe3ea', '#f1bd45', '#f1bd45'], ['#c98a55', '#f1bd45', '#dfe3ea']][Math.round(y * 2)][i], k = 0.8 + ((i + Math.round(y * 5)) % 3) * 0.13, o = { x: x + dx, z, gloss: 1.8, seg: 14 };
          m.loft([[y, 0.055 * k, 0.055 * k], [y + 0.05 * k, 0.05 * k, 0.05 * k]], '#22242c', { ...o, gloss: 0.6 });
          m.loft([[y + 0.05 * k, 0.03 * k, 0.03 * k], [y + 0.12 * k, 0.012 * k, 0.012 * k], [y + 0.17 * k, 0.03 * k, 0.03 * k], [y + 0.24 * k, 0.068 * k, 0.068 * k], [y + 0.33 * k, 0.076 * k, 0.076 * k], [y + 0.332 * k, 0.05 * k, 0.05 * k]], c, o);
          for (const q of [-1, 1]) m.rod([x + dx + q * 0.066 * k, y + 0.3 * k, z], [x + dx + q * 0.1 * k, y + 0.24 * k, z], 0.008, 0.008, c, { gloss: 1.8, seg: 6 });
        });
      }
      g.quad([[x - 0.37, 1.68, z + 0.235], [x + 0.37, 1.68, z + 0.235], [x + 0.37, 0.13, z + 0.235], [x - 0.37, 0.13, z + 0.235]], '#cfe8ff20', { unlit: true });
    },
    jukebox(m, g, x, z) {
      shade(g, x - 0.36, z - 0.26, x + 0.36, z + 0.3);
      m.rbox(x - 0.37, 0, z - 0.26, x + 0.37, 1.12, z + 0.24, 0.05, '#7a2b1c', { gloss: 1 });
      const n = 9; // the lit arch
      for (const [rad, c] of [[0.36, '#ffb347'], [0.29, '#ff4f8b'], [0.22, '#5fd8ff']]) for (let i = 0; i < n; i++) { const a = Math.PI * i / n, b = Math.PI * (i + 1) / n; m.rod([x + Math.cos(a) * rad, 1.1 + Math.sin(a) * rad, z + 0.2], [x + Math.cos(b) * rad, 1.1 + Math.sin(b) * rad, z + 0.2], 0.026, 0.026, c, { glow: 0.95, seg: 8 }); }
      for (let i = 0; i < 12; i++) { const y = 1.1 + i * 0.027, half = Math.sqrt(Math.max(0, 0.36 ** 2 - (y - 1.1) ** 2)); if (half > 0.03) m.box(x - half, y, z - 0.24, x + half, y + 0.028, z + 0.17, '#7a2b1c', { gloss: 0.8 }); }
      for (const k of [-1, 1]) m.rod([x + k * 0.33, 0.14, z + 0.235], [x + k * 0.33, 1.08, z + 0.235], 0.026, 0.026, '#ffb347', { glow: 0.95 });
      m.quad([[x - 0.25, 1.0, z + 0.245], [x + 0.25, 1.0, z + 0.245], [x + 0.25, 0.68, z + 0.245], [x - 0.25, 0.68, z + 0.245]], '#ffffff', { tex: T.sign('♫ PLAY', '#1b1240', '#7dffea', 256, 160, 'free today'), glow: 0.9, n: [0, 0, 1] });
      for (let i = 0; i < 9; i++) m.rbox(x - 0.25, 0.16 + i * 0.052, z + 0.24, x + 0.25, 0.185 + i * 0.052, z + 0.252, 0.004, '#d9b25a', { gloss: 1.4 });
    },
    claw(m, g, x, z) {
      shade(g, x - 0.38, z - 0.36, x + 0.38, z + 0.4);
      m.rbox(x - 0.4, 0, z - 0.38, x + 0.4, 0.8, z + 0.38, 0.035, '#e0457b', { gloss: 0.9 });
      m.rbox(x - 0.4, 1.7, z - 0.38, x + 0.4, 1.94, z + 0.38, 0.035, '#e0457b', { gloss: 0.9 });
      m.quad([[x - 0.34, 1.92, z + 0.385], [x + 0.34, 1.92, z + 0.385], [x + 0.34, 1.73, z + 0.385], [x - 0.34, 1.73, z + 0.385]], '#ffffff', { tex: T.sign('GRAB ONE!', '#ffe14d', '#7a1240', 384, 108), glow: 0.95, n: [0, 0, 1] });
      for (const [a, b] of [[-0.375, -0.355], [0.375, -0.355], [-0.375, 0.355], [0.375, 0.355]]) m.rod([x + a, 0.78, z + b], [x + a, 1.72, z + b], 0.02, 0.02, '#f4f6fb', { gloss: 1, caps: false });
      m.rbox(x - 0.3, 0.84, z + 0.36, x + 0.3, 0.87, z + 0.47, 0.01, '#2b2e3a', { gloss: 0.8 });
      m.rod([x - 0.12, 0.87, z + 0.42], [x - 0.12, 0.96, z + 0.42], 0.008, 0.008, '#c8ccd4', { gloss: 1 }); m.ball([x - 0.12, 0.98, z + 0.42], 0.026, 0.026, 0.026, '#ff4d5e', { gloss: 1.4 }); m.ball([x + 0.12, 0.875, z + 0.42], 0.03, 0.014, 0.03, '#4fd18b', { gloss: 1.2, glow: 0.4 });
      const r = seeded(21);
      for (let i = 0; i < 15; i++) product(m, 'plush', x - 0.27 + (i % 5) * 0.135, 0.79 + Math.floor(i / 10) * 0.12 + r() * 0.03, z - 0.22 + (Math.floor(i / 5) % 3) * 0.19, 0.13, r() < 0.8 ? 1 : -1, i);
      m.rod([x + 0.06, 1.7, z], [x + 0.06, 1.42, z], 0.007, 0.007, '#c8ccd4', { gloss: 1 }); m.ball([x + 0.06, 1.41, z], 0.04, 0.03, 0.04, '#c8ccd4', { gloss: 1.5 });
      for (let i = 0; i < 3; i++) { const a = i * TAU / 3; m.rod([x + 0.06, 1.4, z], [x + 0.06 + Math.cos(a) * 0.09, 1.33, z + Math.sin(a) * 0.09], 0.008, 0.008, '#c8ccd4', { gloss: 1.4 }); m.rod([x + 0.06 + Math.cos(a) * 0.09, 1.33, z + Math.sin(a) * 0.09], [x + 0.06 + Math.cos(a) * 0.04, 1.25, z + Math.sin(a) * 0.04], 0.008, 0.005, '#c8ccd4', { gloss: 1.4 }); }
      for (const k of [-1, 1]) { g.quad([[x - 0.37, 1.71, z + k * 0.36], [x + 0.37, 1.71, z + k * 0.36], [x + 0.37, 0.8, z + k * 0.36], [x - 0.37, 0.8, z + k * 0.36]], '#cfe8ff1e', { unlit: true }); g.quad([[x + k * 0.38, 1.71, z - 0.35], [x + k * 0.38, 1.71, z + 0.35], [x + k * 0.38, 0.8, z + 0.35], [x + k * 0.38, 0.8, z - 0.35]], '#cfe8ff1e', { unlit: true }); }
    },
    dragon(m, g, x, z) {
      const c = '#eeb22f', d = '#c98a17', o = { gloss: 1.8, seg: 14, ring: 10 };
      shade(g, x - 0.42, z - 0.42, x + 0.42, z + 0.42);
      m.rbox(x - 0.42, 0, z - 0.42, x + 0.42, 0.1, z + 0.42, 0.02, '#2a2c36', { gloss: 0.8 }); m.rbox(x - 0.36, 0.1, z - 0.36, x + 0.36, 0.4, z + 0.36, 0.02, '#3b3e4c', { gloss: 0.8 });
      // Tail curled round the base, then body, neck and head.
      const line = (pts, r0, r1, col = c) => { for (let i = 0; i + 1 < pts.length; i++) { const k = i / (pts.length - 1), q = (i + 1) / (pts.length - 1); m.rod(pts[i], pts[i + 1], r0 + (r1 - r0) * k, r0 + (r1 - r0) * q, col, { ...o, seg: 10 }); } };
      line(Array.from({ length: 11 }, (_, i) => { const a = -1.2 + i * 0.42; return [x + Math.cos(a) * 0.29, 0.46 + i * 0.004, z + Math.sin(a) * 0.29]; }), 0.075, 0.015);
      m.ball([x, 0.68, z - 0.02], 0.17, 0.25, 0.19, c, o); m.ball([x, 0.66, z + 0.09], 0.12, 0.2, 0.11, '#ffe08a', o);
      const neck = [[x, 0.86, z + 0.02], [x, 1.02, z - 0.05], [x, 1.18, z - 0.03], [x, 1.32, z + 0.06]]; line(neck, 0.11, 0.075);
      m.ball([x, 1.37, z + 0.1], 0.09, 0.08, 0.11, c, o); m.ball([x, 1.335, z + 0.21], 0.055, 0.045, 0.09, c, o);
      for (const k of [-1, 1]) {
        m.rod([x + k * 0.045, 1.42, z + 0.05], [x + k * 0.1, 1.58, z - 0.08], 0.022, 0.003, '#fff0c0', o); m.ball([x + k * 0.055, 1.395, z + 0.165], 0.018, 0.02, 0.012, '#d2263b', { ...o, glow: 0.8 }); m.ball([x + k * 0.022, 1.355, z + 0.295], 0.008, 0.008, 0.006, '#5d3a08');
        m.ball([x + k * 0.14, 0.5, z + 0.08], 0.075, 0.1, 0.12, c, o); m.rod([x + k * 0.13, 0.78, z + 0.1], [x + k * 0.17, 0.62, z + 0.2], 0.04, 0.025, c, o);
        // Wings: fingers with skin between them.
        const s = [x + k * 0.1, 0.92, z - 0.1], tips = [[x + k * 0.36, 1.5, z - 0.2], [x + k * 0.46, 1.28, z - 0.26], [x + k * 0.44, 1.02, z - 0.26], [x + k * 0.3, 0.84, z - 0.2]];
        for (const t of tips) m.rod(s, t, 0.018, 0.005, d, { ...o, seg: 6 });
        for (let i = 0; i < 3; i++) for (const flip of [0, 1]) m.quad(flip ? [s, tips[i + 1], tips[i], s] : [s, tips[i], tips[i + 1], s], '#f6cc5c', { gloss: 1.2 });
      }
      for (let i = 0; i < 6; i++) m.rod([x, 0.86 + i * 0.09, z - 0.17 + i * 0.022], [x, 0.93 + i * 0.09, z - 0.24 + i * 0.024], 0.025, 0.002, d, { ...o, seg: 6 });
    },
  };

  /* ---------- meshes are kept until what they show changes ---------- */
  const kept = new Map();
  function keep(slot, key, build) {
    let e = kept.get(slot);
    key = GL.generation() + '|' + key;
    if (!e || e.key !== key) {
      if (e) { GL.destroy(e.solid); GL.destroy(e.clear); }
      const m = new GL.Mesh(), g = new GL.Mesh();
      build(m, g);
      e = { key, solid: GL.freeze(m), clear: GL.freeze(g) };
      kept.set(slot, e);
    }
    e.seen = true;
    return e;
  }

  function scene(s) {
    const { W, H } = World.size(s);
    if (W !== roomW || H !== roomH || !sunM) { roomW = W; roomH = H; setUpLight(); }
    const fixed = [], props = [];
    fixed.push(keep('shell', JSON.stringify([W, H, s.name, s.open, s.upgrades.lighting, s.style]), (m, g) => shell(m, g, s)));
    fixed.push(keep('city', JSON.stringify([H, s.name]), (m, g) => City.build(m, g, { H, name: s.name, part: 'rest' })));
    // The shop front, lamps and trees also throw shadows.
    const front = keep('front', JSON.stringify([H, s.name]), (m, g) => City.build(m, g, { H, name: s.name, part: 'casters' }));
    fixed.push(front);
    cast.length = 0; cast.push(fixed[0], front);
    props.push(keep('counter', String(s.upgrades.register), (m, g) => counter(m, g, s)));
    props.push(keep('display', JSON.stringify([s.upgrades.display, s.display.filter((d) => !d.at).map((d) => [d.card, d.price, d.grade])]), (m, g) => display(m, g, s)));
    if (s.storage) props.push(keep('rack', JSON.stringify(s.storage), (m, g) => rack(m, g, s)));
    const arrived = (s.deliveries || []).filter((d) => d.arrived);
    if (arrived.length) props.push(keep('parcels', JSON.stringify(arrived.map((d) => d.items)), (m, g) => parcels(m, g, arrived)));
    for (const f of s.fixtures) {
      if (f.kind === 'vitrine') {
        const cards = s.display.filter((d) => d.at === f.id);
        props.push(keep(f.id, JSON.stringify([f.x, f.y, cards.map((d) => [d.card, d.grade, d.price])]), (m, g) => vitrine(m, g, f, cards)));
        continue;
      }
      const key = f.type === 'shelf' ? JSON.stringify([f.x, f.y, f.product, f.count, f.product && s.prices[f.product], s.upgrades.shelves]) : JSON.stringify([f.x, f.y, f.kind, H]);
      props.push(keep(f.id, key, (m, g) => (f.type === 'shelf' ? shelf(m, g, f, s) : decor(m, g, f, H))));
    }

    targets = [
      { kind: 'counter', rect: World.COUNTER, min: [2, 0, 3.1], max: [4, 1.5, 3.9] },
      { kind: 'display', rect: World.DISPLAY, min: [5, 0, 0], max: [7, 1.3, 0.9] },
      { kind: 'door', rect: World.DOOR, min: [-0.18, 1.25, World.GAP[1] + 0.04], max: [0.08, 1.85, World.GAP[1] + 0.58] },
    ];
    if (s.storage) targets.push({ kind: 'rack', rect: { x: 0, y: 1, w: 0.3, h: 2 }, min: [0, 0, 1.05], max: [0.34, 2.14, 2.95] });
    if (arrived.length) targets.push({ kind: 'delivery', rect: World.DELIVERY, min: [0.05, 0, World.DELIVERY.y], max: [1, arrived.length > 2 ? 1.05 : 0.6, World.DELIVERY.y + 1] });
    for (const f of s.fixtures) {
      if (World.layerOf(f) === 'solid') targets.push({ kind: f.type, id: f.id, rect: World.rectOf(f), min: [f.x + 0.07, 0, f.y + 0.18], max: [f.x + 0.93, f.type === 'shelf' || f.kind === 'vitrine' ? 1.84 : 1.2, f.y + 0.82] });
      else if (World.layerOf(f) === 'wall') targets.push({ kind: 'decor', id: f.id, rect: World.rectOf(f), min: f.y === 0 ? [f.x + 0.05, 0.9, 0] : [0, 0.9, f.y + 0.05], max: f.y === 0 ? [f.x + 0.95, 2.45, 0.1] : [0.1, 2.45, f.y + 0.95] });
    }
    return { fixed, props };
  }

  // Ceiling lamps, and the view used to work out shadows.
  function setUpLight() {
    lampSpots = [];
    for (let x = 2; x < roomW - 0.6; x += 3.4) for (let z = 1.8; z < roomH - 0.6; z += 3.1) lampSpots.push([x, z]);
    const f = SUN.map((v) => -v), r = unit(cross(f, [0, 0, 1])), u = cross(r, f);
    const axes = [r, u, f], lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    // Reaches a little onto the pavement, so people and cars out there cast shadows too.
    for (const x of [-9.2, roomW]) for (const y of [0, 4.2]) for (const z of [-1, roomH + 1]) axes.forEach((a, i) => { const d = dot(a, [x, y, z]); lo[i] = Math.min(lo[i], d); hi[i] = Math.max(hi[i], d); });
    sunM = new Float32Array(16);
    axes.forEach((a, i) => {
      const k = 2 / (hi[i] - lo[i]);
      sunM[i] = a[0] * k; sunM[4 + i] = a[1] * k; sunM[8 + i] = a[2] * k; sunM[12 + i] = -1 - lo[i] * k;
    });
    sunM[15] = 1;
  }

  /* ---------- people ---------- */
  const PANTS = ['#2f3a55', '#39393f', '#6a543c', '#46628c', '#23252d', '#7a7463'];
  const SHOES = ['#eeeeee', '#22242b', '#8b5a3c', '#c0392b'];
  const hash = (text) => [...String(text)].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7);
  const darker = (hex, k = 0.8) => '#' + [1, 3, 5].map((i) => Math.min(255, Math.round(parseInt(hex.slice(i, i + 2), 16) * k)).toString(16).padStart(2, '0')).join('');

  // Hair: a shell over the skull with a natural hairline.
  function hairCap(m, at, rx, ry, rz, colour) {
    const seg = 18, ring = 7, rows = [];
    for (let i = 0; i <= ring; i++) rows.push(Array.from({ length: seg }, (_, j) => {
      const ph = j / seg * TAU, front = Math.max(0, -Math.sin(ph)), back = Math.max(0, Math.sin(ph));
      const th = (1.62 - front * front * 0.78 + back * 0.42) * (1 - i / ring) + 0.001 * (i / ring);
      return [at[0] + Math.sin(th) * Math.cos(ph) * rx, at[1] + Math.cos(th) * ry, at[2] + Math.sin(th) * Math.sin(ph) * rz];
    }));
    m.grid(rows, colour, { gloss: 0.35 }, at);
  }

  // A smooth limb piece: [height, radius] from the lower end to the upper end.
  const limb = (m, rings, colour, o) => m.loft(rings.map(([y, r]) => [y, r, r]), colour, { seg: 12, ...o });

  // What gives a customer away: built around the head and shoulders of a standing person.
  const WEAR = {
    kid(m) { // cap turned backwards and a school bag
      m.loft([[1.7, 0.128, 0.138, 0.006], [1.75, 0.118, 0.126, 0.006], [1.79, 0.08, 0.086, 0.006], [1.812, 0.002, 0.002, 0.006]], '#ff5d3c', { seg: 18 });
      m.ball([0, 1.712, 0.14], 0.075, 0.009, 0.06, '#d8432a', { seg: 12, ring: 6 });
      m.rbox(-0.12, 1.05, 0.1, 0.12, 1.38, 0.24, 0.04, '#3b82f6', { gloss: 0.3 }); m.rbox(-0.09, 1.08, 0.235, 0.09, 1.2, 0.262, 0.015, '#ffd23f');
    },
    collector(m) { // a card binder under the arm and a magnifier round the neck
      m.obox([0.2, 1.0, -0.06], [0, 0, 1], [0, 1, 0], [1, 0, 0], 0.26, 0.32, 0.05, 0.01, '#8b1e2d', { gloss: 0.7 });
      m.rod([-0.05, 1.42, -0.075], [0, 1.2, -0.13], 0.004, 0.004, '#c9a45a', { seg: 5 }); m.rod([0.05, 1.42, -0.075], [0, 1.2, -0.13], 0.004, 0.004, '#c9a45a', { seg: 5 });
      m.ball([0, 1.17, -0.133], 0.032, 0.032, 0.008, '#c9a45a', { gloss: 1.5 }); m.ball([0, 1.17, -0.138], 0.025, 0.025, 0.006, '#cfeaff', { gloss: 1.8 });
    },
    hurry(m) { m.rbox(-0.018, 1.15, -0.128, 0.018, 1.43, -0.108, 0.004, '#c0392b'); m.rbox(-0.026, 1.41, -0.115, 0.026, 1.445, -0.09, 0.005, '#a02c20'); m.rod([-0.13, 1.4, 0.03], [0.17, 0.95, 0.09], 0.012, 0.012, '#4a2f1f', { seg: 6 }); m.rbox(0.14, 0.78, -0.06, 0.24, 1.0, 0.18, 0.02, '#5b3a26', { gloss: 0.6 }); },
    gran(m) { // a bun, round glasses and a knitted shawl
      m.ball([0, 1.8, 0.05], 0.062, 0.052, 0.062, '#d9d9de');
      m.loft([[1.24, 0.215, 0.14], [1.33, 0.225, 0.132], [1.42, 0.195, 0.1], [1.468, 0.09, 0.08]], '#c86f92', { gloss: 0.1 }); m.ball([0, 1.38, -0.12], 0.018, 0.018, 0.01, '#ffd54a', { gloss: 1.5 });
      for (const k of [-1, 1]) for (let i = 0; i < 8; i++) { const a = i * TAU / 8, b = (i + 1) * TAU / 8; m.rod([k * 0.042 + Math.cos(a) * 0.027, 1.64 + Math.sin(a) * 0.025, -0.13], [k * 0.042 + Math.cos(b) * 0.027, 1.64 + Math.sin(b) * 0.025, -0.13], 0.003, 0.003, '#c9a45a', { seg: 4, caps: false, gloss: 1.2 }); }
    },
    rich(m) { // top hat, white shirt front, bow tie
      m.loft([[1.735, 0.18, 0.19], [1.745, 0.18, 0.19], [1.748, 0.12, 0.128], [1.96, 0.13, 0.138], [1.965, 0.002, 0.002]], '#17181f', { seg: 20, gloss: 0.7 }); m.loft([[1.75, 0.124, 0.132], [1.785, 0.126, 0.134]], '#b3202c', { seg: 20 });
      m.quad([[-0.055, 1.455, -0.115], [0.055, 1.455, -0.115], [0.022, 1.12, -0.128], [-0.022, 1.12, -0.128]], '#f6f4ee', { n: [0, 0, -1] });
      for (const k of [-1, 1]) m.ball([k * 0.028, 1.45, -0.115], 0.03, 0.018, 0.01, '#b3202c', { gloss: 0.8 });
      m.rod([-0.11, 1.2, -0.115], [0.02, 1.13, -0.13], 0.005, 0.005, '#ffd54a', { gloss: 1.8, seg: 5 });
    },
    streamer(m) { // headset with a glowing rim, camera on the chest
      for (let i = 0; i < 10; i++) { const a = Math.PI * i / 10, b = Math.PI * (i + 1) / 10; m.rod([Math.cos(a) * 0.135, 1.66 + Math.sin(a) * 0.15, 0.01], [Math.cos(b) * 0.135, 1.66 + Math.sin(b) * 0.15, 0.01], 0.012, 0.012, '#1c1d28', { seg: 6 }); }
      for (const k of [-1, 1]) { m.ball([k * 0.135, 1.635, 0.01], 0.03, 0.05, 0.045, '#1c1d28', { gloss: 0.8 }); m.ball([k * 0.158, 1.635, 0.01], 0.01, 0.034, 0.03, '#38f2c2', { glow: 1 }); }
      m.rod([0.13, 1.61, -0.02], [0.05, 1.565, -0.14], 0.006, 0.006, '#1c1d28', { seg: 5 }); m.rbox(-0.045, 1.22, -0.18, 0.045, 1.29, -0.11, 0.012, '#20222c', { gloss: 0.9 }); m.ball([0, 1.255, -0.185], 0.024, 0.024, 0.014, '#5a86b8', { gloss: 2 }); m.ball([0.033, 1.28, -0.182], 0.006, 0.006, 0.004, '#ff3b3b', { glow: 1 });
    },
    thief(m) { // beanie and a mask over the eyes
      m.loft([[1.665, 0.129, 0.138, 0.008], [1.7, 0.132, 0.14, 0.008], [1.75, 0.118, 0.124, 0.008], [1.795, 0.07, 0.074, 0.008], [1.808, 0.002, 0.002, 0.008]], '#15161c', { seg: 18 });
      m.rbox(-0.1, 1.625, -0.127, 0.1, 1.662, -0.1, 0.008, '#0d0e13'); for (const k of [-1, 1]) m.ball([k * 0.04, 1.643, -0.128], 0.014, 0.008, 0.004, '#ffffff', { seg: 8, ring: 5, glow: 0.4 });
    },
  };

  const looks = new Map();
  function figure(L, seed) {
    const shirt = L.shirt, skin = L.skin, hair = L.hair, pants = PANTS[seed % 6], shoes = SHOES[(seed >>> 3) % 4];
    const style = L.hat ? 0 : (seed >>> 5) % 5, glasses = (seed >>> 11) % 5 === 0;
    // What they wear on top: 0-1 T-shirt, 2 hoodie, 3 polo, 4 zip jacket, 5 long sleeves.
    const top = (seed >>> 15) % 6, long = top >= 4 || top === 2 || (top < 2 && (seed >>> 9) % 3 === 0);
    const shorts = (seed >>> 18) % 5 === 0 && top !== 2, beard = (seed >>> 20) % 6 === 0 && style !== 2, iris = ['#2a1c14', '#3d6485', '#4f7040', '#6a4222'][(seed >>> 7) % 4];
    const key = [shirt, skin, hair, pants, shoes, style, long, glasses, L.hat, top, shorts, beard, iris, GL.generation()].join();
    let f = looks.get(key);
    if (f) return f;
    if (looks.size > 80) { for (const old of looks.values()) for (const m of Object.values(old)) GL.destroy(m); looks.clear(); }
    const make = (build) => { const m = new GL.Mesh(); build(m); return GL.freeze(m); };
    f = {
      body: make((m) => {
        m.loft([[0.855, 0.03, 0.03], [0.875, 0.1, 0.072], [0.92, 0.14, 0.095], [0.97, 0.138, 0.096], [1.005, 0.13, 0.092]], pants);
        m.loft([[0.975, 0.137, 0.097], [1.005, 0.135, 0.096]], '#2a2320');
        m.loft([[0.995, 0.133, 0.094], [1.08, 0.137, 0.098], [1.19, 0.159, 0.113], [1.29, 0.183, 0.119], [1.355, 0.205, 0.11], [1.395, 0.214, 0.092], [1.428, 0.188, 0.08], [1.452, 0.128, 0.07], [1.474, 0.062, 0.058]], shirt);
        m.loft([[1.462, 0.068, 0.066], [1.484, 0.056, 0.057]], darker(shirt, 0.7));
        m.rod([0, 1.45, 0.005], [0, 1.54, 0], 0.046, 0.044, skin, { caps: false });
        m.loft([[1.498, 0.012, 0.014, -0.05], [1.512, 0.052, 0.06, -0.024], [1.545, 0.085, 0.094, -0.008], [1.6, 0.105, 0.11], [1.655, 0.11, 0.118, 0.004], [1.705, 0.1, 0.11, 0.006], [1.745, 0.074, 0.083, 0.006], [1.766, 0.038, 0.043, 0.006], [1.772, 0.002, 0.002, 0.006]], skin, { seg: 18 });
        for (const k of [-1, 1]) {
          m.ball([k * 0.04, 1.642, -0.108], 0.02, 0.013, 0.01, '#f7f4ef', { seg: 8, ring: 6, gloss: 0.6 });
          m.ball([k * 0.039, 1.641, -0.117], 0.0095, 0.0105, 0.004, iris, { seg: 7, ring: 5, gloss: 1.2 });
          m.ball([k * 0.039, 1.641, -0.1195], 0.0048, 0.0052, 0.002, '#120c08', { seg: 6, ring: 4 });
          m.ball([k * 0.0415, 1.6455, -0.1208], 0.0021, 0.0021, 0.0012, '#ffffff', { seg: 5, ring: 4, gloss: 1.5 });
          m.obox([k * 0.043, 1.668, -0.114], [1, k * 0.08, 0], [-k * 0.08, 1, 0], [0, 0, 1], 0.042, 0.008, 0.012, 0.003, darker(hair, 0.75));
          m.ball([k * 0.111, 1.632, 0.008], 0.014, 0.03, 0.022, skin, { seg: 8, ring: 6 });
          if (glasses) {
            for (const [a, b] of [[[-0.026, 0.02], [0.026, 0.02]], [[-0.026, -0.018], [0.026, -0.018]], [[-0.026, 0.02], [-0.026, -0.018]], [[0.026, 0.02], [0.026, -0.018]]]) m.rod([k * 0.042 + a[0], 1.642 + a[1], -0.128], [k * 0.042 + b[0], 1.642 + b[1], -0.128], 0.0035, 0.0035, '#1c1d24', { seg: 5 });
            m.rod([k * 0.068, 1.657, -0.128], [k * 0.115, 1.648, 0.0], 0.0035, 0.0035, '#1c1d24', { seg: 5 });
          }
        }
        if (top === 2) {
          // Hoodie: hood bunched at the neck, a pouch pocket and two strings.
          m.loft([[1.402, 0.07, 0.04, 0.075], [1.447, 0.1, 0.06, 0.082], [1.495, 0.095, 0.055, 0.075], [1.518, 0.06, 0.035, 0.065]], darker(shirt, 0.92));
          m.rbox(-0.095, 1.02, -0.122, 0.095, 1.125, -0.088, 0.014, darker(shirt, 0.9));
          for (const k of [-1, 1]) m.rod([k * 0.034, 1.44, -0.088], [k * 0.04, 1.27, -0.122], 0.0038, 0.0038, '#f1ede2', { seg: 5 });
        } else if (top === 3) {
          // Polo: a collar and a short row of buttons.
          m.loft([[1.452, 0.072, 0.07], [1.478, 0.082, 0.08]], darker(shirt, 1.15));
          m.rbox(-0.011, 1.31, -0.124, 0.011, 1.462, -0.113, 0.003, darker(shirt, 0.86));
          for (const y of [1.43, 1.385, 1.34]) m.ball([0, y, -0.1255], 0.0075, 0.0075, 0.004, '#efe9dc', { seg: 6, ring: 4, gloss: 0.8 });
        } else if (top === 4) {
          // Zip jacket: a tee underneath, a high collar, the zip and two pockets.
          m.loft([[1.45, 0.071, 0.069], [1.5, 0.083, 0.082]], darker(shirt, 0.82));
          m.rbox(-0.0035, 0.99, -0.122, 0.0035, 1.46, -0.1, 0.002, '#cfd3da', { gloss: 0.9 });
          m.quad([[-0.05, 1.462, -0.125], [0.05, 1.462, -0.125], [0.01, 1.36, -0.13], [-0.01, 1.36, -0.13]], '#ece8de', { n: [0, 0, -1] });
          for (const k of [-1, 1]) m.rbox(k * 0.075 - 0.028, 1.03, -0.118, k * 0.075 + 0.028, 1.1, -0.092, 0.008, darker(shirt, 0.88));
        }
        // A belt and its buckle.
        m.rbox(-0.018, 0.972, -0.1, 0.018, 1.0, -0.094, 0.004, '#c9ccd3', { gloss: 1 });
        if (beard) {
          const f = darker(hair, 0.9);
          // A beard that follows the jaw from ear to ear, with a moustache above the mouth.
          m.loft([[1.502, 0.046, 0.054, -0.028], [1.525, 0.075, 0.084, -0.017], [1.556, 0.097, 0.105, -0.006]], f, { seg: 18 });
          m.obox([0, 1.584, -0.107], [1, 0, 0], [0, 1, 0], [0, 0, 1], 0.06, 0.012, 0.012, 0.004, f);
        }
        m.ball([0, 1.612, -0.114], 0.015, 0.027, 0.019, darker(skin, 0.95), { seg: 8, ring: 6 });
        m.ball([0, 1.568, -0.101], 0.027, 0.0065, 0.01, '#a4544e', { seg: 9, ring: 5, gloss: 0.5 });
        for (const k of [-1, 1]) m.obox([k * 0.04, 1.6545, -0.1145], [1, 0, 0], [0, 1, 0], [0, 0, 1], 0.04, 0.0065, 0.008, 0.002, darker(skin, 0.82));
        if (L.hat) {
          hairCap(m, [0, 1.648, 0.012], 0.117, 0.12, 0.124, hair);
          m.loft([[1.7, 0.118, 0.128, 0.006], [1.74, 0.11, 0.118, 0.008], [1.775, 0.08, 0.085, 0.01], [1.795, 0.035, 0.038, 0.01], [1.8, 0.002, 0.002, 0.01]], shirt, { seg: 18 });
          m.ball([0, 1.712, -0.135], 0.078, 0.009, 0.075, darker(shirt, 0.85), { seg: 14, ring: 6 });
        } else if (style === 4) hairCap(m, [0, 1.65, 0.008], 0.114, 0.126, 0.121, hair);
        else {
          hairCap(m, [0, 1.652, 0.01], 0.124, 0.137, 0.132, hair);
          if (style === 1) m.loft([[1.42, 0.05, 0.025, 0.09], [1.47, 0.1, 0.045, 0.09], [1.57, 0.118, 0.062, 0.075], [1.66, 0.122, 0.075, 0.05], [1.7, 0.1, 0.06, 0.04]], hair);
          if (style === 2) m.ball([0, 1.73, 0.12], 0.055, 0.055, 0.05, hair);
          if (style === 3) m.ball([0.015, 1.765, -0.055], 0.075, 0.035, 0.065, hair);
        }
      }),
      // Limbs hang down from their joint.
      upper: make((m) => {
        limb(m, [[-0.175, 0.038], [-0.15, 0.042], [-0.05, 0.048], [-0.005, 0.047], [0.025, 0.034], [0.038, 0.004]], shirt);
        limb(m, [[-0.315, 0.008], [-0.295, 0.031], [-0.27, 0.036], [-0.17, long ? 0.04 : 0.036]], long ? shirt : skin);
      }),
      fore: make((m) => {
        limb(m, [[-0.255, long ? 0.028 : 0.022], [-0.17, long ? 0.034 : 0.028], [-0.07, long ? 0.04 : 0.036], [0.01, long ? 0.037 : 0.034], [0.035, 0.02], [0.042, 0.002]], long ? shirt : skin);
        if (long) limb(m, [[-0.262, 0.03], [-0.238, 0.031]], darker(shirt, 0.75));
        m.ball([0, -0.298, 0], 0.022, 0.05, 0.034, skin, { seg: 10, ring: 8 });
        m.rod([0, -0.272, -0.022], [0, -0.31, -0.045], 0.011, 0.009, skin, { seg: 6 });
      }),
      thigh: make((m) => {
        if (!shorts) return limb(m, [[-0.455, 0.008], [-0.43, 0.052], [-0.3, 0.063], [-0.12, 0.078], [-0.01, 0.075], [0.045, 0.05], [0.06, 0.004]], pants);
        limb(m, [[-0.215, 0.082], [-0.12, 0.078], [-0.01, 0.075], [0.045, 0.05], [0.06, 0.004]], pants);
        limb(m, [[-0.22, 0.086], [-0.2, 0.084]], darker(pants, 0.8));
        limb(m, [[-0.455, 0.008], [-0.43, 0.052], [-0.3, 0.063], [-0.205, 0.066]], skin);
      }),
      shin: make((m) => {
        if (shorts) { limb(m, [[-0.43, 0.047], [-0.3, 0.047], [-0.13, 0.058], [-0.01, 0.054], [0.04, 0.038], [0.055, 0.004]], skin); limb(m, [[-0.435, 0.0485], [-0.35, 0.0495]], '#f0f0f0'); }
        else limb(m, [[-0.43, 0.047], [-0.3, 0.047], [-0.13, 0.058], [-0.01, 0.054], [0.04, 0.038], [0.055, 0.004]], pants);
        m.rbox(-0.056, -0.49, -0.15, 0.056, -0.463, 0.068, 0.013, darker(shoes, shoes === '#eeeeee' ? 0.86 : 0.6));
        m.rbox(-0.054, -0.47, -0.08, 0.054, -0.405, 0.064, 0.026, shoes, { gloss: 0.5 });
        m.ball([0, -0.458, -0.08], 0.053, 0.034, 0.074, shoes, { gloss: 0.5 });
      }),
    };
    looks.set(key, f);
    return f;
  }

  // Works out where every part of a person is right now.
  const M = GL.M;
  function pose(a, t, out) {
    const seed = a.seed ?? hash(a.look.shirt + a.look.hair + (a.name || ''));
    const f = figure(a.look, seed), p = t * 7.2 + (a.phase || 0), moving = a.moving;
    const step = moving ? Math.sin(p) : 0, cheer = a.anim === 'cheer', working = a.anim === 'work' || a.anim === 1;
    const lift = cheer ? Math.abs(Math.sin(t * 9)) * 0.09 : moving ? Math.abs(Math.cos(p)) * 0.028 : Math.sin(t * 1.7 + (a.phase || 0)) * 0.003;
    const height = (0.95 + (seed % 9) * 0.011) * (a.size || 1);
    // Some people are slimmer and some are broader.
    const girth = height * (a.size && a.size < 0.9 ? 1.1 : 1) * (0.92 + ((seed >>> 13) % 6) * 0.04);
    const root = M.mul(M.stand(a.x, lift, a.y, a.yaw), new Float32Array([girth, 0, 0, 0, 0, height, 0, 0, 0, 0, girth, 0, 0, 0, 0, 1]));
    out.push([f.body, root]);
    // Children have bigger heads than their size suggests; small extras show who somebody is.
    const extra = WEAR[a.kind];
    if (extra) out.push([keep('wear:' + a.kind, a.kind, extra).solid, root]);
    for (const k of [-1, 1]) {
      let arm = -k * step * 0.42, bend = 0.18 + (moving ? 0.12 : 0), out2 = 0.07;
      if (a.hold) { arm = 0.3; bend = 1.3; out2 = 0.1; }
      else if (cheer) { arm = 2.75 + Math.sin(t * 11 + k) * 0.15; bend = 0.3; out2 = 0.22; }
      else if (working) { arm = 0.55; bend = 1.0 + Math.sin(t * 13 + k * 1.5) * 0.22; }
      const shoulder = M.mul(M.mul(root, M.roll(k * 0.2, 1.378, 0.005, k * (out2 + 0.02))), M.swing(0, 0, 0, arm));
      out.push([f.upper, shoulder]);
      out.push([f.fore, M.mul(shoulder, M.swing(0, -0.28, 0, bend))]);
      const hip = M.mul(root, M.swing(k * 0.082, 0.905, 0, k * step * 0.46));
      out.push([f.thigh, hip]);
      out.push([f.shin, M.mul(hip, M.swing(0, -0.43, 0, moving ? -Math.max(0, k * Math.cos(p)) * 0.85 : 0))]);
    }
    if (a.hold && Catalog.PRODUCTS[a.hold]) out.push([keep('arms:' + a.hold, a.hold, (m) => carton(m, [0, 0, 0], 0.44, 0.27, 0.3, { nz: T.label(a.hold), pz: T.label(a.hold) })).solid, M.mul(root, M.at(0, 0.98, -0.36))]);
    if (a.bag) out.push([keep('bag', 'bag', (m) => {
      m.rbox(-0.05, -0.28, -0.11, 0.05, -0.04, 0.11, 0.02, '#e9c46a');
      for (const k of [-0.05, 0.05]) m.rod([0, -0.05, k], [0, 0.04, 0], 0.006, 0.006, '#7a5a30', { seg: 5 });
    }).solid, M.mul(root, M.at(0.27, 0.78, 0))]);
  }

  // Goods the customer has put on the counter.
  function goods(items) {
    return keep('goods', JSON.stringify(items.map((i) => [i.label, i.qty, i.card])), (m) => {
      let n = 0;
      for (const it of items) for (let i = 0; i < (it.qty || 1) && n < 8; i++, n++) {
        const x = World.COUNTER.x + 1.14 + (n % 4) * 0.195, z = World.COUNTER.y + 0.26 + Math.floor(n / 4) * 0.29;
        if (it.card) { flat(m, x, z, x + 0.16, z + 0.23, 0.988, '#ffffff', { tex: T.card(it.card), gloss: 0.8 }); continue; }
        const id = Object.keys(Catalog.PRODUCTS).find((k) => Catalog.PRODUCTS[k].name === it.label);
        if (!id) continue;
        const c = Catalog.PRODUCTS[id].color;
        if (id.startsWith('pack')) m.box(x, 0.983, z, x + 0.16, 1.015, z + 0.25, c, { faces: { py: T.pack(id) }, gloss: 1 });
        else if (id === 'plush') product(m, id, x + 0.08, 0.983, z + 0.12, 0.17, -1, n);
        else if (id === 'playmat') m.rod([x + 0.08, 1.03, z], [x + 0.08, 1.03, z + 0.28], 0.045, 0.045, c);
        else m.rbox(x, 0.983, z, x + 0.16, 1.06, z + 0.21, 0.008, c, { faces: { py: T.pack(id) } });
      }
    });
  }

  // Your own hands and carton, built around the eye: x right, y up, -z ahead.
  function hands(v) {
    const id = v.held.product, shown = Math.min(10, v.held.count);
    return keep('hands', JSON.stringify([id, v.held.count, v.skin, v.shirt]), (m) => {
      const w = 0.34, h = 0.15, d = 0.22, c = '#c99b66', card = { faces: { py: T.cardboard() } };
      m.rbox(-w / 2, -h / 2, -d / 2, w / 2, -h / 2 + 0.012, d / 2, 0.004, c);
      m.rbox(-w / 2, -h / 2, d / 2 - 0.012, w / 2, h / 2, d / 2, 0.004, c, { faces: { pz: T.label(id, v.held.count) } });
      m.rbox(-w / 2, -h / 2, -d / 2, w / 2, h / 2, -d / 2 + 0.012, 0.004, c);
      for (const k of [-1, 1]) {
        m.rbox(k * (w / 2) - 0.006, -h / 2, -d / 2, k * (w / 2) + 0.006, h / 2, d / 2, 0.004, c);
        m.obox([k * (w / 2 + 0.035), h / 2 + 0.012, 0], [0.87, -k * 0.5, 0], [k * 0.5, 0.87, 0], [0, 0, 1], 0.08, 0.008, d, 0.002, c, card);
      }
      // The goods sit deep in the carton, only their tops showing.
      const deep = id.startsWith('pack') || id === 'playmat' ? 0.11 : 0.02;
      for (let i = 0; i < shown; i++) product(m, id, -w / 2 + 0.045 + (i % 5) * 0.062, -h / 2 + 0.012 - deep + (i < 5 ? 0.018 : 0), i < 5 ? -0.045 : 0.035, 0.056, 1, i);
      for (const k of [-1, 1]) {
        const hx = k * (w / 2 + 0.03);
        m.ball([hx, -0.035, 0.035], 0.028, 0.05, 0.065, v.skin, { seg: 10, ring: 8 });
        for (let i = 0; i < 4; i++) m.rod([hx - k * 0.004, -0.05 - i * 0.0, 0.0 - i * 0.026 + 0.04], [hx - k * 0.05, -0.085, -i * 0.026 + 0.035], 0.012, 0.011, v.skin, { seg: 6 });
        m.rod([hx - k * 0.01, 0.0, 0.07], [hx - k * 0.045, 0.045, 0.1], 0.015, 0.012, v.skin, { seg: 7 });
        m.rod([hx + k * 0.01, -0.06, 0.08], [hx + k * 0.11, -0.19, 0.29], 0.035, 0.046, v.skin);
        m.rod([hx + k * 0.085, -0.155, 0.235], [hx + k * 0.19, -0.3, 0.45], 0.052, 0.064, v.shirt);
      }
    });
  }

  /* ---------- camera and picking ---------- */
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const unit = (a) => { const l = Math.hypot(...a); return a.map((v) => v / l); };
  let matrix = null;
  function look(c) {
    eye = [c.x, EYE + (c.bob || 0), c.z];
    // Moves the middle of the view sideways, to make room for a panel.
    shift = c.shift || 0;
    const cp = Math.cos(c.pitch), sp = Math.sin(c.pitch), sy = Math.sin(c.yaw), cy = Math.cos(c.yaw);
    fwd = [sy * cp, sp, -cy * cp];
    right = [cy, 0, sy];
    up = cross(right, fwd);
    const f = 1 / Math.tan(fovY / 2), near = 0.06, far = 90, a = width / height;
    const z1 = (far + near) / (near - far), z2 = 2 * far * near / (near - far);
    const v = [[...right, -dot(right, eye)], [...up, -dot(up, eye)], [-fwd[0], -fwd[1], -fwd[2], dot(fwd, eye)]];
    const rows = [v[0].map((n, i) => n * f / a - shift * v[2][i]), v[1].map((n) => n * f), v[2].map((n, i) => n * z1 + (i === 3 ? z2 : 0)), v[2].map((n) => -n)];
    matrix = new Float32Array(16);
    for (let c2 = 0; c2 < 4; c2++) for (let r = 0; r < 4; r++) matrix[c2 * 4 + r] = rows[r][c2];
  }
  function project(x, y, z) {
    const d = [x - eye[0], y - eye[1], z - eye[2]], depth = dot(d, fwd), f = 1 / Math.tan(fovY / 2) / Math.max(0.05, depth);
    return { x: width / 2 * (1 + shift) + dot(d, right) * f * height / 2, y: height / 2 - dot(d, up) * f * height / 2, depth, side: dot(d, right) };
  }
  function ray(px, py) {
    const t = Math.tan(fovY / 2), nx = (px / width * 2 - 1 - shift) * t * (width / height), ny = (1 - py / height * 2) * t;
    return unit([0, 1, 2].map((i) => fwd[i] + right[i] * nx + up[i] * ny));
  }
  function hitBox(o, d, min, max) {
    let t0 = 0, t1 = 1e9;
    for (let i = 0; i < 3; i++) {
      let a = (min[i] - o[i]) / (d[i] || 1e-9), b = (max[i] - o[i]) / (d[i] || 1e-9);
      if (a > b) [a, b] = [b, a];
      t0 = Math.max(t0, a); t1 = Math.min(t1, b);
    }
    return t0 <= t1 ? t0 : null;
  }
  // How far along the ray the street wall gets in the way, if it does.
  function streetWall(d, solid) {
    if (Math.abs(d[0]) < 0.02) return null;
    const t = -eye[0] / d[0], y = eye[1] + d[1] * t, z = eye[2] + d[2] * t;
    if (t <= 0 || y < 0 || y > CEIL || z < 0 || z > roomH) return null;
    if (!solid) {
      const { door, windows } = City.openings(roomH);
      if (z > door[0] && z < door[1] && y < DOORTOP) return null;
      if (y > SILL && y < LINTEL && windows.some(([a, b]) => z > a && z < b)) return null;
    }
    return { t, z };
  }
  // What is under a point on the screen (the middle when no point is given).
  // solid: windows count as wall, for hanging things up.
  function pick(px = width / 2 * (1 + shift), py = height / 2, solid = false) {
    const d = ray(px, py);
    const floor = d[1] < -0.02 ? -eye[1] / d[1] : null;
    const wall = streetWall(d, solid), blocked = wall && (floor === null || wall.t < floor);
    let best = null, bestT = Math.min(14, floor === null ? 14 : floor, blocked ? wall.t + 0.25 : 14);
    for (const o of targets) {
      const t = hitBox(eye, d, o.min, o.max);
      if (t !== null && t <= bestT) { best = o; bestT = t; }
    }
    let ground = floor === null ? null : { x: eye[0] + d[0] * floor, y: eye[2] + d[2] * floor };
    // Walls count too, so posters and neon signs can be placed.
    if (blocked) ground = { x: eye[0] > 0 ? 0.5 : -0.5, y: wall.z };
    if (d[2] < -0.02 && eye[0] > 0) {
      const t = -eye[2] / d[2], y = eye[1] + d[1] * t, u = eye[0] + d[0] * t;
      if (t > 0 && (floor === null || t < floor) && y >= 0 && y <= CEIL && u >= 0 && u < roomW) ground = { x: u, y: 0.5 };
    }
    return { target: best, ground };
  }

  /* ---------- door, smell and spray ---------- */
  let slide = 0, lastT = 0;
  function doors(v, dt, people) {
    const near = v.actors.concat(v.players || []).some((a) => Math.hypot(a.x, a.y - 6.5) < 1.45);
    slide += ((near ? 1 : 0) - slide) * Math.min(1, dt * 7);
    const panel = keep('door', 'door', (m, g) => {
      const frame = '#3c2c20', o = { gloss: 0.6 };
      for (const [y0, y1] of [[0.02, 0.16], [1.0, 1.06], [2.35, 2.44]]) m.rbox(-0.085, y0, -0.32, -0.035, y1, 0.32, 0.008, frame, o);
      for (const [z0, z1] of [[-0.32, -0.27], [0.27, 0.32]]) m.rbox(-0.085, 0.02, z0, -0.035, 2.44, z1, 0.008, frame, o);
      g.quad([[-0.06, 2.36, -0.28], [-0.06, 2.36, 0.28], [-0.06, 0.15, 0.28], [-0.06, 0.15, -0.28]], '#bfe4ff26', { unlit: true });
      g.quad([[-0.055, 2.3, -0.1], [-0.055, 2.3, 0.08], [-0.055, 0.2, -0.16], [-0.055, 0.2, -0.24]], '#ffffff20', { unlit: true });
    });
    const at = [M.at(0, 0, 6.18 - slide * 0.62), M.at(0, 0, 6.82 + slide * 0.62)];
    for (const model of at) people.push([panel.solid, model]);
    return { mesh: panel.clear, at };
  }
  // Soft round clouds that always face you.
  const puff = (key, rgb, alpha) => keep(key, key, (m, g) => {
    const tex = GL.texture('soft:' + key, 128, 128, (c) => {
      for (const [x, y, r] of [[64, 64, 56], [44, 54, 34], [84, 58, 32], [58, 84, 34], [76, 42, 28]]) {
        const fade = c.createRadialGradient(x, y, 0, x, y, r);
        fade.addColorStop(0, `rgba(${rgb},${alpha})`); fade.addColorStop(0.55, `rgba(${rgb},${alpha * 0.55})`); fade.addColorStop(1, `rgba(${rgb},0)`);
        c.fillStyle = fade; c.fillRect(0, 0, 128, 128);
      }
    });
    g.quad([[-1, 1, 0], [1, 1, 0], [1, -1, 0], [-1, -1, 0]], '#ffffff', { tex, unlit: true });
  }).clear;
  const facing = (x, y, z, k) => M.basis([x, y, z], [right[0] * k, right[1] * k, right[2] * k], [up[0] * k, up[1] * k, up[2] * k], [-fwd[0], -fwd[1], -fwd[2]]);
  // Green clouds round anyone who smells, and the mist from your can.
  function clouds(v) {
    const green = puff('stench', '112,190,24', 0.6), white = puff('mist', '236,248,255', 0.3);
    for (const a of v.actors) {
      if (!a.smell) continue;
      // A puddle of it round their feet.
      GL.draw(green, M.basis([a.x, 0.02, a.y], [0.75, 0, 0], [0, 0, -0.75], [0, 1, 0]));
      for (let k = 0; k < 16; k++) {
        const life = (v.t * 0.33 + k / 16 + (a.phase || 0)) % 1, turn = k * 2.4 + v.t * 0.8, out = 0.27 + 0.13 * Math.sin(k * 1.7);
        GL.draw(green, facing(a.x + Math.cos(turn) * out, 0.3 + life * 1.95, a.y + Math.sin(turn) * out, (0.13 + life * 0.22) * Math.min(1, (1 - life) * 3)));
      }
    }
    for (const p of v.mist || []) GL.draw(white, facing(p.x, p.y, p.z, p.r * 1.3));
  }
  function flies(v, people) {
    const fly = keep('fly', 'fly', (m) => { m.ball([0, 0, 0], 0.016, 0.012, 0.016, '#14120c', { seg: 6, ring: 4 }); for (const k of [-1, 1]) m.ball([k * 0.018, 0.01, 0], 0.016, 0.004, 0.009, '#dfe8f0', { seg: 6, ring: 4 }); }).solid;
    for (const a of v.actors) {
      if (!a.smell) continue;
      for (let k = 0; k < 4; k++) {
        const s = v.t * (3 + k * 0.7) + k * 1.9;
        people.push([fly, M.at(a.x + Math.cos(s) * (0.24 + k * 0.04), 1.78 + Math.sin(s * 1.7) * 0.14, a.y + Math.sin(s * 1.3) * (0.22 + k * 0.03))]);
      }
    }
  }
  // Your right hand with the deodorant.
  const can = (v) => keep('can', JSON.stringify([v.skin, v.shirt]), (m) => {
    m.loft([[-0.13, 0.042, 0.042], [-0.12, 0.052, 0.052], [0.1, 0.052, 0.052], [0.125, 0.036, 0.036], [0.13, 0.012, 0.012]], '#22b5a5', { seg: 16, gloss: 1.2 });
    m.loft([[-0.055, 0.054, 0.054], [0.05, 0.054, 0.054]], '#f4f7ff', { seg: 16, gloss: 0.8 });
    m.loft([[0.13, 0.022, 0.022], [0.165, 0.022, 0.022], [0.168, 0.004, 0.004]], '#e9ebf2', { seg: 10, gloss: 1 });
    m.rbox(-0.012, 0.15, -0.042, 0.012, 0.166, -0.018, 0.004, '#c9ccd6', { gloss: 1 });
    for (let i = 0; i < 4; i++) m.rod([0.055, -0.07 + i * 0.033, 0.01], [-0.035, -0.066 + i * 0.033, -0.052], 0.015, 0.013, v.skin, { seg: 7 });
    m.ball([0.062, -0.025, 0.03], 0.033, 0.075, 0.048, v.skin, { seg: 10, ring: 8 });
    m.rod([0.02, 0.06, 0.055], [0.0, 0.168, -0.012], 0.017, 0.012, v.skin, { seg: 7 });
    m.rod([0.07, -0.07, 0.06], [0.17, -0.19, 0.2], 0.035, 0.045, v.skin);
    m.rod([0.15, -0.17, 0.17], [0.28, -0.31, 0.34], 0.052, 0.064, v.shirt);
  }).solid;

  /* ---------- one frame ---------- */
  // v: { shop, camera, actors, items, held, ghost, marks, aim, moving, push, skin, shirt, t }
  function draw(v) {
    if (!ok) return;
    // Phones report the new size late after being turned.
    if (innerWidth !== width || innerHeight !== height) resize();
    adapt(performance.now());
    const { fixed, props } = scene(v.shop);
    look(v.camera);
    const dt = Math.min(0.1, Math.max(0, v.t - lastT));
    lastT = v.t;
    const people = [];
    for (const a of v.actors) pose(a, v.t, people);
    // The street only needs working out when some of it can be in view.
    const facingIn = eye[0] > 0.6 && fwd[0] > 0.55;
    const humans = (v.players || []).map((p) => [p.x, p.y]);
    City.drive(dt, roomH, humans);
    const passers = [];
    if (!facingIn) {
      const ahead = (x, z) => (x - eye[0]) * fwd[0] + (z - eye[2]) * fwd[2] > -2.5;
      for (const a of City.walkers(v.t, roomH, humans)) if (ahead(a.x, a.y)) { passers.push(a); pose(a, v.t, people); }
      for (const c of City.traffic()) if (ahead(c.x, c.z)) people.push([c.mesh, M.stand(c.x, 0, c.z, c.yaw)]);
    }
    const panels = doors(v, dt, people);
    flies(v, people);
    if (v.items && v.items.length) { const e = goods(v.items); people.push([e.solid, M.identity()]); }
    let ghost = null;
    if (v.ghost) ghost = keep('ghost', JSON.stringify(v.ghost), (m, g) => { for (const c of v.ghost) flat(g, c.x + 0.06, c.y + 0.06, c.x + 0.94, c.y + 0.94, 0.025, c.ok ? '#4fd18baa' : '#ff6b7acc', { unlit: true }); });

    if (GL.beginShadow(sunM)) {
      for (const e of cast) GL.cast(e.solid);
      for (const e of props) GL.cast(e.solid);
      for (const [mesh, model] of people) GL.cast(mesh, model);
    }
    const near = [...lampSpots].sort((a, b) => Math.hypot(a[0] - eye[0], a[1] - eye[2]) - Math.hypot(b[0] - eye[0], b[1] - eye[2]));
    const lamps = new Float32Array(18);
    for (let i = 0; i < 6; i++) { const l = near[i] || near[0] || [roomW / 2, roomH / 2]; lamps.set([l[0], CEIL - 0.3, l[1]], i * 3); }
    const lit = v.shop.upgrades.lighting;
    GL.beginScene({ width: cv.width, height: cv.height, vp: matrix, sunM, eye, sunDir: SUN, lamps, power: 0.55 + lit * 0.07, room: [roomW, CEIL, roomH] });
    GL.draw(City.sky(), M.at(eye[0], 0, eye[2]));
    for (const e of [...fixed, ...props]) GL.draw(e.solid);
    for (const [mesh, model] of people) GL.draw(mesh, model);
    GL.glass(true);
    for (const e of [...fixed, ...props]) GL.draw(e.clear);
    for (const a of v.actors.concat(passers)) GL.draw(keep('feet', 'feet', (m, g) => shade(g, -0.2, -0.17, 0.2, 0.17, 0.14, 0.01)).clear, M.at(a.x, 0, a.y));
    for (const model of panels.at) GL.draw(panels.mesh, model);
    clouds(v);
    if (ghost) GL.draw(ghost.clear);
    GL.glass(false);
    if (v.held && Catalog.PRODUCTS[v.held.product]) {
      const e = hands(v), tall = width < height;
      const bob = v.moving ? Math.sin(v.t * 10) * 0.009 : Math.sin(v.t * 2) * 0.003, push = v.push || 0;
      const base = M.basis(eye, right, up, [-fwd[0], -fwd[1], -fwd[2]]);
      // Sideways the action buttons are on the right, so the carton sits just right of the middle.
      const x = tall ? 0.09 : 0.1, y = (tall ? -0.4 : -0.27) + bob - Math.sin(push * Math.PI) * 0.012, z = -0.72;
      const small = tall ? 1 : 0.82;
      const tilt = M.mul(M.mul(M.at(x, y, z), M.swing(0, 0, 0, 0.3)), new Float32Array([small, 0, 0, 0, 0, small, 0, 0, 0, 0, small, 0, 0, 0, 0, 1]));
      GL.clearDepth();
      GL.draw(e.solid, M.mul(base, tilt));
      // The item on its way to the shelf.
      if (push > 0) {
        const one = keep('flying', v.held.product, (m) => product(m, v.held.product, 0, -0.08, 0, 0.12, 1, 0));
        GL.draw(one.solid, M.mul(base, M.at(x * (1 - push), y + 0.11 + Math.sin(push * Math.PI) * 0.06, z - push * 0.5)));
      }
    }
    if (v.can && !v.held) {
      const tall = width < height, base = M.basis(eye, right, up, [-fwd[0], -fwd[1], -fwd[2]]), jolt = v.can.spraying ? Math.sin(v.t * 40) * 0.006 : 0;
      GL.clearDepth();
      GL.draw(can(v), M.mul(base, M.mul(M.at(tall ? 0.12 : 0.27, (tall ? -0.33 : -0.19) + jolt, -0.66), M.roll(0, 0, 0, 0.22))));
    }
    labels(v);
  }

  // True when the shop wall stands between your eyes and that point.
  function hidden(x, y, z) {
    const d = [x - eye[0], y - eye[1], z - eye[2]], far = Math.hypot(...d), wall = streetWall(d.map((n) => n / far), false);
    return !!wall && wall.t < far - 0.1;
  }

  function pill(text, x, y, colour, bg, size) {
    text = I18N.t(text);
    ctx.font = font(size, 800);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const w = ctx.measureText(text).width + size;
    ctx.fillStyle = bg;
    rounded(ctx, x - w / 2, y - size * 0.82, w, size * 1.64, size * 0.8);
    ctx.fill();
    ctx.fillStyle = colour; ctx.fillText(text, x, y + 1);
  }
  function labels(v) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    for (const a of v.actors) {
      const p = project(a.x, 2.0 * (a.size || 1) + (a.size < 0.9 ? 0.1 : 0), a.y);
      if (p.depth < 0.4 || p.depth > 16 || p.x < -60 || p.x > width + 60 || hidden(a.x, 1.6, a.y)) continue;
      const size = Math.max(10, Math.min(15, 42 / p.depth));
      let y = p.y;
      if (a.name) { pill(a.name, p.x, y, a.nameColor || '#fff', '#12142bd0', size); y -= size * 1.9; }
      if (a.bubble) { pill(a.bubble, p.x, y, '#1a1a2e', '#fffffff0', size); y -= size * 1.9; }
      if (a.emote) { ctx.font = font(size * 2.4); ctx.textAlign = 'center'; ctx.fillText(a.emote.e, p.x, y - 6 - a.emote.age * 24); }
    }
    // Alerts stay on screen: when the spot is out of view they slide to the edge.
    const short = height < 520;
    marksShown = v.marks.map((m) => {
      const p = project(m.x, m.h, m.y);
      let x = p.x, y = p.y, arrow = '';
      const out = p.depth < 0.3 || x < 60 || x > width - 60;
      if (out) { const toRight = p.depth < 0.3 ? p.side >= 0 : x > width / 2; x = toRight ? width - 70 : 70; y = height * 0.42 + (m.kind === 'delivery' ? 36 : 0); arrow = toRight ? '  ▶' : '◀  '; }
      y = Math.max(short ? 104 : 140, Math.min(height - (short ? 120 : 250), y)) + Math.sin(v.t * 5) * 3;
      pill(out && arrow.startsWith('◀') ? arrow + m.text : m.text + arrow, x, y, '#2b1a00', '#ffd54a', short ? 13 : 14);
      return { kind: m.kind, x, y };
    });
    // Crosshair and what it points at.
    if (v.aim !== null) {
      const cx = width / 2 * (1 + shift);
      ctx.strokeStyle = v.aim ? '#ffd54a' : '#ffffffcc'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(cx, height / 2, v.aim ? 8 : 3.5, 0, TAU); ctx.stroke();
      if (v.aim) pill(v.aim, cx, height / 2 + 28, '#fff', '#12142bd0', 12);
    }
  }
  const markAt = (px, py) => { const m = marksShown.find((k) => Math.abs(k.x - px) < 70 && Math.abs(k.y - py) < 24); return m ? m.kind : null; };
  // Screen position of the middle of an object, used to tap it and by the browser tests.
  const targetPoint = (kind, id) => {
    const t = targets.find((o) => o.kind === kind && (id === undefined || o.id === id));
    return t ? project((t.min[0] + t.max[0]) / 2, (t.min[1] + t.max[1]) / 2, (t.min[2] + t.max[2]) / 2) : null;
  };
  const targetList = () => targets;

  return { init, draw, pick, packImage, project, markAt, targetPoint, targets: targetList, marks: () => marksShown, quality };
})();
