'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { start } = require('../server.js');
const W = require('../shared/world.js');
const C = require('../shared/catalog.js');
const { Player, sleep } = require('./helpers.js');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'foil-f-'));
let app, a, b;
const room = () => [...app.hub.live].find((r) => r.s.id === a.shop.id);
// Set up a late-game situation directly on the server.
const give = (patch) => { const r = room(); Object.assign(r.s, patch); r.touch(...Object.keys(patch)); };

before(async () => {
  app = await start({ PORT: 0, HOST: '127.0.0.1', DATA_DIR: dir, SAVE_MS: 200 });
  a = await new Player(app.port).register('Alex');
  b = await new Player(app.port).register('Sam');
  await a.request({ t: 'create', name: 'Feature Shop' }, 'entered');
  await b.request({ t: 'join', code: a.shop.inviteCode }, 'entered');
});
after(async () => { a.close(); b.close(); await app.close(); fs.rmSync(dir, { recursive: true, force: true }); });

test('only one of two simultaneous purchases can spend the last money', async () => {
  give({ money: 120 });
  const results = await Promise.allSettled([a.act('order', { product: 'pack_ember', qty: 1 }), b.act('order', { product: 'pack_ember', qty: 1 })]);
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  await sleep(150);
  assert.equal(a.shop.money, 12);
  assert.equal(b.shop.money, 12);
  assert.equal(a.shop.deliveries.length, 1);
});

test('expand, all upgrades, and level locks', async () => {
  give({ money: 20000, xp: 0 });
  assert.match(await a.actError('expand'), /level 2/);
  assert.match(await a.actError('order', { product: 'pack_star', qty: 1 }), /level 5/);
  give({ xp: C.xpFor(8), money: 40000 });
  for (let i = 0; i < C.EXPANSIONS.length - 1; i++) await a.act('expand');
  await b.wait(() => b.shop.expansion === C.EXPANSIONS.length - 1, 1000, 'expansion shared');
  assert.match(await a.actError('expand'), /as big as/);
  for (const id of Object.keys(C.UPGRADES)) { await b.act('upgrade', { id }); await b.act('upgrade', { id }); }
  await a.wait(() => Object.values(a.shop.upgrades).every((v) => v === 2), 1000, 'upgrades shared');
  await a.act('order', { product: 'pack_star', qty: 2 });
});

test('furniture can be added, moved and sold, but never blocks the way', async () => {
  await a.act('place', { item: 'shelf', x: 11, y: 8 });
  const shelf = () => b.shop.fixtures.at(-1);
  await b.wait(() => shelf().x === 11, 1000, 'new shelf');
  await b.act('moveFixture', { id: shelf().id, x: 12, y: 9 });
  await a.wait(() => a.shop.fixtures.at(-1).x === 12, 1000, 'moved');
  const money = a.shop.money;
  await a.act('removeFixture', { id: shelf().id });
  assert.equal(a.shop.money, money + C.SHELF_COST / 2);
  await a.act('place', { item: 'poster', x: 8, y: 0 });
  await a.act('place', { item: 'rug', x: 10, y: 10 });
  assert.match(await a.actError('place', { item: 'poster', x: 5, y: 5 }), /back wall/);
  assert.match(await a.actError('place', { item: 'statue', x: 0, y: 6 }), /clear/);
  assert.match(await a.actError('place', { item: '__proto__', x: 7, y: 7 }), /Unknown/);
});

test('a hired stocker unpacks and restocks; a hired cashier rings up', async () => {
  await a.act('hire', { role: 'stocker' });
  await a.act('hire', { role: 'cashier' });
  await a.act('hire', { role: 'promoter' });
  const r = room();
  r.s.deliveries.forEach((d) => (d.readyAt = 0));
  await a.wait(() => !a.shop.deliveries.length, 12000, 'stocker unpacked');
  await a.wait(() => a.shop.fixtures.some((f) => f.type === 'shelf' && f.count > 0), 25000, 'stocker restocked');
  await a.act('setOpen', { open: true });
  const keepBusy = setInterval(() => { r.spawnIn = Math.min(r.spawnIn, 0.2); }, 300);
  try { await b.wait(() => b.shop.today.served >= 1, 45000, 'cashier sale'); } finally { clearInterval(keepBusy); }
  for (const role of ['stocker', 'cashier', 'promoter']) await b.act('dismiss', { role });
  await a.wait(() => Object.values(a.shop.employees).every((v) => !v), 1000, 'dismissed');
});

test('a customer asking for a card can be served from a binder', async () => {
  const r = room(), key = Object.keys(b.me.cards)[0], card = C.card(key);
  r.customers.length = 0;
  r.customers.push({ id: 'wish1', name: 'Mia', tint: 0, x: 2.5, y: 4.5, basket: [], wish: { rarity: card.rarity, element: card.element, offer: 25 }, path: [], state: 'queue', queuedAt: 1, spot: 0, patience: 60, maxPatience: 60, moving: false });
  await b.walkTo(W.COUNTER);
  const money = b.shop.money, had = b.me.cards[key];
  await b.act('fulfill', { customer: 'wish1', card: key });
  await a.wait(() => a.shop.money === money + 25 + Math.round(25 * 0.05 * a.shop.upgrades.register), 1000, 'paid including the register tip');
  await b.wait(() => (b.me.cards[key] || 0) === had - 1, 1000, 'card gone');
});

test('binder actions: favourite, wholesaler, spares, rename', async () => {
  const me = [...app.hub.live][0].members.get(a.me.id);
  me.cards = { 'ember-1': 4, 'ember-2': 1, 'ember-18': 2 };
  await a.act('fav', { card: 'ember-2' });
  await a.act('sellSpares');
  await a.wait(() => a.me.cards['ember-1'] === 1 && a.me.cards['ember-18'] === 2 && a.me.favs['ember-2'], 1000, 'spares sold, rares kept');
  await a.act('quicksell', { card: 'ember-18', n: 2 });
  await a.wait(() => !a.me.cards['ember-18'], 1000, 'sold');
  assert.match(await a.actError('quicksell', { card: 'ember-1', n: 99 }), /Invalid/);
  assert.match(await a.actError('list', { card: 'ember-24', price: 5 }), /do not have/);
  await b.act('rename', { name: '<b>New</b> Name' });
  await a.wait(() => a.shop.name === 'bNew/b Name', 1000, 'renamed, markup stripped');
});

test('junk messages do not crash the server', async () => {
  for (const raw of ['nonsense', '{}', '{"t":"__proto__"}', '{"t":"constructor"}', 'null', '{"t":"act"}', '{"t":"act","a":"toString"}', '{"t":"move","x":"a"}', '{"t":"join","code":{}}']) a.ws.send(raw);
  await sleep(200);
  await a.act('price', { product: 'sleeves', price: 7 });
  const health = await (await fetch(`http://127.0.0.1:${app.port}/healthz`)).json();
  assert.equal(health.ok, true);
});
