'use strict';
// Loads each shop and player exactly once, and writes changes to storage in atomic batches.
const crypto = require('crypto');
const C = require('../shared/catalog.js');
const { Room } = require('./room.js');
const { Economy } = require('./economy.js');
const { upgradePlayer, upgradeShop } = require('./model.js');

class Hub {
  constructor(store) {
    this.store = store;
    this.players = new Map();
    this.rooms = new Map();
    this.live = new Set();
    this.dirtyShops = new Set();
    this.dirtyPlayers = new Set();
    this.pending = new Map();
    this.reserved = new Set();
    this.flushing = Promise.resolve();
    this.saveError = null;
    this.online = new Map(); // player id -> connection, wherever they are
    this.economy = new Economy(this);
  }

  // Saves a player and shows them the change, in whichever shop they are.
  touchPlayer(p) {
    this.dirtyPlayers.add(p);
    const c = this.online.get(p.id);
    if (c) c.meDirty = true;
  }
  // A short message to one player, if they are online.
  tell(id, text, kind = 'info') { const c = this.online.get(id); if (c) c.send({ t: 'event', text, kind }); return !!c; }


  async get(key) { return this.pending.has(key) ? this.pending.get(key) : this.store.get(key); }
  put(key, value) { this.pending.set(key, value); }
  markShop(room) { this.dirtyShops.add(room); }
  markPlayer(player) { this.dirtyPlayers.add(player); }

  cached(map, id, load) {
    if (!map.has(id)) {
      const promise = load().then((v) => { if (!v) map.delete(id); return v; }, (e) => { map.delete(id); throw e; });
      map.set(id, promise);
    }
    return map.get(id);
  }
  getPlayer(id) { return this.cached(this.players, id, async () => { const p = await this.store.get('player:' + id); return p && upgradePlayer(p); }); }
  addPlayer(p) { this.players.set(p.id, Promise.resolve(p)); this.markPlayer(p); }
  getRoom(id) {
    return this.cached(this.rooms, id, async () => {
      const shop = await this.store.get('shop:' + id);
      if (!shop) return null;
      upgradeShop(shop);
      const members = await Promise.all(shop.members.map((m) => this.getPlayer(m)));
      const room = new Room(this, shop, members.filter(Boolean));
      this.live.add(room);
      return room;
    });
  }
  addRoom(shop, members) {
    const room = new Room(this, shop, members);
    this.rooms.set(shop.id, Promise.resolve(room));
    this.live.add(room);
    this.markShop(room);
    return room;
  }

  async unusedCode(kind, make) {
    for (let i = 0; i < 40; i++) {
      const code = make(), key = `${kind}:${code}`;
      if (this.reserved.has(key)) continue;
      this.reserved.add(key);
      const found = await this.get(key);
      if (!found || (!found.shop && !found.player)) return code;
    }
    throw new Error('Could not create a code');
  }
  newInviteCode() { return this.unusedCode('invite', () => String(crypto.randomInt(1000000)).padStart(6, '0')); }
  newVisitCode() {
    const abc = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
    return this.unusedCode('visit', () => 'V' + Array.from({ length: 5 }, () => abc[crypto.randomInt(abc.length)]).join(''));
  }

  // The code friends use to find each other.
  async friendCode(p) {
    if (p.code) return p.code;
    const abc = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
    const code = await this.unusedCode('friend', () => 'F' + Array.from({ length: 6 }, () => abc[crypto.randomInt(abc.length)]).join(''));
    if (!p.code) { p.code = code; this.put('friend:' + code, { player: p.id }); this.touchPlayer(p); }
    return p.code;
  }
  // Shops whose owners want visitors from everywhere.
  listShop(room) {
    const w = this.economy.w;
    w.listed = w.listed || {};
    if (room.s.listed) w.listed[room.s.id] = { name: room.s.name, code: room.s.visitCode, level: C.levelFor(room.s.xp), by: [...room.members.values()].map((p) => p.name).join(' & '), at: Date.now() };
    else delete w.listed[room.s.id];
    this.economy.dirty = true;
  }

  flush() {
    const run = this.flushing.then(() => this.write());
    this.flushing = run.catch(() => {});
    return run;
  }
  async write() {
    const rooms = [...this.dirtyShops], players = [...this.dirtyPlayers], pending = [...this.pending];
    const world = this.economy.dirty;
    if (!rooms.length && !players.length && !pending.length && !world) return;
    // Serialised in one synchronous step, so a trade is never half saved.
    const entries = [
      ...rooms.map((r) => ['shop:' + r.s.id, JSON.stringify(r.s)]),
      ...players.map((p) => ['player:' + p.id, JSON.stringify(p)]),
      ...pending.map(([k, v]) => [k, JSON.stringify(v)]),
      // Auctions and offers are saved together with the shops and players they concern.
      ...(world ? [['world', JSON.stringify(this.economy.w)]] : []),
    ];
    this.economy.dirty = false;
    this.dirtyShops.clear();
    this.dirtyPlayers.clear();
    this.pending.clear();
    try {
      await this.store.setMany(entries);
      this.saveError = null;
    } catch (e) {
      rooms.forEach((r) => this.dirtyShops.add(r));
      players.forEach((p) => this.dirtyPlayers.add(p));
      if (world) this.economy.dirty = true;
      for (const [k, v] of pending) if (!this.pending.has(k)) this.pending.set(k, v);
      this.saveError = e.message;
      throw e;
    }
  }

  async unloadIdle(maxIdle) {
    const idle = [...this.live].filter((r) => r.idleSince && Date.now() - r.idleSince > maxIdle);
    if (!idle.length) return;
    await this.flush();
    for (const r of idle) {
      if (r.conns.size || this.dirtyShops.has(r)) continue;
      this.live.delete(r);
      this.rooms.delete(r.s.id);
    }
  }
}

module.exports = { Hub };
