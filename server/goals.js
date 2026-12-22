'use strict';
// Personal goals: counters, daily quests, the login gift, achievements and album rewards.
const C = require('../shared/catalog.js');
const { fail, pick } = require('./model.js');

const dayKey = (ms = Date.now()) => new Date(ms).toISOString().slice(0, 10);
const has = (o, k) => typeof k === 'string' && Object.prototype.hasOwnProperty.call(o, k);

// How many different cards a player owns, loose or graded.
function ownedOf(p, set) {
  const own = new Set();
  for (const k of Object.keys(p.cards)) if (!set || C.card(k).set === set) own.add(C.baseOf(k));
  for (const s of p.slabs) if (!set || C.card(s.card).set === set) own.add(C.baseOf(s.card));
  return own.size;
}

// Three new quests each day, never the same one twice.
function daily(hub, p) {
  const day = dayKey();
  if (p.daily && p.daily.day === day) return p.daily;
  const types = Object.keys(C.DAILY), last = p.daily ? p.daily.quests.map((q) => q.type) : [], quests = [];
  while (quests.length < 3) {
    const type = pick(types);
    if (quests.some((q) => q.type === type) || last.includes(type)) continue;
    quests.push({ type, n: 0, got: false });
  }
  p.daily = { day, quests, bonus: false };
  hub.touchPlayer(p);
  return p.daily;
}

const statOf = (p, key) => (key === 'unique' ? ownedOf(p) : key === 'streak' ? p.gift.best || p.gift.streak : p.stats[key] || 0);

// Tell a player once when an achievement step becomes ready to collect.
function check(hub, p, key) {
  const a = C.ACHIEVEMENTS[key];
  if (!a) return;
  const value = statOf(p, key), reached = a.goals.filter((g) => value >= g).length;
  p.told = p.told || {};
  if (reached <= (p.told[key] || 0)) return;
  p.told[key] = reached;
  hub.tell(p.id, `${a.icon} Achievement: ${a.name}! Collect your reward under Goals.`, 'goal');
}

// Something happened that goals may count.
function track(hub, p, key, n = 1) {
  if (!p || !n) return;
  p.stats[key] = (p.stats[key] || 0) + n;
  const q = has(C.DAILY, key) && daily(hub, p).quests.find((x) => x.type === key);
  if (q && !q.got) {
    const goal = C.DAILY[key].goal, before = q.n;
    q.n = Math.min(goal, q.n + n);
    if (before < goal && q.n >= goal) hub.tell(p.id, `📜 Daily quest done: ${C.DAILY[key].text}. Collect your reward under Goals.`, 'goal');
  }
  check(hub, p, key);
  hub.touchPlayer(p);
}

// Rewards go to the shop: money into the till, packs into storage.
function pay(shop, p, reward, what) {
  const s = shop.s, parts = [];
  if (reward.money) { s.money += reward.money; parts.push(`$${reward.money}`); }
  if (reward.packs) {
    const lv = C.levelFor(s.xp), set = pick(Object.keys(C.SETS).filter((k) => C.SETS[k].level <= lv));
    s.storage['pack_' + set] = (s.storage['pack_' + set] || 0) + reward.packs;
    parts.push(`${reward.packs}× ${C.SETS[set].name}`);
  }
  shop.touch('money', 'storage');
  shop.log(`${p.name}: ${what} (${parts.join(' + ')})`);
  return parts.join(' + ');
}

const actions = {
  claimGift(shop, me, m, hub) {
    const today = dayKey(), g = me.gift;
    if (g.day === today) fail('You already took today’s gift');
    g.streak = g.day === dayKey(Date.now() - 86400000) ? g.streak + 1 : 1;
    g.best = Math.max(g.best || 0, g.streak);
    g.day = today;
    const got = pay(shop, me, C.GIFTS[(g.streak - 1) % C.GIFTS.length], 'daily gift');
    check(hub, me, 'streak');
    hub.touchPlayer(me);
    hub.tell(me.id, `🎁 Daily gift: ${got}`, 'win');
  },
  claimQuest(shop, me, m, hub) {
    const d = daily(hub, me), q = d.quests.find((x) => x.type === m.type) || fail('That quest is from another day');
    if (q.got) fail('Already collected');
    if (q.n < C.DAILY[q.type].goal) fail('Not finished yet');
    q.got = true;
    const got = pay(shop, me, { money: C.DAILY[q.type].money }, 'daily quest');
    track(hub, me, 'quests');
    hub.tell(me.id, `📜 Quest reward: ${got}`, 'win');
  },
  claimBonus(shop, me, m, hub) {
    const d = daily(hub, me);
    if (d.bonus) fail('Already collected');
    if (!d.quests.every((q) => q.got)) fail('Finish and collect all three quests first');
    d.bonus = true;
    hub.touchPlayer(me);
    hub.tell(me.id, `🌟 All quests done: ${pay(shop, me, C.DAILY_BONUS, 'all daily quests')}`, 'win');
  },
  claimAch(shop, me, m, hub) {
    if (!has(C.ACHIEVEMENTS, m.id)) fail('Unknown achievement');
    const a = C.ACHIEVEMENTS[m.id], step = me.ach[m.id] || 0;
    if (step >= a.goals.length) fail('Already collected');
    if (statOf(me, m.id) < a.goals[step]) fail('Not finished yet');
    me.ach[m.id] = step + 1;
    hub.touchPlayer(me);
    hub.tell(me.id, `${a.icon} ${a.name}: ${pay(shop, me, { money: C.ACH_REWARD[step] }, a.name)}`, 'win');
  },
  claimSet(shop, me, m, hub) {
    if (!has(C.SETS, m.set)) fail('Unknown set');
    const step = me.sets[m.set] || 0, r = C.SET_REWARDS[step];
    if (!r) fail('Already collected');
    if (ownedOf(me, m.set) < r.need) fail(`You need ${r.need} different cards of this set`);
    me.sets[m.set] = step + 1;
    hub.touchPlayer(me);
    hub.tell(me.id, `📒 Album reward: ${pay(shop, me, { money: Math.round(r.money * C.SETS[m.set].mult) }, C.SETS[m.set].name + ' album')}`, 'win');
  },
};

// What the browser needs for the goals page.
const view = (hub, p) => ({ daily: daily(hub, p), gift: { ...p.gift, ready: p.gift.day !== dayKey(), alive: p.gift.day === dayKey() || p.gift.day === dayKey(Date.now() - 86400000) }, ach: p.ach, sets: p.sets, resetAt: Date.parse(dayKey()) + 86400000 });

module.exports = { track, check, daily, actions, view, ownedOf, dayKey };
