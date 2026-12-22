'use strict';
// Every creature is drawn from its card number, so there are no image files and no borrowed characters.
const CardArt = (() => {
  const cache = new Map();
  const rng = (seed) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const shade = (hex, f) => {
    const n = parseInt(hex.slice(1), 16);
    const ch = (s) => { const v = (n >> s) & 255; return Math.round(f > 0 ? v + (255 - v) * f : v * (1 + f)); };
    return `rgb(${ch(16)},${ch(8)},${ch(0)})`;
  };

  function draw(card) {
    const el = Catalog.ELEMENTS[card.element], r = rng(card.seed), cv = document.createElement('canvas');
    cv.width = 200; cv.height = 180;
    const g = cv.getContext('2d');
    const dot = (x, y, rx, ry, fill, rot = 0) => { g.fillStyle = fill; g.beginPath(); g.ellipse(x, y, rx, ry, rot, 0, 7); g.fill(); };
    const shape = (pts, fill) => { g.fillStyle = fill; g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); g.fill(); };

    const sky = g.createLinearGradient(0, 0, 0, 180);
    sky.addColorStop(0, shade(el.dark, -0.15)); sky.addColorStop(1, shade(el.color, 0.25));
    g.fillStyle = sky; g.fillRect(0, 0, 200, 180);
    for (let i = 0; i < 14; i++) {
      const x = r() * 200, y = r() * 150, s = 3 + r() * 9, c = 'rgba(255,255,255,.2)';
      if (card.element === 'ember') dot(x, y, s / 2, s / 2, 'rgba(255,200,90,.55)');
      else if (card.element === 'leaf') dot(x, y, s, s / 2.4, 'rgba(180,255,150,.35)', r() * 3);
      else if (card.element === 'stone') shape([[x, y - s], [x + s, y], [x + s / 3, y + s], [x - s, y + s / 3]], 'rgba(255,230,190,.25)');
      else if (card.element === 'volt') shape([[x, y - s], [x - s / 2, y + 2], [x, y], [x - 2, y + s], [x + s / 2, y - 2], [x, y]], 'rgba(255,245,150,.6)');
      else { g.strokeStyle = c; g.lineWidth = 2; g.beginPath(); g.arc(x, y, s, 0, 7); g.stroke(); }
    }
    if (card.rank >= 4) for (let i = 0; i < 16; i++) { const a = i / 16 * 6.283; shape([[100, 95], [100 + Math.cos(a) * 160, 95 + Math.sin(a) * 160], [100 + Math.cos(a + 0.16) * 160, 95 + Math.sin(a + 0.16) * 160]], 'rgba(255,225,110,.22)'); }
    // Full arts get a painted night sky, secrets a rainbow swirl.
    if (card.rank === 5) {
      const bg = g.createRadialGradient(100, 70, 10, 100, 95, 150);
      bg.addColorStop(0, shade(el.color, 0.75)); bg.addColorStop(0.35, shade(el.color, 0.1)); bg.addColorStop(1, '#120b2e');
      g.fillStyle = bg; g.fillRect(0, 0, 200, 180);
      for (let k = 0; k < 4; k++) { g.strokeStyle = `rgba(255,255,255,${0.12 + k * 0.05})`; g.lineWidth = 10 - k * 2; g.beginPath(); g.moveTo(-10, 40 + k * 26); g.bezierCurveTo(60, -10 + k * 30 + r() * 30, 130, 120 - k * 18, 215, 30 + k * 30); g.stroke(); }
      for (let i = 0; i < 40; i++) dot(r() * 200, r() * 170, 0.6 + r() * 1.6, 0.6 + r() * 1.6, 'rgba(255,255,255,.85)');
    } else if (card.rank === 6) {
      const turn = Math.floor(r() * 360);
      for (let i = 0; i < 30; i++) { const a = i / 30 * 6.2832; shape([[100, 90], [100 + Math.cos(a) * 190, 90 + Math.sin(a) * 190], [100 + Math.cos(a + 0.23) * 190, 90 + Math.sin(a + 0.23) * 190]], `hsl(${turn + i * 12},85%,${i % 2 ? 62 : 50}%)`); }
      const mid = g.createRadialGradient(100, 92, 5, 100, 92, 95); mid.addColorStop(0, 'rgba(255,255,255,.95)'); mid.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = mid; g.fillRect(0, 0, 200, 180);
      for (let i = 0; i < 26; i++) { const x = r() * 200, y = r() * 170, z = 2 + r() * 5; shape([[x, y - z], [x + z * 0.25, y - z * 0.25], [x + z, y], [x + z * 0.25, y + z * 0.25], [x, y + z], [x - z * 0.25, y + z * 0.25], [x - z, y], [x - z * 0.25, y - z * 0.25]], 'rgba(255,255,255,.9)'); }
    }
    dot(100, 164, 62, 11, 'rgba(0,0,0,.28)');

    const main = shade(el.color, (r() - 0.45) * 0.5), deep = shade(el.color, -0.35), soft = shade(el.color, 0.6);
    const scale = [0.82, 0.9, 1, 1.05, 1.12, 1.2, 1.24][card.rank];
    g.save();
    g.translate(100, 162); g.scale(scale, scale); g.translate(-100, -162);
    const form = Math.floor(r() * 4), bw = [42, 34, 52, 44][form], bh = [40, 50, 34, 42][form], by = 162 - bh - 4;
    const headR = 30 + r() * 8, hy = by - bh * 0.55;
    // wings and tail sit behind the body
    if (card.rank >= 2 && r() < 0.7) for (const d of [-1, 1]) shape([[100 + d * 20, by - 8], [100 + d * 88, by - 52 - r() * 8], [100 + d * 72, by - 18], [100 + d * 84, by - 6], [100 + d * 30, by + 14]], soft);
    const tail = Math.floor(r() * 4);
    g.strokeStyle = deep; g.lineWidth = 11; g.lineCap = 'round';
    g.beginPath(); g.moveTo(100 + bw - 8, by + 14); g.quadraticCurveTo(100 + bw + 34, by + 14, 100 + bw + 22, by - 22 - tail * 6); g.stroke();
    if (tail === 1) dot(100 + bw + 22, by - 30, 12, 15, card.element === 'ember' ? '#ffd35a' : soft);
    if (tail === 2) shape([[100 + bw + 22, by - 52], [100 + bw + 36, by - 30], [100 + bw + 8, by - 30]], soft);
    if (tail === 3) for (let i = 0; i < 3; i++) dot(100 + bw + 22 + (i - 1) * 9, by - 36, 7, 12, soft, (i - 1) * 0.5);
    // ears, horns, antennae
    let ears = Math.floor(r() * 5);
    if (card.element === 'volt' && (ears === 2 || ears === 0)) ears = 4; // antennae, so it stays its own creature
    for (const d of [-1, 1]) {
      const x = 100 + d * headR * 0.65, y = hy - headR * 0.6;
      if (ears === 0) { shape([[x - 13, y + 6], [x + d * 16, y - 34], [x + 13, y + 6]], main); shape([[x - 6, y + 2], [x + d * 11, y - 22], [x + 6, y + 2]], soft); }
      else if (ears === 1) { dot(x + d * 4, y - 4, 15, 15, main); dot(x + d * 4, y - 4, 8, 8, soft); }
      else if (ears === 2) { dot(x + d * 8, y - 16, 10, 28, main, d * 0.45); dot(x + d * 8, y - 16, 4, 18, soft, d * 0.45); }
      else if (ears === 3) shape([[x - 7, y + 4], [x + d * 26, y - 24], [x + d * 6, y - 8], [x + 8, y + 2]], '#fff1c9');
      else { g.strokeStyle = deep; g.lineWidth = 4; g.beginPath(); g.moveTo(x, y + 4); g.quadraticCurveTo(x, y - 30, x + d * 18, y - 26); g.stroke(); dot(x + d * 18, y - 26, 7, 7, soft); }
    }
    for (const d of [-1, 1]) dot(100 + d * bw * 0.6, 158, 15, 9, deep);
    dot(100, by, bw, bh, main);
    dot(100, by + bh * 0.2, bw * 0.62, bh * 0.62, soft);
    for (const d of [-1, 1]) dot(100 + d * bw * 0.86, by - 2, 10, 17, main, d * 0.6);
    dot(100, hy, headR * 1.12, headR, main);
    if (r() < 0.5) for (let i = 0; i < 3; i++) dot(100 + (i - 1) * 11, hy - headR * 0.72, 3.5, 6, deep, (i - 1) * 0.3);
    const eyeR = 7 + r() * 4, gap = 14 + r() * 5, sleepy = r() < 0.1;
    for (const d of [-1, 1]) {
      const x = 100 + d * gap;
      if (sleepy) { g.strokeStyle = '#1b1530'; g.lineWidth = 3; g.beginPath(); g.arc(x, hy, eyeR * 0.8, 0.2, 2.9); g.stroke(); continue; }
      dot(x, hy, eyeR, eyeR * 1.15, '#fff'); dot(x + d * -1.5, hy + 1.5, eyeR * 0.68, eyeR * 0.82, '#1b1530'); dot(x + 1, hy - 3, eyeR * 0.26, eyeR * 0.26, '#fff');
      if (card.element !== 'volt') dot(100 + d * (gap + 11), hy + 12, 6, 4, 'rgba(255,90,120,.45)');
    }
    g.strokeStyle = '#1b1530'; g.lineWidth = 2.5; g.beginPath(); g.arc(100, hy + 10, 7, 0.25, 2.9); g.stroke();
    if (r() < 0.35) shape([[103, hy + 16], [107, hy + 16], [105, hy + 22]], '#fff');
    if (card.rank === 4 || card.rank === 6) shape([[78, hy - headR - 4], [80, hy - headR - 28], [90, hy - headR - 14], [100, hy - headR - 34], [110, hy - headR - 14], [120, hy - headR - 28], [122, hy - headR - 4]], '#ffd54a');
    g.restore();
    return cv;
  }

  function url(card) {
    const key = card.set + card.n;
    if (!cache.has(key)) cache.set(key, draw(card).toDataURL('image/png'));
    return cache.get(key);
  }

  // The whole card face painted onto a canvas (for cards lying in the 3D shop).
  function face(g, card, w, h) {
    const el = Catalog.ELEMENTS[card.element];
    g.fillStyle = card.rank >= 6 ? '#ff7ac8' : card.rank >= 5 ? '#7ff0ff' : card.rank >= 4 ? '#ffd54a' : card.rank >= 3 ? '#e59bff' : card.rank >= 2 ? '#7fd4ff' : '#d9d9e6';
    g.fillRect(0, 0, w, h);
    const bg = g.createLinearGradient(0, 0, w, h);
    bg.addColorStop(0, el.color); bg.addColorStop(1, el.dark);
    g.fillStyle = bg; g.fillRect(w * 0.05, h * 0.035, w * 0.9, h * 0.93);
    if (card.rank >= 5) { g.drawImage(draw(card), 20, 0, 160, 180, w * 0.05, h * 0.035, w * 0.9, h * 0.93); g.fillStyle = 'rgba(0,0,0,.42)'; g.fillRect(w * 0.05, h * 0.035, w * 0.9, h * 0.12); g.fillRect(w * 0.05, h * 0.8, w * 0.9, h * 0.165); }
    else g.drawImage(draw(card), w * 0.09, h * 0.16, w * 0.82, h * 0.6);
    g.fillStyle = '#fff'; g.textBaseline = 'middle';
    g.font = `800 ${Math.round(w * 0.12)}px system-ui, sans-serif`; g.textAlign = 'left';
    g.fillText(card.name, w * 0.09, h * 0.095, w * 0.6);
    g.textAlign = 'right'; g.fillText(card.power, w * 0.91, h * 0.095);
    g.font = `900 ${Math.round(w * 0.15)}px system-ui, sans-serif`;
    g.textAlign = 'left'; g.fillText(card.rarity.toUpperCase() + (card.foil ? '★' : ''), w * 0.09, h * 0.87);
  }

  // A graded card in its plastic case, painted for the 3D shop.
  function slabFace(g, card, grade, w, h) {
    g.fillStyle = '#e9edf5'; g.fillRect(0, 0, w, h);
    g.fillStyle = grade >= 10 ? '#1d1a10' : '#b3202c'; g.fillRect(w * 0.06, h * 0.035, w * 0.88, h * 0.17);
    g.fillStyle = '#fff'; g.fillRect(w * 0.075, h * 0.045, w * 0.62, h * 0.15);
    g.fillStyle = '#16161e'; g.textBaseline = 'middle'; g.textAlign = 'left';
    g.font = `900 ${Math.round(w * 0.085)}px system-ui, sans-serif`; g.fillText(card.name, w * 0.1, h * 0.09, w * 0.56);
    g.font = `700 ${Math.round(w * 0.06)}px system-ui, sans-serif`; g.fillText(Catalog.GRADES[grade].name, w * 0.1, h * 0.155, w * 0.56);
    g.fillStyle = grade >= 10 ? '#ffd54a' : '#fff'; g.textAlign = 'center'; g.font = `900 ${Math.round(w * 0.2)}px system-ui, sans-serif`; g.fillText(grade, w * 0.82, h * 0.125);
    g.save(); g.translate(w * 0.13, h * 0.235); face(g, card, w * 0.74, h * 0.735); g.restore();
    g.strokeStyle = 'rgba(255,255,255,.9)'; g.lineWidth = w * 0.02; g.strokeRect(w * 0.1, h * 0.222, w * 0.8, h * 0.76);
  }

  // A graded card as a DOM element.
  function slab(s, opts = {}) {
    const c = Catalog.card(s.card), node = document.createElement('div'), mk = (cls, text) => { const d = document.createElement('div'); d.className = cls; if (text !== undefined) d.textContent = text; return d; };
    node.className = `slab g${s.grade} ${opts.cls || ''}`;
    node.dataset.slab = s.id || '';
    node.title = `${c.name} · ${s.grade}`;
    const label = mk('sl-label'), text = mk('sl-text'), inner = el(s.card, { price: Catalog.slabPrice(s.card, s.grade) });
    text.append(mk('', c.name), mk('', Catalog.GRADES[s.grade].name), mk('', '№ ' + (s.cert || '')));
    label.append(text, mk('sl-grade', s.grade));
    node.append(label, inner);
    if (opts.onClick) node.addEventListener('click', opts.onClick);
    return node;
  }
  // Either kind.
  const item = (i, opts) => (i.grade ? slab(i, opts) : el(i.card, opts));

  // A card as a DOM element. opts: count, tag, cls, onClick
  function el(key, opts = {}) {
    const c = Catalog.card(key), e = Catalog.ELEMENTS[c.element];
    const node = document.createElement('div');
    node.className = `tcg r-${c.rarity}${c.foil ? ' foil' : ''} ${opts.cls || ''}`;
    node.style.setProperty('--c', e.color);
    node.style.setProperty('--d', e.dark);
    node.dataset.card = key;
    node.title = `${c.name} · ${c.rarityName}${c.foil ? ' foil' : ''} · ${c.setName} #${c.n}`;
    const part = (cls, a, b) => { const d = document.createElement('div'); d.className = cls; for (const t of [a, b]) { const s = document.createElement('span'); s.textContent = t; d.append(s); } return d; };
    const img = new Image();
    img.src = url(c);
    img.alt = c.name;
    node.append(part('hd', c.name, c.power), img, part('ft', `${e.icon} ${c.rarity.toUpperCase()}${c.foil ? '★' : ''}`, `$${opts.price || Catalog.price(key)}`));
    if (opts.count > 1) { const n = document.createElement('div'); n.className = 'count'; n.textContent = '×' + opts.count; node.append(n); }
    if (opts.tag) { const n = document.createElement('div'); n.className = 'tag'; n.textContent = opts.tag; node.append(n); }
    if (opts.onClick) node.addEventListener('click', opts.onClick);
    return node;
  }

  return { el, slab, item, url, face, slabFace, art: draw };
})();
