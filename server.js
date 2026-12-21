'use strict';
// Entry point: serves the game, runs the WebSocket protocol and the shop clock.
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { WebSocketServer } = require('./vendor/ws');
const C = require('./shared/catalog.js');
const { openStore } = require('./server/store.js');
const { Hub } = require('./server/hub.js');
const { publicPlayer } = require('./server/room.js');
const actions = require('./server/actions.js');
const model = require('./server/model.js');
const { fail, clean, cleanLook, GameError } = model;

const FILES = {
  '/': 'public/index.html', '/style.css': 'public/style.css', '/manifest.json': 'public/manifest.json', '/icon.svg': 'public/icon.svg',
  '/js/net.js': 'public/js/net.js', '/js/cardart.js': 'public/js/cardart.js', '/js/render.js': 'public/js/render.js', '/js/gl.js': 'public/js/gl.js', '/js/till.js': 'public/js/till.js', '/js/sound.js': 'public/js/sound.js', '/js/music.js': 'public/js/music.js', '/js/city.js': 'public/js/city.js', '/js/opener.js': 'public/js/opener.js', '/js/ui.js': 'public/js/ui.js', '/js/main.js': 'public/js/main.js',
  '/shared/catalog.js': 'shared/catalog.js', '/shared/world.js': 'shared/world.js',
};
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/manifest+json', '.svg': 'image/svg+xml' };
const sha = (t) => crypto.createHash('sha256').update(String(t)).digest('hex');

function limiter() {
  const hits = new Map();
  setInterval(() => { const now = Date.now(); for (const [k, v] of hits) if (now > v.until) hits.delete(k); }, 60000).unref();
  return (key, max, ms) => {
    const now = Date.now();
    let h = hits.get(key);
    if (!h || now > h.until) hits.set(key, (h = { n: 0, until: now + ms }));
    return ++h.n <= max;
  };
}

function start(env = process.env) {
  const store = openStore(env, __dirname);
  const hub = new Hub(store);
  const allow = limiter();
  // Free hosting without a database forgets everything when it restarts; say so in the game.
  const temporary = store.kind === 'sqlite' && ((!!env.RENDER && !env.DATA_DIR) || (!!env.RAILWAY_ENVIRONMENT && !env.RAILWAY_VOLUME_MOUNT_PATH));
  if (temporary) console.warn('WARNING: no persistent storage configured. Saves are lost when this server restarts.');

  const ipOf = (req) => (env.TRUST_PROXY && String(req.headers['x-forwarded-for'] || '').split(',').pop().trim()) || req.socket.remoteAddress;
  // Browsers may only talk to the server from the game's own pages.
  const sameSite = (origin, req) => {
    if (!origin) return true;
    try { return [req.headers.host, req.headers['x-forwarded-host']].includes(new URL(origin).host); } catch { return false; }
  };
  const secure = (req) => req.headers['x-forwarded-proto'] === 'https' || !!req.socket.encrypted;

  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    if (url.pathname === '/healthz') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ ok: !hub.saveError, storage: store.kind, temporary, shopsLoaded: hub.live.size, online: wss.clients.size }));
    }
    // Keeps a backup of the player key in a server cookie, which phones keep longer than page storage.
    if (url.pathname === '/api/session' && req.method === 'POST') {
      if (!sameSite(req.headers.origin, req)) { res.writeHead(403); return res.end(); }
      let body = '';
      req.on('data', (d) => { body += d; if (body.length > 500) req.destroy(); });
      req.on('end', () => {
        let token = '';
        try { token = JSON.parse(body).token; } catch {}
        if (!/^[A-Za-z0-9_-]{32}$/.test(token)) { res.writeHead(400); return res.end(); }
        res.writeHead(204, { 'Set-Cookie': `foil_key=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=31536000${secure(req) ? '; Secure' : ''}` });
        res.end();
      });
      return;
    }
    const join = /^\/join\/(\d{6})$/.exec(url.pathname);
    if (join) { res.writeHead(302, { Location: '/?join=' + join[1] }); return res.end(); }
    const file = Object.prototype.hasOwnProperty.call(FILES, url.pathname) && FILES[url.pathname];
    if (!file || (req.method !== 'GET' && req.method !== 'HEAD')) { res.writeHead(404); return res.end('Not found'); }
    fs.readFile(path.join(__dirname, file), (err, buf) => {
      if (err) { res.writeHead(404); return res.end(); }
      res.writeHead(200, {
        'Content-Type': TYPES[path.extname(file)], 'Cache-Control': 'no-cache',
        'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; connect-src 'self' ws: wss:",
      });
      res.end(buf);
    });
  });

  const wss = new WebSocketServer({
    server, path: '/ws', maxPayload: 8 * 1024,
    verifyClient: ({ origin, req }) => sameSite(origin, req),
  });

  const listShops = async (player) => {
    const out = [];
    for (const id of player.shops) {
      const room = await hub.getRoom(id);
      if (room) out.push({ id, name: room.s.name, level: C.levelFor(room.s.xp), money: room.s.money, members: room.s.members.map((m) => room.members.get(m).name), friendOnline: [...room.conns.keys()].some((k) => k !== player.id) });
    }
    return out;
  };
  const welcome = async (conn, extra) => conn.send({ t: 'welcome', temporary, you: conn.player ? publicPlayer(conn.player) : null, shops: conn.player ? await listShops(conn.player) : [], ...extra });

  const needPlayer = (conn) => conn.player || fail('Choose a name first');
  const codeGuard = (conn) => {
    if (!allow('code:' + conn.ip, 20, 60000) || !allow('code:*', 300, 60000)) fail('Too many tries. Wait a minute.');
  };
  async function mapped(kind, code) {
    const found = await hub.get(`${kind}:${code}`);
    const room = found && found.shop ? await hub.getRoom(found.shop) : null;
    return room || fail('No shop uses that code. Check it with your friend.');
  }
  const enter = (conn, room, role) => { if (!conn.closed) room.join(conn, role); };

  const handlers = {
    async hello(conn, m) {
      const token = typeof m.token === 'string' && m.token ? m.token : conn.cookie;
      let badToken = false;
      if (token) {
        const found = await hub.get('token:' + sha(token));
        conn.player = found ? await hub.getPlayer(found.player) : null;
        conn.token = conn.player ? token : null;
        badToken = !conn.player;
      }
      await welcome(conn, { token: conn.token || undefined, badToken });
    },
    async register(conn, m) {
      const name = clean(m.name, 16) || fail('Enter your name');
      if (conn.player) {
        conn.player.name = name;
        conn.player.look = cleanLook(m.look);
        hub.markPlayer(conn.player);
        return welcome(conn, { token: conn.token });
      }
      if (!allow('reg:' + conn.ip, 30, 3600000)) fail('Too many new players from this network. Try later.');
      conn.player = model.newPlayer(name, cleanLook(m.look));
      conn.token = crypto.randomBytes(24).toString('base64url');
      hub.addPlayer(conn.player);
      hub.put('token:' + sha(conn.token), { player: conn.player.id });
      await hub.flush();
      await welcome(conn, { token: conn.token });
    },
    async create(conn, m) {
      const me = needPlayer(conn);
      if (me.shops.length >= 5) fail('You already have 5 shops');
      if (!allow('create:' + conn.ip, 20, 3600000)) fail('Too many new shops. Try later.');
      const [invite, visit] = [await hub.newInviteCode(), await hub.newVisitCode()];
      const shop = model.newShop(clean(m.name, 24) || `${me.name}'s Cards`, me.id, invite, visit);
      const room = hub.addRoom(shop, [me]);
      me.shops.unshift(shop.id);
      hub.markPlayer(me);
      hub.put('invite:' + invite, { shop: shop.id });
      hub.put('visit:' + visit, { shop: shop.id });
      room.log(`${me.name} founded the shop`);
      await hub.flush();
      enter(conn, room, 'owner');
    },
    async join(conn, m) {
      const me = needPlayer(conn);
      codeGuard(conn);
      const code = String(m.code || '').replace(/\D/g, '');
      if (code.length !== 6) fail('An invitation code has 6 digits');
      const room = await mapped('invite', code);
      let joined = false;
      if (!room.s.members.includes(me.id)) {
        if (room.s.members.length >= 2) fail('This shop already has two owners. Ask for the visit code to look around.');
        room.s.members.push(me.id);
        room.members.set(me.id, me);
        me.shops.unshift(room.s.id);
        hub.markPlayer(me);
        room.touch('members');
        room.log(`${me.name} joined as co-owner`);
        joined = true;
        await hub.flush();
      }
      enter(conn, room, 'owner');
      if (joined) room.event(`🎉 ${me.name} joined your shop!`, 'good', me.id);
    },
    async visit(conn, m) {
      const me = needPlayer(conn);
      codeGuard(conn);
      const room = await mapped('visit', String(m.code || '').toUpperCase().replace(/[^A-Z0-9]/g, ''));
      const role = room.s.members.includes(me.id) ? 'owner' : 'visitor';
      if (role === 'visitor' && room.conns.size >= 8) fail('That shop is too crowded right now');
      enter(conn, room, role);
      if (role === 'visitor') room.event(`👀 ${me.name} is visiting your shop`, 'info', me.id);
    },
    async enter(conn, m) {
      const me = needPlayer(conn);
      if (!me.shops.includes(m.shopId)) fail('That is not one of your shops');
      const room = (await hub.getRoom(m.shopId)) || fail('That shop no longer exists');
      enter(conn, room, 'owner');
    },
    async leave(conn) {
      if (conn.room) conn.room.leave(conn);
      if (conn.player) await welcome(conn);
    },
    async act(conn, m) {
      if (!conn.room) fail('You are not in a shop');
      await actions.run(conn.room, conn, m);
      if (conn.room) conn.room.flushNet();
      conn.send({ t: 'ok', rid: m.rid });
    },
    move(conn, m) { if (conn.room) conn.room.move(conn, m); },
    emote(conn, m) {
      if (conn.room && C.EMOTES.includes(m.e) && allow('emote:' + conn.player.id, 8, 4000)) conn.room.broadcast({ t: 'emote', id: conn.player.id, e: m.e });
    },
    chat(conn, m) {
      const text = clean(m.text, 160);
      if (conn.room && text && allow('chat:' + conn.player.id, 10, 8000)) conn.room.broadcast({ t: 'chat', id: conn.player.id, name: conn.player.name, text });
    },
    ping(conn, m) { conn.send({ t: 'pong', ts: m.ts }); },
  };

  wss.on('connection', (ws, req) => {
    const cookie = /(?:^|;\s*)foil_key=([A-Za-z0-9_-]{32})/.exec(req.headers.cookie || '');
    const conn = {
      ws, ip: ipOf(req), cookie: cookie && cookie[1], player: null, room: null, role: null, queue: Promise.resolve(), count: 0, since: Date.now(),
      send(msg) { this.raw(JSON.stringify(msg)); },
      raw(text, droppable) {
        if (ws.readyState !== 1) return;
        if (droppable && ws.bufferedAmount > 64 * 1024) return; // skip stale positions on a slow phone
        ws.send(text);
      },
    };
    ws.alive = true;
    ws.on('pong', () => { ws.alive = true; });
    ws.on('error', () => {});
    ws.on('message', (data) => {
      const now = Date.now();
      if (now - conn.since > 1000) { conn.since = now; conn.count = 0; }
      if (++conn.count > 120) return ws.close(1008, 'Too many messages');
      let m;
      try { m = JSON.parse(data); } catch { return; }
      if (!m || !Object.prototype.hasOwnProperty.call(handlers, m.t)) return;
      // One message at a time per connection, in the order sent.
      conn.queue = conn.queue.then(() => handlers[m.t](conn, m)).catch((e) => {
        if (!(e instanceof GameError)) console.error(e);
        conn.send({ t: 'err', rid: m.rid, on: m.t, text: e instanceof GameError ? e.message : 'The server had a problem. Try again.' });
      });
    });
    ws.on('close', () => {
      conn.closed = true;
      if (conn.room) conn.room.leave(conn);
    });
  });

  let last = Date.now();
  const timers = [
    setInterval(() => {
      const now = Date.now(), dt = Math.min(0.5, (now - last) / 1000);
      last = now;
      for (const room of hub.live) {
        try { room.tick(now, dt); } catch (e) { console.error('tick', room.s.id, e); }
      }
    }, 90),
    setInterval(() => hub.flush().catch((e) => {
      console.error('save failed', e.message);
      if (allow('savewarning', 1, 30000)) for (const room of hub.live) room.event('⚠ Saving is failing right now. The server keeps retrying.', 'bad');
    }), Number(env.SAVE_MS) || (store.kind === 'redis' ? 4000 : 1200)),
    setInterval(() => hub.unloadIdle(5 * 60000).catch((e) => console.error('unload', e.message)), 30000),
    // Drop connections that silently died (phone locked, lift, tunnel).
    setInterval(() => { for (const ws of wss.clients) { if (!ws.alive) ws.terminate(); else { ws.alive = false; ws.ping(); } } }, 12000),
  ];

  let closing = null;
  const close = () => closing || (closing = (async () => {
    timers.forEach(clearInterval);
    await hub.flush().catch((e) => console.error('final save failed', e.message));
    for (const ws of wss.clients) ws.close(1012, 'Server restarting');
    setTimeout(() => wss.clients.forEach((ws) => ws.terminate()), 500).unref();
    wss.close();
    server.closeAllConnections();
    await new Promise((done) => server.close(done));
    await hub.flush().catch(() => {});
    store.close();
  })());

  // Fail at start-up, visibly, if the storage settings are wrong.
  return store.get('health').then(() => new Promise((resolve) => server.listen(Number(env.PORT ?? 3000), env.HOST || '0.0.0.0', () => resolve({ server, hub, store, close, port: server.address().port }))));
}

module.exports = { start };

if (require.main === module) {
  start().catch((e) => { console.error('Could not start:', e.message, '\nCheck the storage settings.'); process.exit(1); }).then((app) => {
    console.log(`Foil & Friends running on http://localhost:${app.port}  (saves: ${app.store.kind})`);
    for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => app.close().then(() => process.exit(0)));
  });
}
