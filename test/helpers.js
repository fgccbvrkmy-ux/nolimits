'use strict';
const WebSocket = require('../vendor/ws');
const W = require('../shared/world.js');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// A headless player: the same messages the browser sends, over a real network socket.
class Player {
  constructor(port) { this.port = port; this.msgs = []; this.shop = null; this.me = null; this.events = []; this.rid = 0; this.pos = null; this.others = {}; this.corrections = 0; }
  connect() {
    return new Promise((resolve, reject) => {
      this.ws = new WebSocket(`ws://127.0.0.1:${this.port}/ws`);
      this.ws.on('open', resolve);
      this.ws.on('error', reject);
      this.ws.on('message', (d) => {
        const m = JSON.parse(d);
        this.msgs.push(m);
        if (m.t === 'welcome') { this.me = m.you; if (m.token) this.token = m.token; this.shops = m.shops; }
        if (m.t === 'entered') { this.shop = m.shop; this.me = m.me; this.pos = m.you; this.role = m.role; }
        if (m.t === 'state') Object.assign(this.shop, m.patch);
        if (m.t === 'me') this.me = m.me;
        if (m.t === 'event') this.events.push(m.text);
        if (m.t === 'correct') { this.pos = { x: m.x, y: m.y }; this.corrections++; }
        if (m.t === 'pos') { this.lastPos = m; for (const p of m.p) this.others[p[0]] = { x: p[1], y: p[2] }; }
      });
    });
  }
  send(m) { this.ws.send(JSON.stringify(m)); }
  async wait(test, ms = 5000, label = 'condition') {
    const until = Date.now() + ms;
    for (;;) {
      const hit = test();
      if (hit) return hit;
      if (Date.now() > until) throw new Error('Timed out waiting for ' + label);
      await sleep(15);
    }
  }
  async request(m, done) {
    const from = this.msgs.length;
    this.send(m);
    const hit = await this.wait(() => this.msgs.slice(from).find((x) => x.t === 'err' || x.t === done), 5000, `${done} after ${m.t}`);
    if (hit.t === 'err') throw new Error(hit.text);
    return hit;
  }
  async register(name) { await this.connect(); await this.request({ t: 'hello' }, 'welcome'); await this.request({ t: 'register', name, look: {} }, 'welcome'); return this; }
  async act(a, args = {}) { const rid = ++this.rid; await this.request({ t: 'act', a, rid, ...args }, 'ok'); await sleep(30); }
  async actError(a, args = {}) { try { await this.act(a, args); } catch (e) { return e.message; } throw new Error(a + ' should have been refused'); }
  // Walk along a real path next to a rectangle, at walking speed.
  async walkTo(rect) {
    const g = W.grid(this.shop);
    const path = W.approach(g, this.pos.x, this.pos.y, rect);
    if (!path) throw new Error('No path');
    for (const [tx, ty] of path) {
      while (Math.hypot(tx - this.pos.x, ty - this.pos.y) > 0.01) {
        const d = Math.hypot(tx - this.pos.x, ty - this.pos.y), k = Math.min(1, 0.22 / d);
        this.pos = { x: this.pos.x + (tx - this.pos.x) * k, y: this.pos.y + (ty - this.pos.y) * k };
        this.send({ t: 'move', x: this.pos.x, y: this.pos.y, moving: true });
        await sleep(66);
      }
    }
    this.send({ t: 'move', x: this.pos.x, y: this.pos.y, moving: false });
    await sleep(60);
  }
  close() { this.ws.close(); }
}

module.exports = { Player, sleep };
