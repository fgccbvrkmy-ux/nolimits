'use strict';
// One live shop: who is connected, where they stand, and what gets pushed to whom.
const W = require('../shared/world.js');
const C = require('../shared/catalog.js');
const sim = require('./sim.js');
const act = require('./activities.js');
const P = require('./progress.js');
const G = require('./goals.js');

const OWNER_KEYS = ['id', 'owner', 'name', 'inviteCode', 'visitCode', 'money', 'xp', 'open', 'day', 'today', 'rep', 'expansion', 'upgrades', 'employees', 'fixtures',
  'storage', 'deliveries', 'prices', 'display', 'challenges', 'trophies', 'log', 'likes', 'members', 'reveals', 'queue', 'activity', 'style', 'seats', 'listed', 'hype'];
const VISITOR_KEYS = ['id', 'name', 'visitCode', 'xp', 'open', 'expansion', 'upgrades', 'employees', 'fixtures', 'display', 'prices', 'trophies', 'likes', 'members', 'style', 'activity'];
const r2 = (n) => Math.round(n * 100) / 100;

const publicPlayer = (p, hub) => ({
  slabs: p.slabs, seen: p.seen, goals: G.view(hub, p), friends: p.friends.length, requests: p.requests.length,
  // The result stays secret until the parcel is opened.
  grading: p.grading.map((g) => ({ id: g.id, card: g.card, tier: g.tier, sentAt: g.sentAt, readyAt: g.readyAt })),
  id: p.id, name: p.name, look: p.look, cards: p.cards, favs: p.favs, wins: p.wins, stats: p.stats, best: p.best, shops: p.shops });

class Room {
  constructor(hub, shop, members) {
    this.hub = hub;
    this.s = shop;
    this.members = new Map(members.map((p) => [p.id, p]));
    this.conns = new Map();
    this.live = new Map();
    this.customers = [];
    this.staff = {};
    this.unpaid = {};
    this.activity = null;
    this.dirty = new Set();
    this.idleSince = Date.now();
    this.grid = W.grid(shop);
    P.fill(this);
  }

  touch(...keys) { for (const k of keys) this.dirty.add(k); this.hub.markShop(this); }
  markPlayer(p) { this.hub.touchPlayer(p); }
  flush() { return this.hub.flush().catch((e) => console.error('save failed', e.message)); }

  value(key, conn) {
    const s = this.s;
    switch (key) {
      case 'likes': return s.likes.length;
      case 'members': return s.members.map((id) => {
        const p = this.members.get(id), c = this.conns.get(id);
        return { id, name: p.name, look: p.look, online: !!c, wins: p.wins, cards: conn.role === 'owner' ? p.cards : undefined, slabs: conn.role === 'owner' ? p.slabs : undefined };
      });
      case 'reveals': return s.reveals.map((r) => act.revealView(this, r));
      case 'queue': return sim.queueView(this);
      case 'activity': return act.activityView(this, conn.player.id);
      // How long the crowd keeps coming, not a moment on somebody's clock.
      case 'hype': return Math.max(0, Math.round(((s.hype || 0) - Date.now()) / 1000));
      default: return s[key];
    }
  }

  snapshot(conn) {
    return Object.fromEntries((conn.role === 'visitor' ? VISITOR_KEYS : OWNER_KEYS).map((k) => [k, this.value(k, conn)]));
  }

  broadcast(msg, exceptId) { for (const [id, c] of this.conns) if (id !== exceptId) c.send(msg); }
  broadcastOwners(msg, exceptId) { for (const [id, c] of this.conns) if (id !== exceptId && c.role === 'owner') c.send(msg); }
  event(text, kind = 'info', exceptId) { this.broadcastOwners({ t: 'event', text, kind }, exceptId); }
  log(text) {
    this.s.log.unshift({ text, at: Date.now() });
    this.s.log.length = Math.min(this.s.log.length, 30);
    this.touch('log');
  }

  freeSpot(x, y) {
    if (!W.blocked(this.grid, x, y)) return [x, y];
    for (let r = 1; r < 8; r++) for (let dx = -r; dx <= r; dx++) for (let dy = -r; dy <= r; dy++) {
      const nx = Math.floor(x + dx) + 0.5, ny = Math.floor(y + dy) + 0.5;
      if (!W.blocked(this.grid, nx, ny)) return [nx, ny];
    }
    return [W.DOOR.x + 0.5, W.DOOR.y + 0.5];
  }

  peers() {
    return [...this.conns].map(([id, c]) => ({ id, name: c.player.name, look: c.player.look, role: c.role }));
  }

  join(conn, role) {
    const id = conn.player.id, old = this.conns.get(id);
    if (conn.room && conn.room !== this) conn.room.leave(conn);
    if (old && old !== conn) {
      old.send({ t: 'kicked', reason: 'You opened this shop on another screen.' });
      old.room = null;
    }
    conn.room = this;
    conn.role = role;
    this.conns.set(id, conn);
    let l = this.live.get(id);
    if (!l) {
      const [x, y] = this.freeSpot(1.5, this.live.size % 2 ? 7.5 : 6.5);
      l = { x, y, moving: false, face: 0 };
      this.live.set(id, l);
    }
    [l.x, l.y] = this.freeSpot(l.x, l.y);
    l.moving = false;
    l.budget = 2;
    l.at = Date.now();
    this.idleSince = null;
    this.lastPos = '';
    conn.meDirty = false;
    conn.send({ t: 'entered', role, shopId: this.s.id, shop: this.snapshot(conn), me: publicPlayer(conn.player, this.hub), you: { x: l.x, y: l.y } });
    this.broadcast({ t: 'peers', list: this.peers() });
    this.touch('members', 'activity');
  }

  leave(conn) {
    const id = conn.player && conn.player.id;
    if (this.conns.get(id) !== conn) return;
    this.conns.delete(id);
    conn.room = null;
    const l = this.live.get(id);
    if (l) l.moving = false;
    if (!this.conns.size) this.idleSince = Date.now();
    this.lastPos = '';
    this.broadcast({ t: 'peers', list: this.peers() });
    this.touch('members');
  }

  // Positions come from the client but are only accepted if a walking person could have got there.
  move(conn, m) {
    const l = this.live.get(conn.player.id);
    const x = Number(m.x), y = Number(m.y);
    if (!l || !Number.isFinite(x) || !Number.isFinite(y)) return;
    const now = Date.now();
    // Allowance builds with time, so a burst of delayed packets is fine but speeding is not.
    l.budget = Math.min(5, l.budget + (now - l.at) / 1000 * W.SPEED * 1.25);
    l.at = now;
    const d = Math.hypot(x - l.x, y - l.y);
    let ok = d <= l.budget && !W.blocked(this.grid, x, y) && W.throughDoor(l.x, l.y, x, y);
    const n = Math.ceil(d / 0.1);
    for (let i = 1; ok && i < n; i++) ok = W.walkable(this.grid, l.x + (x - l.x) * i / n, l.y + (y - l.y) * i / n);
    if (!ok) return conn.send({ t: 'correct', x: l.x, y: l.y });
    l.budget -= d;
    l.x = x;
    l.y = y;
    l.moving = !!m.moving;
    l.face = m.face === 1 ? 1 : 0;
    // Which way you look and which carton you carry, so your friend sees both.
    l.yaw = Number.isFinite(m.yaw) ? r2(Math.atan2(Math.sin(m.yaw), Math.cos(m.yaw))) : 0;
    l.hold = typeof m.hold === 'string' && Object.prototype.hasOwnProperty.call(C.PRODUCTS, m.hold) ? m.hold : 0;
  }

  animate(id, kind) {
    const l = this.live.get(id);
    if (l) { l.anim = kind; l.animUntil = Date.now() + 1000; }
  }

  layoutChanged() {
    sim.layoutChanged(this);
    for (const [id, l] of this.live) {
      if (!W.blocked(this.grid, l.x, l.y)) continue;
      [l.x, l.y] = this.freeSpot(l.x, l.y);
      const c = this.conns.get(id);
      if (c) c.send({ t: 'correct', x: l.x, y: l.y });
    }
    this.touch('fixtures');
  }

  sendPositions(now) {
    const p = [...this.conns.keys()].map((id) => { const l = this.live.get(id); return [id, r2(l.x), r2(l.y), l.moving ? 1 : 0, l.face, l.animUntil > now ? l.anim : 0, l.yaw || 0, l.hold || 0]; });
    const c = this.customers.map((x) => [x.id, r2(x.x), r2(x.y), x.moving ? 1 : 0, x.tint, x.bubble || 0, x.basket.reduce((n, i) => n + i.qty, 0), x.smell > 0 ? 1 : 0, x.kind || 'regular', x.state === 'flee' ? 1 : 0]);
    const e = Object.values(this.staff).map((x) => [x.role, r2(x.x), r2(x.y), x.moving ? 1 : 0, x.busyUntil > now ? 1 : 0]);
    const msg = JSON.stringify({ t: 'pos', p, c, e });
    if (msg === this.lastPos) return;
    this.lastPos = msg;
    for (const conn of this.conns.values()) conn.raw(msg, true);
  }

  flushNet() {
    if (this.dirty.size) {
      for (const conn of this.conns.values()) {
        const allowed = conn.role === 'visitor' ? VISITOR_KEYS : OWNER_KEYS, patch = {};
        let any = false;
        for (const k of this.dirty) if (allowed.includes(k)) { patch[k] = this.value(k, conn); any = true; }
        if (any) conn.send({ t: 'state', patch });
      }
      this.dirty.clear();
    }
    for (const conn of this.conns.values()) if (conn.meDirty) { conn.meDirty = false; conn.send({ t: 'me', me: publicPlayer(conn.player, this.hub) }); }
  }

  tick(now, dt) {
    if (!this.conns.size) return;
    // The shop only runs while an owner is there, so nothing is lost while you are away.
    if ([...this.conns.values()].some((c) => c.role === 'owner')) {
      sim.tick(this, now, dt);
      act.tickActivity(this, now);
      if (now - (this.queueAt || 0) > 1000 && sim.queued(this).length) { this.queueAt = now; this.dirty.add('queue'); }
    }
    this.flushNet();
    this.sendPositions(now);
  }
}

module.exports = { Room, publicPlayer };
