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
// 3 commons, 1 uncommon, then one rare-or-better slot.
function rollPack(setId) {
  const r = rand(100);
  return [rollCard(setId, 'c'), rollCard(setId, 'c'), rollCard(setId, 'c'), rollCard(setId, 'u'), rollCard(setId, r < 3 ? 'l' : r < 20 ? 'h' : 'r')];
}

const addCard = (player, key, n = 1) => {
  const next = (player.cards[key] || 0) + n;
  if (next > 0) player.cards[key] = next; else delete player.cards[key];
  const c = C.card(key);
  if (n > 0 && (!player.best || c.value > C.card(player.best).value)) player.best = key;
};

function newPlayer(name, look) {
  const p = {
    id: uid(), name, look, shops: [], cards: {}, favs: {},
    wins: { pulloff: 0, tourney: 0 }, stats: { packs: 0, trades: 0, rung: 0, restocked: 0 }, best: null, createdAt: Date.now(),
  };
  for (let i = 0; i < 8; i++) addCard(p, rollCard('ember', 'c'));
  for (let i = 0; i < 2; i++) addCard(p, rollCard('ember', 'u'));
  return p;
}

function newShop(name, ownerId, inviteCode, visitCode) {
  return {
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
  };
}

module.exports = { rand, pick, uid, GameError, fail, clean, cleanLook, rollPack, rollCard, addCard, newPlayer, newShop };
