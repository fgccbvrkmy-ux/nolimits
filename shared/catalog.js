// Game data shared by the server (authoritative) and the browser (display only).
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Catalog = factory();
})(this, function () {
  'use strict';
  const ELEMENTS = {
    ember: { name: 'Ember', color: '#ff7a45', dark: '#8f2a12', beats: 'leaf', icon: '🔥' },
    leaf: { name: 'Leaf', color: '#57c46f', dark: '#1b5e3a', beats: 'stone', icon: '🍃' },
    stone: { name: 'Stone', color: '#c6a178', dark: '#5d4427', beats: 'volt', icon: '🪨' },
    volt: { name: 'Volt', color: '#ffd23f', dark: '#866400', beats: 'tide', icon: '⚡' },
    tide: { name: 'Tide', color: '#47abff', dark: '#0f4a80', beats: 'ember', icon: '💧' },
  };
  const RARITY = {
    c: { name: 'Common', value: 1, power: 20, rank: 0 },
    u: { name: 'Uncommon', value: 2, power: 33, rank: 1 },
    r: { name: 'Rare', value: 5, power: 46, rank: 2 },
    h: { name: 'Holo', value: 18, power: 60, rank: 3 },
    l: { name: 'Legendary', value: 90, power: 76, rank: 4 },
  };
  const EL = { e: 'ember', l: 'leaf', s: 'stone', v: 'volt', t: 'tide' };
  // Order inside a set: 10 common, 7 uncommon, 4 rare, 2 holo, 1 legendary.
  const rarityAt = (i) => (i < 10 ? 'c' : i < 17 ? 'u' : i < 21 ? 'r' : i < 23 ? 'h' : 'l');
  const set = (name, mult, level, list) => ({
    name, mult, level,
    cards: list.split(' ').map((s, i) => { const [n, e] = s.split(':'); return { n: i + 1, name: n, element: EL[e], rarity: rarityAt(i) }; }),
  });
  const SETS = {
    ember: set('Ember Dawn', 1, 1, 'Cindlet:e Sproutik:l Pebblin:s Zapkit:v Dribblo:t Sootling:e Mossnip:l Gravlo:s Fizzbat:v Puddlet:t Kilnpup:e Thornip:l Cragmole:s Voltail:v Finnow:t Ashowl:e Fernfawn:l Pyrelynx:e Oakenram:l Surgefox:v Tidecrest:t Magmaw:e Verdantle:l Solvyrn:e'),
    tide: set('Tidal Deep', 1.5, 3, 'Bubblin:t Kelpip:l Clamkin:s Glowgill:v Coralet:s Brinebug:t Anemoo:l Drizzlo:t Sandsnap:s Foamit:t Reefray:t Inkpuff:t Pearlisk:s Gullwing:v Mangroot:l Jellivolt:v Steamcrab:e Abyssel:t Stormanta:v Tidemaw:t Krakling:t Leviarch:t Aurorel:v Nereidon:t'),
    star: set('Star Hollow', 2.2, 5, 'Twinkit:v Moonmoth:l Cometail:e Dustbun:s Orbling:t Novapip:e Gloomcap:l Meteorat:s Nebulet:t Lumikin:v Astrowl:v Quartzel:s Pulsaur:v Halocat:v Dusktrot:e Rootar:l Rayfin:t Eclipsar:e Gravitoad:s Auroraxe:t Cosmoose:l Zenithra:v Umbrelle:l Celestryx:e'),
  };

  const hash = (str) => { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };

  // A card key looks like "ember-3" or "ember-3*" (foil).
  const cache = {};
  function card(key) {
    if (cache[key]) return cache[key];
    const m = /^([a-z]+)-(\d+)(\*?)$/.exec(String(key));
    if (!m || !Object.prototype.hasOwnProperty.call(SETS, m[1])) return null;
    const s = SETS[m[1]], c = s.cards[Number(m[2]) - 1];
    if (!c || String(c.n) !== m[2]) return null;
    const foil = m[3] === '*', r = RARITY[c.rarity], h = hash(m[1] + m[2]);
    const value = Math.max(1, Math.round(r.value * s.mult * (0.9 + (h % 21) / 100) * (foil ? 3 : 1)));
    const power = r.power + (h % 14) + (foil ? 5 : 0);
    return (cache[key] = { key, set: m[1], setName: s.name, n: c.n, name: c.name, element: c.element, rarity: c.rarity, rarityName: r.name, rank: r.rank, foil, value, power, seed: h });
  }

  const PRODUCTS = {
    pack_ember: { name: 'Ember Dawn packs', unit: 'booster box', per: 12, cost: 108, market: 14, level: 1, set: 'ember', color: '#e8552f' },
    pack_tide: { name: 'Tidal Deep packs', unit: 'booster box', per: 12, cost: 162, market: 21, level: 3, set: 'tide', color: '#2a7fd0' },
    pack_star: { name: 'Star Hollow packs', unit: 'booster box', per: 12, cost: 240, market: 32, level: 5, set: 'star', color: '#7a55d8' },
    sleeves: { name: 'Card sleeves', unit: 'carton', per: 20, cost: 60, market: 6, level: 1, color: '#2fb3a8' },
    deckbox: { name: 'Deck boxes', unit: 'carton', per: 10, cost: 60, market: 11, level: 2, color: '#d6579a' },
    playmat: { name: 'Playmats', unit: 'carton', per: 6, cost: 84, market: 24, level: 3, color: '#5c9440' },
    plush: { name: 'Wyldling plushies', unit: 'carton', per: 6, cost: 108, market: 30, level: 4, color: '#e0a23a' },
  };
  const DECOR = {
    plant: { name: 'Potted plant', cost: 30, appeal: 4, layer: 'solid', icon: '🪴' },
    rug: { name: 'Rug', cost: 60, appeal: 6, layer: 'floor', icon: '🟥' },
    poster: { name: 'Card poster', cost: 45, appeal: 5, layer: 'wall', icon: '🖼️' },
    bench: { name: 'Play table', cost: 80, appeal: 8, layer: 'solid', icon: '🪑' },
    neon: { name: 'Neon sign', cost: 150, appeal: 12, layer: 'wall', icon: '💡' },
    tank: { name: 'Fish tank', cost: 250, appeal: 18, layer: 'solid', icon: '🐠' },
    statue: { name: 'Solvyrn statue', cost: 400, appeal: 28, layer: 'solid', icon: '🗿' },
    arcade: { name: 'Arcade cabinet', cost: 600, appeal: 40, layer: 'solid', icon: '🕹️' },
  };
  const SHELF_COST = 120;
  const SHELF_CAPACITY = [20, 32, 48];
  const DISPLAY_SLOTS = [6, 10, 16];
  const DELIVERY_SECONDS = [15, 9, 4];
  const EXPANSIONS = [
    { size: [10, 10], cost: 0, level: 1, shelves: 4 },
    { size: [13, 11], cost: 800, level: 2, shelves: 7 },
    { size: [15, 13], cost: 2500, level: 3, shelves: 10 },
    { size: [18, 15], cost: 6000, level: 5, shelves: 14 },
  ];
  const UPGRADES = {
    register: { name: 'Cash register', costs: [300, 900], effects: ['Faster checkout, 5% tips', 'Express checkout, 10% tips'] },
    shelves: { name: 'Shelving', costs: [250, 800], effects: ['Shelves hold 32', 'Shelves hold 48'] },
    display: { name: 'Display case', costs: [350, 1000], effects: ['10 card slots', '16 card slots'] },
    delivery: { name: 'Delivery van', costs: [200, 600], effects: ['Deliveries take 9s', 'Deliveries take 4s'] },
    lighting: { name: 'Lighting', costs: [200, 700], effects: ['More customers', 'Many more customers'] },
  };
  const STAFF = {
    cashier: { name: 'Cashier', hire: 150, wage: 12, does: 'Rings up customers for you' },
    stocker: { name: 'Stocker', hire: 150, wage: 10, does: 'Unpacks deliveries and restocks shelves' },
    promoter: { name: 'Greeter', hire: 100, wage: 8, does: 'Brings in more customers' },
  };
  const TACTICS = { strike: { name: 'Strike', beats: 'trick', icon: '⚔️' }, guard: { name: 'Guard', beats: 'strike', icon: '🛡️' }, trick: { name: 'Trick', beats: 'guard', icon: '✨' } };
  const levelFor = (xp) => 1 + Math.floor(Math.sqrt(xp / 60));
  const xpFor = (level) => 60 * (level - 1) * (level - 1);
  const EMOTES = ['👋', '❤️', '😂', '🎉', '👍', '😮'];

  return { ELEMENTS, RARITY, SETS, PRODUCTS, DECOR, SHELF_COST, SHELF_CAPACITY, DISPLAY_SLOTS, DELIVERY_SECONDS, EXPANSIONS, UPGRADES, STAFF, TACTICS, EMOTES, card, hash, levelFor, xpFor };
});
