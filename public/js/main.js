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
    pos: { x: 1.5, y: 6.5 }, face: 1, cam: { yaw: 0.46, pitch: -0.27 }, turn: null, held: null, others: new Map(), customers: new Map(), staff: new Map(), emotes: {}, chat: [], unread: 0,
    reveal: null, finalReveal: null, watch: null, hidden: new Set(), place: null, path: null, arrive: null, want: session.get(), mist: [], chase: null, sprayAt: 0,
    lots: null, offers: null, friends: null, directory: null, skew: 0, buddy: null, now: () => Date.now() + S.skew,
    join: (params.get('join') || '').replace(/\D/g, '').slice(0, 6), visit: (params.get('visit') || '').toUpperCase().slice(0, 6), ready: false,
  };
  if (S.join || S.visit) S.want = null; // an invitation link always shows the join screen

  // A player link (#key=…) moves your player to this device.
  const keyLink = /#key=([A-Za-z0-9_-]{32})/.exec(location.hash);
  if (keyLink) {
    if (!S.token || S.token === keyLink[1] || confirm(I18N.t('Switch this device to the player from that link?'))) { S.token = keyLink[1]; store.set('token', S.token); S.want = null; }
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
    bar.textContent = I18N.t(tries > 4 ? 'Still trying to reconnect… A sleeping server can take a minute to wake up.' : 'Reconnecting…');
    bar.hidden = false;
  });
  const market = (m) => { S.skew = m.now - Date.now(); Catalog.setMarket(m.step, m.pressure); };
  Net.on('welcome', (m) => {
    if (m.market) market(m.market);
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
    Till.close();
    if (!same) {
      S.held = null; S.turn = null; S.cam = { yaw: 0.46, pitch: -0.27 };
      S.others.clear(); S.customers.clear(); S.staff.clear(); S.chat = []; S.unread = 0; S.hidden.clear(); S.watch = null; S.finalReveal = null; S.place = null; S.mist = []; S.chase = null;
      UI.close();
    }
    Market.again();
    S.want = m.role === 'owner' ? { shopId: m.shopId } : { visit: m.shop.visitCode };
    session.set(S.want);
    if (location.search) history.replaceState(null, '', location.pathname);
    S.join = S.visit = '';
    $('home').hidden = true;
    document.body.classList.add('ingame');
    $('joystick').hidden = !matchMedia('(pointer: coarse)').matches;
    UI.hud(); UI.nav(); UI.renderOverlay(); UI.renderPrompt(); placingBar();
    if (same) UI.changed(Object.keys(m.shop));
    settle((e) => e.reply === 'entered', true);
  });
  Net.on('state', (m) => {
    if (!S.shop) return;
    Object.assign(S.shop, m.patch);
    // A new opening replaces the results of the previous one.
    if (m.patch.reveals && m.patch.reveals.some((r) => r.owners.includes(S.me.id) && r.idx === 0)) S.finalReveal = null;
    UI.changed(Object.keys(m.patch));
    if (m.patch.queue) Till.update();
    if (m.patch.storage && S.held && !(S.shop.storage[S.held] > 0)) { S.held = null; UI.toast('The carton is empty.'); }
  });
  Net.on('market', (m) => { market(m); if (S.shop) UI.changed(['market']); });
  Net.on('lots', (m) => {
    // Somebody bid while you watch: the hammer knocks.
    const before = new Map((S.lots || []).map((l) => [l.id, l.n]));
    S.lots = m.list;
    if (S.lots.some((l) => before.has(l.id) && l.n > before.get(l.id) && !l.lead)) Sound.tick();
    UI.changed(['lots']);
  });
  Net.on('offers', (m) => { S.offers = m.list; UI.changed(['offers']); });
  Net.on('friends', (m) => { S.friends = m; S.friendsAt = Date.now(); if (S.shop) UI.changed(['friends', 'me']); });
  Net.on('directory', (m) => { S.directory = m.list; UI.changed(['directory']); });
  Net.on('graded', (m) => Market.graded(m));
  // A friend asks you to come over.
  Net.on('call', (m) => {
    const { h, btn } = UI, old = $('call');
    if (old) old.remove();
    const go = (msg) => { box.remove(); S.want = null; request(msg, 'entered'); };
    const box = h('div', { id: 'call' }, h('div', { class: 'box' }, h('h2', {}, `${m.from} invites you`), h('p', {}, m.join ? `Run “${m.shop}” together?` : `Come over to “${m.shop}”?`),
      h('div', { class: 'row', style: 'justify-content:center' }, btn(m.join ? 'Join as co-owner' : 'Visit', () => go(m.join ? { t: 'join', code: m.join } : { t: 'visit', code: m.visit }), { class: 'good', id: 'call-go' }), btn('Not now', () => box.remove(), { class: 'ghost' }))));
    document.body.append(box);
    Sound.chime();
  });
  Net.on('me', (m) => { S.me = m.me; UI.changed(['me']); });
  Net.on('peers', (m) => {
    const known = new Set(m.list.map((p) => p.id));
    for (const id of S.others.keys()) if (!known.has(id)) S.others.delete(id);
    for (const p of m.list) if (p.id !== S.me.id) S.others.set(p.id, Object.assign(S.others.get(p.id) || { x: null }, p));
    if (S.shop) UI.changed(['peers']);
  });
  Net.on('pos', (m) => {
    for (const [id, x, y, moving, face, anim, yaw, hold] of m.p) {
      if (id === S.me.id) { S.myAnim = anim; continue; }
      const o = S.others.get(id);
      if (!o) continue;
      if (o.x === null) { o.x = x; o.y = y; }
      if (o.yaw === undefined) o.yaw = yaw;
      Object.assign(o, { tx: x, ty: y, moving, face, anim, tyaw: yaw, hold });
    }
    const sync = (map, rows, make) => {
      const seen = new Set();
      for (const row of rows) {
        const next = make(row), e = map.get(row[0]) || { x: next.tx, y: next.ty, phase: Math.random() * 6, tyaw: 0, yaw: 0 };
        if (Math.hypot(next.tx - (e.tx ?? next.tx), next.ty - (e.ty ?? next.ty)) > 0.03) next.tyaw = heading(next.tx - e.tx, next.ty - e.ty);
        map.set(row[0], Object.assign(e, next));
        seen.add(row[0]);
      }
      for (const id of map.keys()) if (!seen.has(id)) map.delete(id);
    };
    // A bell when someone steps in off the street.
    for (const [id, x] of m.c) { const c = S.customers.get(id); if (c && c.tx < 0 && x >= 0) Sound.chime(); }
    sync(S.customers, m.c, ([, tx, ty, moving, tint, bubble, bag, smell, kind, flee]) => ({ tx, ty, moving, tint, bubble, bag, smell, kind, flee }));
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
    if (m.kind === 'goal') { if (!$('moment')) Sound.quest(); return UI.toast(m.text, 'goal', () => UI.open('goals', { tab: /Achievement/.test(m.text) ? 'ach' : 'daily' })); }
    if (m.kind === 'graded') { Sound.chime(); return UI.toast(m.text, 'graded', () => UI.open('market', { tab: 'grading' })); }
    if (m.kind === 'friend') { Sound.chime(); return UI.toast(m.text, 'friend', () => UI.open('friends')); }
    if (m.kind === 'win' && !$('moment') && !Opener.waiting) { Sound.win(); FX.confetti(60); }
    if (m.kind === 'bad' && m.text.startsWith('🥷')) Sound.alarm();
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
    for (const id of ['moment', 'call']) if ($(id)) $(id).remove();
    FX.stop();
    S.shop = null; S.role = null; S.want = null; session.set(null); S.path = null; S.place = null; S.finalReveal = null; S.watch = null; S.held = null; S.turn = null;
    Till.close(); stopHold(); if (document.pointerLockElement) document.exitPointerLock();
    $('hint').hidden = true;
    document.body.classList.remove('ingame');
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
  // Android can turn the screen itself; iPhones ask you to turn the phone instead.
  function goWide() {
    const root = document.documentElement;
    if (!matchMedia('(pointer: coarse)').matches || Math.min(screen.width, screen.height) > 600) return;
    if (!root.requestFullscreen || !screen.orientation || !screen.orientation.lock) return;
    root.requestFullscreen().then(() => screen.orientation.lock('landscape')).catch(() => {});
  }
  $('stay-upright').addEventListener('click', () => document.body.classList.add('upright'));
  async function enterWith(msg) {
    if (S.me || (fields.name && fields.name.value.trim())) goWide();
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

  /* ---------- looking and walking ---------- */
  const heading = (dx, dy) => Math.atan2(dx, -dy);
  const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
  const clampPitch = (p) => Math.max(-1.25, Math.min(0.9, p));
  function lookBy(dx, dy, sens) {
    S.cam.yaw = wrap(S.cam.yaw + dx * sens);
    S.cam.pitch = clampPitch(S.cam.pitch - dy * sens);
    S.turn = null;
  }
  const centreOf = (t) => [(t.min[0] + t.max[0]) / 2, (t.min[1] + t.max[1]) / 2, (t.min[2] + t.max[2]) / 2];
  // Where to look from here to see that point.
  function facing([x, y, z]) {
    const d = Math.hypot(x - S.pos.x, z - S.pos.y);
    return { yaw: heading(x - S.pos.x, z - S.pos.y), pitch: clampPitch(Math.atan2(y - 1.55, Math.max(0.3, d))) };
  }
  const findTarget = (kind, id) => Render.targets().find((t) => t.kind === kind && (id === undefined || t.id === id));
  const reach = (t) => (t.kind === 'door' ? 1.3 : World.REACH);
  // Walls are in the way: from the pavement only the door can be reached.
  const inReach = (t) => (S.pos.x >= 0 || t.kind === 'door') && World.distToRect(S.pos.x, S.pos.y, t.rect) <= reach(t);
  const busy = () => UI.isOpen() || Till.isOpen() || !$('overlay').hidden || !$('prompt').hidden;

  const keys = new Set(), stick = { x: 0, y: 0, id: null };
  const typing = () => /INPUT|TEXTAREA/.test(document.activeElement && document.activeElement.tagName);
  const MOVE_KEYS = ['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'];
  addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { if (Till.isOpen()) Till.cancel(); else if (S.place) stopPlacing(); else UI.close(); return; }
    if (typing() || !S.shop) return;
    const k = e.key.toLowerCase();
    if (MOVE_KEYS.includes(k)) { keys.add(k); e.preventDefault(); }
    if (k === 'e' && !e.repeat) startHold(options[0]);
    if (k === 'q' && S.held) putBack();
  });
  addEventListener('keyup', (e) => { const k = e.key.toLowerCase(); keys.delete(k); if (k === 'e') stopHold(); });
  addEventListener('blur', () => { keys.clear(); stopHold(); });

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

  /* ---------- using things ---------- */
  function walk(path, then) { S.path = path; S.arrive = then || null; S.stuck = 0; }
  // Walk up to a thing, look at it, then use it.
  function goUse(t, then = () => use(t)) {
    const act_ = () => { if (t.min) S.turn = facing(centreOf(t)); then(); };
    if (inReach(t)) return act_();
    const grid = World.grid(S.shop), rect = t.kind === 'door' ? World.DOOR : t.rect;
    // From the pavement: in through the door first, then up to the thing.
    const outside = S.pos.x < 0, from = outside ? World.INSIDE : [S.pos.x, S.pos.y];
    let path = outside && t.kind === 'door' ? [World.OUTSIDE] : World.approach(grid, from[0], from[1], rect);
    if (path && outside && t.kind !== 'door') path = [World.OUTSIDE, World.INSIDE, ...path];
    if (path) walk(path, act_);
  }
  const wide = () => innerWidth > innerHeight;
  // Sideways screens are low, so the register view looks down less to keep the customer in sight.
  function lookTill(paying) { S.turn = { yaw: heading(3.3 - S.pos.x, 3.6 - S.pos.y), pitch: wide() ? -0.35 : (paying ? -0.76 : -0.55) }; }
  const toServe = () => (S.shop.queue || []).find((q) => !q.wish && (!q.claimedBy || q.claimedBy === S.me.id));
  // Step behind the counter and serve.
  function goRegister() {
    const serve = () => {
      const front = toServe();
      if (!front) return UI.open('counter');
      lookTill(false);
      Till.open(front);
    };
    const [x, y] = World.CASHIER;
    if (Math.hypot(S.pos.x - x, S.pos.y - y) < 0.5) return serve();
    const path = World.route(World.grid(S.shop), S.pos.x, S.pos.y, x, y);
    if (path) { path.push([x, y]); walk(path, serve); } else goUse(findTarget('counter'), serve);
  }
  function holdCarton(product) {
    S.held = product;
    Sound.pop();
    UI.close();
  }
  function putBack() { S.held = null; stopHold(); Sound.pop(); }

  /* ---------- smelly customers ---------- */
  const stinkers = () => [...S.customers.values()].filter((c) => c.smell && c.x !== undefined);
  const gap = (c) => Math.hypot(c.x - S.pos.x, c.y - S.pos.y);
  const sameSide = (c) => (c.x < 0) === (S.pos.x < 0);
  // The one you could spray from where you stand.
  const sprayTarget = () => stinkers().filter((c) => sameSide(c) && gap(c) <= 2.4 && (gap(c) < 1 || Math.abs(wrap(heading(c.x - S.pos.x, c.y - S.pos.y) - S.cam.yaw)) < 1.1)).sort((a, b) => gap(a) - gap(b))[0];
  // A cone of mist from a can held at (x, z), towards (tx, tz).
  function mist(x, z, tx, tz) {
    const d = Math.hypot(tx - x, tz - z) || 1, now = performance.now();
    for (let i = 0; i < 7; i++) {
      const v = 1.6 + Math.random() * 1.4;
      S.mist.push({ x, y: 1.36, z, vx: (tx - x) / d * v + (Math.random() - 0.5) * 0.7, vy: (Math.random() - 0.4) * 0.7, vz: (tz - z) / d * v + (Math.random() - 0.5) * 0.7, born: now + i * 25, r: 0 });
    }
    if (S.mist.length > 60) S.mist.splice(0, S.mist.length - 60);
  }
  function spray(c = sprayTarget()) {
    if (!c) return;
    const id = [...S.customers].find(([, v]) => v === c);
    if (!id) return;
    S.sprayAt = performance.now();
    const yaw = heading(c.x - S.pos.x, c.y - S.pos.y);
    S.turn = { yaw, pitch: Math.max(-0.45, Math.min(0.1, Math.atan2(1.3 - 1.58, Math.max(0.6, gap(c))))) };
    mist(S.pos.x + Math.sin(yaw) * 0.55 + Math.cos(yaw) * 0.16, S.pos.y - Math.cos(yaw) * 0.55 + Math.sin(yaw) * 0.16, c.x, c.y);
    Sound.spray();
    act('spray', { id: id[0] });
  }
  // Walk over to a smelly one, then let them have it.
  function chase(c) {
    if (S.role !== 'owner') return;
    if (sameSide(c) && gap(c) <= 2) return spray(c);
    const path = World.route(World.grid(S.shop), S.pos.x, S.pos.y, c.x, c.y);
    if (path) { S.chase = c; walk(path, () => { S.chase = null; spray(c); }); }
  }
  /* ---------- shoplifters ---------- */
  const thieves = () => [...S.customers.values()].filter((c) => c.flee && c.x !== undefined);
  const caught = (c) => { const id = [...S.customers].find(([, v]) => v === c); if (id) act('catch', { id: id[0] }); };
  // Run after one; the chase keeps following until you are close enough.
  function pursue(c) {
    if (S.role !== 'owner') return;
    if (gap(c) <= 1.9) return caught(c);
    S.hunt = c; S.huntAt = 0;
  }
  function hunting(now) {
    const c = S.hunt;
    if (!c) return;
    if (![...S.customers.values()].includes(c) || !c.flee) { S.hunt = null; S.path = null; return; }
    if (gap(c) <= 1.9) { S.hunt = null; S.path = null; S.arrive = null; return caught(c); }
    if (now - S.huntAt < 350) return;
    S.huntAt = now;
    const path = World.route(World.grid(S.shop), S.pos.x, S.pos.y, c.tx, c.ty);
    if (path && path.length) walk(path);
  }
  // A few items may be on their way at once, so a slow connection does not slow your hands.
  let placing = 0;
  async function stockOne(id) {
    const product = S.held, f = S.shop.fixtures.find((x) => x.id === id);
    if (!product || !f || placing >= 4) return false;
    // Never ask for more than the shelf or the carton can still take.
    if (placing && (f.count + placing >= cap() || (S.shop.storage[product] || 0) <= placing)) return false;
    placing++;
    S.pushAt = performance.now();
    const ok = await act('stock', { fixture: id, product });
    placing--;
    if (ok) Sound.pop(); else stopHold();
    return ok;
  }
  async function unpack() {
    const first = S.shop.deliveries.find((d) => d.arrived);
    if (!first) return UI.open('stock');
    if (await act('unpack')) holdCarton(Object.keys(first.items)[0]);
  }
  // Rip open one pack: off the shelf you are looking at, or out of storage.
  const packsInStorage = () => Object.keys(Catalog.SETS).filter((id) => (S.shop.storage['pack_' + id] || 0) > 0);
  function openOne(set, fixture) { App.openPacks(set, 1, fixture); }
  const isCab = (t) => t.kind === 'decor' && (S.shop.fixtures.find((f) => f.id === t.id) || {}).kind === 'vitrine';
  function use(t) {
    if (S.role === 'visitor') { if (t.kind === 'display') UI.open('display', { only: true }); else if (isCab(t)) UI.open('display', { at: t.id }); return; }
    if (t.kind === 'delivery') unpack();
    else if (t.kind === 'door') act('setOpen', { open: !S.shop.open });
    else if (t.kind === 'rack') {
      const have = Object.keys(Catalog.PRODUCTS).filter((k) => S.shop.storage[k] > 0);
      if (have.length === 1 && !S.held) holdCarton(have[0]); else UI.open('rack');
    } else if (t.kind === 'shelf') { if (S.held) stockOne(t.id); else UI.open('shelf', { id: t.id }); }
    else if (t.kind === 'display') UI.open('display');
    else if (t.kind === 'decor' && isCab(t)) UI.open('display', { at: t.id });
    else if (t.kind === 'decor' && (S.shop.fixtures.find((f) => f.id === t.id) || {}).kind === 'bench') UI.open('together');
  }

  function tap(px, py) {
    if (!S.shop) return;
    if (typing()) document.activeElement.blur();
    if (S.place) return placeTap(px, py);
    if (Till.isOpen()) return;
    if (UI.isOpen() && (innerWidth < 800 || innerHeight <= 560)) return UI.close();
    S.chase = null;
    const smelly = stinkers().filter((c) => { const p = Render.project(c.x, 1.15, c.y); return p.depth > 0.3 && p.depth < 9 && Math.abs(px - p.x) < 24 + 90 / p.depth && Math.abs(py - p.y) < 30 + 190 / p.depth; }).sort((a, b) => gap(a) - gap(b))[0];
    if (smelly && S.role === 'owner') return chase(smelly);
    S.hunt = null;
    const thief = thieves().filter((c) => { const p = Render.project(c.x, 1.15, c.y); return p.depth > 0.3 && p.depth < 16 && Math.abs(px - p.x) < 34 + 90 / p.depth && Math.abs(py - p.y) < 40 + 190 / p.depth; })[0];
    if (thief && S.role === 'owner') return pursue(thief);
    const mark = Render.markAt(px, py);
    if (mark === 'thief' && thieves().length) return pursue(thieves()[0]);
    if (mark === 'stink' && stinkers().length) return chase(stinkers().sort((a, b) => gap(a) - gap(b))[0]);
    if (mark === 'counter') return goRegister();
    if (mark && findTarget(mark)) return goUse(findTarget(mark));
    const hit = Render.pick(px, py);
    if (hit.target) return hit.target.kind === 'counter' && S.role === 'owner' ? goRegister() : goUse(hit.target);
    if (!hit.ground) return;
    const grid = World.grid(S.shop), p = hit.ground;
    const path = World.route(grid, S.pos.x, S.pos.y, p.x, p.y);
    if (path) { if (p.x >= 0 && !World.blocked(grid, p.x, p.y)) { if (path.length) path.pop(); path.push([p.x, p.y]); } walk(path); }
  }

  const canvas = $('world');
  let drag = null;
  canvas.addEventListener('pointerdown', (e) => {
    if (document.pointerLockElement) return;
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: 0, at: Date.now(), mouse: e.pointerType === 'mouse' };
    canvas.setPointerCapture(e.pointerId);
    if (S.place) S.hover = { x: e.clientX, y: e.clientY };
  });
  canvas.addEventListener('pointermove', (e) => {
    if (S.place && !document.pointerLockElement) S.hover = { x: e.clientX, y: e.clientY };
    if (!drag || drag.id !== e.pointerId) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    drag.moved += Math.abs(dx) + Math.abs(dy);
    drag.x = e.clientX; drag.y = e.clientY;
    if (drag.moved > 12 && !Till.isOpen()) lookBy(dx, dy, 2.6 / Math.max(innerWidth, 320));
  });
  canvas.addEventListener('pointerup', (e) => {
    if (!drag || drag.id !== e.pointerId) return;
    const d = drag;
    drag = null;
    if (d.moved > 12 || Date.now() - d.at > 700) return;
    // With a mouse, clicking empty space captures it for looking around, like any first-person game.
    if (d.mouse && S.shop && !S.place && !busy() && !Render.markAt(d.x, d.y) && !Render.pick(d.x, d.y).target && canvas.requestPointerLock) {
      const p = canvas.requestPointerLock();
      if (p && p.catch) p.catch(() => {});
      return;
    }
    tap(d.x, d.y);
  });
  canvas.addEventListener('pointercancel', () => { drag = null; });
  // Taps on the shop are handled above; stop the phone from also clicking whatever opens under the finger.
  canvas.addEventListener('touchend', (e) => e.preventDefault(), { passive: false });
  document.addEventListener('mousemove', (e) => { if (document.pointerLockElement === canvas) lookBy(e.movementX, e.movementY, 0.0024); });
  document.addEventListener('mousedown', (e) => {
    if (document.pointerLockElement !== canvas || e.button !== 0) return;
    if (S.place) return placeTap(innerWidth / 2, innerHeight / 2);
    if (options[0] && options[0].hold) return startHold(options[0]);
    tap(innerWidth / 2, innerHeight / 2);
  });
  document.addEventListener('mouseup', () => { if (document.pointerLockElement === canvas) stopHold(); });

  /* ---------- building ---------- */
  function placingBar() {
    contextKey = '';
    if (!S.place) return;
    const { h, btn } = UI;
    const text = S.place.item ? `Tap ${S.place.item !== 'shelf' && Catalog.DECOR[S.place.item].layer === 'wall' ? 'a back or left wall' : 'the floor'} for the ${S.place.item === 'shelf' ? 'shelf' : Catalog.DECOR[S.place.item].name.toLowerCase()}` : S.place.id ? 'Tap the new spot' : 'Tap a piece of furniture';
    const selected = S.place.id;
    $('context').replaceChildren(h('span', { class: 'pill', style: 'pointer-events:auto' }, text),
      ...[selected && btn('Sell ½ price', () => { act('removeFixture', { id: selected }); S.place = { id: null }; placingBar(); }, { class: 'bad' }), btn('Done', stopPlacing, { class: 'good', id: 'place-done' })].filter(Boolean));
  }
  function stopPlacing() { S.place = null; S.hover = null; $('context').replaceChildren(); contextKey = ''; }
  async function placeTap(px, py) {
    const hit = Render.pick(px, py, true), p = hit.ground;
    const x = p && Math.floor(p.x), y = p && Math.floor(p.y);
    if (S.place.item) { if (p && await act('place', { item: S.place.item, x, y })) stopPlacing(); return; }
    if (S.place.id) { if (p && await act('moveFixture', { id: S.place.id, x, y })) { S.place = { id: null }; placingBar(); } return; }
    const f = (hit.target && hit.target.id && S.shop.fixtures.find((v) => v.id === hit.target.id)) || (p && S.shop.fixtures.find((v) => v.x === x && v.y === y));
    if (f) { S.place = { id: f.id }; placingBar(); }
  }
  function ghost() {
    if (!S.place) return null;
    const f = S.place.id && S.shop.fixtures.find((v) => v.id === S.place.id);
    const item = S.place.item || (f && (f.type === 'shelf' ? 'shelf' : f.kind));
    if (!item) return null;
    const { W, H } = World.size(S.shop), out = [];
    if (f) out.push({ x: f.x, y: f.y, ok: true });
    const layer = item === 'shelf' ? 'solid' : Catalog.DECOR[item].layer;
    const at = S.hover && Render.pick(S.hover.x, S.hover.y, true).ground;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (layer === 'wall' && x && y) continue;
      // Only the hovered tile is checked in full; other free tiles are just hinted.
      if (at && Math.floor(at.x) === x && Math.floor(at.y) === y) { out.push({ x, y, ok: !World.canPlace(S.shop, item, x, y, S.place.id) }); continue; }
      if ((layer === 'wall' || !World.reserved(x, y)) && !S.shop.fixtures.some((v) => v.x === x && v.y === y)) out.push({ x, y, ok: true });
    }
    return out;
  }

  /* ---------- action buttons, crosshair and hints ---------- */
  let contextKey = '', contextAt = 0, options = [], aim = '', holding = null;
  function startHold(o) {
    stopHold();
    if (!o) return;
    o.fn();
    if (o.hold) holding = setInterval(() => (options[0] && options[0].label === o.label ? options[0].fn() : stopHold()), 230);
  }
  function stopHold() { clearInterval(holding); holding = null; }
  addEventListener('pointerup', stopHold);
  addEventListener('pointercancel', stopHold);

  const cap = () => Catalog.SHELF_CAPACITY[S.shop.upgrades.shelves];
  const fits = (f) => S.held && S.shop.storage[S.held] > 0 && f.count < cap() && (f.product === S.held || !f.count);
  function describe(t) {
    const s = S.shop, f = t.id && s.fixtures.find((x) => x.id === t.id);
    if (t.kind === 'shelf' && f) return f.product ? `${Catalog.PRODUCTS[f.product].name} ${f.count}/${cap()} · $${s.prices[f.product]}` : 'Empty shelf';
    if (isCab(t)) return `Glass cabinet ${s.display.filter((d) => d.at === t.id).length}/${Catalog.DECOR.vitrine.cards}`;
    return { counter: 'Register', display: 'Display case', door: s.open ? 'Open sign' : 'Closed sign', rack: 'Storage', delivery: 'Delivery' }[t.kind] || '';
  }
  // What you can do with one object you are standing at.
  function actionsFor(t) {
    const s = S.shop, out = [];
    const add = (label, fn, cls = '', hold = false) => out.push({ label, fn, cls, hold });
    if (t.kind === 'display') add('🃏 Display case', () => use(t));
    if (isCab(t)) add('🗃️ Glass cabinet', () => use(t));
    if (S.role !== 'owner') return out;
    if (t.kind === 'delivery') add('📦 Unpack', unpack, 'primary');
    if (t.kind === 'door') add(s.open ? '🔒 Close shop' : '🔓 Open shop', () => act('setOpen', { open: !s.open }), s.open ? 'bad' : 'good');
    if (t.kind === 'rack') add('📦 Take a carton', () => use(t), 'good');
    if (t.kind === 'counter') {
      if (toServe()) add('💵 Serve customer', goRegister, 'primary');
      else add(s.queue.some((q) => q.wish) ? '🙋 Card request' : '🧾 Register', () => UI.open('counter'));
    }
    if (t.kind === 'shelf') {
      const f = s.fixtures.find((x) => x.id === t.id);
      if (f && fits(f)) add('📥 Put in (hold)', () => stockOne(f.id), 'good', true);
      else add('🗄️ Shelf & price', () => UI.open('shelf', { id: t.id }));
    }
    return out;
  }
  function context(now) {
    if (now - contextAt < 120 || S.place) return;
    contextAt = now;
    let next = [];
    aim = '';
    if (!busy()) {
      const seen = Render.pick().target;
      if (seen && inReach(seen)) { next = actionsFor(seen); aim = describe(seen); }
      // Standing right next to something is enough, even when not looking straight at it.
      if (!next.length) {
        const near = Render.targets().filter((t) => World.distToRect(S.pos.x, S.pos.y, t.rect) <= (t.kind === 'door' ? 0.8 : 1.1) && Math.abs(wrap(facing(centreOf(t)).yaw - S.cam.yaw)) < 1.25)
          .sort((a, b) => World.distToRect(S.pos.x, S.pos.y, a.rect) - World.distToRect(S.pos.x, S.pos.y, b.rect));
        for (const t of near) { next = actionsFor(t); if (next.length) break; }
      }
      next = next.slice(0, 1);
      const smelly = S.role === 'owner' && sprayTarget();
      const robber = S.role === 'owner' && thieves().sort((a, b) => gap(a) - gap(b))[0];
      if (robber) next = [{ label: '🥷 Catch them!', fn: () => pursue(robber), cls: 'bad' }];
      else if (smelly) next = [{ label: '🧴 Spray (hold)', fn: () => spray(), cls: 'primary', hold: true }];
      if (S.held) next.push({ label: '⬇ Put carton back', fn: putBack, cls: '' });
      if (S.role === 'owner' && !smelly) {
        // A pack off the shelf you stand at, out of the carton in your hands, or from storage.
        const t = seen && inReach(seen) && seen.kind === 'shelf' && S.shop.fixtures.find((f) => f.id === seen.id);
        const held = S.held && S.held.startsWith('pack_') && S.held.slice(5);
        const spare = packsInStorage();
        if (held) next.push({ label: '🎁 Open one', fn: () => openOne(held), cls: 'mini' });
        else if (!S.held && t && t.count > 0 && String(t.product).startsWith('pack_')) next.push({ label: '🎁 Open one', fn: () => openOne(t.product.slice(5), t.id), cls: 'mini' });
        else if (!S.held && spare.length && S.pos.x >= 0) next.push({ label: '🎁 Open a pack', fn: () => (spare.length === 1 ? openOne(spare[0]) : UI.open('packs')), cls: 'mini' });
      }
    }
    options = next;
    const key = next.map((o) => o.label).join('|');
    if (key === contextKey) return;
    contextKey = key;
    $('context').replaceChildren(...next.map((o) => {
      const b = UI.h('button', { type: 'button', class: o.cls }, o.label);
      const current = () => options.find((x) => x.label === o.label);
      b.addEventListener('pointerdown', (e) => { if (o.hold) { e.preventDefault(); startHold(current()); } });
      // Keyboard presses arrive as a click without a pointer (detail 0).
      b.addEventListener('click', (e) => { const c = current(); if (c && (!c.hold || e.detail === 0)) c.fn(); });
      return b;
    }));
  }

  // One line that says what to do next, mainly for the first day.
  function hint() {
    const s = S.shop, el = $('hint');
    let text = '';
    if (S.role === 'owner' && !busy() && !S.place && thieves().length) text = 'Shoplifter! Tap them before they get away';
    else if (S.role === 'owner' && !busy() && !S.place && stinkers().some((c) => c.x > 0)) text = sprayTarget() ? 'Hold 🧴 Spray until the green cloud is gone' : 'Someone smells! Tap them before your customers leave';
    else if (S.role === 'owner' && !busy() && !S.place) {
      const stocked = s.fixtures.some((f) => f.type === 'shelf' && f.count);
      const space = s.fixtures.some((f) => f.type === 'shelf' && fits(f));
      if (S.held) text = space ? 'Walk to a shelf and hold 📥 to put them in' : 'No shelf has room for this. Put the carton back.';
      else if (toServe() && !s.employees.cashier) text = 'A customer is waiting at the register';
      else if (s.deliveries.some((d) => d.arrived)) text = 'Your delivery is by the door';
      else if (s.day === 1 && !s.open) text = stocked ? 'Tap the CLOSED sign at the door to open' : 'Take a carton from STORAGE (left wall)';
    }
    text = I18N.t(text);
    if (el.textContent !== text) el.textContent = text;
    el.hidden = !text;
  }

  /* ---------- game loop ---------- */
  // With a panel down the right side, the middle of the view moves into the space that is left.
  let shift = 0;
  function viewShift(dt) {
    const panel = Till.isOpen() ? $('till') : !$('sheet').hidden ? $('sheet') : null;
    const side = panel && !panel.hidden && panel.offsetWidth < innerWidth * 0.8 && panel.offsetHeight > innerHeight * 0.7;
    shift += ((side ? -panel.offsetWidth / innerWidth : 0) - shift) * Math.min(1, dt * 10);
    return shift;
  }
  let last = performance.now(), sentAt = 0, sent = { x: 0, y: 0, moving: false, yaw: 0, hold: null }, stepClock = 0;
  const SKINS = ['#f6d7b8', '#e8b48c', '#c98e62', '#9c6644', '#6b4128'], HAIRS = ['#221812', '#4a2f22', '#a5622a', '#e3c16f', '#8a8a96'];
  const SHIRTS = ['#d9534f', '#3f8fd2', '#3aa864', '#d6a62c', '#8e5bc0', '#e0699f', '#4bb3a7', '#8c6d5a'];
  const base = (tint) => ({ shirt: SHIRTS[tint % 8], skin: SKINS[(tint * 3 + 1) % 5], hair: HAIRS[(tint * 7 + 2) % 5] });
  // What gives each kind of customer away.
  const PERSON = { gran: { hair: '#d9d9de', shirt: '#b48ac2' }, rich: { shirt: '#1d1f2b' }, thief: { shirt: '#23252d', hair: '#1a1a1f' }, hurry: { shirt: '#5a7fa8' }, collector: { shirt: '#7a5230' }, streamer: { shirt: '#8a3ffc' } };
  let drawnAt = 0;
  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    Music.want(S.shop ? (S.shop.open ? 'open' : 'calm') : null);
    if (!S.shop) { $('joystick').style.visibility = ''; return; }
    if (document.pointerLockElement && busy()) document.exitPointerLock();
    const grid = World.grid(S.shop), t = now / 1000, seated = Till.isOpen();
    const hideStick = seated || !$('sheet').hidden;
    if (hideStick && stick.id !== null) joyEnd();
    $('joystick').style.visibility = hideStick ? 'hidden' : '';
    $('nav').style.visibility = $('context').style.visibility = seated ? 'hidden' : '';
    // At the register the top bar would cover the customer's face on a sideways phone.
    $('hud').style.visibility = seated && wide() && innerHeight <= 560 ? 'hidden' : '';
    const key = (...k) => (k.some((x) => keys.has(x)) ? 1 : 0);
    S.cam.yaw = wrap(S.cam.yaw + (key('arrowright') - key('arrowleft')) * 2.2 * dt);
    let strafe = stick.x + key('d') - key('a'), ahead = -stick.y + key('w', 'arrowup') - key('s', 'arrowdown');
    let dx = 0, dy = 0, moving = false;
    const speed = World.SPEED * dt;
    if (Math.hypot(strafe, ahead) > 0.15 && Net.up && !seated) {
      const len = Math.max(1, Math.hypot(strafe, ahead)), sin = Math.sin(S.cam.yaw), cos = Math.cos(S.cam.yaw);
      strafe /= len; ahead /= len;
      dx = (sin * ahead + cos * strafe) * speed; dy = (-cos * ahead + sin * strafe) * speed;
      S.path = null; S.turn = null; S.hunt = null;
    } else if (S.path && Net.up) {
      let left = speed;
      while (S.path.length && Math.hypot(S.path[0][0] - S.pos.x, S.path[0][1] - S.pos.y) < 0.06) S.path.shift();
      if (S.path.length) {
        const vx = S.path[0][0] - S.pos.x, vy = S.path[0][1] - S.pos.y, d = Math.hypot(vx, vy);
        left = Math.min(left, d);
        dx = (vx / d) * left; dy = (vy / d) * left;
        if (d > 0.3) S.turn = { yaw: heading(vx, vy), pitch: -0.3 };
      }
      if (!S.path.length) { S.path = null; const then = S.arrive; S.arrive = null; if (then) then(); }
    }
    if (dx || dy) {
      let [nx, ny] = World.step(grid, S.pos.x, S.pos.y, dx, dy);
      // A car is solid.
      if (City.hits(nx, ny) && !City.hits(S.pos.x, S.pos.y)) { nx = S.pos.x; ny = S.pos.y; }
      moving = Math.hypot(nx - S.pos.x, ny - S.pos.y) > 0.001;
      S.pos.x = nx; S.pos.y = ny;
      if (S.path) { S.stuck = moving ? 0 : S.stuck + dt; if (S.stuck > 0.4) S.path = null; }
    }
    if (S.turn) {
      const k = Math.min(1, dt * 9), dyaw = wrap(S.turn.yaw - S.cam.yaw), dp = S.turn.pitch - S.cam.pitch;
      S.cam.yaw = wrap(S.cam.yaw + dyaw * k); S.cam.pitch += dp * k;
      if (Math.abs(dyaw) + Math.abs(dp) < 0.01) S.turn = null;
    }
    if (moving) stepClock += dt * 11;
    hunting(now);
    if (S.chase && gap(S.chase) <= 1.6 && sameSide(S.chase)) { const c = S.chase; S.chase = null; S.path = null; S.arrive = null; spray(c); }

    const yaw = Math.round(S.cam.yaw * 100) / 100;
    if (now - sentAt > 66 && (moving !== sent.moving || S.held !== sent.hold || Math.abs(wrap(yaw - sent.yaw)) > 0.05 || Math.hypot(S.pos.x - sent.x, S.pos.y - sent.y) > 0.01)) {
      sentAt = now;
      sent = { x: S.pos.x, y: S.pos.y, moving, yaw, hold: S.held };
      Net.send({ t: 'move', x: Math.round(S.pos.x * 100) / 100, y: Math.round(S.pos.y * 100) / 100, moving, face: Math.sin(yaw) >= 0 ? 1 : 0, yaw, hold: S.held });
    }

    const ease = Math.min(1, dt * 12);
    const smooth = (e) => {
      if (e.tx === undefined) return;
      if (Math.hypot(e.tx - e.x, e.ty - e.y) > 3) { e.x = e.tx; e.y = e.ty; } else { e.x += (e.tx - e.x) * ease; e.y += (e.ty - e.y) * ease; }
      e.yaw = wrap(e.yaw + wrap(e.tyaw - e.yaw) * ease);
    };
    const bubble = (id) => { const m = S.emotes[id]; return m && now - m.at < 2600 ? m : null; };
    const actors = [];
    // Nobody is drawn inside your own eyes.
    const add = (a) => { if (Math.hypot(a.x - S.pos.x, a.y - S.pos.y) > 0.3) actors.push(a); };
    for (const [id, o] of S.others) {
      if (o.x === null) continue;
      smooth(o);
      const m = bubble(id);
      add({ x: o.x, y: o.y, yaw: o.yaw || 0, moving: o.moving, anim: o.anim, phase: 2, hold: o.hold, look: o.look, name: o.name, nameColor: '#5fc8ff', emote: m && m.e ? { e: m.e, age: (now - m.at) / 2600 } : null, bubble: m && m.say });
    }
    for (const c of S.customers.values()) {
      smooth(c);
      if (!c.moving && c.x > 0 && !c.smell) {
        // Waiting people face the counter or the person ahead; browsers face the shelf.
        const shelf = S.shop.fixtures.find((f) => f.type === 'shelf' && World.distToRect(c.x, c.y, World.rectOf(f)) <= 0.7);
        if (Math.abs(c.y - World.QUEUE[0][1]) < 0.15 && c.x < 7) c.tyaw = c.x < 3.1 ? 0 : -Math.PI / 2;
        else if (shelf) c.tyaw = heading(shelf.x + 0.5 - c.x, shelf.y + 0.5 - c.y);
      }
      const tint = c.tint || 0, who = Catalog.PEOPLE[c.kind] || Catalog.PEOPLE.regular;
      add({ x: c.x, y: c.y, yaw: c.yaw, moving: c.moving, phase: c.phase, seed: c.seed || (c.seed = Math.floor(c.phase * 99991) + tint * 7), bubble: c.bubble || null, bag: c.bag && c.moving, smell: c.smell, kind: c.kind, size: who.size || 1, name: who.icon && c.kind !== 'thief' ? who.icon : c.flee ? '🥷' : '', nameColor: '#ffffff', look: PERSON[c.kind] ? { ...base(tint), ...PERSON[c.kind] } : base(tint) });
    }
    for (const e of S.staff.values()) {
      smooth(e);
      if (!e.moving && e.role === 'cashier') e.tyaw = Math.PI;
      add({ x: e.x, y: e.y, yaw: e.yaw, moving: e.moving, anim: e.anim, phase: e.phase, look: { skin: '#e8b48c', shirt: '#2a2f5c', hair: '#4a2f22', hat: true }, name: Catalog.STAFF[e.role].name, nameColor: '#b9bcd8' });
    }
    const marks = [];
    const paying = (S.shop.queue || []).length;
    if (paying && !seated) marks.push({ kind: 'counter', x: World.COUNTER.x + 1, y: World.COUNTER.y + 0.5, h: 1.75, text: `💵 ${paying}` });
    if (S.role === 'owner' && !seated) {
      if (S.shop.deliveries.some((d) => d.arrived)) marks.push({ kind: 'delivery', x: 0.5, y: World.DELIVERY.y + 0.5, h: 1.3, text: '📦 UNPACK' });
      else if (S.shop.day === 1 && !S.shop.open && !S.held && !S.shop.fixtures.some((f) => f.type === 'shelf' && f.count)) marks.push({ kind: 'rack', x: 0.2, y: 2, h: 2.2, text: 'START HERE' });
    }
    if (!seated) for (const c of thieves()) marks.push({ kind: 'thief', x: c.x, y: c.y, h: 2.3, text: '🥷 STOP!' });
    if (!seated) for (const c of stinkers()) if (c.x > 0) marks.push({ kind: 'stink', x: c.x, y: c.y, h: 2.3, text: '🤢 STINKY' });
    // The mist drifts, grows and is gone after half a second or so.
    S.mist = S.mist.filter((p) => now - p.born < 620);
    const puffs = [];
    for (const p of S.mist) {
      const age = (now - p.born) / 1000;
      if (age < 0) continue;
      const slow = (1 - Math.exp(-age * 3)) / 3;
      puffs.push({ x: p.x + p.vx * slow, y: p.y + p.vy * slow, z: p.z + p.vz * slow, r: 0.025 + age * 0.22 });
    }
    // Your friend's spray shows too.
    for (const o of S.others.values()) if (o.anim === 'spray' && o.x !== null && now - (o.puffed || 0) > 220) { o.puffed = now; mist(o.x + Math.sin(o.yaw || 0) * 0.4, o.y - Math.cos(o.yaw || 0) * 0.4, o.x + Math.sin(o.yaw || 0) * 2, o.y - Math.cos(o.yaw || 0) * 2); }
    const spraying = now - S.sprayAt < 300;
    const can = S.role === 'owner' && !seated && !S.held && (now - S.sprayAt < 900 || sprayTarget()) ? { spraying } : null;
    const me = S.me.look;
    const push = S.pushAt && now - S.pushAt < 200 ? (now - S.pushAt) / 200 : 0;
    // Behind a full-screen moment the shop hardly shows: leave the phone's power to the animation.
    if ($('moment') || (!$('overlay').hidden && now - drawnAt < 160)) { hint(); return; }
    drawnAt = now;
    Render.draw({
      shop: S.shop, actors, marks, t, moving, mist: puffs, can, players: [S.pos, ...[...S.others.values()].filter((o) => o.x !== null)], items: S.role === 'owner' ? Till.onCounter() : [], ghost: ghost(),
      camera: { x: S.pos.x, z: S.pos.y, yaw: S.cam.yaw, pitch: S.cam.pitch, shift: viewShift(dt), bob: moving ? Math.sin(stepClock) * 0.025 : 0 },
      held: S.held ? { product: S.held, count: S.shop.storage[S.held] || 0 } : null, push, skin: me.skin, shirt: me.shirt,
      aim: busy() || S.place && !document.pointerLockElement ? null : aim,
    });
    context(now);
    hint();
  }

  const App = {
    S, act,
    leave: goHome,
    hold: holdCarton,
    putBack,
    atRegister: () => World.distToRect(S.pos.x, S.pos.y, World.COUNTER) <= World.REACH,
    register: () => { UI.close(); goRegister(); },
    lookTill,
    unpack: () => { UI.close(); goUse(findTarget('delivery'), unpack); },
    visit: (code) => { if (!code.trim()) return UI.toast('Enter a visit code', 'bad'); S.want = null; request({ t: 'visit', code }, 'entered'); },
    openPacks: async (set, packs, fixture) => { S.finalReveal = null; Opener.reset(); if (await act('openPacks', { set, packs, ...(fixture ? { fixture } : {}) })) { UI.close(); UI.renderOverlay(); } },
    startPlacing: (item) => { S.place = { item }; UI.close(); placingBar(); },
    startMoving: () => { S.place = { id: null }; UI.close(); placingBar(); },
  };
  I18N.page();
  UI.init(App);
  Market.init(App);
  Goals.init(App);
  Till.init(App);
  if (!Render.init($('world'), $('labels'))) UI.toast('This device cannot show 3D graphics (WebGL is off).', 'bad');
  renderHome();
  Net.connect();
  requestAnimationFrame(frame);
  // Handle for automated browser tests.
  window.__foil = {
    S, act,
    point: (kind, id) => Render.targetPoint(kind, id),
    quality: (level) => Render.quality(level),
    aim: (kind, id) => { const t = findTarget(kind, id); if (t) { Object.assign(S.cam, facing(centreOf(t))); S.turn = null; } return !!t; },
    pick: (x, y) => { const h = Render.pick(x, y); return { kind: h.target && h.target.kind, ground: h.ground }; },
    project: (x, y, z) => Render.project(x, y, z),
    marks: () => Render.marks(),
  };
})();
