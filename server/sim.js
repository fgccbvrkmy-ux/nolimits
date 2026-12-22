'use strict';
// Customers, employees, deliveries. Runs only while at least one person is in the shop.
const C = require('../shared/catalog.js');
const W = require('../shared/world.js');
const { rand, pick, uid, fail } = require('./model.js');
const P = require('./progress.js');
const G = require('./goals.js');

const WALK = 1.9;
const kindOf = (c) => C.PEOPLE[c.kind] || C.PEOPLE.regular;
const NAMES = ['Mia', 'Ben', 'Lea', 'Noah', 'Zoe', 'Finn', 'Ida', 'Theo', 'Nia', 'Omar', 'Yuki', 'Ruben', 'Elif', 'Jonas', 'Ada', 'Kofi'];

const reservedOnShelf = (room, id) => room.customers.reduce((n, c) => n + c.basket.reduce((m, i) => m + (i.fixtureId === id ? i.qty : 0), 0), 0);
const isReservedCard = (room, id) => room.customers.some((c) => c.basket.some((i) => i.displayId === id));
const inside = (room) => room.customers.filter((c) => c.state !== 'leave').length;
const queued = (room) => room.customers.filter((c) => c.state === 'queue').sort((a, b) => a.queuedAt - b.queuedAt);

// Who is serving this customer right now, if anyone. A claim ends when its owner leaves or after 90 seconds.
const claimedBy = (room, c) => (c.claim && room.conns && room.conns.has(c.claim.by) && Date.now() - c.claim.at < 90000 ? c.claim.by : null);

function appeal(s) {
  const decor = Math.min(150, s.fixtures.reduce((n, f) => n + (f.type === 'decor' ? C.DECOR[f.kind].appeal : 0), 0));
  return (0.5 + s.rep / 100) * (1 + decor / 150 + s.upgrades.lighting * 0.15 + (s.employees.promoter ? 0.35 : 0) + (s.hype > Date.now() ? 0.9 : 0) + (C.levelFor(s.xp) - 1) * 0.05);
}

function walkTo(room, c, goal) {
  c.goal = goal;
  let path = null;
  if (goal.type === 'shelf') {
    const f = room.s.fixtures.find((x) => x.id === goal.id);
    if (f) path = W.approach(room.grid, c.x, c.y, W.rectOf(f));
  } else path = W.pathTo(room.grid, c.x, c.y, goal.x, goal.y);
  c.path = path || [];
  return !!path;
}

function say(c, text, seconds = 3) { c.bubble = text; c.bubbleUntil = Date.now() + seconds * 1000; }

const streetEnd = (room, side) => (side < 0 ? -W.STREET.spawn : W.size(room.s).H + W.STREET.spawn);
const stinking = (room) => room.customers.filter((c) => c.smell > 0 && c.x > 0 && c.state !== 'leave');

function leaveShop(room, c, text) {
  if (text) say(c, text);
  c.state = 'leave';
  c.basket = [];
  c.wish = null;
  const away = [c.lane, streetEnd(room, c.side)];
  if (c.x < 0) c.path = [away];
  else {
    walkTo(room, c, { type: 'spot', x: W.DOOR.x + 0.5, y: W.DOOR.y + 0.5 });
    c.path.push(W.INSIDE, W.OUTSIDE, [c.lane, W.OUTSIDE[1]], away);
  }
  room.touch('queue');
}

// Customers come walking down the pavement from one end of the street or the other.
function whoComes(room) {
  const s = room.s, lv = C.levelFor(s.xp);
  // The first day stays simple: regular people only.
  if (s.day < 2 && !room.anyone) return 'regular';
  const list = Object.entries(C.PEOPLE).filter(([k, p]) => (p.level || 1) <= lv && (k !== 'thief' || (!room.noThieves && !room.customers.some((c) => c.kind === 'thief'))));
  let r = rand(list.reduce((n, [, p]) => n + p.w, 0));
  for (const [k, p] of list) { if (r < p.w) return k; r -= p.w; }
  return 'regular';
}
function spawn(room, kind = whoComes(room)) {
  const who = C.PEOPLE[kind], side = rand(2) ? 1 : -1, lane = -0.8 - rand(100) / 100;
  const c = { id: uid(), name: pick(NAMES), tint: rand(8), x: lane, y: streetEnd(room, side), side, lane, basket: [], wish: null, state: 'arrive', timer: 0, visits: who.visits || 1 + (rand(100) < 45 ? 1 : 0), kind, moving: false, smell: 0, gag: 0 };
  c.path = [[lane, W.OUTSIDE[1] + side * 1.2], W.OUTSIDE, W.INSIDE];
  // Every so often one of them has not had a shower in a while.
  room.sinceStinker = (room.sinceStinker ?? 2) + 1;
  if (kind !== 'thief' && room.customers.filter((x) => x.smell > 0).length < 2 && (room.sinceStinker >= 7 || (room.sinceStinker >= 5 && rand(100) < 40))) {
    room.sinceStinker = 0;
    c.smell = 100;
    c.kind = 'regular';
    c.linger = 4;
  }
  room.customers.push(c);
  return c;
}

// Through the door: what did they come for?
function enter(room, c) {
  const s = room.s;
  if (!s.open) return leaveShop(room, c, 'Oh, closed…');
  c.state = 'walk';
  if (c.smell > 0) {
    room.event('🤢 A smelly customer walked in. Spray them before the others leave!', 'bad');
    return wander(room, c);
  }
  if (stinking(room).length && rand(100) < 35) {
    s.rep = Math.max(0, s.rep - 0.5); s.today.lost++; room.touch('rep', 'today');
    return leaveShop(room, c, 'Phew! No thanks 🤢');
  }
  errand(room, c);
}

function errand(room, c) {
  const s = room.s, roll = rand(100), who = kindOf(c), wish = who.wish ?? 12, single = who.single ?? 28;
  if (c.kind === 'thief') return nextShelf(room, c);
  if (roll < wish && c.smell <= 0) {
    const rarity = pick(c.kind === 'collector' ? ['r', 'h', 'h', 'l', 'l', 'a'] : c.kind === 'rich' ? ['h', 'l', 'a'] : ['u', 'u', 'r', 'r', 'h']);
    const element = rand(100) < 50 ? pick(Object.keys(C.ELEMENTS)) : null;
    const base = { u: 4, r: 11, h: 32, l: 125, a: 220 }[rarity];
    c.wish = { rarity, element, offer: Math.round(base * (1 + rand(60) / 100) * (element ? 1.3 : 1)) };
    say(c, 'Looking for a card!', 4);
    joinQueue(room, c);
    return;
  }
  const wantsSingle = s.display.length && roll < wish + single;
  if (wantsSingle) { toCards(room, c); }
  else nextShelf(room, c);
}

// Off to look at the cards: at the counter display or at one of the glass cabinets.
function toCards(room, c) {
  c.intent = 'single';
  c.state = 'walk';
  const places = [...new Set(room.s.display.filter((d) => !isReservedCard(room, d.id)).map((d) => d.at || ''))];
  c.case = places.length ? pick(places) : '';
  if (c.case && walkTo(room, c, { type: 'shelf', id: c.case })) return;
  c.case = '';
  walkTo(room, c, { type: 'spot', x: 5 + rand(2) + 0.5, y: 1.5 });
}

// A smelly one drifts about, usually right up to other people.
function wander(room, c) {
  c.intent = 'wander';
  c.state = 'walk';
  const others = room.customers.filter((x) => x !== c && x.x > 0 && x.state !== 'leave' && x.smell <= 0);
  const { W: width, H } = W.size(room.s);
  for (let tries = 0; tries < 12; tries++) {
    const at = others.length && tries < 3 ? pick(others) : { x: 1 + rand(Math.min(width - 2, 8)), y: 2 + rand(H - 3) };
    if (!W.solidAt(room.grid, Math.floor(at.x), Math.floor(at.y)) && walkTo(room, c, { type: 'spot', x: Math.floor(at.x) + 0.5, y: Math.floor(at.y) + 0.5 })) return;
  }
}

// Deodorant: three good puffs and they are bearable again.
function spray(room, me, id) {
  const s = room.s, c = room.customers.find((x) => x.id === id), l = room.live.get(me.id);
  if (!c || !(c.smell > 0)) return;
  if (!l || (l.x < 0) !== (c.x < 0) || Math.hypot(l.x - c.x, l.y - c.y) > 2.6) fail('Get closer to spray');
  if (Date.now() - (l.sprayAt || 0) < 180) return;
  l.sprayAt = Date.now();
  c.smell = Math.max(0, c.smell - 34);
  room.animate(me.id, 'spray');
  if (c.smell) return say(c, c.smell > 40 ? 'Hey!' : 'Cough…', 1.5);
  say(c, 'Ahh, fresh! 😌', 3);
  s.rep = Math.min(100, s.rep + 1);
  room.touch('rep');
  P.addXp(room, 3);
  G.track(room.hub, me, 'sprayed');
  room.event(`🧴 ${me.name} freshened up ${c.name}`, 'good', me.id);
}

function nextShelf(room, c) {
  c.intent = 'shelf';
  const who = kindOf(c);
  let stocked = room.s.fixtures.filter((f) => f.type === 'shelf' && f.product && f.count - reservedOnShelf(room, f.id) > 0 && !c.basket.some((i) => i.fixtureId === f.id));
  // Everyone has their favourites, and children only look at what they can afford.
  if (who.max) stocked = stocked.filter((f) => room.s.prices[f.product] <= who.max);
  const loved = who.likes ? stocked.filter((f) => who.likes.includes(f.product)) : [];
  if (loved.length) stocked = loved;
  if (!stocked.length) {
    if (c.basket.length) return joinQueue(room, c);
    room.s.rep = Math.max(0, room.s.rep - 1); room.s.today.lost++; room.touch('rep', 'today');
    return leaveShop(room, c, 'Empty shelves…');
  }
  c.state = 'walk';
  if (!walkTo(room, c, { type: 'shelf', id: pick(stocked).id })) leaveShop(room, c);
}

// How likely a customer is to accept a price compared with market value.
const accepts = (price, market, tol = 1) => { const top = market * tol; return rand(1000) < 1000 * (price <= top ? 0.97 : Math.max(0, 1 - (price / top - 1) * 1.6)); };

function decide(room, c) {
  const s = room.s, who = kindOf(c);
  if (c.intent === 'wander') {
    if (--c.linger > 0) return wander(room, c);
    return errand(room, c);
  }
  if (c.intent === 'single') {
    const free = s.display.filter((d) => !isReservedCard(room, d.id) && (d.at || '') === (c.case || ''));
    if (!free.length) return nextShelf(room, c);
    // Collectors and big spenders go for the best piece, others for whatever catches their eye.
    const d = c.kind === 'collector' || c.kind === 'rich' ? free.reduce((a, x) => (C.slabPrice(x.card, x.grade) > C.slabPrice(a.card, a.grade) ? x : a)) : pick(free);
    if (accepts(d.price, C.slabPrice(d.card, d.grade), who.tol)) {
      c.basket.push({ displayId: d.id, card: d.card, grade: d.grade, qty: 1, price: d.price, label: C.card(d.card).name + (d.grade ? ` (${d.grade})` : '') });
      say(c, `I want ${C.card(d.card).name}!`);
      return joinQueue(room, c);
    }
    say(c, 'Too pricey for that card');
    return nextShelf(room, c);
  }
  const f = s.fixtures.find((x) => x.id === c.goal.id);
  const available = f && f.product ? f.count - reservedOnShelf(room, f.id) : 0;
  if (c.kind === 'thief') return available > 0 ? grab(room, c, f, available) : leaveShop(room, c, 'Just looking…');
  if (available > 0) {
    const prod = C.PRODUCTS[f.product], price = s.prices[f.product];
    if (accepts(price, C.demand(f.product), who.tol)) {
      const qty = Math.min(available, who.qty ? 1 + rand(who.qty) : 1 + (rand(100) < 35 ? 1 + rand(2) : 0));
      c.basket.push({ fixtureId: f.id, product: f.product, qty, price, label: prod.name });
      room.touch('queue');
    } else {
      s.rep = Math.max(0, s.rep - 0.5); room.touch('rep');
      say(c, 'Too pricey!');
      if (!c.basket.length) return leaveShop(room, c);
    }
  }
  c.visits--;
  if (c.visits > 0) return nextShelf(room, c);
  if (c.basket.length) return joinQueue(room, c);
  leaveShop(room, c, 'Just looking');
}

// Shoplifters: they grab something, look innocent and make for the door.
function grab(room, c, f, available) {
  const prod = C.PRODUCTS[f.product];
  c.basket = [{ fixtureId: f.id, product: f.product, qty: Math.min(available, 2 + rand(3)), price: 0, label: prod.name }];
  c.state = 'flee';
  say(c, '…', 2);
  runAway(room, c);
  room.event(`🥷 A shoplifter is making off with ${prod.name}! Tap them, quick!`, 'bad');
}
function runAway(room, c) {
  const away = [c.lane, streetEnd(room, c.side)];
  if (c.x < 0) c.path = [away];
  else { walkTo(room, c, { type: 'spot', x: W.DOOR.x + 0.5, y: W.DOOR.y + 0.5 }); c.path.push(W.INSIDE, W.OUTSIDE, [c.lane, W.OUTSIDE[1]], away); }
}
function catchThief(room, me, id) {
  const c = room.customers.find((x) => x.id === id), l = room.live.get(me.id);
  if (!c || c.state !== 'flee') fail('They got away');
  if (!l || Math.hypot(l.x - c.x, l.y - c.y) > 2.4) fail('Get closer to catch them');
  const n = c.basket.reduce((a, i) => a + i.qty, 0), label = c.basket[0].label;
  c.basket = [];
  room.s.money += 15;
  room.s.rep = Math.min(100, room.s.rep + 2);
  room.touch('money', 'rep');
  room.animate(me.id, 'cheer');
  P.addXp(room, 8);
  G.track(room.hub, me, 'caught');
  room.event(`🕵️ ${me.name} caught the shoplifter: ${n}× ${label} saved (+$15)`, 'good');
  leaveShop(room, c, 'Okay, okay! Sorry…');
}

function joinQueue(room, c) {
  c.state = 'queue';
  // Hagglers name their price at the register.
  const sum = total(c);
  if (kindOf(c).haggle && !c.wish && sum >= 5) c.haggle = { offer: Math.max(1, Math.round(sum * (0.68 + rand(18) / 100))) };
  c.queuedAt = Date.now() + Math.random();
  c.maxPatience = Math.round((60 + room.s.upgrades.register * 10) * (kindOf(c).patience || 1));
  c.patience = c.maxPatience;
  c.spot = -1;
  room.touch('queue');
}

const full = (c) => c.basket.reduce((n, i) => n + i.price * i.qty, 0);
const total = (c) => c.deal || full(c);
// Answer a haggler: yes, meet in the middle, or no.
function haggle(room, me, c, answer) {
  const sum = full(c), h = c.haggle;
  c.haggle = null;
  room.touch('queue');
  G.track(room.hub, me, 'haggled');
  if (answer === 'yes') { c.deal = h.offer; room.s.rep = Math.min(100, room.s.rep + 1); room.touch('rep'); say(c, 'Deal! 🤝'); return 'yes'; }
  const middle = Math.round((sum + h.offer) / 2), luck = rand(100);
  if (answer === 'middle' ? luck < 75 : luck < 45) { c.deal = answer === 'middle' ? middle : sum; say(c, answer === 'middle' ? 'Fair enough!' : 'Fine, full price…'); return 'yes'; }
  room.s.rep = Math.max(0, room.s.rep - 0.5); room.s.today.lost++; room.touch('rep', 'today');
  leaveShop(room, c, 'Then I will leave!');
  return 'left';
}

// Take payment from a queued customer. by = player id, or null for the cashier.
function checkout(room, c, by, extra = 0) {
  const s = room.s, who = kindOf(c), me = by && room.members.get(by);
  let singles = 0;
  for (const item of c.basket) {
    if (item.displayId) { singles++; const hub = room.hub; if (hub && hub.economy) hub.economy.push(item.card, -0.4); }
    if (item.fixtureId) {
      const f = s.fixtures.find((x) => x.id === item.fixtureId);
      if (f) f.count -= item.qty;
    } else s.display = s.display.filter((d) => d.id !== item.displayId);
  }
  const sum = total(c) + extra;
  const tip = Math.round(sum * (0.05 * s.upgrades.register + (who.tip || 0) / 100));
  const units = c.basket.reduce((n, i) => n + i.qty, 0);
  s.money += sum + tip;
  s.today.revenue += sum + tip;
  s.today.served++;
  s.rep = Math.min(100, s.rep + 0.8);
  room.touch('money', 'today', 'rep', 'fixtures', 'display', 'queue');
  P.addXp(room, 4 + units * 2);
  P.bump(room, 'serve', 1);
  P.bump(room, 'revenue', sum + tip);
  if (by) P.bump(room, 'teamring', 1, by);
  if (me) { G.track(room.hub, me, 'earned', sum + tip); if (singles || extra) G.track(room.hub, me, 'sold', singles + (extra ? 1 : 0)); }
  if (c.kind === 'streamer') { s.hype = Date.now() + 120000; room.touch('hype'); room.event('🎥 The streamer loved it! Fans are on their way for two minutes.', 'win'); }
  leaveShop(room, c, 'Thanks! 😊');
  return sum + tip;
}

// Customers holding items from a shelf put them back (shelf changed or removed).
function dropShelf(room, fixtureId) {
  for (const c of room.customers) {
    if (c.state === 'leave') continue;
    const before = c.basket.length;
    c.basket = c.basket.filter((i) => i.fixtureId !== fixtureId);
    if (c.basket.length !== before) { c.deal = null; c.haggle = null; }
    if (before && !c.basket.length && c.state === 'flee') { leaveShop(room, c); continue; }
    if (before && !c.basket.length && c.state === 'queue') leaveShop(room, c, 'Oh, it is gone?');
  }
  room.touch('queue');
}

function layoutChanged(room) {
  room.grid = W.grid(room.s);
  for (const c of room.customers) {
    // People still out on the pavement are not affected by the furniture.
    if (c.state === 'arrive' || c.x < 0.5) continue;
    if (W.blocked(room.grid, c.x, c.y)) { c.x = W.INSIDE[0]; c.y = W.INSIDE[1]; }
    if (c.state === 'leave') leaveShop(room, c);
    else if (c.state === 'flee') runAway(room, c);
    else if (c.goal && c.path.length && !walkTo(room, c, c.goal)) leaveShop(room, c);
  }
}

function moveAlong(body, dt, speed) {
  body.moving = false;
  let left = speed * dt;
  while (left > 0 && body.path && body.path.length) {
    const [tx, ty] = body.path[0], d = Math.hypot(tx - body.x, ty - body.y);
    if (d <= left) { body.x = tx; body.y = ty; left -= d; body.path.shift(); }
    else { body.x += (tx - body.x) / d * left; body.y += (ty - body.y) / d * left; left = 0; }
    body.moving = true;
  }
}

function tickCustomers(room, now, dt) {
  const s = room.s;
  if (s.open) {
    room.spawnIn = (room.spawnIn ?? 2) - dt;
    if (room.spawnIn <= 0) {
      room.spawnIn = (7 / appeal(s)) * (0.6 + Math.random() * 0.8);
      if (inside(room) < 5 + s.expansion * 2 && room.customers.length < 20) spawn(room);
    }
  }
  const line = queued(room), smelly = stinking(room);
  for (const c of room.customers) {
    if (c.bubble && now > c.bubbleUntil) c.bubble = null;
    moveAlong(c, dt, c.state === 'flee' ? (c.x > 0 ? 1.25 : 2.1) : WALK * (kindOf(c).speed || 1));
    // Whoever stands too close to a smelly one for too long gives up. Someone being served stays.
    if (c.smell <= 0 && c.x > 0 && c.state !== 'flee' && c.state !== 'leave' && c.state !== 'arrive' && !claimedBy(room, c)) {
      const close = smelly.some((x) => Math.hypot(x.x - c.x, x.y - c.y) < 1.7);
      c.gag = close ? c.gag + dt : Math.max(0, c.gag - dt);
      if (close && c.gag > 0.5 && !c.bubble) say(c, '🤢 What is that smell?', 2);
      if (c.gag > 3.5) {
        s.rep = Math.max(0, s.rep - 1); s.today.lost++; room.touch('rep', 'today');
        leaveShop(room, c, 'I am out of here! 🤮');
        continue;
      }
    }
    if (c.state === 'flee' && !c.path.length) {
      // Out of sight with the goods.
      for (const item of c.basket) { const f = s.fixtures.find((x) => x.id === item.fixtureId); if (f) f.count = Math.max(0, f.count - item.qty); }
      const lost = c.basket.reduce((n, i) => n + i.qty, 0);
      if (lost) room.event(`🥷 The shoplifter got away with ${lost}× ${c.basket[0].label}`, 'bad');
      c.basket = []; c.state = 'leave'; room.touch('fixtures');
      continue;
    }
    if (c.state === 'arrive') { if (!c.path.length) enter(room, c); }
    else if (c.state === 'walk' && !c.path.length) {
      c.state = 'look';
      c.timer = 1.2 + Math.random() * 2;
    } else if (c.state === 'look') {
      c.timer -= dt;
      if (c.timer <= 0) decide(room, c);
    } else if (c.state === 'queue') {
      const spot = Math.min(line.indexOf(c), W.QUEUE.length - 1);
      if (spot >= 0 && spot !== c.spot) { c.spot = spot; walkTo(room, c, { type: 'spot', x: W.QUEUE[spot][0], y: W.QUEUE[spot][1] }); }
      if (!claimedBy(room, c)) c.patience -= dt;
      if (c.patience <= 0) {
        s.rep = Math.max(0, s.rep - 2); s.today.lost++; room.touch('rep', 'today');
        leaveShop(room, c, 'Too slow! 😠');
      }
    }
  }
  const before = room.customers.length;
  room.customers = room.customers.filter((c) => !(c.state === 'leave' && !c.path.length));
  if (before !== room.customers.length) room.touch('queue');
}

function unpack(room) {
  const s = room.s, arrived = s.deliveries.filter((d) => d.arrived);
  if (!arrived.length) return 0;
  let units = 0;
  for (const d of arrived) for (const [k, n] of Object.entries(d.items)) { s.storage[k] = (s.storage[k] || 0) + n; units += n; }
  s.deliveries = s.deliveries.filter((d) => !d.arrived);
  room.touch('storage', 'deliveries');
  return units;
}

function restock(room, f, by) {
  const s = room.s;
  if (!f.product) return 0;
  const cap = C.SHELF_CAPACITY[s.upgrades.shelves];
  const n = Math.min(cap - f.count, s.storage[f.product] || 0);
  if (n <= 0) return 0;
  s.storage[f.product] -= n;
  f.count += n;
  room.touch('storage', 'fixtures');
  P.bump(room, 'restock', n, by);
  return n;
}

function tickStaff(room, now, dt) {
  const s = room.s;
  if (s.open) {
    room.wageClock = (room.wageClock || 0) + dt;
    if (room.wageClock >= 60) {
      room.wageClock = 0;
      for (const role of Object.keys(C.STAFF)) {
        if (!s.employees[role]) continue;
        const wage = C.STAFF[role].wage;
        room.unpaid[role] = s.money < wage;
        if (room.unpaid[role]) room.event(`Not enough money to pay the ${C.STAFF[role].name}`, 'bad');
        else { s.money -= wage; room.touch('money'); }
      }
    }
  }
  const home = { cashier: W.CASHIER, stocker: [4.5, 7.5], promoter: [1.5, 7.5] };
  for (const role of Object.keys(C.STAFF)) {
    if (!s.employees[role]) { delete room.staff[role]; continue; }
    const e = room.staff[role] || (room.staff[role] = { role, x: home[role][0], y: home[role][1], path: [], wait: 3, moving: false, target: null });
    moveAlong(e, dt, 2.4);
    if (room.unpaid[role]) continue;
    e.wait -= dt;
    if (role === 'cashier' && e.wait <= 0) {
      const c = queued(room).find((x) => x.basket.length && !x.path.length && !claimedBy(room, x));
      if (c) { if (c.haggle) { c.deal = Math.round((full(c) + c.haggle.offer) / 2); c.haggle = null; } checkout(room, c, null); e.wait = 3.5 - s.upgrades.register * 0.8; e.busyUntil = now + 800; }
      else e.wait = 0.5;
    } else if (role === 'stocker' && !e.path.length) {
      if (e.target) {
        const f = s.fixtures.find((x) => x.id === e.target);
        e.target = null;
        if (f && W.distToRect(e.x, e.y, W.rectOf(f)) <= 1) { restock(room, f, null); e.busyUntil = now + 900; }
      } else if (e.wait <= 0) {
        e.wait = 4;
        if (unpack(room)) { e.busyUntil = now + 900; continue; }
        const cap = C.SHELF_CAPACITY[s.upgrades.shelves];
        const f = s.fixtures.find((x) => x.type === 'shelf' && x.product && x.count < cap / 2 && s.storage[x.product] > 0);
        if (f) { const path = W.approach(room.grid, e.x, e.y, W.rectOf(f)); if (path) { e.path = path; e.target = f.id; } }
      }
    }
  }
}

function tick(room, now, dt) {
  for (const d of room.s.deliveries) {
    if (!d.arrived && now >= d.readyAt) {
      d.arrived = true;
      room.touch('deliveries');
      room.event('📦 Delivery is here. Unpack it by the door.', 'good');
    }
  }
  tickCustomers(room, now, dt);
  tickStaff(room, now, dt);
}

const queueView = (room) => queued(room).map((c) => ({
  id: c.id, name: c.name, kind: c.kind || 'regular', total: total(c), wish: c.wish, haggle: c.haggle ? { offer: c.haggle.offer, full: full(c), middle: Math.round((full(c) + c.haggle.offer) / 2) } : null,
  items: c.basket.map((i) => ({ label: i.label, qty: i.qty, price: i.price, card: i.card, grade: i.grade })),
  left: Math.round(c.patience), max: c.maxPatience, claimedBy: claimedBy(room, c),
}));

module.exports = { tick, decide, joinQueue, spawn, spray, catchThief, haggle, say, grab, checkout, restock, unpack, dropShelf, layoutChanged, queued, queueView, isReservedCard, reservedOnShelf, claimedBy, appeal };
