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
    a: { name: 'Full Art', value: 170, power: 82, rank: 5 },
    s: { name: 'Secret', value: 480, power: 90, rank: 6 },
  };
  const EL = { e: 'ember', l: 'leaf', s: 'stone', v: 'volt', t: 'tide' };
  // Order inside a set: 10 common, 7 uncommon, 4 rare, 2 holo, 1 legendary, 4 full art, 2 secret.
  const rarityAt = (i) => (i < 10 ? 'c' : i < 17 ? 'u' : i < 21 ? 'r' : i < 23 ? 'h' : i < 24 ? 'l' : i < 28 ? 'a' : 's');
  // Chance per 1000 packs of the last card in a pack being this rarity; everything else is a Rare.
  const PULLS = { s: 3, a: 12, l: 30, h: 165 };
  const GOD_PACK = 4; // per 1000 packs: five hits in one pack
  const set = (name, mult, level, list) => ({
    name, mult, level,
    cards: list.split(' ').map((s, i) => { const [n, e] = s.split(':'); return { n: i + 1, name: n, element: EL[e], rarity: rarityAt(i) }; }),
  });
  const SETS = {
    ember: set('Ember Dawn', 1, 1, 'Cindlet:e Sproutik:l Pebblin:s Zapkit:v Dribblo:t Sootling:e Mossnip:l Gravlo:s Fizzbat:v Puddlet:t Kilnpup:e Thornip:l Cragmole:s Voltail:v Finnow:t Ashowl:e Fernfawn:l Pyrelynx:e Oakenram:l Surgefox:v Tidecrest:t Magmaw:e Verdantle:l Solvyrn:e Pyrelord:e Thicketusk:l Boltmane:v Crestwyrm:t Auroflare:e Primalith:s'),
    tide: set('Tidal Deep', 1.5, 3, 'Bubblin:t Kelpip:l Clamkin:s Glowgill:v Coralet:s Brinebug:t Anemoo:l Drizzlo:t Sandsnap:s Foamit:t Reefray:t Inkpuff:t Pearlisk:s Gullwing:v Mangroot:l Jellivolt:v Steamcrab:e Abyssel:t Stormanta:v Tidemaw:t Krakling:t Leviarch:t Aurorel:v Nereidon:t Coralisk:s Maelstrix:t Voltray:v Kelpwarden:l Abyssarch:t Pearldrake:s'),
    star: set('Star Hollow', 2.2, 5, 'Twinkit:v Moonmoth:l Cometail:e Dustbun:s Orbling:t Novapip:e Gloomcap:l Meteorat:s Nebulet:t Lumikin:v Astrowl:v Quartzel:s Pulsaur:v Halocat:v Dusktrot:e Rootar:l Rayfin:t Eclipsar:e Gravitoad:s Auroraxe:t Cosmoose:l Zenithra:v Umbrelle:l Celestryx:e Nebulynx:v Comethorn:e Lunaveil:l Quasarok:s Galaxion:v Eventide:t'),
    frost: set('Frozen Relics', 3, 7, 'Chillip:t Frostkit:t Snowbun:s Icicub:t Glimmit:v Pinelet:l Flurrin:t Cindersnow:e Mossmitt:l Cragling:s Sleetfox:t Glaciram:s Auroowl:v Hearthog:e Evergrin:l Blizzbee:v Permafrog:t Cryolisk:t Snowstag:l Avalanx:s Emberyak:e Borealynx:v Glaciodon:t Rimemonarch:t Icebloom:l Rimewarden:s Stormhowl:v Thawphoenix:e Absolyte:t Ymirion:s'),
    neon: set('Neon Carnival', 4, 9, 'Glowpup:v Confettle:l Popcornet:e Jugglit:s Balloonip:t Sparkidoo:v Tambourat:s Candiver:t Fizzwick:e Ribbonix:l Pranxter:v Trapezle:l Cannonub:e Carouselle:s Mirrorba:t Strobat:v Plushbear:l Ringmaestro:e Acrobeetle:l Illusiraffe:s Neonaga:t Masquerion:v Firedancer:e Carnivox:v Harlequill:l Spectacula:t Grandfinale:e Marblion:s Jackpotamus:v Midnightshow:t'),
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
    pack_frost: { name: 'Frozen Relics packs', unit: 'booster box', per: 12, cost: 330, market: 43, level: 7, set: 'frost', color: '#3fb6cf' },
    pack_neon: { name: 'Neon Carnival packs', unit: 'booster box', per: 12, cost: 440, market: 57, level: 9, set: 'neon', color: '#d6409f' },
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
    lamp: { name: 'Floor lamp', cost: 55, appeal: 5, layer: 'solid', icon: '🛋️' },
    sofa: { name: 'Armchair', cost: 120, appeal: 10, layer: 'solid', icon: '💺' },
    gumball: { name: 'Gumball machine', cost: 180, appeal: 14, layer: 'solid', icon: '🍬' },
    tv: { name: 'Wall screen', cost: 320, appeal: 22, layer: 'wall', icon: '📺' },
    trophy: { name: 'Trophy cabinet', cost: 500, appeal: 34, layer: 'solid', icon: '🏆' },
    jukebox: { name: 'Jukebox', cost: 700, appeal: 45, layer: 'solid', icon: '🎶' },
    claw: { name: 'Claw machine', cost: 900, appeal: 55, layer: 'solid', icon: '🧸' },
    dragon: { name: 'Golden dragon', cost: 2500, appeal: 90, layer: 'solid', icon: '🐉' },
    // Holds cards for sale; `cards` is how many.
    vitrine: { name: 'Glass cabinet', cost: 280, appeal: 8, layer: 'solid', icon: '🗃️', cards: 8 },
  };
  // Glass cabinets allowed per building size.
  const VITRINES = [1, 2, 4, 6, 8];
  const STYLES = {
    floor: {
      oak: { name: 'Oak planks', cost: 0, color: '#b08a63' }, walnut: { name: 'Dark walnut', cost: 250, color: '#6b4630' }, tiles: { name: 'Chess tiles', cost: 450, color: '#d9d9de' },
      carpet: { name: 'Blue carpet', cost: 350, color: '#34507e' }, marble: { name: 'White marble', cost: 1200, color: '#eceae6' },
    },
    wall: {
      cream: { name: 'Cream', cost: 0, color: '#e6dcc8', accent: '#3d6a80' }, mint: { name: 'Mint', cost: 150, color: '#cfe3d4', accent: '#2f7a62' }, sunset: { name: 'Sunset', cost: 200, color: '#f0d3bd', accent: '#b9503c' },
      night: { name: 'Midnight', cost: 400, color: '#4a4f7c', accent: '#252a52' }, royal: { name: 'Royal', cost: 800, color: '#d9cbe6', accent: '#5b2f86' },
    },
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
    { size: [21, 17], cost: 15000, level: 8, shelves: 18 },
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
  // Who walks in. w: how common, tol: how far above market they still buy, patience and speed: factors,
  // single: % looking for single cards, wish: % asking for a card, tip: % on top, size: body size.
  const PEOPLE = {
    regular: { name: 'Regular', icon: '', w: 32, does: 'Buys a bit of everything' },
    kid: { name: 'Kid', icon: '🧒', w: 14, tol: 0.95, patience: 1.1, speed: 1.2, single: 15, wish: 4, visits: 1, qty: 1, max: 30, likes: ['pack_ember', 'plush', 'sleeves'], size: 0.74, does: 'Small budget, loves cheap packs and plushies' },
    collector: { name: 'Collector', icon: '🔍', w: 14, tol: 1.2, patience: 1.4, single: 62, wish: 28, does: 'Hunts single and graded cards, pays above market' },
    haggler: { name: 'Haggler', icon: '🤏', w: 10, tol: 1.1, haggle: true, does: 'Wants a discount at the register' },
    hurry: { name: 'In a hurry', icon: '⏱️', w: 10, tol: 1.3, patience: 0.5, speed: 1.55, visits: 1, single: 10, wish: 0, does: 'Pays more, but will not wait' },
    gran: { name: 'Grandma', icon: '👵', w: 9, tol: 1.15, patience: 1.8, speed: 0.72, single: 5, wish: 6, likes: ['plush', 'deckbox', 'playmat'], tip: 12, does: 'Buys presents, is patient and tips' },
    rich: { name: 'Big spender', icon: '🎩', w: 6, tol: 1.7, patience: 0.9, single: 45, wish: 16, visits: 3, qty: 3, tip: 10, does: 'Buys a lot and hardly looks at the price' },
    streamer: { name: 'Streamer', icon: '🎥', w: 4, tol: 1.2, patience: 0.9, single: 30, wish: 10, visits: 2, qty: 2, does: 'Serve them and their fans flood your shop' },
    thief: { name: 'Shoplifter', icon: '🥷', w: 4, level: 2, does: 'Takes things without paying. Catch them!' },
  };

  /* ---------- grading ---------- */
  const GRADES = {
    10: { name: 'Gem Mint', mult: 5 }, 9: { name: 'Mint', mult: 2.1 }, 8: { name: 'Near Mint-Mint', mult: 1.35 }, 7: { name: 'Near Mint', mult: 1.05 }, 6: { name: 'Excellent-Mint', mult: 0.85 },
    5: { name: 'Excellent', mult: 0.7 }, 4: { name: 'Very Good-Excellent', mult: 0.55 }, 3: { name: 'Very Good', mult: 0.45 }, 2: { name: 'Good', mult: 0.35 }, 1: { name: 'Poor', mult: 0.25 },
  };
  const GRADING = {
    slow: { name: 'Economy', cost: 15, seconds: 600 }, normal: { name: 'Standard', cost: 35, seconds: 150 }, fast: { name: 'Express', cost: 90, seconds: 25 },
  };
  const GRADING_MAX = 10;

  /* ---------- goals ---------- */
  // Daily quests: three a day per player. The key is also what gets counted.
  const DAILY = {
    packs: { text: 'Open 5 booster packs', goal: 5, money: 90 }, rung: { text: 'Ring up 8 customers', goal: 8, money: 80 }, restocked: { text: 'Put 40 items on shelves', goal: 40, money: 60 },
    hits: { text: 'Pull 2 Holo or better cards', goal: 2, money: 110 }, graded: { text: 'Get a card graded', goal: 1, money: 90 }, bids: { text: 'Place 2 auction bids', goal: 2, money: 70 },
    offers: { text: 'Put a trade offer or an auction online', goal: 1, money: 70 }, listed: { text: 'Put 3 cards up for sale in your shop', goal: 3, money: 70 }, sprayed: { text: 'Freshen up 2 smelly customers', goal: 2, money: 80 },
    earned: { text: 'Earn $400 at the register', goal: 400, money: 100 }, emotes: { text: 'Wave to someone in the shop', goal: 1, money: 30 },
  };
  const DAILY_BONUS = { money: 150, packs: 2 }; // for finishing all three
  // The login gift grows for seven days, then starts again.
  const GIFTS = [{ money: 50 }, { packs: 1 }, { money: 100 }, { packs: 2 }, { money: 200 }, { packs: 3 }, { money: 300, packs: 4 }];
  const ACHIEVEMENTS = {
    packs: { name: 'Pack ripper', icon: '🎁', text: 'Open {n} packs', goals: [10, 50, 200, 1000] },
    hits: { name: 'Lucky hands', icon: '🍀', text: 'Pull {n} Holo or better cards', goals: [3, 15, 60, 250] },
    secrets: { name: 'Secret keeper', icon: '🌈', text: 'Pull {n} Full Art or Secret cards', goals: [1, 5, 20, 60] },
    godpacks: { name: 'Touched by gods', icon: '⚜️', text: 'Open {n} God Packs', goals: [1, 3] },
    unique: { name: 'Collector', icon: '📒', text: 'Own {n} different cards', goals: [20, 50, 100, 150] },
    rung: { name: 'Cashier of the month', icon: '💵', text: 'Ring up {n} customers', goals: [10, 75, 300, 1500] },
    earned: { name: 'Tycoon', icon: '💰', text: 'Earn ${n} at the register', goals: [500, 5000, 25000, 100000] },
    restocked: { name: 'Shelf hero', icon: '📦', text: 'Put {n} items on shelves', goals: [50, 400, 2000] },
    sold: { name: 'Card dealer', icon: '🃏', text: 'Sell {n} single cards', goals: [5, 40, 200] },
    graded: { name: 'Authenticator', icon: '🔬', text: 'Get {n} cards graded', goals: [1, 10, 50] },
    tens: { name: 'Perfect ten', icon: '💎', text: 'Get {n} cards graded 10', goals: [1, 5, 20] },
    trades: { name: 'Trader', icon: '🔁', text: 'Complete {n} trades', goals: [1, 10, 50] },
    won: { name: 'Going, going, gone', icon: '🔨', text: 'Win {n} auctions', goals: [1, 10, 40] },
    auctioned: { name: 'Auctioneer', icon: '📣', text: 'Sell {n} cards at auction', goals: [1, 10, 40] },
    sprayed: { name: 'Air freshener', icon: '🧴', text: 'Freshen up {n} smelly customers', goals: [3, 25, 100] },
    caught: { name: 'Shop detective', icon: '🕵️', text: 'Catch {n} shoplifters', goals: [1, 10, 40] },
    haggled: { name: 'Tough negotiator', icon: '🤝', text: 'Settle {n} haggles', goals: [3, 25, 100] },
    visits: { name: 'Good neighbour', icon: '🏘️', text: 'Visit {n} other shops', goals: [1, 5, 20] },
    quests: { name: 'Quest hunter', icon: '📜', text: 'Finish {n} daily quests', goals: [3, 30, 150] },
    streak: { name: 'Every day', icon: '🔥', text: 'Play {n} days in a row', goals: [3, 7, 30] },
  };
  const ACH_REWARD = [75, 250, 800, 3000];
  // For completing part of a set: cards needed and reward (times the set's price factor).
  const SET_REWARDS = [{ need: 10, money: 60 }, { need: 20, money: 200 }, { need: 24, money: 500 }, { need: 30, money: 2500 }];
  const MAX_OWNERS = 4;
  const AUCTION = { minutes: [3, 10, 60, 480], cut: 0.05, perPlayer: 5, snipe: 15 };

  const TACTICS = { strike: { name: 'Strike', beats: 'trick', icon: '⚔️' }, guard: { name: 'Guard', beats: 'strike', icon: '🛡️' }, trick: { name: 'Trick', beats: 'guard', icon: '✨' } };
  const levelFor = (xp) => 1 + Math.floor(Math.sqrt(xp / 60));
  const xpFor = (level) => 60 * (level - 1) * (level - 1);
  /* ---------- the card market: prices move, the same way for everybody ---------- */
  // Prices are a function of time, so every device can work out today's price and its history by itself.
  // What players buy and sell comes on top as `pressure`, which the server keeps and sends.
  const STEP_MS = 120000;
  const now = { step: null, pressure: {} };
  const setMarket = (step, pressure) => { now.step = step; if (pressure) now.pressure = pressure; };
  const stepAt = (ms) => Math.floor(ms / STEP_MS);
  const knot = (seed, i) => { let x = Math.imul(seed ^ Math.imul(i, 0x9e3779b1), 0x85ebca6b); x ^= x >>> 13; x = Math.imul(x, 0xc2b2ae35); x ^= x >>> 16; return (x >>> 0) / 2147483648 - 1; };
  const wave = (seed, t) => { const i = Math.floor(t), f = t - i, k = f * f * (3 - 2 * f); return knot(seed, i) * (1 - k) + knot(seed, i + 1) * k; };
  const drift = (seed, step) => 0.5 * wave(seed, step / 47) + 0.32 * wave(seed + 1, step / 13) + 0.18 * wave(seed + 2, step / 3.7);
  // News: something makes a set, an element or one card hot or cold for an hour.
  const NEWS_EVERY = 10, NEWS_FOR = 30;
  function newsItem(i) {
    const h = hash('news' + i), kind = h % 10 < 4 ? 'set' : h % 10 < 7 ? 'element' : 'card', up = (h >>> 5) % 100 < 62, size = (0.18 + ((h >>> 9) % 34) / 100) * (up ? 1 : -0.75);
    const sets = Object.keys(SETS), els = Object.keys(ELEMENTS), a = sets[(h >>> 13) % sets.length];
    return { id: i, kind, up, size, why: (h >>> 17) % 4, target: kind === 'set' ? a : kind === 'element' ? els[(h >>> 13) % els.length] : `${a}-${11 + ((h >>> 19) % 20)}` };
  }
  function news(step = now.step) {
    if (step === null) return [];
    const last = Math.floor(step / NEWS_EVERY), out = [];
    for (let i = last; i > last - NEWS_FOR / NEWS_EVERY; i--) { const n = newsItem(i), age = (step - i * NEWS_EVERY) / NEWS_FOR; out.push({ ...n, effect: n.size * Math.sin(Math.PI * Math.min(1, age + 0.12)) }); }
    return out;
  }
  const newsCache = { step: null, list: [] };
  const newsAt = (step) => { if (newsCache.step !== step) { newsCache.step = step; newsCache.list = news(step); } return newsCache.list; };
  const baseOf = (key) => String(key).replace('*', '');
  function factor(c, step) {
    let x = 0.4 * drift(c.seed, step) + 0.3 * drift(hash('set' + c.set), step) + 0.2 * drift(hash('el' + c.element), step);
    for (const n of newsAt(step)) if ((n.kind === 'set' && n.target === c.set) || (n.kind === 'element' && n.target === c.element) || (n.kind === 'card' && n.target === `${c.set}-${c.n}`)) x += n.effect;
    return Math.exp(x);
  }
  // What a card is worth right now. Before the market is known, its list value.
  function price(key, step = now.step) {
    const c = card(key);
    if (!c) return 0;
    if (step === null) return c.value;
    return Math.max(1, Math.round(c.value * factor(c, step) * (1 + (now.pressure[baseOf(key)] || 0))));
  }
  const history = (key, n = 40) => Array.from({ length: n }, (_, i) => price(key, now.step - (n - 1 - i)));
  const change = (key, back = 15) => (now.step === null ? 0 : price(key) / price(key, now.step - back) - 1);
  // A card or a graded card ("slab"): { card, grade? }.
  const slabPrice = (key, grade, step) => Math.max(1, Math.round(price(key, step) * (grade ? GRADES[grade].mult : 1)));
  // Sealed goods follow their set, but far more calmly.
  function demand(id) {
    const p = PRODUCTS[id];
    if (now.step === null) return p.market;
    const x = p.set ? 0.13 * drift(hash('set' + p.set), now.step) + newsAt(now.step).reduce((n, e) => n + (e.kind === 'set' && e.target === p.set ? e.effect * 0.4 : 0), 0) : 0.08 * drift(hash(id), now.step);
    return Math.max(1, Math.round(p.market * Math.exp(x)));
  }

  const EMOTES = ['👋', '❤️', '😂', '🎉', '👍', '😮'];

  return { PULLS, GOD_PACK, VITRINES, STYLES, PEOPLE, GRADES, GRADING, GRADING_MAX, DAILY, DAILY_BONUS, GIFTS, ACHIEVEMENTS, ACH_REWARD, SET_REWARDS, MAX_OWNERS, AUCTION, STEP_MS, setMarket, stepAt, news, price, slabPrice, history, change, demand, baseOf, market: now, ELEMENTS, RARITY, SETS, PRODUCTS, DECOR, SHELF_COST, SHELF_CAPACITY, DISPLAY_SLOTS, DELIVERY_SECONDS, EXPANSIONS, UPGRADES, STAFF, TACTICS, EMOTES, card, hash, levelFor, xpFor };
});
