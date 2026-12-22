'use strict';
// Sparks, confetti, foil scraps, lightning and fireworks over the pack opening and other big moments.
const FX = (() => {
  let cv = null, g = null, parts = [], bolts = [], running = false, last = 0, w = 0, h = 0, dpr = 1, aura = null;
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const R = (a, b) => a + Math.random() * (b - a);
  const pick = (l) => l[Math.floor(Math.random() * l.length)];
  const RAINBOW = ['#ff5d73', '#ffa94d', '#ffe066', '#69db7c', '#4dabf7', '#b197fc', '#f783ac'];
  const GOLD = ['#ffd54a', '#fff0b0', '#ffb100', '#ffe28a'];

  function ready() {
    if (!cv) {
      cv = document.createElement('canvas');
      cv.id = 'fx';
      cv.setAttribute('aria-hidden', 'true');
      document.body.append(cv);
      g = cv.getContext('2d');
    }
    dpr = Math.min(1.5, window.devicePixelRatio || 1);
    if (w !== innerWidth || h !== innerHeight) { w = innerWidth; h = innerHeight; cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
    if (!running) { running = true; last = performance.now(); requestAnimationFrame(frame); }
  }
  const add = (p) => { if (parts.length < 700) parts.push({ x: 0, y: 0, vx: 0, vy: 0, g: 0, drag: 0.5, r: 4, spin: 0, a: R(0, 6), life: 1, age: 0, kind: 'dot', c: '#fff', ...p }); };

  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    if (aura) drawAura(now / 1000, dt);
    for (const p of parts) {
      p.age += dt;
      if (p.age < 0) continue;
      const k = Math.exp(-p.drag * dt);
      p.vx *= k; p.vy = p.vy * k + p.g * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.a += p.spin * dt;
      const t = p.age / p.life;
      if (p.burst && t >= 1) { burst(p.x, p.y, p.burst); continue; }
      if (t >= 1) continue;
      const fade = t > 0.7 ? (1 - t) / 0.3 : 1;
      g.globalAlpha = fade * (p.alpha || 1);
      if (p.kind === 'star') { g.globalCompositeOperation = 'lighter'; star(p.x, p.y, p.r * (1 - t * 0.6) * (0.7 + 0.3 * Math.sin(p.age * 18 + p.a)), p.a, p.c); g.globalCompositeOperation = 'source-over'; }
      else if (p.kind === 'dot') { g.globalCompositeOperation = 'lighter'; g.fillStyle = p.c; g.beginPath(); g.arc(p.x, p.y, p.r * (1 - t * 0.7), 0, 7); g.fill(); g.globalCompositeOperation = 'source-over'; }
      else if (p.kind === 'coin') { g.save(); g.translate(p.x, p.y); g.scale(Math.cos(p.a), 1); g.fillStyle = '#b57b00'; g.beginPath(); g.arc(1.5, 0, p.r, 0, 7); g.fill(); g.fillStyle = '#ffd54a'; g.beginPath(); g.arc(0, 0, p.r, 0, 7); g.fill(); g.fillStyle = '#fff3b8'; g.beginPath(); g.arc(-p.r * 0.2, -p.r * 0.2, p.r * 0.45, 0, 7); g.fill(); g.restore(); }
      else if (p.kind === 'ring') { g.strokeStyle = p.c; g.lineWidth = 10 * (1 - t); g.beginPath(); g.arc(p.x, p.y, p.r + t * p.grow, 0, 7); g.stroke(); }
      else { // paper, foil scraps and shards: flat pieces tumbling in the air
        g.save(); g.translate(p.x, p.y); g.rotate(p.a); g.scale(1, Math.cos(p.age * 7 + p.a)); g.fillStyle = p.c;
        if (p.kind === 'shard') { g.beginPath(); g.moveTo(-p.r, -p.r * 0.6); g.lineTo(p.r, 0); g.lineTo(-p.r * 0.4, p.r); g.fill(); g.fillStyle = 'rgba(255,255,255,.5)'; g.beginPath(); g.moveTo(-p.r, -p.r * 0.6); g.lineTo(p.r * 0.3, 0); g.lineTo(-p.r * 0.4, p.r * 0.4); g.fill(); }
        else g.fillRect(-p.r, -p.r * 0.45, p.r * 2, p.r * 0.9);
        g.restore();
      }
    }
    g.globalAlpha = 1;
    parts = parts.filter((p) => p.age < p.life);
    for (const b of bolts) {
      b.age += dt;
      if (b.age < 0) continue;
      const k = 1 - b.age / b.life;
      if (k <= 0) continue;
      g.globalCompositeOperation = 'lighter';
      for (const [width, alpha] of [[9, 0.25], [3, 0.9]]) { g.strokeStyle = b.c; g.globalAlpha = k * alpha * (Math.random() < 0.8 ? 1 : 0.3); g.lineWidth = width; g.beginPath(); b.pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke(); }
      g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
    }
    bolts = bolts.filter((b) => b.age < b.life);
    if (parts.length || bolts.length || aura) requestAnimationFrame(frame);
    else { running = false; g.clearRect(0, 0, w, h); }
  }
  function star(x, y, r, a, c) {
    g.fillStyle = c; g.beginPath();
    for (let i = 0; i < 8; i++) { const q = a + i * Math.PI / 4, l = i % 2 ? r * 0.22 : r; g.lineTo(x + Math.cos(q) * l, y + Math.sin(q) * l); }
    g.fill();
  }
  function bolt(x0, y0, x1, y1, c = '#bfe3ff', delay = 0) {
    const pts = [[x0, y0]], n = 11;
    for (let i = 1; i < n; i++) { const k = i / n, off = 26 * Math.sin(k * Math.PI); pts.push([x0 + (x1 - x0) * k + R(-off, off), y0 + (y1 - y0) * k + R(-off, off)]); }
    pts.push([x1, y1]);
    bolts.push({ pts, c, age: -delay, life: R(0.16, 0.34) });
  }
  function burst(x, y, colours, n = 46, speed = 330) {
    for (let i = 0; i < n; i++) { const a = R(0, 6.283), v = R(speed * 0.3, speed); add({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, g: 160, drag: 1.6, r: R(1.5, 3.6), life: R(0.6, 1.4), c: pick(colours) }); }
  }
  function confetti(n = 110, colours = RAINBOW) {
    ready();
    if (calm) n = Math.min(n, 20);
    for (let i = 0; i < n; i++) { const left = i % 2; add({ kind: 'paper', x: left ? -10 : w + 10, y: h * R(0.55, 0.9), vx: (left ? 1 : -1) * R(180, 720), vy: R(-900, -330), g: 780, drag: 1.1, r: R(3, 7), spin: R(-9, 9), life: R(1.8, 3.4), c: pick(colours) }); }
  }
  const middle = (el) => { const b = el.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2, w: b.width, h: b.height, top: b.top, left: b.left }; };

  // Scraps of foil flying off the torn edge.
  function tear(el, colour) {
    ready();
    const b = middle(el);
    for (let i = 0; i < (calm ? 10 : 46); i++) { const k = Math.random(); add({ kind: i % 3 ? 'paper' : 'shard', x: b.left + b.w * k, y: b.top + b.h * 0.15, vx: R(-120, 320), vy: R(-430, -60), g: 900, drag: 0.9, r: R(2, 6), spin: R(-14, 14), life: R(0.7, 1.5), age: -k * 0.28, c: pick(['#e9ecf8', '#b9bed6', '#ffffff', colour]) }); }
  }

  // What a sealed pack gives off. 0 nothing, 1 sparks, 2 golden dust, 3 lightning, 4 rainbow, 5 divine.
  function glow(el, luck) { aura = luck ? { el, luck, t: 0, zap: 0 } : null; if (aura) ready(); }
  function drawAura(t, dt) {
    if (!aura.el.isConnected) { aura = null; return; }
    const b = middle(aura.el), L = aura.luck, pulse = 0.75 + 0.25 * Math.sin(t * (L >= 3 ? 7 : 4));
    const c = ['', '95,200,255', '255,200,70', '120,170,255', '255,120,220', '255,225,130'][L];
    const rad = Math.max(b.w, b.h) * (0.75 + L * 0.06) * pulse, grad = g.createRadialGradient(b.x, b.y, b.w * 0.2, b.x, b.y, rad);
    const mid = L === 4 ? `hsla(${(t * 140) % 360},95%,65%,.55)` : `rgba(${c},${0.22 + L * 0.07})`;
    grad.addColorStop(0, mid); grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad; g.fillRect(b.x - rad, b.y - rad, rad * 2, rad * 2);
    if (calm) return;
    if (L >= 5) { // slow beams turning behind the pack
      g.save(); g.translate(b.x, b.y); g.rotate(t * 0.5); g.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 12; i++) { g.rotate(Math.PI / 6); g.fillStyle = 'rgba(255,215,110,.10)'; g.beginPath(); g.moveTo(0, 0); g.lineTo(-34, -rad * 1.5); g.lineTo(34, -rad * 1.5); g.fill(); }
      g.restore();
    }
    aura.t += dt * (10 + L * 14);
    while (aura.t > 1) {
      aura.t -= 1;
      const a = R(0, 6.283), x = b.x + Math.cos(a) * b.w * 0.56, y = b.y + Math.sin(a) * b.h * 0.54;
      if (L === 2 || L === 5) add({ kind: 'dot', x, y: b.y + b.h * R(-0.3, 0.55), vx: R(-16, 16), vy: R(-120, -40), r: R(1.2, 3), life: R(0.8, 1.6), c: pick(GOLD) });
      else add({ kind: 'star', x, y, vx: Math.cos(a) * 40, vy: Math.sin(a) * 40, r: R(4, 9), life: R(0.35, 0.8), c: L >= 4 ? pick(RAINBOW) : L === 3 ? '#cfe4ff' : '#9fdcff' });
    }
    aura.zap -= dt;
    if (L >= 3 && aura.zap < 0) { aura.zap = R(0.12, 0.6); const a = R(0, 6.283); bolt(b.x + Math.cos(a) * b.w * 0.5, b.y + Math.sin(a) * b.h * 0.48, b.x + Math.cos(a + R(0.4, 1.4)) * b.w * 0.8, b.y + Math.sin(a + R(0.4, 1.4)) * b.h * 0.7, L >= 4 ? pick(RAINBOW) : '#a9cfff'); }
  }

  // The moment a good card turns up. Every rarity has its own show.
  function hit(el, card) {
    ready();
    const b = middle(el), few = calm ? 0.25 : 1;
    if (card.rank < 3) {
      if (card.foil || card.rank === 2) for (let i = 0; i < 16 * few; i++) add({ kind: 'star', x: b.x + R(-0.5, 0.5) * b.w, y: b.y + R(-0.5, 0.5) * b.h, vy: R(-40, 10), r: R(5, 12), life: R(0.4, 0.9), age: -R(0, 0.35), c: card.foil ? pick(RAINBOW) : '#9fdcff' });
      return;
    }
    add({ kind: 'ring', x: b.x, y: b.y, r: b.w * 0.3, grow: b.w * 1.7, life: 0.6, c: ['', '', '', '#e59bff', '#ffd54a', '#7ff0ff', '#ffffff'][card.rank] });
    if (card.rank === 3) { // holo: a burst of stars
      for (let i = 0; i < 54 * few; i++) { const a = R(0, 6.283), v = R(120, 520); add({ kind: 'star', x: b.x, y: b.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, drag: 2.2, r: R(6, 15), life: R(0.6, 1.3), c: pick(['#e59bff', '#ffffff', '#9fdcff']) }); }
    } else if (card.rank === 4) { // legendary: it rains gold
      for (let i = 0; i < 64 * few; i++) add({ kind: 'coin', x: R(0, w), y: -20, vx: R(-30, 30), vy: R(120, 420), g: 700, drag: 0.4, r: R(6, 11), spin: R(5, 12), life: R(1.2, 2.2), age: -R(0, 0.9) });
      burst(b.x, b.y, GOLD, 60 * few, 460);
    } else if (card.rank === 5) { // full art: glass bursts and lightning strikes
      for (let i = 0; i < 80 * few; i++) { const a = R(0, 6.283), v = R(160, 760); add({ kind: 'shard', x: b.x + Math.cos(a) * b.w * 0.3, y: b.y + Math.sin(a) * b.h * 0.3, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 80, g: 620, drag: 1, r: R(5, 14), spin: R(-10, 10), life: R(0.9, 1.9), alpha: 0.85, c: pick(['#7ff0ff', '#d6fbff', '#b197fc', '#ffffff']) }); }
      for (let i = 0; i < 8 * few; i++) bolt(R(0, w), -10, b.x + R(-60, 60), b.y + R(-90, 90), '#c4f4ff', i * 0.09);
    } else { // secret: a rainbow firework over the whole screen
      confetti(150);
      for (let i = 0; i < 9 * few; i++) { const c = pick(RAINBOW); add({ kind: 'dot', x: R(w * 0.1, w * 0.9), y: h + 10, vx: R(-60, 60), vy: -h * R(1.0, 1.5), g: h * 0.9, drag: 0.1, r: 4, life: R(0.7, 1.1), age: -i * 0.2, c, burst: [c, '#ffffff', pick(RAINBOW)] }); }
      burst(b.x, b.y, RAINBOW, 90 * few, 620);
    }
    if (card.foil) for (let i = 0; i < 24 * few; i++) add({ kind: 'star', x: b.x + R(-0.6, 0.6) * b.w, y: b.y + R(-0.6, 0.6) * b.h, r: R(6, 13), life: R(0.5, 1.1), age: -R(0, 0.8), c: pick(RAINBOW) });
  }
  // Energy gathering around a face-down card that is about to be something.
  function charge(el, rank) {
    ready();
    if (calm) return;
    const b = middle(el), colours = rank >= 6 ? RAINBOW : rank === 5 ? ['#7ff0ff', '#fff'] : rank === 4 ? GOLD : ['#e59bff', '#fff'];
    for (let i = 0; i < 26 + rank * 6; i++) { const a = R(0, 6.283), d = R(1.0, 1.7) * b.h * 0.7, life = R(0.4, 0.75); add({ kind: 'dot', x: b.x + Math.cos(a) * d, y: b.y + Math.sin(a) * d, vx: -Math.cos(a) * d / life, vy: -Math.sin(a) * d / life, drag: 0, r: R(2, 4), life, age: -R(0, 0.5), c: pick(colours) }); }
  }
  function coins(el, n = 22) { ready(); const b = el ? middle(el) : { x: w / 2, y: h / 2 }; for (let i = 0; i < (calm ? 6 : n); i++) add({ kind: 'coin', x: b.x, y: b.y, vx: R(-260, 260), vy: R(-560, -180), g: 1100, drag: 0.6, r: R(5, 9), spin: R(6, 14), life: R(0.8, 1.4) }); }
  const stop = () => { aura = null; };
  return { tear, glow, hit, charge, confetti, coins, stop, GOLD, get count() { return parts.length + bolts.length; } };
})();
