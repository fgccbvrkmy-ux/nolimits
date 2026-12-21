'use strict';
// Every change a player can make. Each one is validated here; the browser only asks.
const C = require('../shared/catalog.js');
const W = require('../shared/world.js');
const { uid, fail, clean, addCard } = require('./model.js');
const P = require('./progress.js');
const sim = require('./sim.js');
const act = require('./activities.js');

const money = (room, cost) => {
  if (room.s.money < cost) fail(`Not enough money (need $${cost})`);
  room.s.money -= cost;
  room.touch('money');
};
const int = (v, min, max, what = 'number') => { if (!Number.isInteger(v) || v < min || v > max) fail(`Invalid ${what}`); return v; };
const has = (obj, k) => typeof k === 'string' && Object.prototype.hasOwnProperty.call(obj, k);
const unlocked = (room, level, what) => { if (C.levelFor(room.s.xp) < level) fail(`${what} unlocks at shop level ${level}`); };
const fixture = (room, id, type) => room.s.fixtures.find((f) => f.id === id && (!type || f.type === type)) || fail('That is not there any more');
function near(room, me, rect) {
  const l = room.live.get(me.id);
  if (l && l.x < 0) fail('Go inside the shop first');
  if (!l || W.distToRect(l.x, l.y, rect) > W.REACH) fail('Walk closer first');
}
function ownCard(me, key) {
  const c = C.card(key);
  if (!c || !(me.cards[key] > 0)) fail('You do not have that card');
  return c;
}

const owner = {
  setOpen(room, me, m) {
    const s = room.s, open = !!m.open;
    if (s.open === open) return;
    s.open = open;
    if (open) { s.today = { revenue: 0, served: 0, lost: 0 }; room.spawnIn = 1.5; room.log(`${me.name} opened the shop (day ${s.day})`); }
    else { room.log(`Day ${s.day} closed: $${s.today.revenue} from ${s.today.served} customers`); s.day++; }
    room.event(open ? `🟢 ${me.name} opened the shop` : `🔴 ${me.name} closed the shop`, 'info');
    room.touch('open', 'day', 'today');
  },
  order(room, me, m) {
    if (!has(C.PRODUCTS, m.product)) fail('Unknown product');
    const prod = C.PRODUCTS[m.product], qty = int(m.qty, 1, 5, 'quantity');
    unlocked(room, prod.level, prod.name);
    if (room.s.deliveries.length >= 8) fail('Unpack some deliveries first');
    money(room, prod.cost * qty);
    room.s.deliveries.push({ id: uid(), items: { [m.product]: prod.per * qty }, readyAt: Date.now() + C.DELIVERY_SECONDS[room.s.upgrades.delivery] * 1000, arrived: false });
    room.touch('deliveries');
    room.log(`${me.name} ordered ${qty}× ${prod.name} ${prod.unit} ($${prod.cost * qty})`);
    room.event(`🚚 ${me.name} ordered ${prod.name} (−$${prod.cost * qty})`, 'info', me.id);
  },
  unpack(room, me) {
    near(room, me, W.DELIVERY);
    const units = sim.unpack(room);
    if (!units) fail('Nothing to unpack yet');
    room.animate(me.id, 'work');
    room.event(`📦 ${me.name} unpacked ${units} items`, 'info', me.id);
  },
  restock(room, me, m) {
    const f = fixture(room, m.fixture, 'shelf');
    near(room, me, W.rectOf(f));
    if (!f.product) fail('Choose a product for this shelf first');
    const n = sim.restock(room, f, me.id);
    if (!n) fail(f.count >= C.SHELF_CAPACITY[room.s.upgrades.shelves] ? 'This shelf is full' : 'None left in storage. Order more.');
    me.stats.restocked += n;
    room.markPlayer(me);
    room.animate(me.id, 'work');
    P.addXp(room, 1);
  },
  assign(room, me, m) {
    const s = room.s, f = fixture(room, m.fixture, 'shelf');
    near(room, me, W.rectOf(f));
    if (!has(C.PRODUCTS, m.product)) fail('Unknown product');
    unlocked(room, C.PRODUCTS[m.product].level, C.PRODUCTS[m.product].name);
    if (f.product !== m.product) {
      sim.dropShelf(room, f.id);
      if (f.product && f.count) s.storage[f.product] = (s.storage[f.product] || 0) + f.count;
      f.product = m.product;
      f.count = 0;
    }
    sim.restock(room, f, me.id);
    room.animate(me.id, 'work');
    room.touch('fixtures', 'storage');
  },
  // Put a single item from a carton onto a shelf by hand.
  stock(room, me, m) {
    const s = room.s, f = fixture(room, m.fixture, 'shelf');
    near(room, me, W.rectOf(f));
    if (!has(C.PRODUCTS, m.product)) fail('Unknown product');
    const prod = C.PRODUCTS[m.product];
    unlocked(room, prod.level, prod.name);
    if (f.product !== m.product) {
      if (f.count) fail(`That shelf still holds ${C.PRODUCTS[f.product].name}`);
      sim.dropShelf(room, f.id);
    }
    const cap = C.SHELF_CAPACITY[s.upgrades.shelves];
    if (f.product === m.product && f.count >= cap) fail('This shelf is full');
    if (!(s.storage[m.product] > 0)) fail('That carton is empty. Order more.');
    f.product = m.product;
    f.count++;
    s.storage[m.product]--;
    me.stats.restocked++;
    room.markPlayer(me);
    room.animate(me.id, 'work');
    room.touch('fixtures', 'storage');
    P.bump(room, 'restock', 1, me.id);
    if (f.count === cap) P.addXp(room, 1);
  },
  // Take everything off a shelf and back into storage.
  clear(room, me, m) {
    const s = room.s, f = fixture(room, m.fixture, 'shelf');
    near(room, me, W.rectOf(f));
    sim.dropShelf(room, f.id);
    if (f.product && f.count) s.storage[f.product] = (s.storage[f.product] || 0) + f.count;
    f.product = null;
    f.count = 0;
    room.animate(me.id, 'work');
    room.touch('fixtures', 'storage');
  },
  price(room, me, m) {
    if (!has(C.PRODUCTS, m.product)) fail('Unknown product');
    room.s.prices[m.product] = int(m.price, 1, 999, 'price');
    room.touch('prices');
  },
  ringup(room, me, m) {
    near(room, me, W.COUNTER);
    const l = room.live.get(me.id), now = Date.now();
    if (now < (l.ringAt || 0)) fail('One moment…');
    const paying = sim.queued(room).filter((x) => x.basket.length);
    const c = m.customer ? paying.find((x) => x.id === m.customer) : paying.find((x) => !sim.claimedBy(room, x) || x.claim.by === me.id);
    if (!c) fail(m.customer ? 'That customer has left' : 'Nobody is waiting to pay');
    const other = sim.claimedBy(room, c);
    if (other && other !== me.id) fail(`${room.members.get(other).name} is serving ${c.name}`);
    l.ringAt = now + [1200, 800, 400][room.s.upgrades.register];
    const sum = sim.checkout(room, c, me.id);
    me.stats.rung++;
    room.markPlayer(me);
    room.animate(me.id, 'work');
    room.event(`💵 ${me.name} rang up ${c.name}: +$${sum}`, 'money');
  },
  // While someone scans a customer's goods, nobody else takes over and the customer waits patiently.
  claim(room, me, m) {
    near(room, me, W.COUNTER);
    const c = sim.queued(room).find((x) => x.id === m.customer && x.basket.length) || fail('That customer has left');
    const other = sim.claimedBy(room, c);
    if (other && other !== me.id) fail(`${room.members.get(other).name} is serving ${c.name}`);
    c.claim = { by: me.id, at: Date.now() };
    room.touch('queue');
  },
  unclaim(room, me, m) {
    const c = sim.queued(room).find((x) => x.id === m.customer);
    if (c && c.claim && c.claim.by === me.id) { c.claim = null; room.touch('queue'); }
  },
  fulfill(room, me, m) {
    near(room, me, W.COUNTER);
    const c = sim.queued(room).find((x) => x.id === m.customer && x.wish);
    if (!c) fail('That customer has left');
    const card = ownCard(me, m.card), w = c.wish;
    const rank = C.RARITY[w.rarity].rank;
    if (card.rank < rank || (w.element && card.element !== w.element)) fail('That card does not match the request');
    addCard(me, card.key, -1);
    room.markPlayer(me);
    c.wish = null;
    sim.checkout(room, c, me.id, w.offer);
    room.event(`💵 ${me.name} sold ${card.name} to ${c.name} for $${w.offer}`, 'money');
    room.animate(me.id, 'cheer');
  },
  list(room, me, m) {
    const s = room.s, card = ownCard(me, m.card);
    if (s.display.length >= C.DISPLAY_SLOTS[s.upgrades.display]) fail('The display case is full');
    const price = int(m.price, 1, 9999, 'price');
    addCard(me, card.key, -1);
    s.display.push({ id: uid(), card: card.key, price, by: me.id });
    room.markPlayer(me);
    room.touch('display');
    room.log(`${me.name} put ${card.name} in the display case for $${price}`);
  },
  unlist(room, me, m) {
    const d = room.s.display.find((x) => x.id === m.id) || fail('Already gone');
    if (sim.isReservedCard(room, d.id)) fail('A customer is buying that card');
    const back = room.members.get(d.by) || me;
    addCard(back, d.card, 1);
    room.s.display = room.s.display.filter((x) => x !== d);
    room.markPlayer(back);
    room.touch('display');
  },
  quicksell(room, me, m) {
    const card = ownCard(me, m.card), n = int(m.n, 1, me.cards[m.card], 'amount');
    const gain = Math.max(1, Math.floor(card.value * 0.4)) * n;
    addCard(me, card.key, -n);
    room.s.money += gain;
    room.markPlayer(me);
    room.touch('money');
    room.event(`${me.name} sold ${n}× ${card.name} to the wholesaler (+$${gain})`, 'money');
  },
  sellSpares(room, me) {
    let gain = 0, count = 0;
    for (const [key, n] of Object.entries(me.cards)) {
      const c = C.card(key);
      if (c.rank > 1 || c.foil || me.favs[key] || n < 2) continue;
      gain += Math.max(1, Math.floor(c.value * 0.4)) * (n - 1);
      count += n - 1;
      addCard(me, key, -(n - 1));
    }
    if (!count) fail('No spare commons or uncommons');
    room.s.money += gain;
    room.markPlayer(me);
    room.touch('money');
    room.event(`${me.name} sold ${count} spare cards (+$${gain})`, 'money');
  },
  fav(room, me, m) {
    ownCard(me, m.card);
    if (me.favs[m.card]) delete me.favs[m.card]; else me.favs[m.card] = 1;
    room.markPlayer(me);
  },
  spray(room, me, m) { sim.spray(room, me, String(m.id)); },
  openPacks(room, me, m) {
    let shelf = null;
    if (m.fixture !== undefined) {
      // A pack taken straight off a shelf.
      shelf = fixture(room, m.fixture, 'shelf');
      near(room, me, W.rectOf(shelf));
      if (shelf.product !== 'pack_' + m.set) fail('There are no such packs on this shelf');
    }
    act.startReveal(room, 'solo', [me.id], String(m.set), m.packs, shelf);
    room.animate(me.id, 'cheer');
    room.event(`🎁 ${me.name} is opening packs. Tap to watch!`, 'watch', me.id);
  },
  flip(room, me, m) { act.flip(room, me, m.id, !!m.all); },

  place(room, me, m) {
    const s = room.s, item = String(m.item);
    if (item !== 'shelf' && !has(C.DECOR, item)) fail('Unknown item');
    if (item === 'shelf' && s.fixtures.filter((f) => f.type === 'shelf').length >= C.EXPANSIONS[s.expansion].shelves) fail('No room for more shelves. Expand the building.');
    if (s.fixtures.length >= 60) fail('The shop is full');
    const problem = W.canPlace(s, item, m.x, m.y);
    if (problem) fail(problem);
    money(room, item === 'shelf' ? C.SHELF_COST : C.DECOR[item].cost);
    s.fixtures.push(item === 'shelf' ? { id: uid(), type: 'shelf', x: m.x, y: m.y, product: null, count: 0 } : { id: uid(), type: 'decor', kind: item, x: m.x, y: m.y });
    room.layoutChanged();
    if (item !== 'shelf') P.bump(room, 'decorate', 1);
    room.animate(me.id, 'work');
    room.log(`${me.name} added a ${item === 'shelf' ? 'shelf' : C.DECOR[item].name.toLowerCase()}`);
  },
  moveFixture(room, me, m) {
    const f = fixture(room, m.id);
    const problem = W.canPlace(room.s, f.type === 'shelf' ? 'shelf' : f.kind, m.x, m.y, f.id);
    if (problem) fail(problem);
    f.x = m.x;
    f.y = m.y;
    room.layoutChanged();
    room.animate(me.id, 'work');
  },
  removeFixture(room, me, m) {
    const s = room.s, f = fixture(room, m.id);
    if (f.type === 'shelf') {
      if (s.fixtures.filter((x) => x.type === 'shelf').length <= 1) fail('Keep at least one shelf');
      sim.dropShelf(room, f.id);
      if (f.product) s.storage[f.product] = (s.storage[f.product] || 0) + f.count;
    }
    s.fixtures = s.fixtures.filter((x) => x !== f);
    s.money += Math.floor((f.type === 'shelf' ? C.SHELF_COST : C.DECOR[f.kind].cost) / 2);
    room.touch('money', 'storage');
    room.layoutChanged();
  },
  upgrade(room, me, m) {
    if (!has(C.UPGRADES, m.id)) fail('Unknown upgrade');
    const s = room.s, up = C.UPGRADES[m.id], lvl = s.upgrades[m.id];
    if (lvl >= up.costs.length) fail('Already fully upgraded');
    money(room, up.costs[lvl]);
    s.upgrades[m.id]++;
    room.touch('upgrades');
    room.log(`${me.name} upgraded the ${up.name.toLowerCase()}`);
    room.event(`🔧 ${up.name} upgraded!`, 'good');
  },
  expand(room, me) {
    const s = room.s, next = C.EXPANSIONS[s.expansion + 1];
    if (!next) fail('The building is as big as it gets');
    unlocked(room, next.level, 'This expansion');
    money(room, next.cost);
    s.expansion++;
    room.layoutChanged();
    room.touch('expansion');
    room.log(`${me.name} expanded the building`);
    room.event('🏗️ The shop just got bigger!', 'good');
  },
  hire(room, me, m) {
    if (!has(C.STAFF, m.role)) fail('Unknown role');
    if (room.s.employees[m.role]) fail('Already hired');
    money(room, C.STAFF[m.role].hire);
    room.s.employees[m.role] = true;
    room.unpaid[m.role] = false;
    room.touch('employees');
    room.log(`${me.name} hired a ${C.STAFF[m.role].name.toLowerCase()}`);
  },
  dismiss(room, me, m) {
    if (!has(C.STAFF, m.role) || !room.s.employees[m.role]) fail('Not employed');
    room.s.employees[m.role] = false;
    room.touch('employees');
  },
  rename(room, me, m) {
    const name = clean(m.name, 24);
    if (!name) fail('Enter a name');
    room.s.name = name;
    room.touch('name');
  },

  async newCode(room) {
    const hub = room.hub, old = room.s.inviteCode, code = await hub.newInviteCode();
    hub.put('invite:' + old, { shop: null });
    hub.put('invite:' + code, { shop: room.s.id });
    room.s.inviteCode = code;
    room.touch('inviteCode');
    await hub.flush();
    room.event('New invitation code created. The old one no longer works.', 'info');
  },
  // Only the person who created the shop can remove the co-owner (for example, a wrong join).
  async removePartner(room, me) {
    if (room.s.owner !== me.id) fail('Only the shop creator can do that');
    const otherId = room.s.members.find((id) => id !== me.id) || fail('You have no co-owner');
    for (const r of [...room.s.reveals]) if (r.owners.includes(otherId)) act.advance(room, r, r.n);
    const other = room.members.get(otherId), conn = room.conns.get(otherId);
    if (conn) { conn.send({ t: 'kicked', reason: 'You were removed from this shop', home: true }); room.leave(conn); }
    room.s.members = [me.id];
    room.members.delete(otherId);
    other.shops = other.shops.filter((id) => id !== room.s.id);
    room.hub.markPlayer(other);
    room.activity = null;
    room.touch('members', 'activity');
    await owner.newCode(room, me);
  },

  invite: act.invite,
  respond: act.respond,
  cancel: act.cancel,
  tradeOffer: act.tradeOffer,
  tradeReady: act.tradeReady,
  tradeConfirm: act.tradeConfirm,
  deck: act.setDeck,
  pick: act.pickCard,
};

const visitor = {
  like(room, me) {
    if (room.s.likes.includes(me.id)) fail('You already liked this shop');
    room.s.likes.push(me.id);
    room.touch('likes');
    room.event(`❤️ ${me.name} liked your shop`, 'good');
  },
  // Buy a single from another shop with your own shop's money.
  async buyCard(room, me, m) {
    const home = me.shops.length ? await room.hub.getRoom(me.shops[0]) : null;
    if (!home) fail('Create or join your own shop first, so there is money to pay with');
    const d = room.s.display.find((x) => x.id === m.id) || fail('Already sold');
    if (sim.isReservedCard(room, d.id)) fail('A customer is buying that card');
    if (home.s.money < d.price) fail(`Your shop needs $${d.price}`);
    home.s.money -= d.price;
    home.touch('money');
    home.log(`${me.name} bought ${C.card(d.card).name} from ${room.s.name} for $${d.price}`);
    room.s.money += d.price;
    room.s.display = room.s.display.filter((x) => x !== d);
    addCard(me, d.card, 1);
    room.markPlayer(me);
    room.touch('money', 'display');
    room.event(`🛍️ Visitor ${me.name} bought ${C.card(d.card).name} (+$${d.price})`, 'money');
    home.flush();
  },
};

async function run(room, conn, msg) {
  const table = conn.role === 'visitor' ? visitor : owner;
  if (!has(table, msg.a)) fail(conn.role === 'visitor' ? 'Visitors cannot do that' : 'Unknown action');
  await table[msg.a](room, conn.player, msg);
}

module.exports = { run };
