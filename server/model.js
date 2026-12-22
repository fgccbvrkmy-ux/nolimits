'use strict';
const crypto = require('crypto');
const C = require('../shared/catalog.js');

const rand = (n) => crypto.randomInt(n);
const pick = (list) => list[rand(list.length)];
const uid = () => crypto.randomBytes(8).toString('hex');

class GameError extends Error {}
const fail = (msg) => { throw new GameError(msg); };

const clean = (s, n) => String(s ?? '').replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e<>]/g, '').trim().slice(0, n);
const COLOR = /^#[0-9a-f]{6}$/i;
function cleanLook(look) {
  const l = look || {};
  const color = (v, d) => (COLOR.test(v) ? v : d);
  return { skin: color(l.skin, '#e8b48c'), shirt: color(l.shirt, '#5b7cfa'), hair: color(l.hair, '#4a2f22'), hat: !!l.hat };
}

function rollCard(setId, rarity) {
  const pool = C.SETS[setId].cards.filter((c) => c.rarity === rarity);
  return `${setId}-${pick(pool).n}${rand(100) < 4 ? '*' : ''}`;
}
// 3 commons, 1 uncommon, then one rare-or-better slot. Once in a blue moon all five are hits.
function rollPack(setId) {
  if (rand(1000) < C.GOD_PACK) return ['h', 'h', 'l', 'a', rand(4) ? 'a' : 's'].map((x) => rollCard(setId, x));
  let r = rand(1000), last = 'r';
  for (const [rarity, chance] of Object.entries(C.PULLS)) { if (r < chance) { last = rarity; break; } r -= chance; }
  return [rollCard(setId, 'c'), rollCard(setId, 'c'), rollCard(setId, 'c'), rollCard(setId, 'u'), rollCard(setId, last)];
}
// How lucky a pack is, for the glow around it before it is opened. Now and then it keeps a secret.
function packLuck(keys) {
  const ranks = keys.map((k) => C.card(k).rank);
  if (Math.min(...ranks) >= 3) return 5;
  const best = Math.max(0, Math.max(...ranks) - 2);
  return best && rand(100) < 30 ? best - 1 : best;
}
// The grade is fixed the moment a card is handed in.
function rollGrade() {
  let r = rand(1000), grade = 1;
  for (const [g, chance] of [[10, 80], [9, 220], [8, 270], [7, 180], [6, 100], [5, 60], [4, 40], [3, 25], [2, 15], [1, 10]]) { if (r < chance) { grade = g; break; } r -= chance; }
  // Four part grades around the result; the weakest one decides.
  const subs = Array.from({ length: 4 }, () => Math.min(10, grade + rand(3) * 0.5));
  subs[rand(4)] = grade;
  return { grade, subs };
}

const addCard = (player, key, n = 1) => {
  const next = (player.cards[key] || 0) + n;
  if (next > 0) player.cards[key] = next; else delete player.cards[key];
  const c = C.card(key);
  if (n > 0) (player.seen = player.seen || {})[C.baseOf(key)] = 1;
  if (n > 0 && (!player.best || c.value > C.card(player.best).value)) player.best = key;
};

function newPlayer(name, look) {
  const p = {
    id: uid(), name, look, shops: [], cards: {}, favs: {},
    wins: { pulloff: 0, tourney: 0 }, stats: { packs: 0, trades: 0, rung: 0, restocked: 0 }, best: null, createdAt: Date.now(),
  };
  upgradePlayer(p);
  for (let i = 0; i < 8; i++) addCard(p, rollCard('ember', 'c'));
  for (let i = 0; i < 2; i++) addCard(p, rollCard('ember', 'u'));
  return p;
}

// Players and shops saved by an older version get everything that was added since.
function upgradePlayer(p) {
  const d = { slabs: [], grading: [], ach: {}, sets: {}, friends: [], requests: [], daily: null, gift: { day: '', streak: 0 } };
  for (const [k, v] of Object.entries(d)) if (p[k] === undefined) p[k] = v;
  if (!p.seen) p.seen = Object.fromEntries(Object.keys(p.cards).map((k) => [C.baseOf(k), 1]));
  if (!p.wins) p.wins = { pulloff: 0, tourney: 0 };
  return p;
}
function upgradeShop(s) {
  for (const [k, prod] of Object.entries(C.PRODUCTS)) if (!s.prices[k]) s.prices[k] = prod.market;
  if (!s.style) s.style = { floor: 'oak', wall: 'cream', owned: ['oak', 'cream'] };
  if (!s.seats) s.seats = 2;
  if (s.listed === undefined) s.listed = false; // shown in the public list of shops to visit
  return s;
}

function newShop(name, ownerId, inviteCode, visitCode) {
  return upgradeShop({
    id: uid(), name, inviteCode, visitCode, owner: ownerId, members: [ownerId], createdAt: Date.now(),
    money: 500, xp: 0, open: false, day: 1, today: { revenue: 0, served: 0, lost: 0 }, rep: 60,
    expansion: 0, upgrades: { register: 0, shelves: 0, display: 0, delivery: 0, lighting: 0 },
    employees: { cashier: false, stocker: false, promoter: false },
    fixtures: [
      { id: uid(), type: 'shelf', x: 6, y: 4, product: 'pack_ember', count: 0 },
      { id: uid(), type: 'shelf', x: 8, y: 4, product: 'sleeves', count: 0 },
    ],
    storage: { pack_ember: 24, sleeves: 20 },
    deliveries: [],
    prices: Object.fromEntries(Object.entries(C.PRODUCTS).map(([k, p]) => [k, p.market])),
    display: [], reveals: [], challenges: [], trophies: [], log: [], likes: [],
  });
}

module.exports = { rand, pick, uid, GameError, fail, clean, cleanLook, rollPack, packLuck, rollGrade, rollCard, addCard, upgradePlayer, upgradeShop, newPlayer, newShop };
