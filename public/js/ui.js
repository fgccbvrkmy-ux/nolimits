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
      else e.setAttribute(k, v === true ? '' : (k === 'placeholder' || k === 'title' || k === 'aria-label') ? I18N.t(v) : v);
    }
    for (const kid of kids.flat(Infinity)) if (kid !== null && kid !== undefined && kid !== false) e.append(kid instanceof Node ? kid : document.createTextNode(I18N.t(String(kid))));
    return e;
  }
  const btn = (text, onClick, attrs = {}) => h('button', { type: 'button', ...attrs, on: { click: onClick } }, text);
  const meter = (value, max, color) => h('div', { class: 'meter' }, h('i', { style: `width:${Math.max(0, Math.min(100, (value / max) * 100))}%;${color ? 'background:' + color : ''}` }));
  const act = (a, args) => App.act(a, args);
  // The co-owner you do things with: the one you chose, else whoever is here.
  const partner = () => { const l = ((S.shop && S.shop.members) || []).filter((m) => m.id !== S.me.id); return l.find((m) => m.id === S.buddy && m.online) || l.find((m) => m.online) || l[0]; };
  const level = () => C.levelFor(S.shop.xp);
  // A key is a card ("ember-3") or, in a trade, a graded card ("#id").
  const cardValue = (keys, slabs = {}) => keys.reduce((n, k) => n + (k[0] === '#' ? (slabs[k] ? C.slabPrice(slabs[k].card, slabs[k].grade) : 0) : C.price(k)), 0);
  const online = () => (S.shop.members || []).filter((m) => m.id !== S.me.id && m.online);
  const sortedKeys = (cards, sort) => Object.keys(cards).sort((a, b) => {
    const x = C.card(a), y = C.card(b);
    if (sort === 'number') return x.set.localeCompare(y.set) || x.n - y.n;
    if (sort === 'rarity') return y.rank - x.rank || C.price(b) - C.price(a);
    return C.price(b) - C.price(a) || x.name.localeCompare(y.name);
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

  // While a grade or a pack is being revealed, messages wait: they would give the result away.
  const quiet = () => !!$('moment') || Opener.waiting;
  setInterval(() => { if (later.length && !quiet()) release(); }, 300);
  let later = [];
  const release = () => { for (const a of later.splice(0)) toast(...a); };
  function toast(text, kind = 'info', onClick) {
    if (kind !== 'bad' && kind !== 'now' && quiet()) { later.push([text, kind, onClick]); return; }
    const box = $('toasts');
    const t = h('div', { class: `toast ${kind}`, on: onClick ? { click: () => { t.remove(); onClick(); } } : {} }, text);
    box.append(t);
    // Too many at once: plain news goes first, things you can tap stay longest.
    while (box.children.length > 3) (box.querySelector('.toast:not(.watch):not(:last-child)') || box.firstChild).remove();
    setTimeout(() => t.remove(), kind === 'watch' ? 9000 : ['rare', 'now', 'watch', 'goal', 'win', 'friend', 'graded'].includes(kind) ? 5000 : 2800);
  }

  /* ---------- bottom sheet ---------- */
  let sheet = null, pressing = false, pending = { sheet: false, overlay: false, prompt: false };
  const panels = {};
  function open(name, args = {}) {
    sheet = { name, args };
    // Live lists are only sent while somebody looks at them.
    Market.watch(name, args);
    renderSheet(true);
    if (name === 'chat') { S.unread = 0; nav(); }
  }
  function close() { sheet = null; Market.watch(null); $('sheet').hidden = true; $('sheet').replaceChildren(); }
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
            h('div', { class: 'row', style: 'margin-top:6px' }, h('span', { class: 'dim grow' }, `Your price (market $${C.demand(id)})`), stepper(s.prices[id], (v) => act('price', { product: id, price: v }))),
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
          h('div', { class: 'row' }, h('span', { class: 'dim grow' }, `Price (market $${C.demand(f.product)})`), stepper(s.prices[f.product], (v) => act('price', { product: f.product, price: v })))),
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
          h('div', { class: 'row' }, h('b', { class: 'grow', title: C.PEOPLE[q.kind].does }, `${C.PEOPLE[q.kind].icon} ${q.name}`, C.PEOPLE[q.kind].icon ? h('span', { class: 'dim' }, ' · ', C.PEOPLE[q.kind].name) : null), h('b', {}, q.wish ? `offers $${q.wish.offer}` : `$${q.total}`)),
          q.wish ? h('div', { class: 'row' }, h('span', { class: 'grow dim' }, `Wants a ${wishText(q.wish)} card`), btn('Offer a card', () => open('pick', { purpose: 'wish', customer: q.id, back: ['counter'] }), { class: 'small good' }))
            : h('div', { class: 'dim' }, q.items.map((i) => `${i.qty}× ${i.label}`).join(', ')),
          q.haggle && h('div', { class: 'dim' }, `Offers $${q.haggle.offer} instead of $${q.haggle.full}`),
          meter(q.left, q.max, q.left / q.max < 0.3 ? 'var(--red)' : null))),
      ];
    },
  };

  panels.pick = {
    deps: ['me', 'queue', 'market'], title: (a) => ({ wish: 'Sell which card?', display: 'Display which card?', grade: 'Grade which card?', auction: 'Auction which card?', give: 'Offer which cards?' }[a.purpose]),
    body: (a) => {
      if (a.purpose !== 'wish') {
        // Loose cards, and graded ones where they make sense.
        const left = { ...S.me.cards }, taken = new Set();
        for (const x of (a.draft && a.draft.give) || []) if (x.slab) taken.add(x.slab); else left[x.card]--;
        const choose = (ref) => {
          if (a.purpose === 'grade') return open('grade', { key: ref.card, back: ['pick', a] });
          if (a.purpose === 'auction') return open('sell', { ref, back: ['pick', a] });
          if (a.purpose === 'give') { if (a.draft.give.length < 6) a.draft.give.push(ref); return open('newoffer', a.draft); }
          return ref.slab ? open('slab', { id: ref.slab, at: a.at, back: ['pick', a] }) : open('card', { key: ref.card, at: a.at, back: ['pick', a] });
        };
        const slabs = a.purpose === 'grade' ? [] : S.me.slabs.filter((x) => !taken.has(x.id)).sort((x, y) => C.slabPrice(y.card, y.grade) - C.slabPrice(x.card, x.grade));
        const loose = sortedKeys(left).filter((k) => left[k] > 0);
        if (!slabs.length && !loose.length) return h('p', { class: 'dim' }, 'You have no matching card. Open some packs!');
        return [slabs.length > 0 && h('div', { class: 'grid slabs' }, slabs.map((x) => CardArt.slab(x, { onClick: () => choose({ slab: x.id }) }))), slabs.length > 0 && h('h3', {}, 'Cards'),
          h('div', { class: 'grid' }, loose.map((key) => CardArt.el(key, { count: left[key], tag: S.me.favs[key] ? '♥' : '', onClick: () => choose({ card: key }) })))];
      }
      let keys = sortedKeys(S.me.cards);
      const wish = a.purpose === 'wish' && (S.shop.queue.find((q) => q.id === a.customer) || {}).wish;
      if (a.purpose === 'wish') { if (!wish) return null; keys = keys.filter((k) => matches(k, wish)); }
      if (!keys.length) return h('p', { class: 'dim' }, 'You have no matching card. Open some packs!');
      return h('div', { class: 'grid' }, keys.map((key) => CardArt.el(key, {
        count: S.me.cards[key], tag: S.me.favs[key] ? '♥' : '',
        onClick: async () => {
          if (await act('fulfill', { customer: a.customer, card: key })) open('counter');
        },
      })));
    },
  };

  panels.display = {
    deps: ['display', 'upgrades', 'money', 'fixtures', 'market'], title: (a) => (a.at ? 'Glass cabinet' : S.role === 'visitor' && !a.only ? 'Cards for sale' : 'Display case'),
    body: (a) => {
      const s = S.shop, visitor = S.role === 'visitor', at = a.at || null;
      if (at && !s.fixtures.some((f) => f.id === at)) return null;
      const list = visitor && !at ? s.display : s.display.filter((d) => (d.at || null) === at), max = at ? C.DECOR.vitrine.cards : C.DISPLAY_SLOTS[s.upgrades.display];
      const cabinets = s.fixtures.filter((f) => f.kind === 'vitrine');
      return [
        h('p', { class: 'dim' }, visitor ? 'Singles for sale. You pay with your own shop’s money.' : `${list.length} of ${max} slots used. Customers buy singles from here.`),
        !visitor && cabinets.length > 0 && h('div', { class: 'row wrap', style: 'margin-bottom:8px' }, places().map((p) => btn(p.name, () => open('display', p.at ? { at: p.at } : {}), { class: 'small' + (p.at === at ? ' on' : '') }))),
        !visitor && btn('＋ Add a card from my binder', () => open('pick', { purpose: 'display', at, back: ['display', a] }), { class: 'primary', style: 'width:100%;margin-bottom:10px', disabled: list.length >= max }),
        h('div', { class: 'grid' + (list.some((d) => d.grade) ? ' slabs' : '') }, list.map((d) => {
          const now = C.slabPrice(d.card, d.grade);
          return h('div', {}, CardArt.item({ ...d, id: d.slab }),
            visitor ? btn(`Buy $${d.price}`, () => act('buyCard', { id: d.id }), { class: 'small good', style: 'width:100%' })
              : [h('div', { class: 'reprice' }, btn('−', () => act('reprice', { id: d.id, price: Math.max(1, d.price - Math.max(1, Math.round(now / 12))) }), { class: 'small', 'aria-label': 'lower' }), h('b', { class: d.price > now * 1.25 ? 'down' : '' }, `$${d.price}`), btn('+', () => act('reprice', { id: d.id, price: d.price + Math.max(1, Math.round(now / 12)) }), { class: 'small', 'aria-label': 'raise' })),
                btn('take back', () => act('unlist', { id: d.id }), { class: 'small ghost', style: 'width:100%' })]);
        })),
        visitor && !list.length && h('p', { class: 'dim' }, 'Nothing is for sale right now.'),
      ];
    },
  };

  // Everything a player has, graded cards included, as one list of card keys.
  const allCards = (p) => ({ ...p.cards, ...Object.fromEntries((p.slabs || []).map((x) => [x.card, 1])) });
  const owned = (cards, set) => new Set(Object.keys(cards).filter((k) => C.card(k).set === set).map((k) => C.card(k).n)).size;
  const binderView = { set: 'all', sort: 'value', missing: false };
  const tabs = (list, now, go) => h('div', { class: 'tabs' }, list.map(([id, label, badge]) => btn([label, badge ? h('span', { class: 'badge' }, badge) : null], () => go(id), { class: 'small' + (now === id ? ' on' : ''), 'data-tab': id })));
  panels.binder = {
    deps: ['me', 'market'], title: () => 'My binder',
    body: (a) => {
      const bar = tabs([['cards', '🃏 Cards'], ['album', '📒 Album', albumReady()], ['slabs', `💎 Graded (${S.me.slabs.length})`]], a.tab || 'cards', (tab) => open('binder', { ...a, tab }));
      if (a.tab === 'album') return [bar, Goals.album()];
      if (a.tab === 'slabs') return [bar, Market.slabs()];
      return [bar, binderCards()];
    },
  };
  const albumReady = () => Object.keys(C.SETS).filter((id) => { const r = C.SET_REWARDS[S.me.goals.sets[id] || 0]; return r && owned(allCards(S.me), id) >= r.need; }).length;
  function binderCards() {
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
        h('p', { class: 'dim' }, `${total} cards · worth $${Object.entries(cards).reduce((n, [k, c]) => n + C.price(k) * c, 0)}`),
        h('div', { class: 'row wrap' }, btn('All', set('set', 'all'), { class: 'small' + (v.set === 'all' ? ' on' : '') }), Object.entries(C.SETS).map(([id, s]) => btn(`${s.name} ${owned(allCards(S.me), id)}/${s.cards.length}`, set('set', id), { class: 'small' + (v.set === id ? ' on' : '') }))),
        h('div', { class: 'row wrap', style: 'margin:8px 0' }, ['value', 'rarity', 'number'].map((s) => btn('Sort: ' + s, set('sort', s), { class: 'small ghost' + (v.sort === s ? ' on' : '') })),
          v.set !== 'all' && btn(v.missing ? 'Hide missing' : 'Show missing', set('missing', !v.missing), { class: 'small ghost' }),
          btn('Sell spares', () => act('sellSpares'), { class: 'small' })),
        h('div', { class: 'grid' }, grid),
      ];
  }

  // Where a card for sale can go: the case at the counter or a glass cabinet with room.
  const places = () => {
    const s = S.shop, n = (at) => s.display.filter((d) => (d.at || null) === at).length;
    return [{ at: null, name: 'Display case', left: C.DISPLAY_SLOTS[s.upgrades.display] - n(null) }, ...s.fixtures.filter((f) => f.kind === 'vitrine').map((f, i) => ({ at: f.id, name: `Glass cabinet ${i + 1}`, left: C.DECOR.vitrine.cards - n(f.id) }))];
  };
  function sellBox(a, ref, value) {
    const list = places(), at = list.find((p) => p.at === (a.at || null) && p.left > 0) || list.find((p) => p.left > 0);
    a.price = a.price || value;
    return [
      h('div', { class: 'box' }, h('div', { class: 'row' }, h('span', { class: 'grow' }, 'Display case price'), stepper(a.price, (v) => { a.price = v; renderSheet(true); }, Math.max(1, Math.round(value / 10)))),
        list.length > 1 && h('div', { class: 'row wrap', style: 'margin-top:8px' }, list.map((p) => btn(`${p.name} (${p.left})`, () => { a.at = p.at; renderSheet(true); }, { class: 'small' + (at === p ? ' on' : ''), disabled: p.left <= 0 })))),
      btn('Put in display case', async () => { if (await act('list', { ...ref, price: a.price, ...(at && at.at ? { at: at.at } : {}) })) open('display', at && at.at ? { at: at.at } : {}); }, { class: 'primary', style: 'width:100%;margin-bottom:8px', disabled: !at }),
    ];
  }
  panels.card = {
    deps: ['me', 'display', 'market'], title: (a) => C.card(a.key).name,
    body: (a) => {
      const n = S.me.cards[a.key] || 0, c = C.card(a.key);
      if (!n) return null;
      const value = C.price(a.key), guest = S.role === 'visitor';
      const el = CardArt.el(a.key, { cls: 'big' });
      return [
        el,
        h('p', { style: 'text-align:center' }, `${c.rarityName}${c.foil ? ' foil' : ''} · ${C.ELEMENTS[c.element].name} · ${c.setName} #${c.n}`, h('br'), `Power ${c.power} · market $${value} · you own ${n}`),
        !guest && sellBox(a, { card: a.key }, value),
        Market.chart(a.key),
        h('div', { class: 'row wrap', style: 'margin-bottom:8px' },
          btn('🔬 Get it graded', () => open('grade', { key: a.key, back: ['card', a] }), { class: 'small grow', id: 'to-grade' }),
          btn('🔨 Auction it', () => open('sell', { ref: { card: a.key }, back: ['card', a] }), { class: 'small grow', id: 'to-auction' })),
        h('div', { class: 'row wrap' },
          !guest && btn(`Sell 1 to wholesaler · $${Math.max(1, Math.floor(value * 0.4))}`, () => act('quicksell', { card: a.key, n: 1 }), { class: 'small grow' }),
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
      h('p', { class: 'dim' }, 'Each pack: 3 commons, 1 uncommon and 1 card that is Rare (79%), Holo (16.5%), Legendary (3%), Full Art (1.2%) or Secret (0.3%). Any card has a 4% chance to be foil. 1 in 250 packs is a God Pack with five hits. The glow of a sealed pack is a hint.'),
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
        btn(friend && friend.online ? `Invite ${friend.name}` : 'Your friend needs to be in the shop', async () => { if (await act('invite', { type: a.type, set: setup.set, packs: setup.packs, to: friend.id })) close(); }, { class: 'primary', style: 'width:100%', disabled: !(friend && friend.online) || stock < setup.packs * 2 }),
      ];
    },
  };

  panels.together = {
    deps: ['members', 'challenges', 'trophies', 'visitCode', 'peers'], title: () => 'Together',
    body: () => {
      const friend = partner(), on = !!(friend && friend.online);
      const input = h('input', { placeholder: 'Visit code (V…)', maxlength: 6, autocapitalize: 'characters', autocomplete: 'off', 'aria-label': 'Visit code' });
      return [
        h('div', { class: 'box row' }, h('span', { class: 'dot' + (on ? ' on' : '') }), h('b', { class: 'grow' }, friend ? `${friend.name} is ${on ? 'here' : 'away'}` : 'No co-owner yet'), !friend && btn('Invite', () => open('invite'), { class: 'small primary' })),
        online().length > 1 && h('div', { class: 'row wrap', style: 'margin-bottom:8px' }, h('span', { class: 'dim' }, 'With:'), online().map((m) => btn(m.name, () => { S.buddy = m.id; renderSheet(true); }, { class: 'small' + (friend.id === m.id ? ' on' : '') }))),
        Goals.guests(),
        btn('👥 Friends & other shops', () => open('friends', { back: ['together'] }), { style: 'width:100%;margin-bottom:8px', id: 'to-friends' }),
        h('div', { class: 'row wrap' },
          btn('🎁 Open packs together', () => open('setup', { type: 'party', back: ['together'] }), { class: 'grow', disabled: !on }),
          btn('🔥 Rare Pull-off', () => open('setup', { type: 'pulloff', back: ['together'] }), { class: 'grow', disabled: !on }),
          btn('🔁 Trade cards', async () => { if (await act('invite', { type: 'trade', to: friend.id })) close(); }, { class: 'grow', disabled: !on }),
          btn('🏆 Card tournament', async () => { if (await act('invite', { type: 'tourney', to: friend.id })) close(); }, { class: 'grow', disabled: !on }),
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
      const value = (cards) => Object.entries(cards).reduce((n, [k, c]) => n + C.price(k) * c, 0);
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
    deps: ['money', 'upgrades', 'employees', 'expansion', 'xp', 'fixtures', 'style'], title: () => 'Build & staff',
    body: () => {
      const s = S.shop, next = C.EXPANSIONS[s.expansion + 1], shelves = s.fixtures.filter((f) => f.type === 'shelf').length, max = C.EXPANSIONS[s.expansion].shelves, cabs = s.fixtures.filter((f) => f.kind === 'vitrine').length;
      return [
        h('h3', { style: 'margin-top:0' }, 'Decorate & furnish'),
        h('div', { class: 'row wrap' },
          btn(`🗄️ Shelf $${C.SHELF_COST} (${shelves}/${max})`, () => App.startPlacing('shelf'), { class: 'small', disabled: s.money < C.SHELF_COST || shelves >= max }),
          btn(`${C.DECOR.vitrine.icon} ${C.DECOR.vitrine.name} $${C.DECOR.vitrine.cost} (${cabs}/${C.VITRINES[s.expansion]})`, () => App.startPlacing('vitrine'), { class: 'small', disabled: s.money < C.DECOR.vitrine.cost || cabs >= C.VITRINES[s.expansion] }),
          Object.entries(C.DECOR).filter(([id]) => id !== 'vitrine').map(([id, d]) => btn(`${d.icon} ${d.name} $${d.cost}`, () => App.startPlacing(id), { class: 'small', disabled: s.money < d.cost }))),
        btn('✋ Move or sell furniture', () => App.startMoving(), { style: 'width:100%;margin-top:8px' }),
        h('h3', {}, 'Floor & walls'),
        ['floor', 'wall'].map((part) => h('div', { class: 'row wrap', style: 'margin-bottom:6px' }, Object.entries(C.STYLES[part]).map(([id, it]) => btn([h('span', { class: 'chip', style: `background:${it.color}` }), ` ${it.name}${s.style.owned.includes(id) ? '' : ` $${it.cost}`}`], () => act('style', { part, id }), { class: 'small' + (s.style[part] === id ? ' on' : ''), 'data-style': id, disabled: !s.style.owned.includes(id) && s.money < it.cost })))),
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
    deps: ['inviteCode', 'members', 'name', 'visitCode', 'seats', 'listed'], title: () => 'Invite & settings',
    body: () => {
      const s = S.shop, link = `${location.origin}/?join=${s.inviteCode}`, friend = partner();
      const name = h('input', { value: s.name, maxlength: 24, 'aria-label': 'Shop name' });
      return [
        S.temporary && h('div', { class: 'box', style: 'border:2px solid var(--red)' }, '⚠ This server has no permanent storage. Saves are lost when it restarts. See the setup guide.'),
        h('div', { class: 'box' }, h('p', { class: 'dim', style: 'text-align:center' }, 'Invitation code'), h('div', { class: 'code', id: 'invite-code' }, s.inviteCode),
          h('input', { readonly: true, value: link, id: 'invite-link', 'aria-label': 'Invitation link', on: { focus: (e) => e.target.select() } }),
          h('div', { class: 'row', style: 'margin-top:8px' }, btn('Copy link', () => copy(link), { class: 'primary grow' }), navigator.share && btn('Share…', () => navigator.share({ title: 'Join my card shop', text: `Join my card shop! Code ${s.inviteCode}`, url: link }).catch(() => {}), { class: 'grow' })),
          friend && h('p', { class: 'dim' }, s.members.length >= s.seats ? `${s.members.filter((m) => m.id !== S.me.id).map((m) => m.name).join(', ')}: co-owner. The shop is full.` : `${s.members.length} of ${s.seats} owners`),
          s.owner === S.me.id && h('div', { class: 'row wrap', style: 'margin-top:8px' }, h('span', { class: 'dim grow' }, 'How many of you may own this shop?'), [2, 3, 4].map((n) => btn(String(n), () => act('seats', { n }), { class: 'small' + (s.seats === n ? ' on' : ''), disabled: n < s.members.length, 'data-seats': n })))),
        btn('👥 Friends & other shops', () => open('friends', { back: ['invite'] }), { style: 'width:100%;margin-bottom:8px' }),
        h('div', { class: 'box' }, h('b', {}, `Visit code: ${s.visitCode}`), h('p', { class: 'dim' }, 'For others who only want to look around.'), btn('Copy visit link', () => copy(`${location.origin}/?visit=${s.visitCode}`), { class: 'small' }), ' ',
          btn(s.listed ? '🌍 Everyone can visit: on' : '🌍 Everyone can visit: off', () => act('listShop', { on: !s.listed }), { class: 'small' + (s.listed ? ' on' : ''), id: 'listed' })),
        h('div', { class: 'box' }, h('b', {}, 'Play on another phone or PC'), h('p', { class: 'dim' }, 'Your player link brings your binder and shop with you. Keep it private: anyone with it can play as you.'), btn('Copy my player link', () => copy(`${location.origin}/#key=${S.token}`), { class: 'small' })),
        h('div', { class: 'row' }, name, btn('Rename', () => { name.blur(); act('rename', { name: name.value }); })),
        h('div', { class: 'row wrap', style: 'margin-top:10px' },
          btn(Sound.muted ? '🔇 Sound off' : '🔊 Sound on', () => { Sound.toggle(); renderSheet(true); }, { class: 'small', id: 'sound' }),
          btn(Music.on && !Sound.muted ? '🎵 Music on' : '🎵 Music off', () => { if (Sound.muted) { Sound.toggle(); if (!Music.on) Music.toggle(); } else Music.toggle(); renderSheet(true); }, { class: 'small', id: 'music' }),
          btn(I18N.lang === 'de' ? '🌐 English' : '🌐 Deutsch', () => I18N.set(I18N.lang === 'de' ? 'en' : 'de'), { class: 'small', id: 'language' }),
          btn('New invite code', () => { if (confirm(I18N.t('The old code and link stop working. Continue?'))) act('newCode'); }, { class: 'small' }),
          s.owner === S.me.id && s.members.filter((m) => m.id !== S.me.id).map((m) => btn(`Remove ${m.name}`, () => { if (confirm(I18N.t(`Remove ${m.name} from this shop?`))) act('removePartner', { id: m.id }); }, { class: 'small bad' })),
          btn('Main menu', () => App.leave(), { class: 'small ghost' })),
      ];
    },
  };

  panels.log = {
    deps: ['log', 'today', 'money'], title: () => 'Shop diary',
    body: () => [h('p', {}, `💰 $${S.shop.money} shared · day ${S.shop.day}`), S.shop.log.map((l) => h('div', { class: 'dim', style: 'padding:3px 0' }, `${new Date(l.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}  ${l.text}`))],
  };

  const chatLine = (m) => h('div', {}, h('b', {}, document.createTextNode(m.name + ': ')), document.createTextNode(m.text));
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
    el.replaceChildren(...[
      btn(`💰 $${s.money}`, () => open('log'), { class: 'pill', id: 'money' }),
      h('button', { class: 'pill', type: 'button', on: { click: () => open('together') } }, `⭐ ${lv}`, h('span', { class: 'bar' }, h('i', { style: `width:${((s.xp - C.xpFor(lv)) / (C.xpFor(lv + 1) - C.xpFor(lv))) * 100}%` }))),
      s.hype > 0 && h('span', { class: 'pill hype' }, '🎥 Rush!'),
      btn(s.open ? '🟢 Open' : '🔴 Closed', () => act('setOpen', { open: !s.open }), { class: 'pill', id: 'opensign' }),
      h('button', { class: 'pill', type: 'button', id: 'friend', on: { click: () => open('invite') } }, friend ? [h('span', { class: 'dot' + (friend.online ? ' on' : '') }), friend.name] : '➕ Invite'),
      btn('☰', () => open('invite'), { class: 'pill', 'aria-label': 'Menu' })].filter(Boolean));
  }
  const marketBadge = () => S.me.grading.filter((g) => g.readyAt <= S.now()).length;
  function nav() {
    const el = $('nav');
    if (!S.shop) { el.hidden = true; return; }
    el.hidden = false;
    const item = (icon, label, fn, badge) => h('button', { type: 'button', 'data-nav': label, on: { click: fn } }, h('b', {}, icon), label === 'Stock' ? 'Order' : label, badge ? h('span', { class: 'badge' }, badge) : null);
    const toggle = (name) => () => (sheet && sheet.name === name ? close() : open(name));
    el.replaceChildren(...(S.role === 'visitor'
      ? [item('🃏', 'Cards', toggle('display')), item('📊', 'Compare', toggle('compare')), item('📈', 'Market', toggle('market'), marketBadge()), item('🤝', 'People', toggle('friends'), S.me.requests), item('💬', 'Chat', toggle('chat'), S.unread), item('🚪', 'Leave', () => App.leave())]
      : [item('📱', 'Stock', toggle('stock'), (S.shop.deliveries || []).filter((d) => d.arrived).length), item('📒', 'Binder', toggle('binder')), item('🎁', 'Packs', toggle('packs')), item('📈', 'Market', toggle('market'), marketBadge()), item('🎯', 'Goals', toggle('goals'), Goals.ready()), item('🤝', 'Together', toggle('together'), S.me.requests), item('🔨', 'Build', toggle('build')), item('💬', 'Chat', toggle('chat'), S.unread)]));
  }

  /* ---------- pack reveal, trade and tournament screens ---------- */
  function currentReveal() {
    if (!S.shop || S.role === 'visitor') return null;
    if (S.finalReveal) return S.finalReveal;
    return (S.shop.reveals || []).find((r) => (r.owners.includes(S.me.id) && !S.hidden.has(r.id)) || r.id === S.watch) || null;
  }

  function revealScreen(r) {
    const mine = r.owners.includes(S.me.id);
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
    if (n > heard.n) {
      Sound.reveal(Math.max(...rows.map((x) => (x.length ? C.card(x[x.length - 1]).rank : 0))));
      setTimeout(() => { for (const el of document.querySelectorAll('#overlay [data-owner] .big > .tcg')) { const c = C.card(el.dataset.card); if (c.rank >= 3 || c.foil) FX.hit(el, c); } }, 60);
    }
    heard.n = n;
  }

  let tradeFilter = 'value';
  function tradeScreen(a) {
    const me = S.me.id, other = a.ids.find((id) => id !== me), mine = a.offers[me], theirs = a.offers[other];
    const left = { ...S.me.cards }, slabs = a.slabs || {}, cash = a.money || {};
    for (const k of mine) if (k[0] !== '#') left[k]--;
    const offer = (keys, money = cash[me] || 0) => act('tradeOffer', { cards: keys, ...(money ? { money } : {}) });
    const show = (k, opts) => (k[0] === '#' ? (slabs[k] ? CardArt.slab(slabs[k], opts) : null) : CardArt.el(k, opts));
    const step = (cash[me] || 0) >= 200 ? 50 : 10;
    const worth = (keys, id) => cardValue(keys, slabs) + (cash[id] || 0);
    const both = a.ready[me] && a.ready[other];
    return [
      h('h2', {}, `🔁 Trading with ${a.names[other]}`),
      h('div', { class: 'versus' },
        h('div', { class: 'box', id: 'my-offer' }, h('b', {}, `You give · $${worth(mine, me)}`), a.cash && h('div', { class: 'row', style: 'justify-content:center' }, btn('−', () => offer(mine, Math.max(0, (cash[me] || 0) - step)), { class: 'small', disabled: !cash[me] }), h('b', { id: 'my-cash' }, `💵 $${cash[me] || 0}`), btn('+', () => offer(mine, (cash[me] || 0) + step), { class: 'small', id: 'cash-up' })), h('div', { class: 'grid tight' }, mine.map((k, i) => show(k, { onClick: () => offer(mine.filter((_, j) => j !== i)) }))), h('div', { class: 'dim' }, a.ready[me] ? '✅ Ready' : 'Tap your cards below')),
        h('div', { class: 'box', id: 'their-offer' }, h('b', {}, `${a.names[other]} gives · $${worth(theirs, other)}`), cash[other] > 0 && h('b', {}, `💵 $${cash[other]}`), h('div', { class: 'grid tight' }, theirs.map((k) => show(k, {}))), h('div', { class: 'dim' }, a.ready[other] ? '✅ Ready' : 'Choosing…'))),
      mine.some((k) => k[0] === '#' || C.card(k).rank >= 3) && h('p', { style: 'text-align:center;color:var(--amber)' }, '⚠ Your offer includes a Holo or better card.'),
      h('div', { class: 'row', style: 'justify-content:center;flex-wrap:wrap' },
        btn(a.ready[me] ? 'Not ready' : 'Ready', () => act('tradeReady', { ready: !a.ready[me] }), { class: a.ready[me] ? '' : 'primary', id: 'trade-ready', disabled: !mine.length && !theirs.length }),
        btn(a.confirm[me] ? `Waiting for ${a.names[other]}…` : 'Confirm trade', () => act('tradeConfirm'), { class: 'good', id: 'trade-confirm', disabled: !both || a.confirm[me] }),
        btn('Cancel', () => act('cancel'), { class: 'ghost' })),
      S.me.slabs.length > 0 && [h('h3', {}, 'Your graded cards'), h('div', { class: 'grid slabs', id: 'trade-slabs' }, S.me.slabs.filter((x) => !mine.includes('#' + x.id)).map((x) => CardArt.slab(x, { onClick: () => mine.length < 12 && offer([...mine, '#' + x.id]) })))],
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

  function openPack(el, r) {
    const away = () => { S.watch = null; renderOverlay(); };
    Opener.show(el, r, {
      me: S.me,
      stock: (set) => S.shop.storage['pack_' + set] || 0,
      flip: (all) => act('flip', { id: r.id, all }),
      later: () => { S.hidden.add(r.id); away(); },
      done: () => { S.finalReveal = null; away(); },
      another: (set) => App.openPacks(set, 1),
    });
  }

  function renderOverlay() {
    const el = $('overlay');
    let content = null, kind = '';
    el.classList.remove('opening');
    if (S.shop) {
      const r = S.role === 'visitor' ? null : currentReveal(), a = S.shop.activity;
      if (r && r.type === 'solo' && r.owners.includes(S.me.id)) { el.dataset.kind = 'open' + r.id; return openPack(el, r); }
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
    if (has('money', 'xp', 'open', 'members', 'likes', 'name', 'me', 'hype')) hud();
    if (has('deliveries', 'me')) nav();
    if (sheet && panels[sheet.name].deps.some((d) => keys.includes(d))) pending.sheet = true;
    if (has('reveals', 'activity') || (has('me') && !$('overlay').hidden)) pending.overlay = true;
    if (has('activity')) pending.prompt = true;
    schedule();
  }

  function init(app) {
    App = app; S = app.S;
    for (const id of ['sheet', 'overlay', 'prompt']) $(id).addEventListener('pointerdown', () => { pressing = true; });
    const lift = () => setTimeout(() => { pressing = false; flush(); }, 80);
    addEventListener('pointerup', lift);
    addEventListener('pointercancel', lift);
  }

  return { release, panels, meter, stepper, tabs, sortedKeys, allCards, owned, sellBox, act, partner, level, renderSheet, get sheet() { return sheet; }, get app() { return App; }, init, h, btn, toast, open, close, changed, hud, nav, chat, copy, renderOverlay, renderPrompt, isOpen: () => !!sheet };
})();
