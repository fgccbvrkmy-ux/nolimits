'use strict';
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const { WebSocketServer } = require('./vendor/ws');
const S = require('./public/shared.js');
const PORT = process.env.PORT || 3000;
const DATA = process.env.DATA_DIR || path.join(__dirname, 'data');
const DB = path.join(DATA, 'players.json');
fs.mkdirSync(DATA, { recursive: true });
let players = {};
if (fs.existsSync(DB)) players = JSON.parse(fs.readFileSync(DB, 'utf8')); // a broken file stops the server instead of being overwritten
let dirty = false;
function flush() {
  if (!dirty) return;
  dirty = false;
  fs.writeFileSync(DB + '.tmp', JSON.stringify(players));
  fs.renameSync(DB + '.tmp', DB);
}
setInterval(flush, 3000).unref();
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => { flush(); process.exit(0); });

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8' };
const server = http.createServer((req, res) => {
  const p = req.url.split('?')[0];
  if (p === '/favicon.ico') { res.writeHead(204); return res.end(); }
  const name = p === '/' ? 'index.html' : p.slice(1);
  if (!/^[a-z]+\.(html|js)$/.test(name)) { res.writeHead(404); return res.end(); }
  fs.readFile(path.join(__dirname, 'public', name), (err, buf) => {
    if (err) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(name)], 'Cache-Control': 'no-cache' });
    res.end(buf);
  });
});

const rooms = new Map(); // code -> { members:Set, race }
const wss = new WebSocketServer({ server, maxPayload: 64 * 1024 });
const send = (ws, m) => ws.readyState === 1 && ws.send(JSON.stringify(m));
const cast = (room, m, except) => { for (const c of room.members) if (c !== except) send(c, m); };
const clean = (s, n) => String(s ?? '').replace(/[<>\u0000-\u001f]/g, '').trim().slice(0, n);
const num = v => Number.isFinite(v) ? v : 0;
const hash = t => crypto.createHash('sha256').update(t).digest('hex');
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

function fresh(name) {
  return { name, money: 500, xp: 0, cars: { hatch: 0x2f6fd0 }, car: 'hatch', biz: {}, look: null, done: 0 };
}
function accrued(b, key) {
  const mins = Math.min(120, (Date.now() - b.at) / 60000);
  return Math.floor(mins * S.BUSINESSES[key].rate * b.lvl);
}
function profile(p) {
  const biz = {};
  for (const [k, b] of Object.entries(p.biz)) biz[k] = { lvl: b.lvl, cash: accrued(b, k) };
  return { t: 'profile', name: p.name, money: p.money, xp: p.xp, cars: p.cars, car: p.car, biz, look: p.look, done: p.done };
}
const update = ws => { dirty = true; send(ws, profile(ws.p)); };
const info = (ws, text) => send(ws, { t: 'info', text });
const pub = ws => ({ id: ws.id, name: ws.p.name, look: ws.p.look, level: 1 + Math.floor(Math.sqrt(ws.p.xp / 100)) });

function leave(ws) {
  const r = ws.room;
  if (!r) return;
  r.members.delete(ws);
  ws.room = null;
  cast(r, { t: 'left', id: ws.id, name: ws.p.name });
  if (!r.members.size) rooms.delete(r.code);
}
function enter(ws, room) {
  leave(ws);
  if (room.members.size >= 16) return send(ws, { t: 'error', text: 'Der Raum ist voll (16 Spieler).' });
  ws.room = room;
  send(ws, { t: 'joined', code: room.code, id: ws.id, now: Date.now(), players: [...room.members].map(pub) });
  room.members.add(ws);
  cast(room, { t: 'player', player: pub(ws) }, ws);
}

function pay(ws, amount, xp) { ws.p.money += amount; ws.p.xp += xp; }

function startJob(ws, kind) {
  if (!['delivery', 'taxi', 'night'].includes(kind) || !ws.pos) return;
  const rnd = () => 1 + Math.floor(Math.random() * 8);
  let from, to;
  do { from = S.curb(S.block(rnd(), rnd())); } while (dist(from, ws.pos) < 80);
  do { to = S.curb(S.block(rnd(), rnd())); } while (dist(to, from) < 200);
  const d = dist(from, to), mult = { delivery: 1, taxi: 1.2, night: 2.2 }[kind];
  const limit = kind === 'night' ? Math.round(d / 13 + 15) : 0;
  ws.job = { kind, from, to, step: 0, reward: Math.round((60 + d * 0.6) * mult), limit, started: 0 };
  send(ws, { t: 'job', job: ws.job });
}
function checkJob(ws) {
  const j = ws.job;
  if (!j) return;
  if (j.step === 1 && j.limit && Date.now() - j.started > j.limit * 1000) {
    ws.job = null; send(ws, { t: 'job', job: null }); return info(ws, 'Zeit abgelaufen. Auftrag geplatzt.');
  }
  if (dist(ws.pos, j.step ? j.to : j.from) > 9) return;
  if (!j.step) { j.step = 1; j.started = Date.now(); return send(ws, { t: 'job', job: j }); }
  // crew bonus: every room member within 40 m gets a share
  const crew = [...ws.room.members].filter(c => c !== ws && c.pos && dist(c.pos, ws.pos) < 40);
  const total = Math.round(j.reward * (1 + 0.25 * crew.length));
  pay(ws, total, 40); ws.p.done++; ws.job = null;
  send(ws, { t: 'job', job: null }); info(ws, `Auftrag erledigt: +$${total}`); update(ws);
  for (const c of crew) { const share = Math.round(j.reward * 0.3); pay(c, share, 20); info(c, `Crew-Bonus: +$${share}`); update(c); }
}
function checkRace(ws) {
  const r = ws.room.race;
  if (!r || Date.now() < r.start || !r.next.has(ws.id)) return;
  const i = r.next.get(ws.id);
  if (i >= S.RACE.length || dist(ws.pos, S.RACE[i]) > 13) return;
  r.next.set(ws.id, i + 1);
  send(ws, { t: 'checkpoint', next: i + 1 });
  if (i + 1 < S.RACE.length) return;
  r.place++;
  const prize = r.next.size > 1 ? Math.max(0, [800, 400, 200][r.place - 1] || 50) : 150;
  pay(ws, prize, 60); update(ws);
  cast(ws.room, { t: 'chat', name: 'Rennen', text: `${ws.p.name}: Platz ${r.place} in ${((Date.now() - r.start) / 1000).toFixed(1)} s (+$${prize})` });
}

const actions = {
  buyCar(ws, { key }) {
    const v = S.VEHICLES[key], p = ws.p;
    if (!v || key in p.cars) return;
    if (p.money < v.price) return info(ws, 'Nicht genug Geld.');
    p.money -= v.price; p.cars[key] = 0xb8231f; p.car = key; update(ws);
  },
  sellCar(ws, { key }) {
    const p = ws.p;
    if (!(key in p.cars) || key === 'hatch') return;
    p.money += Math.floor(S.VEHICLES[key].price * 0.6); delete p.cars[key];
    if (p.car === key) p.car = 'hatch';
    update(ws);
  },
  useCar(ws, { key }) { if (key in ws.p.cars) { ws.p.car = key; update(ws); } },
  paint(ws, { color }) {
    const p = ws.p;
    if (!Number.isInteger(color) || color < 0 || color > 0xffffff) return;
    if (p.money < 200) return info(ws, 'Lackieren kostet $200.');
    p.money -= 200; p.cars[p.car] = color; update(ws);
  },
  repair(ws) {
    if (ws.p.money < 100) return info(ws, 'Reparatur kostet $100.');
    ws.p.money -= 100; send(ws, { t: 'repaired' }); update(ws);
  },
  buyBiz(ws, { key }) {
    const b = S.BUSINESSES[key], p = ws.p;
    if (!b || p.biz[key]) return;
    if (p.money < b.price) return info(ws, 'Nicht genug Geld.');
    p.money -= b.price; p.biz[key] = { lvl: 1, at: Date.now() }; pay(ws, 0, 100); update(ws);
  },
  upgradeBiz(ws, { key }) {
    const own = ws.p.biz[key], b = S.BUSINESSES[key];
    if (!own || !b.rate || own.lvl >= 3) return;
    const cost = Math.round(b.price * 0.8 * own.lvl);
    if (ws.p.money < cost) return info(ws, `Upgrade kostet $${cost}.`);
    ws.p.money += accrued(own, key) - cost; own.lvl++; own.at = Date.now(); update(ws);
  },
  collect(ws) {
    let sum = 0;
    for (const [k, b] of Object.entries(ws.p.biz)) { const a = accrued(b, k); if (a) { sum += a; b.at = Date.now(); } }
    ws.p.money += sum; info(ws, sum ? `Einnahmen kassiert: +$${sum}` : 'Noch nichts zu kassieren.'); update(ws);
  },
  job(ws, { kind }) { startJob(ws, kind); },
  cancelJob(ws) { ws.job = null; send(ws, { t: 'job', job: null }); },
  race(ws) {
    const room = ws.room;
    if (room.race && Date.now() - room.race.start < 60000) return info(ws, 'Es läuft gerade ein Rennen.');
    room.race = { start: Date.now() + 8000, place: 0, next: new Map([...room.members].map(c => [c.id, 0])) };
    cast(room, { t: 'race', start: room.race.start, now: Date.now() });
  },
};

let nextId = 1;
wss.on('connection', ws => {
  ws.id = nextId++; ws.alive = true; ws.budget = 100;
  ws.on('pong', () => (ws.alive = true));
  ws.on('error', () => {});
  ws.on('close', () => leave(ws));
  ws.on('message', raw => {
    if (--ws.budget < 0) return; // flood protection
    let m;
    try { m = JSON.parse(raw); } catch { return; }
    if (!m || typeof m !== 'object') return;
    if (m.t === 'hello') {
      if (ws.p) return;
      const token = /^[a-f0-9]{32}$/.test(m.token) ? m.token : crypto.randomBytes(16).toString('hex');
      const key = hash(token);
      const name = clean(m.name, 18) || 'Spieler';
      // the same account in a second tab shares one object, so nothing gets overwritten
      ws.p = players[key] || (players[key] = fresh(name));
      ws.p.name = name; dirty = true;
      send(ws, { t: 'welcome', token });
      return update(ws);
    }
    if (!ws.p) return;
    if (m.t === 'create') {
      let code;
      do { code = String(crypto.randomInt(100000, 1000000)); } while (rooms.has(code));
      const room = { code, members: new Set(), race: null };
      rooms.set(code, room);
      return enter(ws, room);
    }
    if (m.t === 'join') {
      const room = rooms.get(String(m.code));
      return room ? enter(ws, room) : send(ws, { t: 'error', text: 'Raum nicht gefunden. Code prüfen.' });
    }
    if (m.t === 'look' && m.look && typeof m.look === 'object') {
      const l = {};
      for (const k of ['skin', 'hair', 'shirt', 'pants', 'shoes', 'style', 'acc']) l[k] = num(m.look[k]) & 0xffffff;
      ws.p.look = l; dirty = true;
      if (ws.room) cast(ws.room, { t: 'player', player: pub(ws) }, ws);
      return;
    }
    if (!ws.room) return;
    if (m.t === 'state') {
      ws.pos = [num(m.x), num(m.z)];
      cast(ws.room, { t: 'state', id: ws.id, x: num(m.x), z: num(m.z), yaw: num(m.yaw), speed: num(m.speed),
        car: Object.hasOwn(S.VEHICLES, m.car) ? m.car : null, color: num(m.color) & 0xffffff }, ws);
      checkJob(ws); checkRace(ws);
    } else if (m.t === 'chat') {
      const text = clean(m.text, 160);
      if (text) cast(ws.room, { t: 'chat', name: ws.p.name, text });
    } else if (m.t === 'rtc') {
      for (const c of ws.room.members) if (c.id === m.to) send(c, { t: 'rtc', from: ws.id, data: m.data });
    } else if (m.t === 'action' && Object.hasOwn(actions, m.name)) {
      actions[m.name](ws, m);
    }
  });
});
setInterval(() => { for (const ws of wss.clients) ws.budget = 100; }, 1000).unref();
setInterval(() => {
  for (const ws of wss.clients) { if (!ws.alive) { ws.terminate(); continue; } ws.alive = false; ws.ping(); }
}, 20000).unref();
server.listen(PORT, () => console.log(`NO LIMITS läuft: http://localhost:${PORT}`));
