'use strict';
// All panels, menus and two-player screens. Text from players is only ever set with textContent.
const UI = (() => {
  let App, S;
  const $ = (id) => document.getElementById(id);
  const C = Catalog;

  function h(tag, attrs, ...kids) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === undefined || v === null || v === false) continue;
      if (k === 'on') for (const [ev, fn] of Object.entries(v)) e.addEventListener(ev, fn);
      else if (k === 'class') e.className = v;
      else if (k === 'style') e.style.cssText = v;
      else e.setAttribute(k, v === true ? '' : v);
    }
    for (const kid of kids.flat(Infinity)) if (kid !== null && kid !== undefined && kid !== false) e.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
    return e;
  }
  const btn = (text, onClick, attrs = {}) => h('button', { type: 'button', ...attrs, on: { click: onClick } }, text);
  const meter = (value, max, color) => h('div', { class: 'meter' }, h('i', { style: `width:${Math.max(0, Math.min(100, (value / max) * 100))}%;${color ? 'background:' + color : ''}` }));
  const act = (a, args) => App.act(a, args);
  const partner = () => S.shop && S.shop.members && S.shop.members.find((m) => m.id !== S.me.id);
  const level = () => C.levelFor(S.shop.xp);
  const cardValue = (keys) => keys.reduce((n, k) => n + C.card(k).value, 0);
  const sortedKeys = (cards, sort) => Object.keys(cards).sort((a, b) => {
    const x = C.card(a), y = C.card(b);
    if (sort === 'number') return x.set.localeCompare(y.set) || x.n - y.n;
    if (sort === 'rarity') return y.rank - x.rank || y.value - x.value;
    return y.value - x.value || x.name.localeCompare(y.name);
  });

  function stepper(value, onChange, step = 1) {
    return h('span', { class: 'stepper' }, btn('−', () => onChange(Math.max(1, value - step)), { class: 'small', 'aria-label': 'lower' }), h('b', {}, '$' + value), btn('+', () => onChange(value + step), { class: 'small', 'aria-label': 'raise' }));
  }

  async function copy(text) {
    try { await navigator.clipboard.writeText(text); }
    catch {
      const t = h('textarea', {}, text);
      document.body.append(t); t.select(); document.execCommand('copy'); t.remove();
    }
    toast('Copied', 'good');
  }

  function toast(text, kind = 'info', onClick) {
    const box = $('toasts');
    const t = h('div', { class: `toast ${kind}`, on: onClick ? { click: () => { t.remove(); onClick(); } } : {} }, text);
    box.append(t);
    while (box.children.length > 3) box.firstChild.remove();
    setTimeout(() => t.remove(), kind === 'rare' || kind === 'watch' ? 5000 : 2800);
  }

  /* ---------- bottom sheet ---------- */
  let sheet = null, pressing = false, pending = { sheet: false, overlay: false, prompt: false };
  const panels = {};
  function open(name, args = {}) {
    sheet = { name, args };
    renderSheet(true);
    if (name === 'chat') { S.unread = 0; nav(); }
  }
  function close() { sheet = null; $('sheet').hidden = true; $('sheet').replaceChildren(); }
  function renderSheet(fresh) {
    const el = $('sheet');
    if (!sheet || !S.shop) return;
    const panel = panels[sheet.name];
    if (!fresh && el.contains(document.activeElement) && document.activeElement.tagName === 'INPUT') return;
    const oldBody = el.querySelector('.body'), top = !fresh && oldBody ? oldBody.scrollTop : 0;
    const content = panel.body(sheet.args);
    if (content === null) return close();
    const body = h('div', { class: 'body' }, content);
    el.replaceChildren(h('div', { class: 'head' }, sheet.args.back && btn('‹', () => open(...sheet.args.back), { class: 'small ghost', 'aria-label': 'Back' }), h('h2', { class: 'grow' }, panel.title(sheet.args)), btn('✕', close, { class: 'small ghost', 'aria-label': 'Close' })), body);
    el.hidden = false;
    body.scrollTop = top;
  }

  panels.stock = {
    deps: ['storage', 'money', 'prices', 'deliveries', 'xp', 'today', 'rep'], title: () => 'Order & prices',
    body: () => {
      const s = S.shop;
      return [
        h('div', { class: 'box dim' }, `Day ${s.day} · $${s.today.revenue} sales · ${s.today.served} served · ${s.today.lost} lost · reputation ${Math.round(s.rep)}%`),
        s.deliveries.length > 0 && h('div', { class: 'box' }, s.deliveries.map((d) => h('div', {}, '🚚 ', Object.entries(d.items).map(([k, n]) => `${n}× ${C.PRODUCTS[k].name}`), d.arrived ? ' · at the door' : ' · on the way')),
          s.deliveries.some((d) => d.arrived) && btn('📦 Walk over & unpack', () => App.unpack(), { class: 'good', style: 'width:100%;margin-top:8px' })),
        Object.entries(C.PRODUCTS).map(([id, p]) => {
          if (p.level > level()) return h('div', { class: 'box dim' }, `🔒 ${p.name} · shop level ${p.level}`);
          return h('div', { class: 'box', 'data-product': id },
            h('div', { class: 'row' }, h('span', { class: 'chip', style: `background:${p.color}` }), h('b', { class: 'grow' }, p.name), h('span', { class: 'dim' }, `storage ${s.storage[id] || 0}`)),
            h('div', { class: 'row', style: 'margin-top:6px' }, h('span', { class: 'dim grow' }, `Your price (market $${p.market})`), stepper(s.prices[id], (v) => act('price', { product: id, price: v }))),
            h('div', { class: 'row', style: 'margin-top:6px' }, btn(`Order ${p.unit} ×${p.per} · $${p.cost}`, () => act('order', { product: id, qty: 1 }), { class: 'primary grow', disabled: s.money < p.cost })));
        }),
      ];
    },
  };

  panels.rack = {
    deps: ['storage'], title: () => 'Storage',
    body: () => {
      const have = Object.entries(C.PRODUCTS).filter(([id]) => S.shop.storage[id] > 0);
      return [
        h('p', { class: 'dim' }, 'Take a carton, carry it to a shelf and put the items in by hand.'),
        have.map(([id, p]) => h('button', { type: 'button', class: 'good', 'data-carton': id, style: 'width:100%;margin-bottom:8px', on: { click: () => App.hold(id) } }, `📦 ${p.name} (${S.shop.storage[id]})`)),
        !have.length && h('p', {}, 'Storage is empty.'),
        S.held && btn('⬇ Put my carton back', () => { App.putBack(); close(); }, { class: 'small', style: 'width:100%;margin-bottom:8px' }),
        btn('📱 Order more', () => open('stock'), { style: 'width:100%' }),
      ];
    },
  };

  panels.shelf = {
    deps: ['fixtures', 'storage', 'prices', 'xp', 'upgrades'], title: () => 'Shelf & price',
    body: ({ id }) => {
      const s = S.shop, f = s.fixtures.find((x) => x.id === id);
      if (!f) return null;
      const cap = C.SHELF_CAPACITY[s.upgrades.shelves], p = f.product && C.PRODUCTS[f.product];
      if (!p) return [h('p', {}, 'This shelf is empty. Take any carton from storage and put items on it.'), btn('📱 Order stock', () => open('stock'), { style: 'width:100%' })];
      const stored = s.storage[f.product] || 0;
      return [
        h('div', { class: 'box' },
          h('div', { class: 'row' }, h('b', { class: 'grow' }, p.name), h('span', {}, `${f.count} / ${cap}`)), meter(f.count, cap, p.color),
          h('p', { class: 'dim' }, `${stored} more in storage`),
          h('div', { class: 'row' }, h('span', { class: 'dim grow' }, `Price (market $${p.market})`), stepper(s.prices[f.product], (v) => act('price', { product: f.product, price: v })))),
        btn(`📦 Carry ${p.name}`, () => App.hold(f.product), { class: 'good', style: 'width:100%;margin-bottom:8px', disabled: !stored || f.count >= cap }),
        btn('📤 Take everything off', () => act('clear', { fixture: id }), { class: 'small', style: 'width:100%' }),
      ];
    },
  };

  const wishText = (w) => `${w.element ? C.ELEMENTS[w.element].name + ' ' : ''}${C.RARITY[w.rarity].name} or better`;
  const matches = (key, w) => { const c = C.card(key); return c.rank >= C.RARITY[w.rarity].rank && (!w.element || c.element === w.element); };

  panels.counter = {
    deps: ['queue', 'today', 'open', 'money'], title: () => 'Cash register',
    body: () => {
      const s = S.shop, front = s.queue.find((q) => !q.wish && (!q.claimedBy || q.claimedBy === S.me.id));
      const friendServes = !front && s.queue.some((q) => !q.wish);
      return [
        h('div', { class: 'box row' }, h('div', { class: 'grow' }, h('b', {}, `Today: $${s.today.revenue}`), h('div', { class: 'dim' }, `${s.today.served} customers served`)), btn(s.open ? 'Close shop' : 'Open shop', () => act('setOpen', { open: !s.open }), { class: s.open ? 'bad' : 'good' })),
        front && btn(`💵 Serve ${front.name} · $${front.total}`, () => App.register(), { class: 'primary', style: 'width:100%;margin-bottom:8px;font-size:18px' }),
        friendServes && h('p', { class: 'dim' }, 'Your friend is at the register.'),
        !s.queue.length && h('p', { class: 'dim' }, s.open ? 'Nobody is waiting yet. Customers bring their items here.' : 'The shop is closed. Stock the shelves, then open up.'),
        s.queue.map((q) => h('div', { class: 'box' },
          h('div', { class: 'row' }, h('b', { class: 'grow' }, q.name), h('b', {}, q.wish ? `offers $${q.wish.offer}` : `$${q.total}`)),
          q.wish ? h('div', { class: 'row' }, h('span', { class: 'grow dim' }, `Wants a ${wishText(q.wish)} card`), btn('Offer a card', () => open('pick', { purpose: 'wish', customer: q.id, back: ['counter'] }), { class: 'small good' }))
            : h('div', { class: 'dim' }, q.items.map((i) => `${i.qty}× ${i.label}`).join(', ')),
          meter(q.left, q.max, q.left / q.max < 0.3 ? 'var(--red)' : null))),
      ];
    },
  };

  panels.pick = {
    deps: ['me', 'queue'], title: (a) => (a.purpose === 'wish' ? 'Sell which card?' : 'Display which card?'),
    body: (a) => {
      let keys = sortedKeys(S.me.cards);
      const wish = a.purpose === 'wish' && (S.shop.queue.find((q) => q.id === a.customer) || {}).wish;
      if (a.purpose === 'wish') { if (!wish) return null; keys = keys.filter((k) => matches(k, wish)); }
      if (!keys.length) return h('p', { class: 'dim' }, 'You have no matching card. Open some packs!');
      return h('div', { class: 'grid' }, keys.map((key) => CardArt.el(key, {
        count: S.me.cards[key], tag: S.me.favs[key] ? '♥' : '',
        onClick: async () => {
          if (a.purpose === 'wish') { if (await act('fulfill', { customer: a.customer, card: key })) open('counter'); }
          else open('card', { key, back: ['pick', a] });
        },
      })));
    },
  };

  panels.display = {
    deps: ['display', 'upgrades', 'money'], title: () => 'Display case',
    body: () => {
      const s = S.shop, visitor = S.role === 'visitor';
      return [
        h('p', { class: 'dim' }, visitor ? 'Singles for sale. You pay with your own shop’s money.' : `${s.display.length} of ${C.DISPLAY_SLOTS[s.upgrades.display]} slots used. Customers buy singles from here.`),
        !visitor && btn('＋ Add a card from my binder', () => open('pick', { purpose: 'display', back: ['display'] }), { class: 'primary', style: 'width:100%;margin-bottom:10px' }),
        h('div', { class: 'grid' }, s.display.map((d) => h('div', {}, CardArt.el(d.card),
          visitor ? btn(`Buy $${d.price}`, () => act('buyCard', { id: d.id }), { class: 'small good', style: 'width:100%' })
            : btn(`$${d.price} · take back`, () => act('unlist', { id: d.id }), { class: 'small', style: 'width:100%' })))),
        visitor && !s.display.length && h('p', { class: 'dim' }, 'Nothing is for sale right now.'),
      ];
    },
  };

  const owned = (cards, set) => new Set(Object.keys(cards).filter((k) => C.card(k).set === set).map((k) => C.card(k).n)).size;
  const binderView = { set: 'all', sort: 'value', missing: false };
  panels.binder = {
    deps: ['me'], title: () => 'My binder',
    body: () => {
      const v = binderView, cards = S.me.cards, total = Object.values(cards).reduce((a, b) => a + b, 0);
      const set = (k, val) => () => { v[k] = val; renderSheet(true); };
      let grid;
      if (v.missing && v.set !== 'all') {
        grid = C.SETS[v.set].cards.map((c) => {
          const have = [`${v.set}-${c.n}*`, `${v.set}-${c.n}`].filter((k) => cards[k]);
          return have.length ? have.map((k) => CardArt.el(k, { count: cards[k], tag: S.me.favs[k] ? '♥' : '', onClick: () => open('card', { key: k, back: ['binder'] }) }))
            : h('div', { class: 'back', title: c.name }, h('div', { style: 'font-size:11px;text-align:center' }, `#${c.n}`, h('br'), c.name));
        });
      } else {
        grid = sortedKeys(cards, v.sort).filter((k) => v.set === 'all' || C.card(k).set === v.set)
          .map((key) => CardArt.el(key, { count: cards[key], tag: S.me.favs[key] ? '♥' : '', onClick: () => open('card', { key, back: ['binder'] }) }));
      }
      return [
        h('p', { class: 'dim' }, `${total} cards · worth $${Object.entries(cards).reduce((n, [k, c]) => n + C.card(k).value * c, 0)}`),
        h('div', { class: 'row wrap' }, btn('All', set('set', 'all'), { class: 'small' + (v.set === 'all' ? ' on' : '') }), Object.entries(C.SETS).map(([id, s]) => btn(`${s.name} ${owned(cards, id)}/${s.cards.length}`, set('set', id), { class: 'small' + (v.set === id ? ' on' : '') }))),
        h('div', { class: 'row wrap', style: 'margin:8px 0' }, ['value', 'rarity', 'number'].map((s) => btn('Sort: ' + s, set('sort', s), { class: 'small ghost' + (v.sort === s ? ' on' : '') })),
          v.set !== 'all' && btn(v.missing ? 'Hide missing' : 'Show missing', set('missing', !v.missing), { class: 'small ghost' }),
          btn('Sell spares', () => act('sellSpares'), { class: 'small' })),
        h('div', { class: 'grid' }, grid),
      ];
    },
  };

  panels.card = {
    deps: ['me', 'display'], title: (a) => C.card(a.key).name,
    body: (a) => {
      const n = S.me.cards[a.key] || 0, c = C.card(a.key);
      if (!n) return null;
      a.price = a.price || c.value;
      const el = CardArt.el(a.key, { cls: 'big' });
      return [
        el,
        h('p', { style: 'text-align:center' }, `${c.rarityName}${c.foil ? ' foil' : ''} · ${C.ELEMENTS[c.element].name} · ${c.setName} #${c.n}`, h('br'), `Power ${c.power} · market $${c.value} · you own ${n}`),
        h('div', { class: 'box row' }, h('span', { class: 'grow' }, 'Display case price'), stepper(a.price, (v) => { a.price = v; renderSheet(true); }, Math.max(1, Math.round(c.value / 10)))),
        btn('Put in display case', async () => { if (await act('list', { card: a.key, price: a.price })) open('display'); }, { class: 'primary', style: 'width:100%;margin-bottom:8px' }),
        h('div', { class: 'row wrap' },
          btn(`Sell 1 to wholesaler · $${Math.max(1, Math.floor(c.value * 0.4))}`, () => act('quicksell', { card: a.key, n: 1 }), { class: 'small grow' }),
          btn(S.me.favs[a.key] ? '♥ Favourite' : '♡ Favourite', () => act('fav', { card: a.key }), { class: 'small' })),
      ];
    },
  };

  panels.packs = {
    deps: ['storage', 'xp', 'members', 'reveals'], title: () => 'Booster packs',
    body: () => [
      S.shop.reveals.filter((r) => r.owners.includes(S.me.id)).map((r) => btn(`▶ Continue opening (${r.idx}/${r.n})`, () => { S.hidden.delete(r.id); S.finalReveal = null; close(); renderOverlay(); }, { class: 'primary', id: 'resume', style: 'width:100%;margin-bottom:10px' })),
      Object.entries(C.SETS).map(([id, set]) => {
        const stock = S.shop.storage['pack_' + id] || 0;
        if (set.level > level()) return h('div', { class: 'box dim' }, `🔒 ${set.name} · shop level ${set.level}`);
        return h('div', { class: 'box' }, h('div', { class: 'row' }, h('span', { class: 'chip', style: `background:${C.PRODUCTS['pack_' + id].color}` }), h('b', { class: 'grow' }, set.name), h('span', { class: 'dim' }, `${stock} in storage`)),
          h('div', { class: 'row', style: 'margin-top:8px' }, [1, 3, 5].map((n) => btn(`Open ${n}`, () => App.openPacks(id, n), { class: (n === 1 ? 'primary' : '') + ' grow', disabled: stock < n }))));
      }),
      h('div', { class: 'row' }, btn('👯 Open together', () => open('setup', { type: 'party', back: ['packs'] }), { class: 'grow' }), btn('🔥 Pull-off', () => open('setup', { type: 'pulloff', back: ['packs'] }), { class: 'grow' }), btn('Order packs', () => open('stock'), { class: 'small' })),
      h('p', { class: 'dim' }, 'Each pack: 3 commons, 1 uncommon and 1 card that is Rare (80%), Holo (17%) or Legendary (3%). Any card has a 4% chance to be foil.'),
    ],
  };

  const setup = { set: 'ember', packs: 2 };
  panels.setup = {
    deps: ['storage', 'members', 'xp'], title: (a) => (a.type === 'party' ? 'Open packs together' : 'Rare Pull-off'),
    body: (a) => {
      const friend = partner(), stock = S.shop.storage['pack_' + setup.set] || 0;
      const choose = (k, v) => () => { setup[k] = v; renderSheet(true); };
      return [
        h('p', { class: 'dim' }, a.type === 'party' ? 'Both of you flip cards on the same screen at the same time. Cards go to whoever’s pack they are in.' : 'Cards flip on their own. The higher total card value wins the round. Everyone keeps their own cards.'),
        h('div', { class: 'row wrap' }, Object.entries(C.SETS).filter(([, s]) => s.level <= level()).map(([id, s]) => btn(s.name, choose('set', id), { class: 'small' + (setup.set === id ? ' on' : '') }))),
        h('h3', {}, 'Packs each'),
        h('div', { class: 'row' }, [1, 2, 3, 5].map((n) => btn(String(n), choose('packs', n), { class: 'grow' + (setup.packs === n ? ' on' : '') }))),
        h('p', { class: 'dim' }, `Uses ${setup.packs * 2} packs from storage (you have ${stock}).`),
        btn(friend && friend.online ? `Invite ${friend.name}` : 'Your friend needs to be in the shop', async () => { if (await act('invite', { type: a.type, set: setup.set, packs: setup.packs })) close(); }, { class: 'primary', style: 'width:100%', disabled: !(friend && friend.online) || stock < setup.packs * 2 }),
      ];
    },
  };

  panels.together = {
    deps: ['members', 'challenges', 'trophies', 'visitCode'], title: () => 'Together',
    body: () => {
      const friend = partner(), on = !!(friend && friend.online);
      const input = h('input', { placeholder: 'Visit code (V…)', maxlength: 6, autocapitalize: 'characters', autocomplete: 'off', 'aria-label': 'Visit code' });
      return [
        h('div', { class: 'box row' }, h('span', { class: 'dot' + (on ? ' on' : '') }), h('b', { class: 'grow' }, friend ? `${friend.name} is ${on ? 'here' : 'away'}` : 'No co-owner yet'), !friend && btn('Invite', () => open('invite'), { class: 'small primary' })),
        h('div', { class: 'row wrap' },
          btn('🎁 Open packs together', () => open('setup', { type: 'party', back: ['together'] }), { class: 'grow', disabled: !on }),
          btn('🔥 Rare Pull-off', () => open('setup', { type: 'pulloff', back: ['together'] }), { class: 'grow', disabled: !on }),
          btn('🔁 Trade cards', async () => { if (await act('invite', { type: 'trade' })) close(); }, { class: 'grow', disabled: !on }),
          btn('🏆 Card tournament', async () => { if (await act('invite', { type: 'tourney' })) close(); }, { class: 'grow', disabled: !on }),
          btn('📊 Compare collections', () => open('compare', { back: ['together'] }), { class: 'grow', disabled: !friend })),
        h('h3', {}, 'Shared challenges'),
        S.shop.challenges.map((c) => h('div', { class: 'box' }, h('div', { class: 'row' }, h('span', { class: 'grow' }, c.text), h('b', {}, `$${c.money}`)), meter(c.progress, c.goal), h('span', { class: 'dim' }, `${c.progress} / ${c.goal}`))),
        h('h3', {}, 'Visit another shop'),
        h('div', { class: 'row' }, input, btn('Visit', () => App.visit(input.value), { class: 'primary' })),
        h('p', { class: 'dim' }, `Your shop’s visit code: ${S.shop.visitCode}. Visitors can look around and buy singles, nothing else.`),
        h('h3', {}, 'Trophies'),
        S.shop.trophies.length ? S.shop.trophies.slice(0, 12).map((t) => h('div', { class: 'dim' }, t.text)) : h('p', { class: 'dim' }, 'Win a tournament or finish a challenge.'),
      ];
    },
  };

  panels.compare = {
    deps: ['me', 'members'], title: () => 'Compare collections',
    body: () => {
      const members = S.shop.members;
      // As a visitor you compare with the shop's owners, whose binders are private: only what they display.
      const other = S.role === 'visitor' ? { name: S.shop.name + ' (on display)', cards: Object.fromEntries(S.shop.display.map((d) => [d.card, 1])) } : partner();
      if (!other || !other.cards || !members) return h('p', { class: 'dim' }, 'Nobody to compare with yet.');
      const value = (cards) => Object.entries(cards).reduce((n, [k, c]) => n + C.card(k).value * c, 0);
      const rows = [['Cards', (c) => Object.values(c).reduce((a, b) => a + b, 0)], ['Different cards', (c) => Object.keys(c).length], ['Value', (c) => '$' + value(c)],
        ...Object.entries(C.SETS).map(([id, s]) => [s.name, (c) => `${owned(c, id)}/${s.cards.length}`])];
      const onlyMine = sortedKeys(S.me.cards).filter((k) => !other.cards[k]), onlyTheirs = sortedKeys(other.cards).filter((k) => !S.me.cards[k]);
      return [
        h('div', { class: 'box' }, h('div', { class: 'row' }, h('span', { class: 'grow' }), h('b', {}, 'You'), h('b', { style: 'width:90px;text-align:right' }, other.name.slice(0, 12))),
          rows.map(([label, fn]) => h('div', { class: 'row' }, h('span', { class: 'grow dim' }, label), h('span', {}, fn(S.me.cards)), h('span', { style: 'width:90px;text-align:right' }, fn(other.cards))))),
        h('h3', {}, `Only you have (${onlyMine.length})`), h('div', { class: 'grid tight' }, onlyMine.slice(0, 24).map((k) => CardArt.el(k))),
        h('h3', {}, `Only ${other.name} has (${onlyTheirs.length})`), h('div', { class: 'grid tight' }, onlyTheirs.slice(0, 24).map((k) => CardArt.el(k))),
      ];
    },
  };

  panels.build = {
    deps: ['money', 'upgrades', 'employees', 'expansion', 'xp', 'fixtures'], title: () => 'Build & staff',
    body: () => {
      const s = S.shop, next = C.EXPANSIONS[s.expansion + 1], shelves = s.fixtures.filter((f) => f.type === 'shelf').length, max = C.EXPANSIONS[s.expansion].shelves;
      return [
        h('h3', { style: 'margin-top:0' }, 'Decorate & furnish'),
        h('div', { class: 'row wrap' },
          btn(`🗄️ Shelf $${C.SHELF_COST} (${shelves}/${max})`, () => App.startPlacing('shelf'), { class: 'small', disabled: s.money < C.SHELF_COST || shelves >= max }),
          Object.entries(C.DECOR).map(([id, d]) => btn(`${d.icon} ${d.name} $${d.cost}`, () => App.startPlacing(id), { class: 'small', disabled: s.money < d.cost }))),
        btn('✋ Move or sell furniture', () => App.startMoving(), { style: 'width:100%;margin-top:8px' }),
        h('h3', {}, 'Expand the building'),
        next ? btn(`🏗️ Expand to ${next.size[0]}×${next.size[1]} · $${next.cost}${level() < next.level ? ` (level ${next.level})` : ''}`, () => act('expand'), { class: 'primary', style: 'width:100%', disabled: s.money < next.cost || level() < next.level }) : h('p', { class: 'dim' }, 'Fully expanded.'),
        h('h3', {}, 'Upgrade equipment'),
        Object.entries(C.UPGRADES).map(([id, u]) => {
          const l = s.upgrades[id], cost = u.costs[l];
          return h('div', { class: 'box row' }, h('div', { class: 'grow' }, h('b', {}, `${u.name} ${'★'.repeat(l)}`), h('div', { class: 'dim' }, l < u.costs.length ? u.effects[l] : 'Maxed out')), l < u.costs.length && btn(`$${cost}`, () => act('upgrade', { id }), { disabled: s.money < cost }));
        }),
        h('h3', {}, 'Employees'),
        Object.entries(C.STAFF).map(([role, st]) => h('div', { class: 'box row' }, h('div', { class: 'grow' }, h('b', {}, st.name), h('div', { class: 'dim' }, `${st.does}. $${st.wage} per minute while open.`)),
          s.employees[role] ? btn('Let go', () => act('dismiss', { role }), { class: 'small bad' }) : btn(`Hire $${st.hire}`, () => act('hire', { role }), { disabled: s.money < st.hire }))),
      ];
    },
  };

  panels.invite = {
    deps: ['inviteCode', 'members', 'name', 'visitCode'], title: () => 'Invite & settings',
    body: () => {
      const s = S.shop, link = `${location.origin}/?join=${s.inviteCode}`, friend = partner();
      const name = h('input', { value: s.name, maxlength: 24, 'aria-label': 'Shop name' });
      return [
        S.temporary && h('div', { class: 'box', style: 'border:2px solid var(--red)' }, '⚠ This server has no permanent storage. Saves are lost when it restarts. See the setup guide.'),
        h('div', { class: 'box' }, h('p', { class: 'dim', style: 'text-align:center' }, 'Invitation code'), h('div', { class: 'code', id: 'invite-code' }, s.inviteCode),
          h('input', { readonly: true, value: link, id: 'invite-link', 'aria-label': 'Invitation link', on: { focus: (e) => e.target.select() } }),
          h('div', { class: 'row', style: 'margin-top:8px' }, btn('Copy link', () => copy(link), { class: 'primary grow' }), navigator.share && btn('Share…', () => navigator.share({ title: 'Join my card shop', text: `Join my card shop! Code ${s.inviteCode}`, url: link }).catch(() => {}), { class: 'grow' })),
          friend && h('p', { class: 'dim' }, `${friend.name} co-owns this shop. The shop is full.`)),
        h('div', { class: 'box' }, h('b', {}, `Visit code: ${s.visitCode}`), h('p', { class: 'dim' }, 'For others who only want to look around.'), btn('Copy visit link', () => copy(`${location.origin}/?visit=${s.visitCode}`), { class: 'small' })),
        h('div', { class: 'box' }, h('b', {}, 'Play on another phone or PC'), h('p', { class: 'dim' }, 'Your player link brings your binder and shop with you. Keep it private: anyone with it can play as you.'), btn('Copy my player link', () => copy(`${location.origin}/#key=${S.token}`), { class: 'small' })),
        h('div', { class: 'row' }, name, btn('Rename', () => { name.blur(); act('rename', { name: name.value }); })),
        h('div', { class: 'row wrap', style: 'margin-top:10px' },
          btn(Sound.muted ? '🔇 Sound off' : '🔊 Sound on', () => { Sound.toggle(); renderSheet(true); }, { class: 'small', id: 'sound' }),
          btn(Music.on && !Sound.muted ? '🎵 Music on' : '🎵 Music off', () => { if (Sound.muted) { Sound.toggle(); if (!Music.on) Music.toggle(); } else Music.toggle(); renderSheet(true); }, { class: 'small', id: 'music' }),
          btn('New invite code', () => { if (confirm('The old code and link stop working. Continue?')) act('newCode'); }, { class: 'small' }),
          friend && s.owner === S.me.id && btn(`Remove ${friend.name}`, () => { if (confirm(`Remove ${friend.name} from this shop?`)) act('removePartner'); }, { class: 'small bad' }),
          btn('Main menu', () => App.leave(), { class: 'small ghost' })),
      ];
    },
  };

  panels.log = {
    deps: ['log', 'today', 'money'], title: () => 'Shop diary',
    body: () => [h('p', {}, `💰 $${S.shop.money} shared · day ${S.shop.day}`), S.shop.log.map((l) => h('div', { class: 'dim', style: 'padding:3px 0' }, `${new Date(l.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}  ${l.text}`))],
  };

  const chatLine = (m) => h('div', {}, h('b', {}, m.name + ': '), m.text);
  panels.chat = {
    deps: [], title: () => 'Chat',
    body: () => {
      const input = h('input', { placeholder: 'Message…', maxlength: 160, enterkeyhint: 'send', 'aria-label': 'Message' });
      const submit = () => { if (input.value.trim() && Net.send({ t: 'chat', text: input.value })) input.value = ''; };
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); });
      const list = h('div', { class: 'box chat', id: 'chatlist' }, S.chat.length ? S.chat.map(chatLine) : h('div', { class: 'dim' }, 'Say hi 👋'));
      setTimeout(() => { list.scrollTop = 1e6; }, 0);
      return [h('div', { class: 'row', style: 'justify-content:space-between;margin-bottom:8px' }, C.EMOTES.map((e) => btn(e, () => { Net.send({ t: 'emote', e }); close(); }, { class: 'small' }))), list, h('div', { class: 'row' }, input, btn('Send', submit, { class: 'primary' }))];
    },
  };
  function chat(m) {
    const list = $('chatlist');
    if (sheet && sheet.name === 'chat' && list) { list.append(chatLine(m)); list.scrollTop = 1e6; }
    else if (m.id !== S.me.id) { S.unread++; nav(); toast(`💬 ${m.name}: ${m.text}`, 'info', () => open('chat')); }
  }

  /* ---------- HUD ---------- */
  function hud() {
    const el = $('hud');
    if (!S.shop) { el.hidden = true; return; }
    el.hidden = false;
    const s = S.shop, lv = level(), friend = partner();
    if (S.role === 'visitor') {
      el.replaceChildren(h('span', { class: 'pill' }, `👀 Visiting ${s.name}`), btn(`❤️ ${s.likes}`, () => act('like'), { class: 'pill' }), btn('Leave', () => App.leave(), { class: 'pill' }));
      return;
    }
    el.replaceChildren(
      btn(`💰 $${s.money}`, () => open('log'), { class: 'pill', id: 'money' }),
      h('button', { class: 'pill', type: 'button', on: { click: () => open('together') } }, `⭐ ${lv}`, h('span', { class: 'bar' }, h('i', { style: `width:${((s.xp - C.xpFor(lv)) / (C.xpFor(lv + 1) - C.xpFor(lv))) * 100}%` }))),
      btn(s.open ? '🟢 Open' : '🔴 Closed', () => act('setOpen', { open: !s.open }), { class: 'pill', id: 'opensign' }),
      h('button', { class: 'pill', type: 'button', id: 'friend', on: { click: () => open('invite') } }, friend ? [h('span', { class: 'dot' + (friend.online ? ' on' : '') }), friend.name] : '➕ Invite'),
      btn('☰', () => open('invite'), { class: 'pill', 'aria-label': 'Menu' }));
  }
  function nav() {
    const el = $('nav');
    if (!S.shop) { el.hidden = true; return; }
    el.hidden = false;
    const item = (icon, label, fn, badge) => h('button', { type: 'button', 'data-nav': label, on: { click: fn } }, h('b', {}, icon), label === 'Stock' ? 'Order' : label, badge ? h('span', { class: 'badge' }, badge) : null);
    const toggle = (name) => () => (sheet && sheet.name === name ? close() : open(name));
    el.replaceChildren(...(S.role === 'visitor'
      ? [item('🃏', 'Cards', toggle('display')), item('📊', 'Compare', toggle('compare')), item('💬', 'Chat', toggle('chat'), S.unread), item('🚪', 'Leave', () => App.leave())]
      : [item('📱', 'Stock', toggle('stock'), (S.shop.deliveries || []).filter((d) => d.arrived).length), item('📒', 'Binder', toggle('binder')), item('🎁', 'Packs', toggle('packs')), item('🤝', 'Together', toggle('together')), item('🔨', 'Build', toggle('build')), item('💬', 'Chat', toggle('chat'), S.unread)]));
  }

  /* ---------- pack reveal, trade and tournament screens ---------- */
  function currentReveal() {
    if (!S.shop || S.role === 'visitor') return null;
    if (S.finalReveal) return S.finalReveal;
    return (S.shop.reveals || []).find((r) => (r.owners.includes(S.me.id) && !S.hidden.has(r.id)) || r.id === S.watch) || null;
  }

  const torn = new Set();
  function sealed(r) {
    const color = C.PRODUCTS['pack_' + r.set].color;
    const pack = h('button', { type: 'button', class: 'pack', id: 'tear', style: `--pack:${color}`, 'aria-label': 'Tear the pack open', on: { click: () => {
      if (pack.classList.contains('ripping')) return;
      pack.classList.add('ripping');
      Sound.tear();
      setTimeout(() => { torn.add(r.id); renderOverlay(); act('flip', { id: r.id }); }, 450);
    } } }, h('span', { class: 'lid' }), h('b', {}, C.SETS[r.set].name), h('span', { class: 'star' }, '✦'), h('small', {}, 'BOOSTER · 5 CARDS'));
    return [
      h('h2', {}, `Opening ${C.SETS[r.set].name}`),
      pack,
      h('p', { style: 'text-align:center;font-weight:800' }, 'Tap the pack to tear it open'),
      h('div', { class: 'row', style: 'justify-content:center' }, btn('Later', () => { S.hidden.add(r.id); renderOverlay(); }, { class: 'ghost' })),
    ];
  }

  function revealScreen(r) {
    const mine = r.owners.includes(S.me.id);
    if (mine && r.type === 'solo' && r.idx === 0 && !r.done && !torn.has(r.id)) return sealed(r);
    const title = r.done && r.type === 'pulloff' ? (r.winner ? (r.winner === S.me.id ? '🏆 You win the Pull-off!' : `${r.names[r.winner]} wins the Pull-off`) : '🤝 A draw!')
      : r.type === 'party' ? '👯 Pack party' : r.type === 'pulloff' ? '🔥 Rare Pull-off' : mine ? `Opening ${C.SETS[r.set].name}` : `Watching ${r.names[r.owners[0]]} open packs`;
    const canFlip = mine && r.type !== 'pulloff' && !r.done;
    const column = (id) => {
      const cards = r.rows[id], last = cards[cards.length - 1];
      const shine = last ? C.card(last).rank : 0;
      return h('div', { 'data-owner': id },
        h('b', {}, id === S.me.id ? 'You' : r.names[id]), h('div', { class: 'dim' }, `${cards.length}/${r.n} · $${cardValue(cards)}`),
        // Tapping the card in your hand turns up the next one.
        h('div', { class: 'big' + (shine >= 2 ? ' glow g' + shine : ''), style: 'margin-top:6px', on: canFlip && id === S.me.id ? { click: () => act('flip', { id: r.id }) } : {} }, last ? CardArt.el(last, { cls: r.done ? '' : 'flipin' }) : h('div', { class: 'back' }, '🎴')),
        h('div', { class: 'strip' }, cards.slice(0, -1).map((k) => CardArt.el(k))));
    };
    const dismiss = () => { if (r.done) S.finalReveal = null; else S.hidden.add(r.id); S.watch = null; renderOverlay(); };
    return [
      h('h2', {}, title),
      h('div', { class: r.owners.length > 1 ? 'versus' : '', style: r.owners.length > 1 ? '' : 'text-align:center;max-width:340px;margin:0 auto' }, r.owners.map(column)),
      h('div', { class: 'row', style: 'justify-content:center;margin-top:16px;flex-wrap:wrap' },
        r.done ? btn('Done', dismiss, { class: 'primary' }) : [
          mine && r.type !== 'pulloff' && btn('Flip next card', () => act('flip', { id: r.id }), { class: 'primary', id: 'flip' }),
          mine && r.type !== 'pulloff' && btn('Reveal all', () => act('flip', { id: r.id, all: true }), { id: 'flipall' }),
          r.type === 'pulloff' && h('span', { class: 'dim' }, 'Cards flip on their own…'),
          btn(mine ? 'Later' : 'Stop watching', dismiss, { class: 'ghost' })]),
    ];
  }

  // A sound for every new card, louder for rarer ones.
  let heard = { id: null, n: 0 };
  function announce(r) {
    const rows = r.owners.map((id) => r.rows[id]), n = rows.reduce((a, x) => a + x.length, 0);
    if (heard.id !== r.id) heard = { id: r.id, n: 0 };
    if (n > heard.n) Sound.reveal(Math.max(...rows.map((x) => (x.length ? C.card(x[x.length - 1]).rank : 0))));
    heard.n = n;
  }

  let tradeFilter = 'value';
  function tradeScreen(a) {
    const me = S.me.id, other = a.ids.find((id) => id !== me), mine = a.offers[me], theirs = a.offers[other];
    const left = { ...S.me.cards };
    for (const k of mine) left[k]--;
    const offer = (keys) => act('tradeOffer', { cards: keys });
    const both = a.ready[me] && a.ready[other];
    return [
      h('h2', {}, `🔁 Trading with ${a.names[other]}`),
      h('div', { class: 'versus' },
        h('div', { class: 'box', id: 'my-offer' }, h('b', {}, `You give · $${cardValue(mine)}`), h('div', { class: 'grid tight' }, mine.map((k, i) => CardArt.el(k, { onClick: () => offer(mine.filter((_, j) => j !== i)) }))), h('div', { class: 'dim' }, a.ready[me] ? '✅ Ready' : 'Tap your cards below')),
        h('div', { class: 'box', id: 'their-offer' }, h('b', {}, `${a.names[other]} gives · $${cardValue(theirs)}`), h('div', { class: 'grid tight' }, theirs.map((k) => CardArt.el(k))), h('div', { class: 'dim' }, a.ready[other] ? '✅ Ready' : 'Choosing…'))),
      mine.some((k) => C.card(k).rank >= 3) && h('p', { style: 'text-align:center;color:var(--amber)' }, '⚠ Your offer includes a Holo or Legendary card.'),
      h('div', { class: 'row', style: 'justify-content:center;flex-wrap:wrap' },
        btn(a.ready[me] ? 'Not ready' : 'Ready', () => act('tradeReady', { ready: !a.ready[me] }), { class: a.ready[me] ? '' : 'primary', id: 'trade-ready', disabled: !mine.length && !theirs.length }),
        btn(a.confirm[me] ? `Waiting for ${a.names[other]}…` : 'Confirm trade', () => act('tradeConfirm'), { class: 'good', id: 'trade-confirm', disabled: !both || a.confirm[me] }),
        btn('Cancel', () => act('cancel'), { class: 'ghost' })),
      h('h3', {}, 'Your cards'),
      h('div', { class: 'grid', id: 'trade-binder' }, sortedKeys(S.me.cards, tradeFilter).filter((k) => left[k] > 0).map((k) => CardArt.el(k, { count: left[k], tag: S.me.favs[k] ? '♥' : '', onClick: () => mine.length < 12 && offer([...mine, k]) }))),
    ];
  }

  const battle = { id: null, deck: [], card: null, tactic: 'strike' };
  function tourneyScreen(a) {
    const me = S.me.id, other = a.ids.find((id) => id !== me);
    if (battle.id !== a.id) Object.assign(battle, { id: a.id, deck: [], card: null, tactic: 'strike' });
    const quit = btn(a.phase === 'done' ? 'Close' : 'Forfeit', () => act('cancel'), { class: a.phase === 'done' ? 'primary' : 'ghost', id: 'tourney-close' });
    const rules = h('p', { class: 'dim', style: 'text-align:center' }, '🔥 beats 🍃 beats 🪨 beats ⚡ beats 💧 beats 🔥 · ⚔️ Strike beats ✨ Trick beats 🛡️ Guard beats ⚔️ Strike');
    if (a.phase === 'deck') {
      const locked = a.locked[me], want = Math.min(5, Object.values(S.me.cards).reduce((x, y) => x + y, 0));
      const pool = sortedKeys(S.me.cards).flatMap((k) => Array(Math.min(S.me.cards[k], 5)).fill(k));
      const power = (i) => C.card(pool[i]).power;
      const chosen = battle.deck.filter((i) => i < pool.length);
      return [h('h2', {}, `🏆 Tournament vs ${a.names[other]}`), rules,
        h('div', { class: 'row', style: 'justify-content:center;flex-wrap:wrap' },
          locked ? h('b', {}, `Deck locked. Waiting for ${a.names[other]}…`) : [btn(`Lock deck (${chosen.length}/${want})`, () => act('deck', { cards: chosen.map((i) => pool[i]) }), { class: 'primary', id: 'lock-deck', disabled: chosen.length !== want }),
            btn('Pick strongest', () => { battle.deck = pool.map((_, i) => i).sort((x, y) => power(y) - power(x)).slice(0, want); renderOverlay(); }, { id: 'auto-deck' })], quit),
        !locked && h('div', { class: 'grid', style: 'margin-top:10px' }, pool.map((k, i) => CardArt.el(k, { cls: chosen.includes(i) ? 'picked' : '', onClick: () => { battle.deck = chosen.includes(i) ? chosen.filter((x) => x !== i) : chosen.length < 5 ? [...chosen, i] : chosen; renderOverlay(); } })))];
    }
    const deck = a.decks[me], theirs = a.decks[other], last = a.history[a.history.length - 1];
    const lastView = last && h('div', { class: 'box' },
      h('div', { style: 'text-align:center;font-weight:800' }, `Round ${last.round}: ${last.winner ? (last.winner === me ? 'you win it!' : a.names[other] + ' takes it') : 'draw'}`),
      h('div', { class: 'versus' }, [me, other].map((id) => h('div', {}, h('div', { class: 'big', style: 'max-width:110px' }, CardArt.el(last.plays[id].key)), h('b', {}, `${C.TACTICS[last.plays[id].tactic].icon} ${last.plays[id].score}`)))));
    const head = [h('h2', {}, `You ${a.score[me]} – ${a.score[other]} ${a.names[other]}`)];
    if (a.phase === 'done') return [...head, h('h2', {}, a.winner ? (a.winner === me ? '🏆 You are the champion!' : `${a.names[a.winner]} wins the tournament`) : 'A perfect tie!'), lastView, h('div', { style: 'text-align:center' }, quit)];
    const locked = a.locked[me];
    return [...head,
      h('p', { class: 'dim', style: 'text-align:center' }, `Round ${a.round} of 5 · first to 3${a.locked[other] ? ` · ${a.names[other]} has locked in` : ''}`), rules, lastView,
      h('div', { class: 'dim' }, `${a.names[other]}’s cards`), h('div', { class: 'strip' }, theirs.map((d) => CardArt.el(d.key, { cls: d.used ? 'used' : '' }))),
      h('div', { class: 'dim', style: 'margin-top:10px' }, 'Your cards'), h('div', { class: 'strip', id: 'hand' }, deck.map((d, i) => CardArt.el(d.key, { cls: d.used ? 'used' : battle.card === i ? 'picked' : '', onClick: () => { if (!d.used && !locked) { battle.card = i; renderOverlay(); } } }))),
      h('div', { class: 'row', style: 'justify-content:center;margin-top:10px' }, Object.entries(C.TACTICS).map(([id, t]) => btn(`${t.icon} ${t.name}`, () => { battle.tactic = id; renderOverlay(); }, { class: battle.tactic === id ? 'on' : '', disabled: locked }))),
      h('div', { class: 'row', style: 'justify-content:center;margin-top:10px' }, btn(locked ? `Waiting for ${a.names[other]}…` : 'Lock in', async () => { const i = battle.card; if (await act('pick', { i, tactic: battle.tactic })) battle.card = null; }, { class: 'primary', id: 'lock-in', disabled: locked || battle.card === null || (deck[battle.card] || {}).used }), quit)];
  }

  function renderOverlay() {
    const el = $('overlay');
    let content = null, kind = '';
    if (S.shop && S.role !== 'visitor') {
      const r = currentReveal(), a = S.shop.activity;
      if (r) { content = revealScreen(r); kind = 'reveal' + r.id; announce(r); }
      else if (a && a.status === 'active' && a.ids.includes(S.me.id)) { content = a.type === 'trade' ? tradeScreen(a) : tourneyScreen(a); kind = a.type + a.id; }
    }
    if (!content) { el.hidden = true; el.replaceChildren(); return; }
    const top = el.dataset.kind === kind ? el.scrollTop : 0;
    el.dataset.kind = kind;
    el.replaceChildren(h('div', { class: 'wrap' }, content));
    el.hidden = false;
    el.scrollTop = top;
  }

  function renderPrompt() {
    const el = $('prompt'), a = S.shop && S.shop.activity;
    const names = { trade: 'Trade cards', party: 'Open packs together', pulloff: 'Rare Pull-off', tourney: 'Card tournament' };
    if (!a || a.status !== 'invite' || !a.ids.includes(S.me.id)) { el.hidden = true; el.replaceChildren(); return; }
    const detail = a.set ? `${a.packs} × ${C.SETS[a.set].name} each` : '';
    el.replaceChildren(h('div', { class: 'box' }, a.to === S.me.id
      ? [h('h2', {}, `${a.names[a.from]} invites you`), h('p', {}, names[a.type]), h('p', { class: 'dim' }, detail),
        h('div', { class: 'row', style: 'justify-content:center' }, btn('Join', () => { close(); act('respond', { accept: true }); }, { class: 'good', id: 'accept' }), btn('Not now', () => act('respond', { accept: false }), { class: 'ghost' }))]
      : [h('p', {}, `Waiting for ${a.names[a.to]} to join “${names[a.type]}”…`), btn('Cancel', () => act('cancel'), { class: 'ghost' })]));
    el.hidden = false;
  }

  /* ---------- re-rendering without stealing taps ---------- */
  function flush() {
    if (pressing) return;
    if (pending.sheet) { pending.sheet = false; renderSheet(false); }
    if (pending.overlay) { pending.overlay = false; renderOverlay(); }
    if (pending.prompt) { pending.prompt = false; renderPrompt(); }
  }
  let scheduled = false;
  const schedule = () => { if (!scheduled) { scheduled = true; setTimeout(() => { scheduled = false; flush(); }, 30); } };
  function changed(keys) {
    const has = (...k) => k.some((x) => keys.includes(x));
    if (has('money', 'xp', 'open', 'members', 'likes', 'name', 'me')) hud();
    if (has('deliveries', 'me')) nav();
    if (sheet && panels[sheet.name].deps.some((d) => keys.includes(d))) pending.sheet = true;
    if (has('reveals', 'activity') || (has('me') && !$('overlay').hidden)) pending.overlay = true;
    if (has('activity')) pending.prompt = true;
    schedule();
  }

  function init(app) {
    App = app; S = app.S;
    for (const id of ['sheet', 'overlay', 'prompt']) $(id).addEventListener('pointerdown', () => { pressing = true; });
    const release = () => setTimeout(() => { pressing = false; flush(); }, 80);
    addEventListener('pointerup', release);
    addEventListener('pointercancel', release);
  }

  return { init, h, btn, toast, open, close, changed, hud, nav, chat, copy, renderOverlay, renderPrompt, isOpen: () => !!sheet };
})();
