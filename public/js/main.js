'use strict';
// Connects the server, the screens and the controls.
(() => {
  const $ = (id) => document.getElementById(id);
  const store = {
    get(k) { try { return localStorage.getItem('foil.' + k); } catch { return null; } },
    set(k, v) { try { localStorage.setItem('foil.' + k, v); } catch {} },
  };
  const session = {
    get() { try { return JSON.parse(sessionStorage.getItem('foil.want')); } catch { return null; } },
    set(v) { try { sessionStorage.setItem('foil.want', JSON.stringify(v)); } catch {} },
  };
  const params = new URLSearchParams(location.search);
  const S = {
    token: store.get('token'), me: null, shops: [], shop: null, role: null, temporary: false,
    pos: { x: 1.5, y: 6.5 }, face: 1, others: new Map(), customers: new Map(), staff: new Map(), emotes: {}, chat: [], unread: 0,
    reveal: null, finalReveal: null, watch: null, hidden: new Set(), place: null, path: null, arrive: null, want: session.get(),
    join: (params.get('join') || '').replace(/\D/g, '').slice(0, 6), visit: (params.get('visit') || '').toUpperCase().slice(0, 6), ready: false,
  };
  if (S.join || S.visit) S.want = null; // an invitation link always shows the join screen

  // A player link (#key=…) moves your player to this device.
  const keyLink = /#key=([A-Za-z0-9_-]{32})/.exec(location.hash);
  if (keyLink) {
    if (!S.token || S.token === keyLink[1] || confirm('Switch this device to the player from that link?')) { S.token = keyLink[1]; store.set('token', S.token); S.want = null; }
    history.replaceState(null, '', location.pathname + location.search);
  }

  /* ---------- talking to the server ---------- */
  let rid = 0;
  const waiting = new Map(), expecting = [];
  function act(a, args = {}) {
    const id = ++rid;
    if (!Net.send({ t: 'act', a, rid: id, ...args })) { UI.toast('Reconnecting… try again in a moment', 'bad'); return Promise.resolve(false); }
    return new Promise((resolve) => { waiting.set(id, resolve); setTimeout(() => { if (waiting.delete(id)) resolve(false); }, 8000); });
  }
  async function request(msg, reply) {
    // A tap before the connection is ready waits for it instead of being lost.
    if (!S.synced) UI.toast('Connecting…');
    for (let i = 0; !S.synced && i < 600; i++) await new Promise((r) => setTimeout(r, 100));
    return new Promise((resolve) => {
      if (!S.synced || !Net.send(msg)) { UI.toast('Could not reach the server. Try again.', 'bad'); return resolve(false); }
      expecting.push({ on: msg.t, reply, resolve });
    });
  }
  function settle(test, value) {
    const i = expecting.findIndex(test);
    if (i >= 0) expecting.splice(i, 1)[0].resolve(value);
  }

  Net.on('open', () => { $('netbar').hidden = true; Net.send({ t: 'hello', token: S.token || undefined }); });
  Net.on('down', (tries) => {
    for (const [, resolve] of waiting) resolve(false);
    waiting.clear();
    for (const e of expecting.splice(0)) e.resolve(false);
    S.path = null;
    S.synced = false;
    const bar = $('netbar');
    bar.textContent = tries > 4 ? 'Still trying to reconnect… A sleeping server can take a minute to wake up.' : 'Reconnecting…';
    bar.hidden = false;
  });
  Net.on('welcome', (m) => {
    S.me = m.you;
    S.synced = true;
    S.shops = m.shops;
    S.temporary = m.temporary;
    if (m.badToken) { S.token = null; store.set('token', ''); }
    if (m.token) {
      S.token = m.token;
      store.set('token', m.token);
      fetch('/api/session', { method: 'POST', body: JSON.stringify({ token: m.token }) }).catch(() => {});
    }
    settle((e) => e.reply === 'welcome', true);
    const resuming = !S.ready || S.shop;
    S.ready = true;
    // After a dropped connection or a page reload, walk straight back into the same shop.
    if (resuming && S.want && S.me) {
      if (S.want.visit) Net.send({ t: 'visit', code: S.want.visit });
      else Net.send({ t: 'enter', shopId: S.want.shopId });
    } else if (!S.shop) renderHome();
  });
  Net.on('entered', (m) => {
    const same = S.shop && S.shop.id === m.shopId;
    S.shop = m.shop;
    S.role = m.role;
    S.me = m.me;
    S.pos = { x: m.you.x, y: m.you.y };
    S.path = null;
    if (!same) {
      S.others.clear(); S.customers.clear(); S.staff.clear(); S.chat = []; S.unread = 0; S.hidden.clear(); S.watch = null; S.finalReveal = null; S.place = null;
      UI.close();
    }
    S.want = m.role === 'owner' ? { shopId: m.shopId } : { visit: m.shop.visitCode };
    session.set(S.want);
    if (location.search) history.replaceState(null, '', location.pathname);
    S.join = S.visit = '';
    $('home').hidden = true;
    $('joystick').hidden = !matchMedia('(pointer: coarse)').matches;
    UI.hud(); UI.nav(); UI.renderOverlay(); UI.renderPrompt(); placingBar();
    if (same) UI.changed(Object.keys(m.shop));
    else if (m.role === 'owner' && m.shop.day === 1 && !m.shop.open && m.shop.fixtures.every((f) => !f.count)) UI.toast('Start here: tap a shelf to stock it, then tap the Closed sign to open.', 'good');
    settle((e) => e.reply === 'entered', true);
  });
  Net.on('state', (m) => {
    if (!S.shop) return;
    Object.assign(S.shop, m.patch);
    // A new opening replaces the results of the previous one.
    if (m.patch.reveals && m.patch.reveals.some((r) => r.owners.includes(S.me.id) && r.idx === 0)) S.finalReveal = null;
    UI.changed(Object.keys(m.patch));
  });
  Net.on('me', (m) => { S.me = m.me; UI.changed(['me']); });
  Net.on('peers', (m) => {
    const known = new Set(m.list.map((p) => p.id));
    for (const id of S.others.keys()) if (!known.has(id)) S.others.delete(id);
    for (const p of m.list) if (p.id !== S.me.id) S.others.set(p.id, Object.assign(S.others.get(p.id) || { x: null }, p));
  });
  Net.on('pos', (m) => {
    for (const [id, x, y, moving, face, anim] of m.p) {
      if (id === S.me.id) { S.myAnim = anim; continue; }
      const o = S.others.get(id);
      if (!o) continue;
      if (o.x === null) { o.x = x; o.y = y; }
      Object.assign(o, { tx: x, ty: y, moving, face, anim });
    }
    const sync = (map, rows, make) => {
      const seen = new Set();
      for (const row of rows) {
        const next = make(row), e = map.get(row[0]) || { x: next.tx, y: next.ty, phase: Math.random() * 6 };
        if (next.tx < e.x - 0.02) next.face = 0; else if (next.tx > e.x + 0.02) next.face = 1;
        map.set(row[0], Object.assign(e, next));
        seen.add(row[0]);
      }
      for (const id of map.keys()) if (!seen.has(id)) map.delete(id);
    };
    sync(S.customers, m.c, ([, tx, ty, moving, tint, bubble, bag]) => ({ tx, ty, moving, tint, bubble, bag }));
    sync(S.staff, m.e, ([role, tx, ty, moving, busy]) => ({ tx, ty, moving, role, anim: busy }));
  });
  Net.on('correct', (m) => { S.pos = { x: m.x, y: m.y }; S.path = null; });
  Net.on('ok', (m) => { const r = waiting.get(m.rid); if (r) { waiting.delete(m.rid); r(true); } });
  Net.on('err', (m) => {
    UI.toast(m.text, 'bad');
    const r = waiting.get(m.rid);
    if (r) { waiting.delete(m.rid); return r(false); }
    settle((e) => e.on === m.on, false);
    if ((m.on === 'enter' || m.on === 'visit') && !S.shop) { S.want = null; session.set(null); renderHome(); }
    else if ((m.on === 'enter' || m.on === 'visit') && S.want && S.shop && S.want.shopId === S.shop.id) goHome();
  });
  Net.on('event', (m) => {
    if (m.kind === 'watch') return UI.toast(m.text, 'watch', () => { const r = (S.shop.reveals || []).find((x) => !x.owners.includes(S.me.id)); if (r) { S.watch = r.id; UI.close(); UI.renderOverlay(); } });
    UI.toast(m.text, m.kind);
  });
  Net.on('chat', (m) => { S.chat.push(m); if (S.chat.length > 50) S.chat.shift(); S.emotes[m.id] = { say: m.text.slice(0, 28), at: performance.now() }; UI.chat(m); });
  Net.on('emote', (m) => { S.emotes[m.id] = { e: m.e, at: performance.now() }; });
  Net.on('revealDone', (m) => {
    const r = m.view;
    if (r.owners.includes(S.me.id) || r.id === S.watch) { S.finalReveal = r; S.watch = null; UI.close(); UI.renderOverlay(); }
  });
  Net.on('kicked', (m) => { UI.toast(m.reason, 'bad'); goHome(); });

  function goHome() {
    S.shop = null; S.role = null; S.want = null; session.set(null); S.path = null; S.place = null; S.finalReveal = null; S.watch = null;
    UI.close(); UI.hud(); UI.nav(); UI.renderOverlay(); UI.renderPrompt(); placingBar();
    $('joystick').hidden = true;
    $('context').replaceChildren(); contextKey = '';
    Net.send({ t: 'leave' });
    renderHome();
  }

  /* ---------- home screen ---------- */
  const LOOKS = { skin: ['#f6d7b8', '#e8b48c', '#c98e62', '#9c6644', '#6b4128'], shirt: ['#5b7cfa', '#ff7a45', '#4fd18b', '#e5569b', '#ffd23f', '#9b5de5'], hair: ['#221812', '#4a2f22', '#a5622a', '#e3c16f', '#c9c9d4', '#5f7cff'] };
  let look;
  try { look = JSON.parse(store.get('look')); } catch {}
  look = look || { skin: LOOKS.skin[1], shirt: LOOKS.shirt[Math.floor(Math.random() * 6)], hair: LOOKS.hair[1], hat: false };
  const fields = {};

  async function ensurePlayer() {
    const name = (fields.name ? fields.name.value : '').trim();
    if (!name && !S.me) { UI.toast('Enter your name first', 'bad'); fields.name.focus(); return false; }
    if (name) store.set('name', name);
    if (!S.me || (name && (name !== S.me.name || JSON.stringify(look) !== JSON.stringify(S.me.look)))) return request({ t: 'register', name: name || S.me.name, look }, 'welcome');
    return true;
  }
  async function enterWith(msg) {
    if (!(await ensurePlayer())) return;
    S.want = null;
    await request(msg, 'entered');
  }

  function renderHome() {
    const el = $('home'), { h, btn } = UI;
    const active = document.activeElement;
    if (!el.hidden && el.contains(active) && active.tagName === 'INPUT') return;
    const keep = (key, attrs, fallback) => { const value = fields[key] ? fields[key].value : fallback; fields[key] = h('input', attrs); fields[key].value = value || ''; return fields[key]; };
    const swatches = (part) => h('div', { class: 'swatches' }, h('span', { class: 'dim', style: 'width:40px' }, part), LOOKS[part].map((c) => h('button', { type: 'button', class: 'swatch' + (look[part] === c ? ' on' : ''), style: `background:${c}`, 'aria-label': `${part} ${c}`, on: { click: () => { look[part] = c; store.set('look', JSON.stringify(look)); renderHome(); } } })));
    const code = keep('code', { placeholder: '6-digit code', inputmode: 'numeric', maxlength: 7, autocomplete: 'off', 'aria-label': 'Invitation code' }, S.join);
    const visit = keep('visit', { placeholder: 'Visit code (V…)', maxlength: 6, autocapitalize: 'characters', autocomplete: 'off', 'aria-label': 'Visit code' }, S.visit);
    el.replaceChildren(h('div', { class: 'wrap' },
      h('h1', {}, 'Foil ', h('span', {}, '&'), ' Friends'),
      h('p', { class: 'lead' }, 'Run a card shop together, from two different devices.'),
      S.temporary && h('div', { class: 'box', style: 'border:2px solid var(--red)' }, '⚠ This server has no permanent storage. Saves are lost when it restarts.'),
      h('div', { class: 'box' }, h('b', {}, 'You'), keep('name', { placeholder: 'Your name', maxlength: 16, autocomplete: 'nickname', 'aria-label': 'Your name', id: 'name' }, (S.me && S.me.name) || store.get('name')),
        swatches('skin'), swatches('shirt'), swatches('hair'),
        h('div', { class: 'swatches' }, btn(look.hat ? '🧢 Cap on' : 'No cap', () => { look.hat = !look.hat; store.set('look', JSON.stringify(look)); renderHome(); }, { class: 'small' }))),
      S.join && h('div', { class: 'box invited' }, h('b', {}, 'You’re invited to a card shop!'), h('div', { class: 'code' }, S.join), btn('Join your friend’s shop', () => enterWith({ t: 'join', code: S.join }), { class: 'primary', id: 'join-link', style: 'width:100%' })),
      S.visit && h('div', { class: 'box invited' }, h('b', {}, 'Visit this shop'), btn('Look around', () => enterWith({ t: 'visit', code: S.visit }), { class: 'primary', style: 'width:100%' })),
      S.shops.length > 0 && h('div', { class: 'box' }, h('b', {}, 'Your shops'), S.shops.map((s) => h('button', { type: 'button', class: 'good', style: 'width:100%;margin-top:8px;text-align:left', 'data-shop': s.id, on: { click: () => enterWith({ t: 'enter', shopId: s.id }) } }, `▶ ${s.name}`, h('div', { style: 'font-size:12px;font-weight:600' }, `${s.members.join(' & ')} · level ${s.level} · $${s.money}${s.friendOnline ? ' · friend is in!' : ''}`)))),
      h('div', { class: 'box' }, h('b', {}, 'Start a new shop'), h('div', { class: 'row', style: 'margin-top:8px' }, keep('shop', { placeholder: 'Shop name (optional)', maxlength: 24, 'aria-label': 'Shop name' }), btn('Create', () => enterWith({ t: 'create', name: fields.shop.value }), { class: 'primary', id: 'create' }))),
      h('div', { class: 'box' }, h('b', {}, 'Join a friend'), h('div', { class: 'row', style: 'margin-top:8px' }, code, btn('Join', () => enterWith({ t: 'join', code: code.value }), { class: 'primary', id: 'join' })),
        h('div', { class: 'row', style: 'margin-top:8px' }, visit, btn('Visit', () => enterWith({ t: 'visit', code: visit.value }), { id: 'visit' })))));
    el.hidden = false;
  }

  /* ---------- walking and using things ---------- */
  const keys = new Set(), stick = { x: 0, y: 0, id: null };
  const typing = () => /INPUT|TEXTAREA/.test(document.activeElement && document.activeElement.tagName);
  addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { if (S.place) stopPlacing(); else UI.close(); return; }
    if (typing() || !S.shop) return;
    const k = e.key.toLowerCase();
    if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) { keys.add(k); e.preventDefault(); }
    if (k === 'e') { const b = $('context').querySelector('button'); if (b) b.click(); }
  });
  addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
  addEventListener('blur', () => keys.clear());

  const joy = $('joystick'), knob = $('knob');
  function joyMove(e) {
    const r = joy.getBoundingClientRect();
    let x = (e.clientX - r.left - r.width / 2) / 40, y = (e.clientY - r.top - r.height / 2) / 40;
    const d = Math.hypot(x, y);
    if (d > 1) { x /= d; y /= d; }
    stick.x = x; stick.y = y;
    knob.style.transform = `translate(${x * 34}px, ${y * 34}px)`;
  }
  const joyEnd = () => { stick.id = null; stick.x = stick.y = 0; knob.style.transform = ''; };
  joy.addEventListener('pointerdown', (e) => { stick.id = e.pointerId; joy.setPointerCapture(e.pointerId); joyMove(e); });
  joy.addEventListener('pointermove', (e) => { if (stick.id === e.pointerId) joyMove(e); });
  joy.addEventListener('pointerup', joyEnd);
  joy.addEventListener('pointercancel', joyEnd);

  const targets = () => [
    { kind: 'counter', rect: World.COUNTER, h: 40 }, { kind: 'display', rect: World.DISPLAY, h: 42 },
    { kind: 'door', rect: { x: -0.4, y: World.DOOR.y, w: 1.2, h: 1 }, h: 70 }, { kind: 'delivery', rect: World.DELIVERY, h: 24 },
    ...S.shop.fixtures.filter((f) => World.layerOf(f) === 'solid').map((f) => ({ kind: f.type, id: f.id, rect: World.rectOf(f), h: f.type === 'shelf' ? 52 : 36 })),
  ];
  function hit(px, py) {
    let best = null;
    for (const o of targets()) {
      for (let z = 0; z <= o.h; z += 6) {
        const p = Render.toWorld(px, py, z);
        if (World.inRect(p.x, p.y, o.rect) && (!best || o.rect.x + o.rect.y > best.rect.x + best.rect.y)) best = o;
      }
    }
    return best;
  }
  function walk(path, then) { S.path = path; S.arrive = then || null; S.stuck = 0; }
  // Walk to a thing, then run `then` (or its normal action).
  function goUse(t, then = () => use(t)) {
    if (t.kind !== 'door' && World.distToRect(S.pos.x, S.pos.y, t.rect) <= World.REACH - 0.2) return then();
    const path = World.approach(World.grid(S.shop), S.pos.x, S.pos.y, t.kind === 'door' ? World.DOOR : t.rect);
    if (path) walk(path, then);
  }
  function use(t) {
    if (t.kind === 'delivery') { if (S.shop.deliveries.some((d) => d.arrived)) act('unpack'); else UI.open('stock'); return; }
    if (S.role === 'visitor') { if (t.kind === 'display') UI.open('display'); return; }
    if (t.kind === 'counter') UI.open('counter');
    else if (t.kind === 'shelf') UI.open('shelf', { id: t.id });
    else if (t.kind === 'display') UI.open('display');
  }

  let down = null;
  const canvas = $('world');
  canvas.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY, t: Date.now() }; if (S.place) S.hover = { x: e.clientX, y: e.clientY }; });
  canvas.addEventListener('pointermove', (e) => { if (S.place) S.hover = { x: e.clientX, y: e.clientY }; });
  canvas.addEventListener('pointerup', (e) => {
    if (!down || !S.shop || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 16) return;
    down = null;
    if (typing()) document.activeElement.blur();
    if (S.place) return placeTap(e.clientX, e.clientY);
    if (UI.isOpen() && innerWidth < 800) return UI.close();
    const mark = Render.markAt(e.clientX, e.clientY);
    const grid = World.grid(S.shop), t = (mark && targets().find((o) => o.kind === mark)) || hit(e.clientX, e.clientY);
    if (t) return goUse(t);
    const p = Render.toWorld(e.clientX, e.clientY);
    const path = World.pathTo(grid, S.pos.x, S.pos.y, p.x, p.y);
    if (path) { if (!World.blocked(grid, p.x, p.y)) { if (path.length) path.pop(); path.push([p.x, p.y]); } walk(path); }
  });

  /* ---------- building ---------- */
  function placingBar() {
    contextKey = '';
    if (!S.place) return;
    const { h, btn } = UI;
    const text = S.place.item ? `Tap a tile for the ${S.place.item === 'shelf' ? 'shelf' : Catalog.DECOR[S.place.item].name.toLowerCase()}` : S.place.id ? 'Tap the new spot' : 'Tap a piece of furniture';
    const selected = S.place.id;
    $('context').replaceChildren(h('span', { class: 'pill', style: 'pointer-events:auto' }, text),
      ...[selected && btn('Sell ½ price', () => { act('removeFixture', { id: selected }); S.place = { id: null }; placingBar(); }, { class: 'bad' }), btn('Done', stopPlacing, { class: 'good', id: 'place-done' })].filter(Boolean));
  }
  function stopPlacing() { S.place = null; S.hover = null; $('context').replaceChildren(); contextKey = ''; }
  async function placeTap(px, py) {
    const p = Render.toWorld(px, py), x = Math.floor(p.x), y = Math.floor(p.y);
    if (S.place.item) { if (await act('place', { item: S.place.item, x, y })) stopPlacing(); return; }
    if (S.place.id) { if (await act('moveFixture', { id: S.place.id, x, y })) { S.place = { id: null }; placingBar(); } return; }
    const t = hit(px, py);
    const f = (t && t.id && S.shop.fixtures.find((v) => v.id === t.id)) || S.shop.fixtures.find((v) => v.x === x && v.y === y);
    if (f) { S.place = { id: f.id }; placingBar(); }
  }
  function ghost() {
    if (!S.place) return null;
    const f = S.place.id && S.shop.fixtures.find((v) => v.id === S.place.id);
    const item = S.place.item || (f && (f.type === 'shelf' ? 'shelf' : f.kind));
    if (!item) return null;
    const { W, H } = World.size(S.shop), out = [];
    if (f) out.push({ x: f.x, y: f.y, ok: true });
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const layer = item === 'shelf' ? 'solid' : Catalog.DECOR[item].layer;
      if (layer === 'wall' && x && y) continue;
      // Only the hovered tile is checked in full; other free tiles are just hinted.
      if (S.hover) { const p = Render.toWorld(S.hover.x, S.hover.y); if (Math.floor(p.x) === x && Math.floor(p.y) === y) { out.push({ x, y, ok: !World.canPlace(S.shop, item, x, y, S.place.id) }); continue; } }
      if ((layer === 'wall' || !World.reserved(x, y)) && !S.shop.fixtures.some((v) => v.x === x && v.y === y)) out.push({ x, y, ok: true });
    }
    return out;
  }

  /* ---------- context button ---------- */
  let contextKey = '', contextAt = 0;
  function context(now) {
    if (now - contextAt < 150 || S.place) return;
    contextAt = now;
    const options = [];
    if (S.shop && !UI.isOpen()) {
      const near = (r) => World.distToRect(S.pos.x, S.pos.y, r);
      const s = S.shop;
      if (S.role === 'owner') {
        if (s.deliveries.some((d) => d.arrived) && near(World.DELIVERY) <= World.REACH) options.push(['📦 Unpack', () => act('unpack'), 'primary']);
        if (near(World.COUNTER) <= World.REACH) {
          const front = s.queue.find((q) => !q.wish);
          if (front) options.push([`💵 Ring up $${front.total}`, () => act('ringup'), 'primary']);
          options.push([s.queue.some((q) => q.wish) ? '🙋 Card request' : '🧾 Register', () => UI.open('counter'), '']);
        }
        const shelf = s.fixtures.filter((f) => f.type === 'shelf' && near(World.rectOf(f)) <= World.REACH).sort((a, b) => near(World.rectOf(a)) - near(World.rectOf(b)))[0];
        if (shelf) {
          const can = shelf.product && shelf.count < Catalog.SHELF_CAPACITY[s.upgrades.shelves] && s.storage[shelf.product] > 0;
          options.push(can ? ['📥 Restock', () => act('restock', { fixture: shelf.id }), 'good'] : ['🗄️ Shelf', () => UI.open('shelf', { id: shelf.id }), '']);
        }
        if (near(World.DOOR) <= 0.8) options.push([s.open ? '🔒 Close shop' : '🔓 Open shop', () => act('setOpen', { open: !s.open }), s.open ? 'bad' : 'good']);
      }
      if (near(World.DISPLAY) <= World.REACH) options.push(['🃏 Display case', () => UI.open('display'), '']);
    }
    const key = options.map((o) => o[0]).join('|');
    if (key === contextKey) return;
    contextKey = key;
    $('context').replaceChildren(...options.slice(0, 2).map(([text, fn, cls]) => UI.btn(text, fn, { class: cls })));
  }

  /* ---------- game loop ---------- */
  let last = performance.now(), sentAt = 0, sent = { x: 0, y: 0, moving: false };
  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (!S.shop) return;
    const grid = World.grid(S.shop), t = now / 1000;
    let sx = stick.x + (keys.has('d') || keys.has('arrowright') ? 1 : 0) - (keys.has('a') || keys.has('arrowleft') ? 1 : 0);
    let sy = stick.y + (keys.has('s') || keys.has('arrowdown') ? 1 : 0) - (keys.has('w') || keys.has('arrowup') ? 1 : 0);
    let dx = 0, dy = 0, moving = false;
    const speed = World.SPEED * dt;
    if (Math.hypot(sx, sy) > 0.15 && Net.up) {
      // Screen directions turned into floor directions for the angled view.
      const len = Math.max(1, Math.hypot(sx, sy));
      sx /= len; sy /= len;
      dx = (sx + sy) * 0.7071 * speed; dy = (sy - sx) * 0.7071 * speed;
      S.path = null;
    } else if (S.path && Net.up) {
      let left = speed;
      while (S.path.length && Math.hypot(S.path[0][0] - S.pos.x, S.path[0][1] - S.pos.y) < 0.06) S.path.shift();
      if (S.path.length) {
        const vx = S.path[0][0] - S.pos.x, vy = S.path[0][1] - S.pos.y, d = Math.hypot(vx, vy);
        left = Math.min(left, d);
        dx = (vx / d) * left; dy = (vy / d) * left;
      }
      if (!S.path.length) { S.path = null; const then = S.arrive; S.arrive = null; if (then) then(); }
    }
    if (dx || dy) {
      const [nx, ny] = World.step(grid, S.pos.x, S.pos.y, dx, dy);
      moving = Math.hypot(nx - S.pos.x, ny - S.pos.y) > 0.001;
      if (dx - dy > 0.002) S.face = 1; else if (dx - dy < -0.002) S.face = 0;
      S.pos.x = nx; S.pos.y = ny;
      if (S.path) { S.stuck = moving ? 0 : S.stuck + dt; if (S.stuck > 0.4) S.path = null; }
    }
    if (now - sentAt > 66 && (moving !== sent.moving || Math.hypot(S.pos.x - sent.x, S.pos.y - sent.y) > 0.01)) {
      sentAt = now;
      sent = { x: S.pos.x, y: S.pos.y, moving };
      Net.send({ t: 'move', x: Math.round(S.pos.x * 100) / 100, y: Math.round(S.pos.y * 100) / 100, moving, face: S.face });
    }

    const ease = Math.min(1, dt * 12);
    const smooth = (e) => { if (e.tx === undefined) return; if (Math.hypot(e.tx - e.x, e.ty - e.y) > 3) { e.x = e.tx; e.y = e.ty; } else { e.x += (e.tx - e.x) * ease; e.y += (e.ty - e.y) * ease; } };
    const bubble = (id) => { const m = S.emotes[id]; return m && now - m.at < 2600 ? m : null; };
    const actors = [];
    const addPlayer = (id, p, info, ring) => {
      const m = bubble(id);
      actors.push({ x: p.x, y: p.y, moving: p.moving, face: p.face, anim: p.anim, phase: ring === '#ffb347' ? 0 : 2, look: info.look, name: info.name, ring, nameColor: ring, emote: m && m.e ? { e: m.e, age: (now - m.at) / 2600 } : null, bubble: m && m.say });
    };
    addPlayer(S.me.id, { x: S.pos.x, y: S.pos.y, moving, face: S.face, anim: S.myAnim }, S.me, '#ffb347');
    for (const [id, o] of S.others) if (o.x !== null) { smooth(o); addPlayer(id, o, o, '#5fc8ff'); }
    for (const c of S.customers.values()) { smooth(c); actors.push({ x: c.x, y: c.y, moving: c.moving, face: c.face, tint: c.tint, phase: c.phase, bubble: c.bubble || null, bag: c.bag }); }
    for (const e of S.staff.values()) {
      smooth(e);
      actors.push({ x: e.x, y: e.y, moving: e.moving, face: e.face, anim: e.anim, phase: e.phase, look: { skin: '#e8b48c', shirt: '#2a2f5c', hair: '#4a2f22', hat: true }, name: Catalog.STAFF[e.role].name, nameColor: '#b9bcd8' });
    }
    const marks = [];
    if (S.shop.queue && S.shop.queue.length) marks.push({ kind: 'counter', x: World.COUNTER.x + 0.5, y: World.COUNTER.y + 0.5, z: 62, text: `💵 ${S.shop.queue.length}` });
    if (S.role === 'owner' && S.shop.deliveries.some((d) => d.arrived)) marks.push({ kind: 'delivery', x: 0.5, y: World.DELIVERY.y + 0.5, z: 46, text: '📦 UNPACK' });
    Render.draw({ shop: S.shop, actors, marks, ghost: ghost(), focus: S.pos, t, dt });
    context(now);
  }

  const App = {
    S, act,
    leave: goHome,
    unpack: () => { UI.close(); goUse(targets().find((o) => o.kind === 'delivery'), () => act('unpack')); },
    visit: (code) => { if (!code.trim()) return UI.toast('Enter a visit code', 'bad'); S.want = null; request({ t: 'visit', code }, 'entered'); },
    openPacks: async (set, packs) => { S.finalReveal = null; if (await act('openPacks', { set, packs })) { UI.close(); UI.renderOverlay(); } },
    startPlacing: (item) => { S.place = { item }; UI.close(); placingBar(); },
    startMoving: () => { S.place = { id: null }; UI.close(); placingBar(); },
  };
  UI.init(App);
  Render.init($('world'));
  renderHome();
  Net.connect();
  requestAnimationFrame(frame);
  // Read-only handle for automated browser tests.
  window.__foil = { S, screen: (x, y, z) => Render.toScreen(x, y, z), marks: () => Render.marks() };
})();
