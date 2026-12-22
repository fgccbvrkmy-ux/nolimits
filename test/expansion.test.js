'use strict';
// Card market, grading, auctions, trade board, customer types, goals, friends, cabinets, old saves.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { start } = require('../server.js');
const W = require('../shared/world.js');
const C = require('../shared/catalog.js');
const model = require('../server/model.js');
const sim = require('../server/sim.js');
const G = require('../server/goals.js');
const { SqliteStore } = require('../server/store.js');
const { Player, sleep } = require('./helpers.js');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'foil-x-'));
const env = { PORT: 0, HOST: '127.0.0.1', DATA_DIR: dir, SAVE_MS: 200 };
let app, a, b, v;
const roomOf = (p) => [...app.hub.live].find((r) => r.s.id === p.shop.id);
const give = (p, patch) => { const r = roomOf(p); Object.assign(r.s, patch); r.touch(...Object.keys(patch)); };
const real = (p) => app.hub.getPlayer(p.me.id);
const setCards = async (p, cards) => { const me = await real(p); me.cards = { ...cards }; app.hub.touchPlayer(me); await p.wait(() => JSON.stringify(p.me.cards) === JSON.stringify(cards), 1500, 'cards set'); };
const last = (p, t) => p.msgs.filter((m) => m.t === t).at(-1);
const lots = async (p) => { p.send({ t: 'browse', view: 'lots' }); await sleep(80); return last(p, 'lots').list; };
const offers = async (p) => { p.send({ t: 'browse', view: 'offers' }); await sleep(80); return last(p, 'offers').list; };
const noBots = () => { for (const l of app.hub.economy.w.lots) l.bots = []; };

before(async () => {
  app = await start(env);
  app.hub.economy.stockHouse = () => {}; // computer-run lots only when a test wants them
  a = await new Player(app.port).register('Alex');
  b = await new Player(app.port).register('Sam');
  v = await new Player(app.port).register('Vic');
  await a.request({ t: 'create', name: 'Main' }, 'entered');
  await b.request({ t: 'join', code: a.shop.inviteCode }, 'entered');
  await v.request({ t: 'create', name: 'Other' }, 'entered');
  roomOf(a).noThieves = true;
  roomOf(a).s.challenges = []; // their random rewards would disturb the money checks
});
after(async () => { for (const p of [a, b, v]) p.close(); await app.close(); fs.rmSync(dir, { recursive: true, force: true }); });

test('catalog: 5 sets of 30 with 7 rarities, and packs follow the published odds', () => {
  assert.equal(Object.keys(C.SETS).length, 5);
  for (const s of Object.values(C.SETS)) assert.equal(s.cards.length, 30);
  assert.equal(C.card('ember-24').rarity, 'l', 'old card numbers keep their meaning');
  const n = 20000, hits = {}; let gods = 0;
  for (let i = 0; i < n; i++) {
    const pack = model.rollPack('tide').map((k) => C.card(k));
    if (pack.every((c) => c.rank >= 3)) { gods++; continue; }
    assert.deepEqual(pack.slice(0, 4).map((c) => c.rarity), ['c', 'c', 'c', 'u']);
    hits[pack[4].rarity] = (hits[pack[4].rarity] || 0) + 1;
  }
  const near = (x, p) => assert.ok(Math.abs(x / n - p) < 4 * Math.sqrt(p / n) + 0.001, `${x / n} vs ${p}`);
  near(hits.h, 0.165); near(hits.l, 0.03); near(hits.a, 0.012); near(hits.s, 0.003); near(gods, 0.004);
});

test('prices move over time, equal for everyone, and react to selling', async () => {
  const step = C.market.step, prices = Array.from({ length: 200 }, (_, i) => C.price('ember-24', step - i));
  assert.ok(new Set(prices).size > 20, 'the price really changes');
  assert.ok(Math.min(...prices) >= 0.35 * C.card('ember-24').value && Math.max(...prices) <= 3.2 * C.card('ember-24').value);
  assert.equal(last(a, 'welcome').market.step, step);
  await setCards(a, { 'ember-19': 40 });
  const before = C.price('ember-19');
  await a.act('quicksell', { card: 'ember-19', n: 40 });
  assert.ok(C.price('ember-19') < before, 'dumping cards lowers the price');
  await v.wait(() => (last(v, 'market') || { pressure: {} }).pressure['ember-19'] < 0, 3000, 'other shops hear about it');
});

test('grading: pay, wait, open; result is secret until then and worth more or less', async () => {
  give(a, { money: 1000 });
  await setCards(a, { 'ember-24': 1, 'ember-1': 2 });
  assert.match(await a.actError('gradeSend', { card: 'ember-23', tier: 'fast' }), /do not have/);
  assert.match(await a.actError('gradeSend', { card: 'ember-24', tier: 'constructor' }), /Unknown/);
  await a.act('gradeSend', { card: 'ember-24', tier: 'fast' });
  await a.wait(() => a.me.grading.length === 1 && !a.me.cards['ember-24'] && a.shop.money === 910, 1500, 'sent');
  assert.equal(a.me.grading[0].grade, undefined, 'the grade is not leaked');
  assert.ok(!JSON.stringify(a.msgs).includes('"subs"'));
  const id = a.me.grading[0].id;
  assert.match(await a.actError('gradeOpen', { id }), /not finished/);
  const me = await real(a);
  me.grading[0].readyAt = 0; me.grading[0].grade = 10;
  await a.act('gradeOpen', { id });
  await a.wait(() => a.me.slabs.length === 1, 1500, 'slab');
  assert.equal(a.me.slabs[0].grade, 10);
  assert.equal(last(a, 'graded').slab.id, a.me.slabs[0].id);
  assert.equal(a.me.stats.tens, 1);
  assert.equal(C.slabPrice('ember-24', 10), Math.round(C.price('ember-24') * 5));
  const seen = {};
  for (let i = 0; i < 4000; i++) { const g = model.rollGrade(); seen[g.grade] = 1; assert.equal(Math.min(...g.subs), g.grade); }
  assert.equal(Object.keys(seen).length, 10, 'all grades from 1 to 10 exist');
});

test('auction between two shops: escrow, outbid refund, end, delivery', async () => {
  noBots(); give(a, { money: 1000 }); give(v, { money: 500 });
  const slab = a.me.slabs[0].id;
  await a.act('auction', { slab, start: 50, minutes: 3 });
  noBots();
  await a.wait(() => !a.me.slabs.length, 1000, 'slab left the binder');
  const lot = (await lots(v))[0];
  assert.equal(lot.item.grade, 10);
  assert.match(await a.actError('bid', { id: lot.id, amount: 60 }), /own shop/);
  assert.match(await b.actError('bid', { id: lot.id, amount: 60 }), /own shop/);
  assert.match(await v.actError('bid', { id: lot.id, amount: 49 }), /at least/);
  assert.match(await v.actError('bid', { id: lot.id, amount: 5000 }), /Not enough/);
  await v.act('bid', { id: lot.id, amount: 100 });
  await v.wait(() => v.shop.money === 400, 1000, 'money set aside');
  assert.match(await v.actError('bid', { id: lot.id, amount: 200 }), /already the highest/);
  assert.match(await a.actError('auctionCancel', { id: lot.id }), /bid already/);
  const w = await new Player(app.port).register('Wim');
  await w.request({ t: 'create', name: 'Third' }, 'entered');
  await w.act('bid', { id: lot.id, amount: 105 });
  await v.wait(() => v.shop.money === 500, 1500, 'refund after being outbid');
  assert.ok(v.events.some((e) => /outbid/.test(e)));
  await v.act('bid', { id: lot.id, amount: 120 });
  const live = app.hub.economy.w.lots.find((l) => l.id === lot.id);
  live.ends = Date.now() + 200;
  await v.wait(() => v.me.slabs.length === 1, 3000, 'winner has the card');
  await a.wait(() => a.shop.money === 1000 + 120 - 6, 2000, 'seller paid minus 5%');
  await w.wait(() => w.shop.money === 500, 1000, 'loser has all the money back');
  assert.equal(v.shop.money, 380);
  assert.equal(v.me.stats.won, 1);
  assert.equal(a.me.stats.auctioned || 0, (await real(a)).stats.auctioned);
  w.close();
});

test('late bids extend the auction; instant buy; unsold cards come back', async () => {
  await setCards(a, { 'ember-20': 3 });
  await a.act('auction', { card: 'ember-20', start: 5, buyout: 40, minutes: 3 }); noBots();
  let lot = (await lots(v)).find((l) => l.item.card === 'ember-20');
  const live = app.hub.economy.w.lots.find((l) => l.id === lot.id);
  live.ends = Date.now() + 3000;
  await v.act('bid', { id: lot.id, amount: 10 });
  assert.ok(live.ends - Date.now() > 12000, 'extended');
  const money = v.shop.money;
  await v.act('buyout', { id: lot.id });
  await v.wait(() => v.me.cards['ember-20'] === 1 && v.shop.money === money - 30, 1500, 'leader only pays the difference');
  await a.act('auction', { card: 'ember-20', start: 5, minutes: 10 }); noBots();
  app.hub.economy.w.lots.at(-1).ends = Date.now();
  await a.wait(() => a.events.some((e) => /Nobody bid/.test(e)) && a.me.cards['ember-20'] === 2, 2500, 'came back');
  await a.act('auction', { card: 'ember-20', start: 5, minutes: 10 }); noBots();
  await a.act('auctionCancel', { id: app.hub.economy.w.lots.at(-1).id });
  await a.wait(() => a.me.cards['ember-20'] === 2, 1000, 'withdrawn');
  assert.match(await a.actError('auction', { card: 'ember-20', start: 5, minutes: 7 }), /duration/);
});

test('computer-run collectors bid, are marked as such, and pay the seller', async () => {
  await a.act('auction', { card: 'ember-20', start: 1, minutes: 3 });
  const live = app.hub.economy.w.lots.at(-1), money = a.shop.money;
  live.bots = [{ name: 'Viktor', max: 30, next: 0 }, { name: 'Tilda', max: 20, next: 0 }];
  await a.wait(() => live.n >= 1, 3000, 'a collector bid');
  assert.equal(app.hub.economy.lotView(live, a.me.id).last[0].bot, true);
  const paid = live.bid; live.bots = []; live.ends = Date.now();
  await a.wait(() => a.shop.money === money + paid - Math.floor(paid * 0.05), 2500, 'paid');
});

test('trade board: offer waits, is taken by another shop, or withdrawn', async () => {
  await setCards(a, { 'ember-22': 1, 'ember-3': 2 }); await setCards(v, { 'tide-2': 1 });
  give(a, { money: 300 }); give(v, { money: 300 });
  await a.act('offer', { give: [{ card: 'ember-22' }, { card: 'ember-3' }], want: ['tide-2'], wantMoney: 25 });
  await a.wait(() => !a.me.cards['ember-22'] && a.me.cards['ember-3'] === 1, 1000, 'set aside');
  assert.match(await a.actError('offer', { give: [{ card: 'ember-3' }, { card: 'ember-3' }], want: ['tide-1'] }), /do not have/);
  await a.wait(() => a.me.cards['ember-3'] === 1, 1000, 'failed offer changes nothing');
  assert.match(await a.actError('offer', { give: [], want: ['tide-1'] }), /Offer at least/);
  assert.match(await a.actError('offer', { give: [{ card: 'ember-3' }], want: ['nope-1'] }), /Unknown card/);
  const o = (await offers(v))[0];
  assert.equal(o.by, 'Alex');
  assert.match(await a.actError('offerTake', { id: o.id }), /own offer/);
  a.close(); await sleep(200); // the owner of the offer does not have to be there
  await v.act('offerTake', { id: o.id });
  await v.wait(() => v.me.cards['ember-22'] === 1 && !v.me.cards['tide-2'] && v.shop.money === 275, 1500, 'taken');
  assert.equal((await offers(v)).length, 0);
  assert.match(await v.actError('offerTake', { id: o.id }), /gone/);
  await a.connect(); await a.request({ t: 'hello', token: a.token }, 'welcome'); await a.request({ t: 'enter', shopId: b.shop.id }, 'entered');
  assert.equal(a.me.cards['tide-2'], 1);
  assert.equal(a.shop.money, 325);
  await a.act('offer', { give: [], giveMoney: 100, want: ['tide-24'] });
  await a.wait(() => a.shop.money === 225, 1000, 'money set aside');
  await a.act('offerCancel', { id: app.hub.economy.w.offers[0].id });
  await a.wait(() => a.shop.money === 325, 1500, 'money back');
});

test('live trade with a visitor, with money and a graded card', async () => {
  const slab = v.me.slabs[0];
  await v.request({ t: 'visit', code: a.shop.visitCode }, 'entered');
  await a.act('invite', { type: 'trade', to: v.me.id });
  await v.wait(() => v.shop.activity && v.shop.activity.status === 'invite', 1000, 'invite reaches the visitor');
  assert.ok(!b.shop.activity || !b.shop.activity.ids.includes(b.me.id));
  await v.act('respond', { accept: true });
  await v.act('tradeOffer', { cards: ['#' + slab.id] });
  await a.act('tradeOffer', { cards: ['tide-2'], money: 200 });
  await v.wait(() => v.shop.activity.money[a.me.id] === 200, 1000, 'sees the money');
  await a.wait(() => a.shop.activity.slabs['#' + slab.id].grade === 10, 1000, 'sees the graded card');
  assert.match(await v.actError('tradeOffer', { cards: ['#' + slab.id, '#' + slab.id] }), /only offer cards you own/);
  await a.act('tradeReady', { ready: true }); await v.act('tradeReady', { ready: true });
  await a.act('tradeConfirm'); await v.act('tradeConfirm');
  await a.wait(() => a.me.slabs.some((s) => s.id === slab.id) && !a.me.cards['tide-2'] && a.shop.money === 125, 1500, 'A traded').catch((e) => { throw new Error(e.message + JSON.stringify([a.shop.money, a.me.cards, a.me.slabs, a.shop.activity])); });
  await v.wait(() => v.me.cards['tide-2'] === 1 && !v.me.slabs.length, 1500, 'V traded');
  const home = await app.hub.getRoom((await real(v)).shops[0]);
  assert.equal(home.s.money, 475);
  await assert.rejects(v.act('invite', { type: 'tourney', to: a.me.id }), /Visitors cannot/);
});

test('glass cabinets hold cards for sale; graded cards keep their case', async () => {
  give(a, { money: 2000 });
  await a.act('place', { item: 'vitrine', x: 8, y: 7 });
  assert.match(await a.actError('place', { item: 'vitrine', x: 8, y: 8 }), /No room for more glass/);
  const cab = a.shop.fixtures.at(-1), slab = a.me.slabs[0];
  await a.act('list', { slab: slab.id, price: 100, at: cab.id });
  await b.wait(() => b.shop.display.some((d) => d.at === cab.id && d.grade === 10), 1000, 'partner sees it');
  await a.act('reprice', { id: a.shop.display[0].id, price: 120 });
  await a.act('unlist', { id: a.shop.display[0].id });
  await a.wait(() => a.me.slabs.length === 1 && a.me.slabs[0].id === slab.id && a.me.slabs[0].cert === slab.cert, 1000, 'same graded card back');
  await a.act('list', { slab: slab.id, price: 100, at: cab.id });
  await v.act('buyCard', { id: a.shop.display[0].id });
  await v.wait(() => v.me.slabs.length === 1 && v.me.slabs[0].cert === slab.cert, 1500, 'visitor bought the graded card');
  await setCards(a, { 'ember-21': 1 });
  await a.act('list', { card: 'ember-21', price: 9, at: cab.id });
  await a.act('removeFixture', { id: cab.id });
  await a.wait(() => a.me.cards['ember-21'] === 1 && !a.shop.display.length, 1000, 'cards return when a cabinet is sold');
});

test('floors and walls: paid once, then free', async () => {
  const m = a.shop.money;
  await a.act('style', { part: 'floor', id: 'tiles' });
  await b.wait(() => b.shop.style.floor === 'tiles' && b.shop.money === m - 450, 1000, 'new floor');
  await a.act('style', { part: 'floor', id: 'oak' }); await a.act('style', { part: 'floor', id: 'tiles' });
  await a.wait(() => a.shop.money === m - 450, 1000, 'no second charge');
  assert.match(await a.actError('style', { part: '__proto__', id: 'x' }), /Unknown/);
});

const put = (r, kind, extra) => { r.sinceStinker = -1e9; const c = Object.assign(sim.spawn(r, kind), { smell: 0, x: 2.5, y: 5.5, path: [] }, extra); return c; };
test('every kind of customer behaves differently', async () => {
  const r = roomOf(a), shelf = r.s.fixtures.find((f) => f.type === 'shelf');
  shelf.product = 'pack_ember'; shelf.count = 20; r.s.prices.pack_ember = 17; r.s.open = true;
  // Same shelf, same price: count who takes it.
  const buys = (kind) => { let n = 0; for (let i = 0; i < 300; i++) { const c = put(r, kind, { visits: 1 }); c.intent = 'shelf'; c.goal = { type: 'shelf', id: shelf.id }; c.state = 'look'; c.timer = 0; c.wish = null; sim.decide(r, c); if (c.basket.length) n++; r.customers.length = 0; } return n; };
  const saved = C.market.step; C.setMarket(null);
  const kid = buys('kid'), rich = buys('rich');
  C.setMarket(saved);
  assert.ok(rich > kid + 60, `big spenders accept higher prices (${rich} vs ${kid})`);
  const quick = put(r, 'hurry'), slow = put(r, 'gran');
  for (const c of [quick, slow]) { c.basket = [{ fixtureId: shelf.id, product: 'pack_ember', qty: 1, price: 14, label: 'x' }]; sim.joinQueue(r, c); }
  assert.ok(slow.maxPatience > quick.maxPatience * 3);
  r.customers.length = 0; r.s.open = false;
});

test('haggling: accept lowers the total, refusing can cost the sale', async () => {
  const r = roomOf(a), shelf = r.s.fixtures.find((f) => f.type === 'shelf');
  const c = put(r, 'haggler', { name: 'Zoe' });
  c.basket = [{ fixtureId: shelf.id, product: 'pack_ember', qty: 2, price: 20, label: 'Ember Dawn packs' }]; sim.joinQueue(r, c);
  await a.wait(() => a.shop.queue.some((q) => q.haggle), 1500, 'offer shown');
  const q = a.shop.queue.find((x) => x.haggle);
  assert.ok(q.haggle.offer < 40 && q.haggle.full === 40);
  await a.walkTo(W.COUNTER);
  await a.act('haggle', { customer: q.id, answer: 'yes' });
  await a.wait(() => a.shop.queue.some((x) => x.id === q.id && x.total === q.haggle.offer), 1000, 'deal').catch((e) => { throw new Error(e.message + JSON.stringify(a.shop.queue) + q.haggle.offer); });
  const m = a.shop.money;
  await a.act('ringup', { customer: q.id });
  await a.wait(() => a.shop.money === m + q.haggle.offer, 1000, 'paid the agreed price');
  const res = { yes: 0, left: 0 };
  for (let i = 0; i < 200; i++) { const d = put(r, 'haggler'); d.basket = [{ fixtureId: shelf.id, product: 'pack_ember', qty: 1, price: 20, label: 'x' }]; sim.joinQueue(r, d); res[sim.haggle(r, await real(a), d, 'no')]++; r.customers.length = 0; }
  assert.ok(res.yes > 40 && res.left > 60);
});

test('shoplifters: caught in time nothing is lost, otherwise the goods are gone', async () => {
  const r = roomOf(a), shelf = r.s.fixtures.find((f) => f.type === 'shelf');
  shelf.count = 10; r.s.day = 3;
  const c = put(r, 'thief', { x: a.pos.x + 0.5, y: a.pos.y });
  sim.grab(r, c, shelf, 10);
  assert.equal(c.state, 'flee');
  await a.wait(() => a.events.some((e) => /shoplifter/.test(e)), 1000, 'warning');
  await a.act('catch', { id: c.id });
  assert.equal(shelf.count, 10);
  assert.equal(a.me.stats.caught, 1);
  const d = put(r, 'thief'); sim.grab(r, d, shelf, 10); const qty = d.basket[0].qty;
  d.x = -1; d.path = [];
  await a.wait(() => shelf.count === 10 - qty, 1500, 'stolen');
  assert.match(await a.actError('catch', { id: d.id }), /got away/);
});

test('a happy streamer brings a crowd', async () => {
  const r = roomOf(a), before = sim.appeal(r.s), c = put(r, 'streamer');
  sim.checkout(r, c, null, 5);
  assert.ok(sim.appeal(r.s) > before + 0.4);
  await a.wait(() => a.shop.hype > 100, 1000, 'hype shown');
  r.s.hype = 0;
});

test('daily quests, gift, achievements and album rewards pay out once', async () => {
  const me = await real(a), r = roomOf(a);
  me.gift = { day: G.dayKey(Date.now() - 86400000), streak: 2 };
  const m0 = r.s.money;
  await a.act('claimGift');
  assert.equal(r.s.money, m0 + 100, 'third day of the streak');
  assert.match(await a.actError('claimGift'), /already took/);
  me.daily = { day: G.dayKey(), quests: [{ type: 'packs', n: 0 }, { type: 'emotes', n: 0 }, { type: 'sprayed', n: 2 }], bonus: false };
  assert.match(await a.actError('claimQuest', { type: 'packs' }), /Not finished/);
  r.s.storage.pack_ember = 20;
  await a.act('openPacks', { set: 'ember', packs: 5 });
  await a.act('flip', { id: a.shop.reveals[0].id, all: true });
  a.send({ t: 'emote', e: '👋' });
  await a.wait(() => a.me.goals.daily.quests.every((q) => q.n >= C.DAILY[q.type].goal), 1500, 'progress');
  assert.match(await a.actError('claimBonus'), /all three/);
  for (const type of ['packs', 'emotes', 'sprayed']) await a.act('claimQuest', { type });
  assert.match(await a.actError('claimQuest', { type: 'packs' }), /Already/);
  await a.act('claimBonus');
  assert.match(await a.actError('claimBonus'), /Already/);
  assert.match(await a.actError('claimAch', { id: 'tycoon' }), /Unknown/);
  me.stats.packs = 10; delete me.ach.packs;
  const m1 = r.s.money;
  await a.act('claimAch', { id: 'packs' });
  assert.equal(r.s.money, m1 + C.ACH_REWARD[0]);
  assert.match(await a.actError('claimAch', { id: 'packs' }), /Not finished/);
  await setCards(a, Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`tide-${i + 1}`, 1])));
  const m2 = r.s.money;
  await a.act('claimSet', { set: 'tide' });
  assert.equal(r.s.money, m2 + 90);
  assert.match(await a.actError('claimSet', { set: 'tide' }), /need 20/);
  // The next day brings new quests.
  me.daily.day = '2020-01-01'; const old = me.daily.quests.map((q) => q.type);
  G.daily(app.hub, me);
  assert.ok(me.daily.quests.every((q) => !old.includes(q.type)));
});

test('friends: code, request, accept, visit, call, directory', async () => {
  a.send({ t: 'friends' }); await a.wait(() => last(a, 'friends'), 1000, 'list');
  const code = last(a, 'friends').code;
  assert.match(code, /^F[A-Z0-9]{6}$/);
  await v.request({ t: 'enter', shopId: (await real(v)).shops[0] }, 'entered');
  await assert.rejects(v.request({ t: 'friendAdd', code: 'FXXXXXX' }, 'friends'), /No player/);
  await v.request({ t: 'friendAdd', code }, 'friends');
  await a.wait(() => last(a, 'friends').requests.some((f) => f.name === 'Vic'), 1500, 'request arrives');
  await a.request({ t: 'friendAnswer', id: v.me.id, accept: true }, 'friends');
  await v.wait(() => last(v, 'friends').friends.some((f) => f.name === 'Alex' && f.online), 1500, 'both are friends');
  await v.request({ t: 'friendVisit', id: a.me.id }, 'entered');
  assert.equal(v.role, 'visitor');
  assert.equal(v.shop.id, a.shop.id);
  await v.request({ t: 'enter', shopId: (await real(v)).shops[0] }, 'entered');
  a.send({ t: 'friendCall', id: v.me.id, own: true });
  await v.wait(() => last(v, 'call'), 1000, 'call');
  assert.equal(last(v, 'call').join, null, 'no free seat, so only a visit');
  await a.act('listShop', { on: true });
  await v.request({ t: 'directory' }, 'directory');
  assert.ok(last(v, 'directory').list.some((s) => s.name === 'Main' && s.code === a.shop.visitCode));
  await a.act('listShop', { on: false });
  await v.request({ t: 'directory' }, 'directory');
  assert.equal(last(v, 'directory').list.length, 0);
  await a.request({ t: 'friendRemove', id: v.me.id }, 'friends');
  assert.equal((await real(v)).friends.length, 0);
});

test('up to four owners when the creator allows it', async () => {
  assert.match(await b.actError('seats', { n: 3 }), /creator/);
  await assert.rejects(v.request({ t: 'join', code: a.shop.inviteCode }, 'entered'), /two owners/);
  await a.act('seats', { n: 3 });
  await v.request({ t: 'join', code: a.shop.inviteCode }, 'entered');
  await a.wait(() => a.shop.members.length === 3, 1000, 'three owners');
  await v.act('invite', { type: 'trade', to: b.me.id });
  await b.wait(() => b.shop.activity && b.shop.activity.to === b.me.id, 1000, 'invite goes to the chosen person');
  await b.act('respond', { accept: false });
  await a.act('removePartner', { id: v.me.id });
  await a.wait(() => a.shop.members.length === 2 && a.shop.members.some((m) => m.id === b.me.id), 1000, 'only the chosen one left');
});

test('market, auctions, offers, graded cards and goals survive a restart; payments in flight arrive', async () => {
  await setCards(a, { 'ember-24': 2, 'ember-5': 1 });
  await a.act('auction', { card: 'ember-24', start: 5, minutes: 480 }); noBots();
  await a.act('offer', { give: [{ card: 'ember-5' }], want: ['tide-9'] });
  await a.act('gradeSend', { card: 'ember-24', tier: 'slow' });
  const money = roomOf(a).s.money;
  app.hub.economy.drain = async () => {}; // stop before the money is delivered
  app.hub.economy.credit({ shop: a.shop.id, player: a.me.id, money: 77 });
  await app.hub.flush();
  const pressure = { ...app.hub.economy.w.pressure }, ach = (await real(a)).ach;
  await app.close();
  app = await start(env);
  app.hub.economy.stockHouse = () => {};
  for (const p of [a, b]) { p.port = app.port; await p.connect(); await p.request({ t: 'hello', token: p.token }, 'welcome'); await p.request({ t: 'enter', shopId: b.shop.id }, 'entered'); }
  assert.equal(a.shop.money, money + 77);
  assert.equal(app.hub.economy.w.credits.length, 0);
  assert.equal((await lots(a)).filter((l) => l.mine).length, 1);
  assert.equal((await offers(a)).filter((o) => o.mine).length, 1);
  assert.equal(a.me.grading.length, 1);
  assert.deepEqual(a.me.goals.ach, ach);
  assert.deepEqual(Object.keys(app.hub.economy.w.pressure).sort(), Object.keys(pressure).sort());
  assert.equal(a.shop.style.floor, 'tiles');
});

test('a save from the old version loads and gets the new things', async () => {
  const d2 = fs.mkdtempSync(path.join(os.tmpdir(), 'foil-old-')), store = new SqliteStore(d2);
  const player = { id: 'p1', name: 'Old', look: {}, shops: ['s1'], cards: { 'ember-24': 1, 'tide-3*': 2 }, favs: {}, wins: { pulloff: 0, tourney: 0 }, stats: { packs: 12, trades: 0, rung: 3, restocked: 0 }, best: 'ember-24', createdAt: 1 };
  const shop = { id: 's1', name: 'Old Shop', inviteCode: '123456', visitCode: 'VABCDE', owner: 'p1', members: ['p1'], money: 777, xp: 100, open: false, day: 4, today: { revenue: 0, served: 0, lost: 0 }, rep: 60, expansion: 0, upgrades: { register: 0, shelves: 0, display: 0, delivery: 0, lighting: 0 }, employees: { cashier: false, stocker: false, promoter: false }, fixtures: [{ id: 'f1', type: 'shelf', x: 6, y: 4, product: 'pack_ember', count: 5 }], storage: { pack_ember: 4 }, deliveries: [], prices: { pack_ember: 13, pack_tide: 21, pack_star: 32, sleeves: 6, deckbox: 11, playmat: 24, plush: 30 }, display: [{ id: 'd1', card: 'ember-20', price: 9, by: 'p1' }], reveals: [{ id: 'r1', type: 'solo', set: 'ember', owners: ['p1'], n: 5, idx: 1, cards: { p1: ['ember-1', 'ember-2', 'ember-3', 'ember-11', 'ember-18'] }, nextAt: 0 }], challenges: [], trophies: [], log: [], likes: [] };
  const token = 'A'.repeat(32), sha = require('crypto').createHash('sha256').update(token).digest('hex');
  await store.setMany([['player:p1', JSON.stringify(player)], ['shop:s1', JSON.stringify(shop)], ['token:' + sha, JSON.stringify({ player: 'p1' })]]);
  store.close();
  const app2 = await start({ ...env, DATA_DIR: d2 }), o = new Player(app2.port);
  await o.connect(); await o.request({ t: 'hello', token }, 'welcome'); await o.request({ t: 'enter', shopId: 's1' }, 'entered');
  assert.equal(o.shop.money, 777);
  assert.equal(o.shop.prices.pack_ember, 13);
  assert.equal(o.shop.prices.pack_neon, 57);
  assert.deepEqual(o.me.cards, { 'ember-24': 1, 'tide-3*': 2 });
  await o.act('flip', { id: 'r1', all: true });
  await o.act('unlist', { id: 'd1' });
  await o.wait(() => o.me.cards['ember-20'] === 1 && o.me.cards['ember-18'] === 1, 1000, 'old opening and display work');
  await o.act('claimAch', { id: 'packs' });
  o.close(); await app2.close(); fs.rmSync(d2, { recursive: true, force: true });
});
