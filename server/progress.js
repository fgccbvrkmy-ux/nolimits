'use strict';
// Shared shop challenges, XP and trophies.
const C = require('../shared/catalog.js');
const { pick, uid } = require('./model.js');

const POOL = {
  serve: { text: 'Serve 10 customers', goal: 10, money: 80 },
  packs: { text: 'Open 8 packs between you', goal: 8, money: 60 },
  restock: { text: 'Restock 30 items', goal: 30, money: 50 },
  revenue: { text: 'Take $300 in sales', goal: 300, money: 90 },
  teamring: { text: 'Team effort: two owners ring up 3 customers each', goal: 6, money: 100 },
  trade: { text: 'Trade cards with each other', goal: 1, money: 60 },
  party: { text: 'Open packs together', goal: 1, money: 50 },
  battle: { text: 'Play a card tournament', goal: 1, money: 70 },
  rare: { text: 'Pull 3 Rare or better cards', goal: 3, money: 60 },
  decorate: { text: 'Add a new decoration', goal: 1, money: 40 },
};

function fill(room, avoid) {
  const s = room.s;
  while (s.challenges.length < 3) {
    const options = Object.keys(POOL).filter((t) => t !== avoid && !s.challenges.some((c) => c.type === t));
    const type = pick(options), def = POOL[type];
    s.challenges.push({ id: uid(), type, text: def.text, goal: def.goal, money: def.money, progress: 0, by: {} });
    room.touch('challenges');
  }
}

function addXp(room, n) {
  const before = C.levelFor(room.s.xp);
  room.s.xp += n;
  room.touch('xp');
  const after = C.levelFor(room.s.xp);
  if (after > before) { room.event(`⭐ Shop level ${after}! New things unlocked.`, 'good'); room.log(`Shop reached level ${after}`); }
}

function trophy(room, text) {
  room.s.trophies.unshift({ text, at: Date.now() });
  room.s.trophies.length = Math.min(room.s.trophies.length, 30);
  room.touch('trophies');
}

function bump(room, type, amount = 1, playerId = null) {
  const ch = room.s.challenges.find((c) => c.type === type);
  if (!ch) return;
  if (type === 'teamring') {
    if (!playerId) return;
    ch.by[playerId] = Math.min(3, (ch.by[playerId] || 0) + amount);
    ch.progress = Math.min(ch.goal, Object.values(ch.by).reduce((a, b) => a + b, 0));
  } else ch.progress = Math.min(ch.goal, ch.progress + amount);
  room.touch('challenges');
  if (ch.progress < ch.goal) return;
  room.s.challenges = room.s.challenges.filter((c) => c !== ch);
  room.s.money += ch.money;
  room.touch('money');
  room.event(`🏅 Challenge complete: ${ch.text} (+$${ch.money})`, 'good');
  trophy(room, `🏅 ${ch.text}`);
  addXp(room, 30);
  fill(room, type);
}

module.exports = { POOL, fill, addXp, trophy, bump };
