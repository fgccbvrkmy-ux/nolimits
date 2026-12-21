'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { start } = require('../server.js');
const { RedisRestStore } = require('../server/store.js');
const W = require('../shared/world.js');
const C = require('../shared/catalog.js');
const { Player, sleep } = require('./helpers.js');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'foil-'));
const env = { PORT: 0, HOST: '127.0.0.1', DATA_DIR: dir, SAVE_MS: 200 };
let app, a, b;
const room = () => [...app.hub.live].find((r) => r.s.id === a.shop.id);
const count = (p) => Object.values(p.me.cards).reduce((x, y) => x + y, 0);

before(async () => {
  app = await start(env);
  a = await new Player(app.port).register('Alex');
  b = await new Player(app.port).register('Sam');
});
after(async () => { a.close(); b.close(); await app.close(); fs.rmSync(dir, { recursive: true, force: true }); });

test('create a private shop, join with the 6-digit code, third person is refused', async () => {
  await a.request({ t: 'create', name: 'Test Shop' }, 'entered');
  assert.match(a.shop.inviteCode, /^\d{6}$/);
  const wrong = a.shop.inviteCode === '000000' ? '000001' : '000000';
  await assert.rejects(b.request({ t: 'join', code: wrong }, 'entered'), /No shop uses that code/);
  await b.request({ t: 'join', code: a.shop.inviteCode }, 'entered');
  assert.equal(b.shop.id, a.shop.id);
  await a.wait(() => a.shop.members.length === 2 && a.shop.members.every((m) => m.online), 3000, 'partner visible');
  const c = await new Player(app.port).register('Eve');
  await assert.rejects(c.request({ t: 'join', code: a.shop.inviteCode }, 'entered'), /two owners/);
  c.close();
});

test('invite link redirects into the join screen', async () => {
  const res = await fetch(`http://127.0.0.1:${app.port}/join/${a.shop.inviteCode}`, { redirect: 'manual' });
  assert.equal(res.status, 302);
  assert.equal(res.headers.get('location'), '/?join=' + a.shop.inviteCode);
  for (const bad of ['/server.js', '/server/hub.js', '/../server.js', '/data/shop.db']) assert.equal((await fetch(`http://127.0.0.1:${app.port}${bad}`)).status, 404, bad);
});

test('each player sees the other move; speeding and walking through furniture are refused', async () => {
  const start = { ...b.pos };
  await b.walkTo({ x: 8, y: 4, w: 1, h: 1 });
  await a.wait(() => a.others[b.me.id] && Math.abs(a.others[b.me.id].x - b.pos.x) < 0.05, 3000, 'partner position');
  assert.ok(Math.hypot(b.pos.x - start.x, b.pos.y - start.y) > 3);
  const before = b.corrections;
  b.send({ t: 'move', x: 1.5, y: 1.5, moving: true });
  await b.wait(() => b.corrections > before, 2000, 'correction');
  const inShelf = b.corrections;
  b.send({ t: 'move', x: 8.5, y: 4.5, moving: true });
  await b.wait(() => b.corrections > inShelf, 2000, 'collision correction');
});

test('ordering updates money and stock for both players immediately', async () => {
  await a.act('order', { product: 'pack_ember', qty: 1 });
  await b.wait(() => b.shop.money === 392 && b.shop.deliveries.length === 1, 1000, 'partner sees the order');
  room().s.deliveries[0].readyAt = 0;
  await b.wait(() => b.shop.deliveries[0].arrived, 2000, 'delivery');
  assert.match(await b.actError('unpack'), /Walk closer/);
  await b.walkTo(W.DELIVERY);
  await b.act('unpack');
  await a.wait(() => a.shop.storage.pack_ember === 36 && !a.shop.deliveries.length, 1000, 'stock shared');
});

test('restock, set price, open the shop, ring up a real customer', async () => {
  const shelf = a.shop.fixtures[0];
  await a.walkTo(W.rectOf(shelf));
  await a.act('restock', { fixture: shelf.id });
  await b.wait(() => b.shop.fixtures[0].count === 20 && b.shop.storage.pack_ember === 16, 1000, 'restock shared');
  await b.act('price', { product: 'pack_ember', price: 13 });
  await a.wait(() => a.shop.prices.pack_ember === 13, 1000, 'price shared');
  await a.act('setOpen', { open: true });
  await b.wait(() => b.shop.open, 1000, 'open shared');
  await a.walkTo(W.COUNTER);
  const r = room();
  for (let i = 0; i < 40 && !a.shop.queue.some((q) => q.total > 0); i++) {
    r.spawnIn = 0;
    await sleep(700);
  }
  const waiting = a.shop.queue.find((q) => q.total > 0);
  assert.ok(waiting, 'a customer reached the till');
  const moneyBefore = a.shop.money;
  await a.act('ringup');
  await b.wait(() => b.shop.money >= moneyBefore + waiting.total && b.shop.today.served === 1, 1500, 'sale shared');
  await a.act('setOpen', { open: false });
  assert.equal(a.shop.day, 2);
});

test('solo pack opening is watchable live and cards go to the opener only', async () => {
  const aCards = count(a), bCards = count(b), packs = a.shop.storage.pack_ember;
  await a.act('openPacks', { set: 'ember', packs: 1 });
  await b.wait(() => b.shop.reveals.length === 1 && b.shop.storage.pack_ember === packs - 1, 1000, 'partner sees opening');
  const id = a.shop.reveals[0].id;
  assert.equal(b.shop.reveals[0].rows[a.me.id].length, 0, 'unrevealed cards stay secret');
  assert.match(await b.actError('flip', { id }), /not your pack/);
  await a.act('flip', { id });
  await b.wait(() => b.shop.reveals[0].rows[a.me.id].length === 1, 1000, 'first card seen by partner');
  await a.act('flip', { id, all: true });
  await a.wait(() => count(a) === aCards + 5, 1000, 'cards added');
  assert.equal(count(b), bCards);
});

test('open packs together and rare pull-off', async () => {
  const aCards = count(a), bCards = count(b);
  await a.act('invite', { type: 'party', set: 'ember', packs: 1 });
  await b.wait(() => b.shop.activity && b.shop.activity.status === 'invite', 1000, 'invite');
  await b.act('respond', { accept: true });
  await a.wait(() => a.shop.reveals.length === 1, 1000, 'party');
  await b.act('flip', { id: a.shop.reveals[0].id, all: true });
  await a.wait(() => count(a) === aCards + 5 && count(b) === bCards + 5, 1000, 'both got cards');
  await b.act('invite', { type: 'pulloff', set: 'ember', packs: 1 });
  await a.wait(() => a.shop.activity, 1000, 'invite');
  await a.act('respond', { accept: true });
  const done = await a.wait(() => a.msgs.find((m) => m.t === 'revealDone' && m.view.type === 'pulloff'), 9000, 'pull-off result');
  assert.equal(Object.keys(done.view.totals).length, 2);
  await b.wait(() => count(b) === bCards + 10, 1000, 'pull-off cards');
});

test('trade needs both Ready and both Confirm, and swaps atomically', async () => {
  const aKey = Object.keys(a.me.cards)[0], bKey = Object.keys(b.me.cards).find((k) => k !== aKey);
  const had = (p, k) => p.me.cards[k] || 0;
  const [a0, a1, b0, b1] = [had(a, aKey), had(a, bKey), had(b, aKey), had(b, bKey)];
  await a.act('invite', { type: 'trade' });
  await b.wait(() => b.shop.activity, 1000, 'invite');
  await b.act('respond', { accept: true });
  await b.actError('tradeOffer', { cards: ['ember-24*', 'ember-24*', 'ember-24*', 'ember-24*', 'ember-24*', 'ember-24*', 'ember-24*', 'ember-24*', 'ember-24*', 'ember-24*', 'ember-24*', 'ember-24*'] });
  await a.act('tradeOffer', { cards: [aKey] });
  await b.act('tradeOffer', { cards: [bKey] });
  assert.match(await a.actError('tradeConfirm'), /Ready/);
  await a.act('tradeReady', { ready: true });
  await b.act('tradeReady', { ready: true });
  await a.act('tradeConfirm');
  assert.equal(had(a, aKey), a0, 'nothing moves until both confirm');
  await b.act('tradeConfirm');
  await a.wait(() => had(a, aKey) === a0 - 1 && had(a, bKey) === a1 + 1, 1000, 'A swapped');
  await b.wait(() => had(b, aKey) === b0 + 1 && had(b, bKey) === b1 - 1, 1000, 'B swapped');
});

test('card tournament: picks stay secret and the server decides the winner', async () => {
  await a.act('invite', { type: 'tourney' });
  await b.wait(() => b.shop.activity, 1000, 'invite');
  await b.act('respond', { accept: true });
  const five = (p) => Object.entries(p.me.cards).flatMap(([k, n]) => Array(n).fill(k)).slice(0, 5);
  await a.act('deck', { cards: five(a) });
  await b.act('deck', { cards: five(b) });
  for (let round = 0; round < 5; round++) {
    if (a.shop.activity.phase === 'done') break;
    await a.act('pick', { i: round, tactic: 'strike' });
    await b.wait(() => b.shop.activity.locked[a.me.id], 1000, 'lock');
    assert.equal(b.shop.activity.picks[a.me.id], undefined, 'opponent pick is hidden');
    await b.act('pick', { i: round, tactic: 'guard' });
    await a.wait(() => a.shop.activity.history.length === round + 1, 1000, 'round result');
  }
  await a.wait(() => a.shop.activity.phase === 'done', 1000, 'finished');
  assert.ok(a.shop.trophies.length > 0);
  await a.act('cancel');
});

test('display case, build mode and staff', async () => {
  const key = Object.keys(b.me.cards)[0];
  await b.act('list', { card: key, price: 50 });
  await a.wait(() => a.shop.display.length === 1, 1000, 'listed');
  await a.act('place', { item: 'plant', x: 9, y: 8 });
  await b.wait(() => b.shop.fixtures.some((f) => f.kind === 'plant'), 1000, 'decor shared');
  assert.match(await a.actError('place', { item: 'plant', x: 2, y: 3 }), /clear|taken/);
  await a.act('hire', { role: 'cashier' });
  await b.wait(() => b.shop.employees.cashier, 1000, 'employee shared');
});

test('a visitor can look around and buy a single, but cannot manage the shop', async () => {
  const v = await new Player(app.port).register('Vic');
  await v.request({ t: 'create', name: 'Vic Shop' }, 'entered');
  await v.request({ t: 'visit', code: a.shop.visitCode }, 'entered');
  assert.equal(v.role, 'visitor');
  assert.equal(v.shop.money, undefined);
  assert.equal(v.shop.inviteCode, undefined);
  await assert.rejects(v.act('order', { product: 'sleeves', qty: 1 }), /Visitors cannot/);
  const moneyBefore = a.shop.money;
  await v.act('buyCard', { id: v.shop.display[0].id });
  await a.wait(() => a.shop.money === moneyBefore + 50 && !a.shop.display.length, 1000, 'sale to visitor');
  v.close();
});

test('everything survives a full server restart, and both players reconnect', async () => {
  await sleep(500);
  const snapshot = { money: a.shop.money, storage: a.shop.storage, day: a.shop.day, fixtures: a.shop.fixtures.length, aCards: a.me.cards, bCards: b.me.cards, code: a.shop.inviteCode, id: a.shop.id };
  await app.close();
  app = await start(env);
  for (const p of [a, b]) {
    p.port = app.port;
    await p.connect();
    await p.request({ t: 'hello', token: p.token }, 'welcome');
    assert.equal(p.shops[0].id, snapshot.id);
    await p.request({ t: 'enter', shopId: snapshot.id }, 'entered');
  }
  assert.equal(a.shop.money, snapshot.money);
  assert.deepEqual(b.shop.storage, snapshot.storage);
  assert.equal(b.shop.day, snapshot.day);
  assert.equal(b.shop.fixtures.length, snapshot.fixtures);
  assert.deepEqual(a.me.cards, snapshot.aCards);
  assert.deepEqual(b.me.cards, snapshot.bCards);
  assert.equal(a.shop.inviteCode, snapshot.code);
});

test('a half-finished pack opening resumes after a disconnect', async () => {
  const before = count(a);
  await a.act('openPacks', { set: 'ember', packs: 1 });
  await a.act('flip', { id: a.shop.reveals[0].id });
  a.close();
  await b.wait(() => !b.shop.members.find((m) => m.id === a.me.id).online, 3000, 'partner shown offline');
  await a.connect();
  await a.request({ t: 'hello', token: a.token }, 'welcome');
  await a.request({ t: 'enter', shopId: b.shop.id }, 'entered');
  assert.equal(a.shop.reveals[0].idx, 1);
  await a.act('flip', { id: a.shop.reveals[0].id, all: true });
  await a.wait(() => count(a) === before + 5, 1000, 'cards kept');
});

test('a new invite code kills the old one; creator can remove a co-owner', async () => {
  const old = a.shop.inviteCode;
  await a.act('newCode');
  await a.wait(() => a.shop.inviteCode !== old, 1000, 'new code');
  const c = await new Player(app.port).register('Kim');
  await assert.rejects(c.request({ t: 'join', code: old }, 'entered'), /No shop uses that code/);
  await a.act('removePartner');
  await a.wait(() => a.shop.members.length === 1, 1000, 'removed');
  await c.request({ t: 'join', code: a.shop.inviteCode }, 'entered');
  c.close();
});

test('the hosted-database adapter speaks the Upstash REST format', async () => {
  const data = new Map();
  const http = require('http');
  const fake = http.createServer((req, res) => {
    let body = '';
    req.on('data', (d) => (body += d));
    req.on('end', () => {
      assert.equal(req.headers.authorization, 'Bearer t0ken');
      const run = ([cmd, k, v]) => (cmd === 'SET' ? (data.set(k, v), { result: 'OK' }) : { result: data.has(k) ? data.get(k) : null });
      const cmds = JSON.parse(body);
      res.end(JSON.stringify(req.url === '/multi-exec' ? cmds.map(run) : run(cmds)));
    });
  });
  await new Promise((r) => fake.listen(0, '127.0.0.1', r));
  const store = new RedisRestStore(`http://127.0.0.1:${fake.address().port}/`, 't0ken');
  await store.setMany([['shop:x', JSON.stringify({ money: 7 })]]);
  assert.deepEqual(await store.get('shop:x'), { money: 7 });
  assert.equal(await store.get('shop:nope'), null);
  fake.close();
});
