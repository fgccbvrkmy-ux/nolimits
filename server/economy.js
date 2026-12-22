'use strict';
// Everything that is shared by all shops on this server: card prices, grading, the auction house and the trade board.
const crypto = require('crypto');
const C = require('../shared/catalog.js');
const { rand, pick, uid, fail, rollCard, rollGrade, addCard } = require('./model.js');
const G = require('./goals.js');

const has = (o, k) => typeof k === 'string' && Object.prototype.hasOwnProperty.call(o, k);
const int = (v, min, max, what) => { if (!Number.isInteger(v) || v < min || v > max) fail(`Invalid ${what}`); return v; };
const nameOf = (item) => `${C.card(item.card).name}${item.grade ? ` (grade ${item.grade})` : ''}`;
const priceOf = (item) => C.slabPrice(item.card, item.grade);
// Computer-run collectors. They are always marked as such, so nobody mistakes them for a player.
const BOTS = ['Viktor', 'Madame Rosa', 'Old Henrik', 'Juna', 'Professor Kauz', 'Tilda', 'Mister Grey', 'Baroness Ilse'];
const WEEK = 7 * 86400000;

/* ---------- cards and graded cards as one kind of thing ---------- */
// ref: { card: 'ember-3' } or { slab: 'id' }. Takes it out of the binder.
function takeItem(p, ref) {
  if (ref && has(ref, 'slab')) {
    const i = p.slabs.findIndex((s) => s.id === ref.slab);
    if (i < 0) fail('You do not have that graded card');
    return p.slabs.splice(i, 1)[0];
  }
  const key = ref && ref.card;
  if (typeof key !== 'string' || !C.card(key) || !(has(p.cards, key) && p.cards[key] > 0)) fail('You do not have that card');
  addCard(p, key, -1);
  return { card: key };
}
function giveItem(p, item) {
  if (item.grade) { p.slabs.push(item); (p.seen = p.seen || {})[C.baseOf(item.card)] = 1; }
  else addCard(p, item.card, 1);
}
const publicItem = (i) => (i.grade ? { card: i.card, grade: i.grade, subs: i.subs, cert: i.cert, id: i.id } : { card: i.card });

class Economy {
  constructor(hub) {
    this.hub = hub;
    this.dirty = false;
    this.w = { lots: [], offers: [], credits: [], pressure: {}, step: 0 };
    this.changed = { lots: true, offers: true };
    this.sentAt = 0;
    this.draining = null;
  }
  async load() {
    const saved = await this.hub.store.get('world');
    if (saved) Object.assign(this.w, saved);
    this.step(Date.now());
    // Payments that were still on their way when the server stopped.
    await this.drain();
  }
  touch(...what) { this.dirty = true; for (const k of what) this.changed[k] = true; }

  /* ---------- prices ---------- */
  step(now) {
    const step = C.stepAt(now);
    if (step === C.market.step && C.market.pressure === this.w.pressure) return false;
    // What players bought and sold wears off over an hour or so.
    const passed = Math.max(0, Math.min(500, step - (this.w.step || step)));
    if (passed) {
      for (const k of Object.keys(this.w.pressure)) { const v = this.w.pressure[k] * 0.95 ** passed; if (Math.abs(v) < 0.005) delete this.w.pressure[k]; else this.w.pressure[k] = Math.round(v * 1000) / 1000; }
      this.dirty = true;
    }
    this.w.step = step;
    C.setMarket(step, this.w.pressure);
    return true;
  }
  // Selling pushes a price down, buying pushes it up. Rare cards react more.
  push(key, n) {
    const c = C.card(key), k = C.baseOf(key), v = (this.w.pressure[k] || 0) + n * (0.006 + c.rank * 0.006);
    this.w.pressure[k] = Math.round(Math.max(-0.45, Math.min(0.45, v)) * 1000) / 1000;
    this.dirty = true;
    this.priceMoved = true;
  }
  marketMsg() { return { t: 'market', step: C.market.step, pressure: this.w.pressure, now: Date.now() }; }

  /* ---------- paying people who may not be here ---------- */
  // Money and cards go through this list, which is saved, so nothing is lost if the server stops in between.
  credit(c) { this.w.credits.push(c); this.dirty = true; }
  drain() {
    if (!this.draining) this.draining = this.deliver().finally(() => { this.draining = null; });
    return this.draining;
  }
  async deliver() {
    for (let i = 0; i < this.w.credits.length;) {
      const c = this.w.credits[i];
      let room = null, player = null;
      try {
        if (c.shop) room = await this.hub.getRoom(c.shop);
        if (c.player) player = await this.hub.getPlayer(c.player);
      } catch (e) { console.error('delivery waits', e.message); i++; continue; }
      // From here to the end of the loop nothing waits, so a save sees either all of it or none.
      this.w.credits.splice(i, 1);
      this.dirty = true;
      if (c.money && room) { room.s.money += c.money; room.touch('money'); if (c.log) room.log(c.log); }
      if (c.items && player) for (const item of c.items) giveItem(player, item);
      if (player) {
        if (c.track) G.track(this.hub, player, c.track);
        if (c.items) G.check(this.hub, player, 'unique');
        this.hub.touchPlayer(player);
      }
      if (c.text && c.player) this.hub.tell(c.player, c.text, c.kind || 'info');
    }
  }

  /* ---------- auctions ---------- */
  minBid(lot) { return lot.bid ? lot.bid + Math.max(1, Math.ceil(lot.bid * 0.05)) : lot.start; }
  lot(id) { return this.w.lots.find((l) => l.id === id) || fail('That auction has ended'); }

  createLot(shop, me, m) {
    const minutes = int(m.minutes, 1, 480, 'duration');
    if (!C.AUCTION.minutes.includes(minutes)) fail('Invalid duration');
    const start = int(m.start, 1, 99999, 'start price'), buyout = m.buyout ? int(m.buyout, 1, 999999, 'price') : 0;
    if (buyout && buyout <= start) fail('The instant price must be higher than the start price');
    if (this.w.lots.filter((l) => l.seller === me.id).length >= C.AUCTION.perPlayer) fail(`You can run ${C.AUCTION.perPlayer} auctions at a time`);
    const item = takeItem(me, m), now = Date.now();
    this.w.lots.push({ id: uid(), item, seller: me.id, shop: shop.s.id, by: me.name, start, buyout, bid: 0, bidder: null, n: 0, created: now, ends: now + minutes * 60000, bots: this.crowd(item, now, minutes * 60000, 0.62, 1.08) });
    this.touch('lots');
    G.track(this.hub, me, 'offers');
    this.hub.touchPlayer(me);
    shop.log(`${me.name} put ${nameOf(item)} up for auction`);
  }
  // Which collectors are interested, and how far each would go.
  crowd(item, now, span, lo, hi) {
    const value = priceOf(item), n = value < 4 ? 1 : 2 + rand(2), names = [...BOTS].sort(() => rand(2) - 0.5).slice(0, n);
    return names.map((name) => ({ name, max: Math.round(value * (lo + rand(1000) / 1000 * (hi - lo))), next: now + Math.round(span * (0.05 + rand(800) / 1000)) }));
  }
  place(lot, by, amount) {
    // The previous leader gets the money back at once.
    if (lot.bidder && !lot.bidder.bot) {
      this.credit({ shop: lot.bidder.shop, player: lot.bidder.id, money: lot.bid, text: `🔨 ${by.name} outbid you on ${nameOf(lot.item)} ($${amount}). Your $${lot.bid} are back.`, kind: 'bad' });
    }
    lot.bid = amount;
    lot.bidder = by;
    lot.n++;
    lot.last = [{ name: by.name, bot: !!by.bot, amount, at: Date.now() }, ...(lot.last || [])].slice(0, 6);
    // A bid in the last seconds gives everyone time to answer.
    if (lot.ends - Date.now() < C.AUCTION.snipe * 1000) lot.ends = Date.now() + C.AUCTION.snipe * 1000;
    this.touch('lots');
  }
  bid(shop, me, m) {
    const lot = this.lot(m.id), amount = int(m.amount, 1, 999999, 'bid');
    if (Date.now() >= lot.ends) fail('That auction has ended');
    if (lot.seller === me.id || lot.shop === shop.s.id) fail('This is your own shop’s auction');
    if (lot.bidder && lot.bidder.id === me.id) fail('You are already the highest bidder');
    if (lot.buyout && amount >= lot.buyout) return this.buyout(shop, me, m);
    if (amount < this.minBid(lot)) fail(`Bid at least $${this.minBid(lot)}`);
    if (shop.s.money < amount) fail(`Not enough money (need $${amount})`);
    shop.s.money -= amount;
    shop.touch('money');
    this.place(lot, { id: me.id, shop: shop.s.id, name: me.name }, amount);
    G.track(this.hub, me, 'bids');
    if (lot.seller) this.hub.tell(lot.seller, `🔨 ${me.name} bids $${amount} on your ${nameOf(lot.item)}`, 'good');
    // Collectors who are still interested think about it for a moment.
    for (const b of lot.bots) b.next = Math.max(b.next, Date.now() + 4000 + rand(14000));
  }
  buyout(shop, me, m) {
    const lot = this.lot(m.id);
    if (!lot.buyout) fail('This auction has no instant price');
    if (lot.seller === me.id || lot.shop === shop.s.id) fail('This is your own shop’s auction');
    if (lot.bid >= lot.buyout) fail('Bidding has passed the instant price');
    // Leading already: only the difference is due.
    const paid = lot.bidder && lot.bidder.id === me.id && lot.bidder.shop === shop.s.id ? lot.bid : 0;
    if (shop.s.money < lot.buyout - paid) fail(`Not enough money (need $${lot.buyout - paid})`);
    shop.s.money -= lot.buyout - paid;
    if (paid) lot.bidder = null;
    shop.touch('money');
    this.place(lot, { id: me.id, shop: shop.s.id, name: me.name }, lot.buyout);
    G.track(this.hub, me, 'bids');
    this.settle(lot);
  }
  cancelLot(shop, me, m) {
    const lot = this.lot(m.id);
    if (lot.seller !== me.id) fail('This is not your auction');
    if (lot.n) fail('Someone has bid already');
    this.w.lots = this.w.lots.filter((l) => l !== lot);
    this.touch('lots');
    giveItem(me, lot.item);
    this.hub.touchPlayer(me);
  }
  settle(lot) {
    this.w.lots = this.w.lots.filter((l) => l !== lot);
    this.touch('lots');
    const what = nameOf(lot.item), win = lot.bidder;
    if (win) this.push(lot.item.card, 1);
    if (win && !win.bot) this.credit({ player: win.id, items: [lot.item], track: 'won', text: `🎉 You won ${what} for $${lot.bid}!`, kind: 'win' });
    if (!lot.seller) return;
    if (!win) return this.credit({ player: lot.seller, items: [lot.item], text: `🔨 Nobody bid on ${what}. It is back in your binder.` });
    const money = lot.bid - Math.floor(lot.bid * C.AUCTION.cut);
    this.credit({ shop: lot.shop, player: lot.seller, money, track: 'auctioned', log: `Auction: ${what} sold to ${win.name} for $${lot.bid}`, text: `💰 ${win.name} bought your ${what} at auction: +$${money}`, kind: 'win' });
  }
  botsBid(lot, now, rush) {
    for (const b of lot.bots) {
      if (!rush && now < b.next) continue;
      b.next = now + 6000 + rand(26000);
      if (lot.bidder && lot.bidder.name === b.name && lot.bidder.bot) continue;
      const min = this.minBid(lot);
      if (min > b.max || (lot.buyout && min >= lot.buyout)) continue;
      const amount = Math.min(b.max, min + rand(Math.max(1, Math.ceil(min * 0.08))));
      const loser = lot.bidder;
      this.place(lot, { name: b.name, bot: true }, amount);
      if (lot.seller && (!loser || loser.bot)) this.hub.tell(lot.seller, `🔨 ${b.name} bids $${amount} on your ${nameOf(lot.item)}`, 'good');
      return true;
    }
    return false;
  }
  // Collectors also put cards up, so there is always something to bid on.
  stockHouse(now) {
    if (this.w.lots.filter((l) => !l.seller).length >= 6 || this.hub.online.size === 0 || now < (this.nextHouse || 0)) return;
    this.nextHouse = now + 15000 + rand(30000);
    const rarity = ['r', 'r', 'h', 'h', 'h', 'l', 'l', 'a', 'a', 's'][rand(10)], sets = Object.keys(C.SETS), graded = rand(100) < 35;
    const item = { card: rollCard(sets[Math.min(rand(sets.length), rand(sets.length))], rarity) };
    if (graded) Object.assign(item, slab(item.card, rollGrade()));
    const value = priceOf(item), span = (2 + rand(9)) * 60000;
    this.w.lots.push({ id: uid(), item, seller: null, shop: null, by: pick(BOTS), start: Math.max(1, Math.round(value * (0.35 + rand(30) / 100))), buyout: rand(100) < 50 ? Math.max(2, Math.round(value * 1.25)) : 0, bid: 0, bidder: null, n: 0, created: now, ends: now + span, bots: this.crowd(item, now, span, 0.45, 1.0) });
    for (const l of this.w.lots.slice(-1)) l.bots = l.bots.filter((b) => b.name !== l.by);
    this.touch('lots');
  }
  lotView(lot, id) {
    return { id: lot.id, item: publicItem(lot.item), by: lot.by, bot: !lot.seller, start: lot.start, buyout: lot.buyout, bid: lot.bid, min: this.minBid(lot), n: lot.n, ends: lot.ends, last: lot.last || [],
      leader: lot.bidder ? lot.bidder.name : null, mine: lot.seller === id, lead: !!lot.bidder && lot.bidder.id === id };
  }

  /* ---------- trade board: offers that wait until somebody takes them ---------- */
  createOffer(shop, me, m) {
    const give = Array.isArray(m.give) ? m.give : [], want = Array.isArray(m.want) ? m.want : [];
    const giveMoney = m.giveMoney ? int(m.giveMoney, 1, 99999, 'amount') : 0, wantMoney = m.wantMoney ? int(m.wantMoney, 1, 99999, 'amount') : 0;
    if (give.length > 6 || want.length > 6) fail('Up to 6 cards on each side');
    if (!give.length && !giveMoney) fail('Offer at least one card or some money');
    if (!want.length && !wantMoney) fail('Ask for at least one card or some money');
    if (!want.every((k) => typeof k === 'string' && C.card(k))) fail('Unknown card');
    if (giveMoney && wantMoney) fail('Money can only go one way');
    if (this.w.offers.filter((o) => o.owner === me.id).length >= 5) fail('You can have 5 offers at a time');
    if (shop.s.money < giveMoney) fail(`Not enough money (need $${giveMoney})`);
    // What you offer is set aside, so it is certain to be there when somebody accepts.
    const items = [];
    try { for (const ref of give) items.push(takeItem(me, ref)); }
    catch (e) { for (const i of items) giveItem(me, i); throw e; }
    if (giveMoney) { shop.s.money -= giveMoney; shop.touch('money'); }
    this.w.offers.push({ id: uid(), owner: me.id, by: me.name, shop: shop.s.id, give: items, giveMoney, want: want.slice(), wantMoney, at: Date.now() });
    this.touch('offers');
    G.track(this.hub, me, 'offers');
    this.hub.touchPlayer(me);
  }
  takeOffer(shop, me, m) {
    const o = this.w.offers.find((x) => x.id === m.id) || fail('That offer is gone');
    if (o.owner === me.id) fail('This is your own offer');
    if (o.wantMoney && o.shop === shop.s.id) fail('You share one till. Trade directly instead.');
    if (shop.s.money < o.wantMoney) fail(`Not enough money (need $${o.wantMoney})`);
    const paid = [];
    try { for (const k of o.want) paid.push(takeItem(me, { card: k })); }
    catch (e) { for (const i of paid) giveItem(me, i); fail('You do not have all the cards for this'); }
    this.w.offers = this.w.offers.filter((x) => x !== o);
    for (const i of o.give) giveItem(me, i);
    shop.s.money += o.giveMoney - o.wantMoney;
    shop.touch('money');
    this.credit({ player: o.owner, shop: o.shop, items: paid, money: o.wantMoney, track: 'trades', text: `🔁 ${me.name} took your trade offer!`, kind: 'win' });
    G.track(this.hub, me, 'trades');
    G.check(this.hub, me, 'unique');
    this.touch('offers');
    this.hub.tell(me.id, '🔁 Trade complete!', 'win');
  }
  dropOffer(o, text) {
    this.w.offers = this.w.offers.filter((x) => x !== o);
    this.credit({ player: o.owner, shop: o.shop, items: o.give, money: o.giveMoney, text });
    this.touch('offers');
  }
  cancelOffer(shop, me, m) {
    const o = this.w.offers.find((x) => x.id === m.id && x.owner === me.id) || fail('That offer is gone');
    this.dropOffer(o, '🔁 Offer withdrawn. Everything is back.');
  }
  offerView(o, id) { return { id: o.id, by: o.by, give: o.give.map(publicItem), giveMoney: o.giveMoney, want: o.want, wantMoney: o.wantMoney, mine: o.owner === id, at: o.at }; }

  /* ---------- grading ---------- */
  sendGrading(shop, me, m) {
    const tier = has(C.GRADING, m.tier) ? C.GRADING[m.tier] : fail('Unknown service');
    if (me.grading.length >= C.GRADING_MAX) fail(`Up to ${C.GRADING_MAX} cards can be away at a time`);
    if (shop.s.money < tier.cost) fail(`Not enough money (need $${tier.cost})`);
    const { card } = takeItem(me, { card: m.card });
    shop.s.money -= tier.cost;
    shop.touch('money');
    me.grading.push({ id: uid(), card, tier: m.tier, sentAt: Date.now(), readyAt: Date.now() + tier.seconds * 1000, ...rollGrade() });
    this.hub.touchPlayer(me);
  }
  openGrading(shop, me, m) {
    const g = me.grading.find((x) => x.id === m.id) || fail('That card is not here');
    if (Date.now() < g.readyAt) fail('The graders are not finished yet');
    if (me.slabs.length >= 300) fail('Your album is full of graded cards. Sell some first.');
    me.grading = me.grading.filter((x) => x !== g);
    const item = slab(g.card, g);
    giveItem(me, item);
    this.hub.touchPlayer(me);
    // The reveal starts first; the browser keeps messages back until it is over.
    const c = this.hub.online.get(me.id);
    if (c) c.send({ t: 'graded', slab: item, before: C.price(item.card), after: priceOf(item) });
    G.track(this.hub, me, 'graded');
    if (item.grade === 10) G.track(this.hub, me, 'tens');
    if (item.grade === 10) shop.event(`💎 ${me.name} got a perfect 10 for ${C.card(item.card).name}!`, 'rare', me.id);
  }

  /* ---------- clock ---------- */
  tick(now) {
    if (this.step(now) || (this.priceMoved && now - (this.pricedAt || 0) > 1000)) {
      this.priceMoved = false; this.pricedAt = now;
      const msg = this.marketMsg();
      for (const c of this.hub.online.values()) c.send(msg);
    }
    for (const lot of [...this.w.lots]) {
      if (now >= lot.ends) {
        // The server may have slept through the end. Then the collectors settle it among themselves first.
        if (now - lot.ends > 20000 && (!lot.bidder || lot.bidder.bot)) for (let i = 0; i < 40 && this.botsBid(lot, now, true); i++);
        this.settle(lot);
      } else this.botsBid(lot, now, false);
    }
    this.stockHouse(now);
    for (const o of [...this.w.offers]) if (now - o.at > WEEK) this.dropOffer(o, '🔁 Your trade offer ran out after a week. Everything is back.');
    if (this.w.credits.length) this.drain().catch((e) => console.error('drain', e.message));
    // Graders report back.
    for (const c of this.hub.online.values()) for (const g of (c.player && c.player.grading) || []) if (!g.told && now >= g.readyAt) { g.told = true; this.hub.touchPlayer(c.player); c.send({ t: 'event', text: `🔬 ${C.card(g.card).name} is back from grading. Open it!`, kind: 'graded' }); }
    if (now - (this.dayAt || 0) > 20000) { this.dayAt = now; for (const c of this.hub.online.values()) if (c.player) G.daily(this.hub, c.player); }
    if (now - this.sentAt > 400) {
      this.sentAt = now;
      for (const view of ['lots', 'offers']) {
        if (!this.changed[view]) continue;
        this.changed[view] = false;
        for (const c of this.hub.online.values()) if (c.browsing === view) this.sendView(c, view);
      }
    }
  }
  sendView(conn, view) {
    const id = conn.player.id;
    if (view === 'lots') conn.send({ t: 'lots', now: Date.now(), list: this.w.lots.map((l) => this.lotView(l, id)).sort((a, b) => a.ends - b.ends).slice(0, 80) });
    else conn.send({ t: 'offers', now: Date.now(), list: this.w.offers.map((o) => this.offerView(o, id)).sort((a, b) => b.at - a.at).slice(0, 80) });
  }
}

const slab = (card, { grade, subs }) => ({ id: uid(), card, grade, subs, cert: String(crypto.randomInt(10000000, 100000000)), at: Date.now() });

module.exports = { Economy, takeItem, giveItem, publicItem, priceOf, nameOf, slab };
