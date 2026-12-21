'use strict';
// Two-player activities: shared pack openings, pull-off, trading and the card tournament.
const C = require('../shared/catalog.js');
const { rand, uid, fail, rollPack, rollCard, addCard } = require('./model.js');
const P = require('./progress.js');
const sim = require('./sim.js');

const nameOf = (room, id) => (room.members.get(id) || {}).name || 'Player';
const bothOnline = (room) => room.s.members.length === 2 && room.s.members.every((id) => room.conns.has(id));

/* ---------- pack openings ---------- */
function startReveal(room, type, owners, setId, packs, shelf) {
  const s = room.s;
  if (!C.SETS[setId]) fail('Unknown set');
  if (!Number.isInteger(packs) || packs < 1 || packs > 5) fail('Choose 1 to 5 packs');
  const key = 'pack_' + setId, need = packs * owners.length;
  if (s.reveals.some((r) => r.owners.some((id) => owners.includes(id)))) fail('Finish the current pack opening first');
  if (shelf) {
    // Packs a customer already holds are not yours to open.
    if (shelf.count - sim.reservedOnShelf(room, shelf.id) < need) fail('No spare pack on this shelf');
    shelf.count -= need;
    room.touch('fixtures');
  } else {
    if ((s.storage[key] || 0) < need) fail(`You need ${need} ${C.SETS[setId].name} packs in storage`);
    s.storage[key] -= need;
  }
  const cards = {};
  for (const id of owners) cards[id] = Array.from({ length: packs }, () => rollPack(setId)).flat();
  const r = { id: uid(), type, set: setId, owners, n: packs * 5, idx: 0, cards, nextAt: Date.now() + 2000 };
  s.reveals.push(r);
  room.touch('storage', 'reveals');
  return r;
}

const revealView = (room, r) => ({
  id: r.id, type: r.type, set: r.set, owners: r.owners, n: r.n, idx: r.idx,
  names: Object.fromEntries(r.owners.map((id) => [id, nameOf(room, id)])),
  rows: Object.fromEntries(r.owners.map((id) => [id, r.cards[id].slice(0, r.idx)])),
});

function advance(room, r, to) {
  const from = r.idx;
  r.idx = Math.min(r.n, to);
  for (const id of r.owners) {
    for (const key of r.cards[id].slice(from, r.idx)) {
      const c = C.card(key);
      if (c.rank >= 3 || c.foil && c.rank >= 2) room.event(`✨ ${nameOf(room, id)} pulled ${c.foil ? 'a FOIL ' : ''}${c.rarityName} ${c.name}!`, 'rare');
    }
  }
  room.touch('reveals');
  if (r.idx >= r.n) finish(room, r);
}

function finish(room, r) {
  const s = room.s, totals = {};
  for (const id of r.owners) {
    const player = room.members.get(id);
    if (!player) continue;
    for (const key of r.cards[id]) addCard(player, key);
    totals[id] = r.cards[id].reduce((n, k) => n + C.card(k).value, 0);
    player.stats.packs += r.n / 5;
    room.markPlayer(player);
    P.bump(room, 'packs', r.n / 5, id);
    const rares = r.cards[id].filter((k) => C.card(k).rank >= 2).length;
    if (rares) P.bump(room, 'rare', rares, id);
    P.addXp(room, (r.n / 5) * 3);
  }
  s.reveals = s.reveals.filter((x) => x !== r);
  const view = revealView(room, r);
  view.totals = totals;
  view.done = true;
  if (r.type === 'party') P.bump(room, 'party', 1);
  if (r.type === 'pulloff') {
    const [a, b] = r.owners;
    view.winner = totals[a] === totals[b] ? null : totals[a] > totals[b] ? a : b;
    if (view.winner) {
      const winner = room.members.get(view.winner);
      winner.wins.pulloff++;
      room.markPlayer(winner);
      P.trophy(room, `🎴 ${winner.name} won a Rare Pull-off ($${totals[view.winner]} of cards)`);
    }
    room.event(view.winner ? `🏆 ${nameOf(room, view.winner)} wins the Pull-off!` : '🤝 The Pull-off is a draw!', 'good');
  }
  room.touch('reveals', 'log');
  room.broadcastOwners({ t: 'revealDone', view });
}

function flip(room, me, id, all) {
  const r = room.s.reveals.find((x) => x.id === id);
  if (!r) return;
  if (!r.owners.includes(me.id)) fail('This is not your pack');
  if (r.type === 'pulloff') fail('Pull-off cards flip by themselves');
  advance(room, r, all ? r.n : r.idx + 1);
}

function tickReveals(room, now) {
  for (const r of [...room.s.reveals]) {
    if (r.type !== 'pulloff' || now < r.nextAt) continue;
    r.nextAt = now + 900;
    advance(room, r, r.idx + 1);
  }
}

/* ---------- invitations ---------- */
const TITLES = { trade: 'Trade cards', party: 'Open packs together', pulloff: 'Rare Pull-off', tourney: 'Card tournament' };

function invite(room, me, m) {
  if (!TITLES[m.type]) fail('Unknown activity');
  if (!bothOnline(room)) fail('Your friend needs to be in the shop for this');
  if (room.activity && !(room.activity.type === 'tourney' && room.activity.phase === 'done')) fail('Finish the current activity first');
  const to = room.s.members.find((id) => id !== me.id);
  const a = { id: uid(), type: m.type, status: 'invite', from: me.id, to, ids: [me.id, to], expires: Date.now() + 60000 };
  if (m.type === 'party' || m.type === 'pulloff') {
    a.set = String(m.set);
    a.packs = m.packs | 0;
    if (!C.SETS[a.set] || a.packs < 1 || a.packs > 5) fail('Choose a set and 1 to 5 packs each');
    if ((room.s.storage['pack_' + a.set] || 0) < a.packs * 2) fail(`You need ${a.packs * 2} ${C.SETS[a.set].name} packs in storage`);
  }
  room.activity = a;
  room.touch('activity');
}

function respond(room, me, m) {
  const a = room.activity;
  if (!a || a.status !== 'invite' || a.to !== me.id) fail('That invitation has expired');
  if (!m.accept) { room.event(`${me.name} passed on “${TITLES[a.type]}”`, 'info'); room.activity = null; return room.touch('activity'); }
  if (a.type === 'party' || a.type === 'pulloff') {
    startReveal(room, a.type, a.ids, a.set, a.packs);
    room.activity = null;
  } else if (a.type === 'trade') {
    room.activity = { id: a.id, type: 'trade', status: 'active', ids: a.ids, offers: { [a.ids[0]]: [], [a.ids[1]]: [] }, ready: {}, confirm: {} };
  } else {
    room.activity = { id: a.id, type: 'tourney', status: 'active', phase: 'deck', ids: a.ids, decks: {}, picks: {}, round: 1, score: { [a.ids[0]]: 0, [a.ids[1]]: 0 }, points: { [a.ids[0]]: 0, [a.ids[1]]: 0 }, history: [] };
  }
  room.touch('activity');
}

function cancel(room, me) {
  const a = room.activity;
  if (!a || !a.ids.includes(me.id)) return;
  if (a.type === 'tourney' && a.phase === 'done') {
    // Closing the results only closes your own screen.
    a.closed = { ...a.closed, [me.id]: true };
    if (a.ids.every((id) => a.closed[id])) room.activity = null;
  } else {
    room.event(`${me.name} closed “${TITLES[a.type]}”`, 'info');
    room.activity = null;
  }
  room.touch('activity');
}

/* ---------- trading ---------- */
function ownsAll(player, keys) {
  const need = {};
  for (const k of keys) need[k] = (need[k] || 0) + 1;
  return Object.entries(need).every(([k, n]) => C.card(k) && (player.cards[k] || 0) >= n);
}

function active(room, me, type) {
  const a = room.activity;
  if (!a || a.type !== type || a.status !== 'active' || !a.ids.includes(me.id)) fail('That activity has ended');
  return a;
}

function tradeOffer(room, me, m) {
  const a = active(room, me, 'trade');
  if (!Array.isArray(m.cards) || m.cards.length > 12 || !m.cards.every((k) => typeof k === 'string') || !ownsAll(me, m.cards)) fail('You can only offer cards you own (up to 12)');
  a.offers[me.id] = m.cards.slice();
  a.ready = {};
  a.confirm = {};
  room.touch('activity');
}

function tradeReady(room, me, m) {
  const a = active(room, me, 'trade');
  if (!a.offers[a.ids[0]].length && !a.offers[a.ids[1]].length) fail('Add at least one card first');
  a.ready[me.id] = !!m.ready;
  a.confirm = {};
  room.touch('activity');
}

function tradeConfirm(room, me) {
  const a = active(room, me, 'trade');
  if (!a.ids.every((id) => a.ready[id])) fail('Both players need to press Ready first');
  a.confirm[me.id] = true;
  room.touch('activity');
  if (!a.ids.every((id) => a.confirm[id])) return;
  const [p, q] = a.ids.map((id) => room.members.get(id));
  if (!ownsAll(p, a.offers[p.id]) || !ownsAll(q, a.offers[q.id])) {
    a.ready = {}; a.confirm = {};
    fail('A card in the offer is no longer available');
  }
  for (const [from, to] of [[p, q], [q, p]]) for (const k of a.offers[from.id]) { addCard(from, k, -1); addCard(to, k, 1); }
  for (const pl of [p, q]) { pl.stats.trades++; room.markPlayer(pl); }
  room.log(`${p.name} and ${q.name} traded ${a.offers[p.id].length} ↔ ${a.offers[q.id].length} cards`);
  room.event('🤝 Trade complete!', 'good');
  room.activity = null;
  P.bump(room, 'trade', 1);
}

/* ---------- tournament ---------- */
function setDeck(room, me, m) {
  const a = active(room, me, 'tourney');
  if (a.phase !== 'deck' || a.decks[me.id]) fail('Your deck is already locked in');
  const owned = Object.values(me.cards).reduce((x, y) => x + y, 0);
  const want = Math.min(5, owned);
  if (!Array.isArray(m.cards) || m.cards.length !== want || !m.cards.every((k) => typeof k === 'string') || !ownsAll(me, m.cards)) fail(`Pick ${want} cards you own`);
  const deck = m.cards.map((key) => ({ key, used: false }));
  while (deck.length < 5) deck.push({ key: rollCard('ember', 'c'), used: false, loaner: true });
  a.decks[me.id] = deck;
  if (a.ids.every((id) => a.decks[id])) a.phase = 'battle';
  room.touch('activity');
}

function strength(mine, theirs, tactic, otherTactic) {
  let x = mine.power;
  if (C.ELEMENTS[mine.element].beats === theirs.element) x *= 1.35;
  if (C.TACTICS[tactic].beats === otherTactic) x *= 1.3;
  return Math.round(x + rand(8));
}

function pickCard(room, me, m) {
  const a = active(room, me, 'tourney');
  if (a.phase !== 'battle') fail('Not in a battle round');
  if (a.picks[me.id]) fail('Already locked in');
  const card = a.decks[me.id][m.i];
  if (!Number.isInteger(m.i) || !card || card.used || !Object.prototype.hasOwnProperty.call(C.TACTICS, m.tactic)) fail('Pick an unused card and a tactic');
  a.picks[me.id] = { i: m.i, tactic: m.tactic };
  room.touch('activity');
  const [x, y] = a.ids;
  if (!a.picks[x] || !a.picks[y]) return;
  const play = (id) => { const pk = a.picks[id], d = a.decks[id][pk.i]; d.used = true; return { key: d.key, tactic: pk.tactic }; };
  const px = play(x), py = play(y);
  px.score = strength(C.card(px.key), C.card(py.key), px.tactic, py.tactic);
  py.score = strength(C.card(py.key), C.card(px.key), py.tactic, px.tactic);
  const winner = px.score === py.score ? null : px.score > py.score ? x : y;
  if (winner) a.score[winner]++;
  a.points[x] += px.score;
  a.points[y] += py.score;
  a.history.push({ round: a.round, plays: { [x]: px, [y]: py }, winner });
  a.picks = {};
  if (a.score[x] >= 3 || a.score[y] >= 3 || a.round >= 5) {
    a.phase = 'done';
    a.winner = a.score[x] !== a.score[y] ? (a.score[x] > a.score[y] ? x : y) : a.points[x] === a.points[y] ? null : a.points[x] > a.points[y] ? x : y;
    if (a.winner) {
      const champ = room.members.get(a.winner);
      champ.wins.tourney++;
      room.markPlayer(champ);
      P.trophy(room, `🏆 ${champ.name} won a card tournament ${a.score[a.winner]}–${a.score[a.ids.find((i) => i !== a.winner)]}`);
    }
    P.bump(room, 'battle', 1);
    P.addXp(room, 15);
  } else a.round++;
}

// Each player sees the battle without the opponent's secret pick.
function activityView(room, viewerId) {
  const a = room.activity;
  if (!a || (a.closed && a.closed[viewerId])) return null;
  const view = { ...a, names: Object.fromEntries(a.ids.map((id) => [id, nameOf(room, id)])) };
  if (a.type === 'tourney' && a.status === 'active') {
    view.locked = Object.fromEntries(a.ids.map((id) => [id, a.phase === 'deck' ? !!a.decks[id] : !!a.picks[id]]));
    view.picks = a.picks[viewerId] ? { [viewerId]: a.picks[viewerId] } : {};
    if (a.phase === 'deck') view.decks = a.decks[viewerId] ? { [viewerId]: a.decks[viewerId] } : {};
  }
  return view;
}

function tickActivity(room, now) {
  tickReveals(room, now);
  const a = room.activity;
  if (!a) return;
  const gone = !(a.type === 'tourney' && a.phase === 'done') && a.ids.some((id) => !room.conns.has(id));
  if (gone) a.goneSince = a.goneSince || now; else delete a.goneSince;
  // A dropped phone gets 60 seconds to come back before the activity is closed.
  if ((a.status === 'invite' && now > a.expires) || (a.goneSince && now - a.goneSince > 60000)) {
    room.activity = null;
    room.touch('activity');
  }
}

module.exports = { startReveal, revealView, flip, advance, invite, respond, cancel, tradeOffer, tradeReady, tradeConfirm, setDeck, pickCard, activityView, tickActivity };
