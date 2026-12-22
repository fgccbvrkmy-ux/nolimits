'use strict';
// The Market page: card prices, auction house, trade board and grading. The server decides everything; this only shows and asks.
const Market = (() => {
  const C = Catalog, { h, btn, panels, act, stepper, tabs, sortedKeys } = UI;
  const open = (...a) => UI.open(...a);
  let App, S, net = null;
  const now = () => S.now();
  const NEWS = ['Tournament champion', 'Famous streamer', 'Collector club', 'Card magazine'];
  const rail = { style: 'width:100%' };

  /* ---------- live lists ---------- */
  let watching = null;
  function watch(name, args = {}) {
    const view = name === 'market' && (args.tab === 'auctions' || args.tab === 'offers') ? { auctions: 'lots', offers: 'offers' }[args.tab] : name === 'lot' ? 'lots' : null;
    if (view === watching) return;
    watching = view;
    Net.send({ t: 'browse', view });
  }
  // After a lost connection the server has forgotten what we were looking at.
  function again() { if (watching) Net.send({ t: 'browse', view: watching }); }

  const clock = (ms) => { const s = Math.max(0, Math.ceil(ms / 1000)); return s >= 3600 ? `${Math.floor(s / 3600)}h ${String(Math.floor(s / 60) % 60).padStart(2, '0')}m` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
  const timer = (at, cls = '') => h('span', { class: 'timer ' + cls, 'data-until': at }, clock(at - now()));
  setInterval(() => {
    if (!S) return;
    for (const el of document.querySelectorAll('[data-until]')) { const left = Number(el.dataset.until) - now(); el.textContent = clock(left); el.classList.toggle('soon', left < 20000); }
    for (const el of document.querySelectorAll('[data-from]')) el.style.width = `${Math.max(0, Math.min(100, (now() - el.dataset.from) / (el.dataset.to - el.dataset.from) * 100))}%`;
    // A parcel came back while the page is open.
    const due = S.me ? S.me.grading.filter((g) => g.readyAt <= now()).length : 0;
    if (due !== S.due) { S.due = due; if (S.shop) UI.changed(['me']); }
  }, 500);

  /* ---------- prices ---------- */
  const move = (key, back = 15) => { const x = Math.round(C.change(key, back) * 100); return h('span', { class: x > 0 ? 'up' : x < 0 ? 'down' : 'dim' }, `${x > 0 ? '▲' : x < 0 ? '▼' : '■'} ${Math.abs(x)}%`); };
  function chart(key) {
    if (C.market.step === null) return null;
    const v = C.history(key, 60);
    v[v.length - 1] = C.price(key);
    const lo = Math.min(...v), hi = Math.max(...v), span = Math.max(1, hi - lo), W = 300, H = 76;
    const pts = v.map((p, i) => [i / (v.length - 1) * W, 6 + (1 - (p - lo) / span) * (H - 12)]);
    const line = pts.map((p) => p.map((n) => n.toFixed(1)).join(',')).join(' '), up = v[v.length - 1] >= v[0];
    const box = h('div', { class: 'box chart' }, h('div', { class: 'row' }, h('span', { class: 'dim grow' }, 'Price, last 2 hours'), move(key, 59)));
    const NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.setAttribute('preserveAspectRatio', 'none'); svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', `$${v[0]} → $${v[v.length - 1]}`);
    const draw = (tag, at) => { const e = document.createElementNS(NS, tag); for (const [k, x] of Object.entries(at)) e.setAttribute(k, x); svg.append(e); };
    const colour = up ? '#4fd18b' : '#ff6b7a';
    draw('polygon', { points: `0,${H} ${line} ${W},${H}`, fill: colour, 'fill-opacity': 0.16 });
    draw('polyline', { points: line, fill: 'none', stroke: colour, 'stroke-width': 2.2, 'vector-effect': 'non-scaling-stroke', 'stroke-linejoin': 'round' });
    box.append(svg, h('div', { class: 'row dim' }, h('span', { class: 'grow' }, `low $${lo}`), h('span', {}, `high $${hi}`)));
    return box;
  }
  const newsLine = (n) => {
    const what = n.kind === 'set' ? C.SETS[n.target].name : n.kind === 'element' ? `${C.ELEMENTS[n.target].icon} ${C.ELEMENTS[n.target].name}` : C.card(n.target).name;
    return h('div', { class: 'news ' + (n.up ? 'up' : 'down') }, `${n.up ? '🔥' : '🧊'} ${NEWS[n.why]}: `, h('b', {}, what), n.up ? ' is in demand' : ' is out of fashion', ` (${n.effect > 0 ? '+' : '−'}${Math.abs(Math.round((Math.exp(n.effect) - 1) * 100))}%)`);
  };
  const every = () => Object.entries(C.SETS).flatMap(([id, s]) => s.cards.map((c) => `${id}-${c.n}`));
  const priceRow = (key) => {
    const c = C.card(key), n = (S.me.cards[key] || 0) + (S.me.cards[key + '*'] || 0);
    return h('button', { type: 'button', class: 'line', 'data-price': key, on: { click: () => open('info', { key, back: ['market', { tab: 'prices' }] }) } },
      h('img', { src: CardArt.url(c), alt: '' }), h('span', { class: 'grow' }, h('b', {}, c.name), h('span', { class: 'dim' }, `${c.rarityName} · ${c.setName}`, n ? ` · ${n}×` : '')), h('span', { class: 'right' }, h('b', {}, `$${C.price(key)}`), move(key)));
  };
  const filter = { set: 'moves', q: '' };
  function prices() {
    let list;
    const all = every();
    if (filter.q) list = all.filter((k) => C.card(k).name.toLowerCase().includes(filter.q.toLowerCase())).slice(0, 40);
    else if (filter.set === 'mine') list = [...new Set(Object.keys(S.me.cards).map(C.baseOf))].sort((a, b) => Math.abs(C.change(b)) * C.price(b) - Math.abs(C.change(a)) * C.price(a)).slice(0, 40);
    else if (filter.set === 'moves') { const s = all.filter((k) => C.card(k).rank >= 2).sort((a, b) => C.change(b) - C.change(a)); list = [...s.slice(0, 6), ...s.slice(-6)]; }
    else list = all.filter((k) => k.startsWith(filter.set + '-')).sort((a, b) => C.price(b) - C.price(a));
    const input = h('input', { placeholder: 'Search a card…', value: filter.q, 'aria-label': 'Search a card', id: 'price-search', on: { input: (e) => { filter.q = e.target.value; const box = document.getElementById('price-list'); if (box) box.replaceChildren(...prices().rows.map(priceRow)); } } });
    const set = (v) => () => { filter.set = v; filter.q = ''; UI.renderSheet(true); };
    return { rows: list, head: [C.news().map(newsLine), h('p', { class: 'dim' }, 'Prices change every two minutes, the same way for every player. Selling a lot of one card pushes its price down.'), input,
      h('div', { class: 'row wrap', style: 'margin:8px 0' }, btn('📊 Movers', set('moves'), { class: 'small' + (filter.set === 'moves' ? ' on' : '') }), btn('🎒 Mine', set('mine'), { class: 'small' + (filter.set === 'mine' ? ' on' : '') }), Object.entries(C.SETS).map(([id, s]) => btn(s.name, set(id), { class: 'small' + (filter.set === id ? ' on' : '') })))] };
  }

  panels.info = {
    deps: ['me', 'market'], title: (a) => C.card(a.key).name,
    body: (a) => {
      const c = C.card(a.key), have = [a.key, a.key + '*'].filter((k) => S.me.cards[k]);
      return [CardArt.el(a.key, { cls: 'big' }),
        h('p', { style: 'text-align:center' }, `${c.rarityName} · ${C.ELEMENTS[c.element].name} · ${c.setName} #${c.n}`),
        chart(a.key),
        h('div', { class: 'box' }, h('b', {}, 'What it is worth graded'), h('div', { class: 'grades' }, [10, 9, 8, 7, 5, 1].map((g) => h('span', { class: 'gr g' + g }, h('b', {}, g), `$${C.slabPrice(a.key, g)}`)))),
        have.map((k) => btn(`🃏 You own ${S.me.cards[k]}${k.endsWith('*') ? ' (foil)' : ''}: sell or grade`, () => open('card', { key: k, back: ['info', a] }), { class: 'primary', style: 'width:100%;margin-bottom:8px' })),
        btn('🔁 Look for this card on the trade board', () => { draft = { give: [], want: [a.key], giveMoney: 0, wantMoney: 0 }; open('newoffer', draft); }, rail)];
    },
  };

  /* ---------- auctions ---------- */
  const view = { mine: false };
  const leader = (l) => (l.lead ? h('b', { class: 'up' }, 'You lead!') : l.leader ? h('span', { class: 'dim' }, `${l.leader} leads`) : h('span', { class: 'dim' }, 'No bids yet'));
  const who = (name, bot) => (bot ? `🤖 ${name}` : name);
  function lotRow(l) {
    const c = C.card(l.item.card);
    return h('div', { class: 'box lot' + (l.lead ? ' lead' : ''), 'data-lot': l.id },
      h('button', { type: 'button', class: 'line', on: { click: () => open('lot', { id: l.id, back: ['market', { tab: 'auctions' }] }) } },
        h('img', { src: CardArt.url(c), alt: '' }),
        h('span', { class: 'grow' }, h('b', {}, c.name, c.foil ? ' ★' : '', l.item.grade ? h('span', { class: 'mini-grade g' + l.item.grade }, l.item.grade) : null), h('span', { class: 'dim' }, `${c.rarityName} · from `, who(l.by, l.bot)), leader(l)),
        h('span', { class: 'right' }, h('b', {}, `$${l.bid || l.start}`), timer(l.ends))),
      h('div', { class: 'row' }, h('span', { class: 'dim grow' }, `market $${C.slabPrice(l.item.card, l.item.grade)}`),
        l.mine ? h('span', { class: 'dim' }, 'Your auction') : [btn(`Bid $${l.min}`, () => bid(l, l.min), { class: 'small good', 'data-bid': l.id, disabled: l.lead || money() < l.min }), l.buyout > l.bid && l.buyout > 0 && btn(`Buy $${l.buyout}`, () => buy(l), { class: 'small primary', disabled: money() < l.buyout })]));
  }
  const money = () => (S.role === 'owner' ? S.shop.money : Infinity);
  async function bid(l, amount) { if (await act('bid', { id: l.id, amount })) { Sound.gavel(); UI.toast(`You bid $${amount}. The money is set aside.`, 'good'); } }
  async function buy(l) { if (await act('buyout', { id: l.id })) Sound.gavel(); }

  panels.lot = {
    deps: ['lots', 'market', 'money'], title: () => 'Auction',
    body: (a) => {
      const l = (S.lots || []).find((x) => x.id === a.id);
      if (!l) return S.lots ? [h('p', {}, 'This auction is over.'), btn('All auctions', () => open('market', { tab: 'auctions' }), rail)] : h('p', { class: 'dim' }, 'Loading…');
      if (!a.amount || a.amount < l.min) a.amount = l.min;
      return [
        CardArt.item(l.item, { cls: 'big' }),
        h('div', { class: 'box', style: 'text-align:center;margin-top:8px' }, h('div', { class: 'huge' }, `$${l.bid || l.start}`), leader(l), h('div', {}, '⏳ ', timer(l.ends)), h('div', { class: 'dim' }, `market $${C.slabPrice(l.item.card, l.item.grade)} · from `, who(l.by, l.bot))),
        l.mine ? btn('Withdraw', async () => { if (await act('auctionCancel', { id: l.id })) open('market', { tab: 'auctions' }); }, { style: 'width:100%', disabled: l.n > 0 }) : [
          h('div', { class: 'box row' }, h('span', { class: 'grow' }, 'Your bid'), stepper(a.amount, (v) => { a.amount = Math.max(l.min, v); UI.renderSheet(true); }, Math.max(1, Math.round(l.min / 15)))),
          btn(l.lead ? 'You lead!' : `🔨 Bid $${a.amount}`, () => bid(l, a.amount), { class: 'good', style: 'width:100%;margin-bottom:8px', disabled: l.lead || money() < a.amount }),
          l.buyout > l.bid && l.buyout > 0 && btn(`⚡ Buy now $${l.buyout}`, () => buy(l), { class: 'primary', style: 'width:100%' })],
        h('h3', {}, `Bids (${l.n})`),
        l.last.map((x) => h('div', { class: 'row' }, h('span', { class: 'grow' }, who(x.name, x.bot)), h('b', {}, `$${x.amount}`))),
        h('p', { class: 'dim' }, `🤖 marks collectors run by the computer. A bid in the last ${C.AUCTION.snipe} seconds extends the auction.`),
      ];
    },
  };
  function auctions() {
    const list = S.lots && S.lots.filter((l) => !view.mine || l.mine || l.lead);
    return [
      h('div', { class: 'row wrap', style: 'margin-bottom:8px' }, btn('＋ Auction a card', () => open('pick', { purpose: 'auction', back: ['market', { tab: 'auctions' }] }), { class: 'primary grow', id: 'new-auction' }), btn(view.mine ? 'Show all' : 'Only mine', () => { view.mine = !view.mine; UI.renderSheet(true); }, { class: 'small' })),
      !list ? h('p', { class: 'dim' }, 'Loading…') : list.length ? list.map(lotRow) : h('p', { class: 'dim' }, 'Nothing here right now. Put up a card, or wait a moment: collectors bring new ones all the time.'),
    ];
  }
  // Put one of your own cards up.
  panels.sell = {
    deps: ['me', 'market'], title: () => 'Auction it',
    body: (a) => {
      const slab = a.ref.slab && S.me.slabs.find((x) => x.id === a.ref.slab);
      if (a.ref.slab ? !slab : !(S.me.cards[a.ref.card] > 0)) return null;
      const item = slab || { card: a.ref.card }, value = C.slabPrice(item.card, item.grade);
      a.start = a.start || Math.max(1, Math.round(value * 0.6));
      if (a.buyout === undefined) a.buyout = Math.max(a.start + 1, Math.round(value * 1.4));
      a.minutes = a.minutes || C.AUCTION.minutes[0];
      const set = (k, v) => () => { a[k] = v; UI.renderSheet(true); }, step = Math.max(1, Math.round(value / 12));
      return [CardArt.item(item, { cls: 'big' }), h('p', { style: 'text-align:center' }, `market $${value}`),
        h('div', { class: 'box row' }, h('span', { class: 'grow' }, 'Start price'), stepper(a.start, (v) => { a.start = v; if (a.buyout && a.buyout <= v) a.buyout = v + step; UI.renderSheet(true); }, step)),
        h('div', { class: 'box row' }, h('span', { class: 'grow' }, 'Buy now price'), a.buyout ? stepper(a.buyout, (v) => { a.buyout = Math.max(a.start + 1, v); UI.renderSheet(true); }, step) : null, btn(a.buyout ? 'Off' : 'On', set('buyout', a.buyout ? 0 : Math.round(value * 1.4) + a.start), { class: 'small' })),
        h('div', { class: 'row wrap', style: 'margin-bottom:8px' }, C.AUCTION.minutes.map((m) => btn(m < 60 ? `${m} min` : `${m / 60} h`, set('minutes', m), { class: 'grow' + (a.minutes === m ? ' on' : '') }))),
        btn('🔨 Start the auction', async () => { if (await act('auction', { ...a.ref, start: a.start, minutes: a.minutes, ...(a.buyout ? { buyout: a.buyout } : {}) })) { Sound.gavel(); open('market', { tab: 'auctions' }); } }, { class: 'primary', style: 'width:100%', id: 'start-auction' }),
        h('p', { class: 'dim' }, 'The auction goes on while you are away. The house keeps 5%. Without a bid the card comes back.')];
    },
  };

  /* ---------- trade board ---------- */
  let draft = { give: [], want: [], giveMoney: 0, wantMoney: 0 };
  const canPay = (o) => { const need = {}; for (const k of o.want) need[k] = (need[k] || 0) + 1; return Object.entries(need).every(([k, n]) => (S.me.cards[k] || 0) >= n) && money() >= o.wantMoney; };
  const side = (items, cash, opts = () => ({})) => h('div', { class: 'grid tight' }, items.map((i, n) => CardArt.item(i, opts(i, n))), cash ? h('div', { class: 'cash' }, '💵', h('b', {}, `$${cash}`)) : null);
  const missing = (want) => { const left = { ...S.me.cards }; return want.map((k) => (left[k] > 0 ? (left[k]--, false) : true)); };
  function offers() {
    if (!S.offers) return h('p', { class: 'dim' }, 'Loading…');
    return [
      btn('＋ New trade offer', () => { draft = { give: [], want: [], giveMoney: 0, wantMoney: 0 }; open('newoffer', draft); }, { class: 'primary', style: 'width:100%;margin-bottom:8px', id: 'new-offer' }),
      h('p', { class: 'dim' }, 'Offers from players of all shops. They stay online for a week, even while the owner is away.'),
      S.offers.map((o) => { const lack = missing(o.want); return h('div', { class: 'box offer', 'data-offer': o.id }, h('b', {}, o.mine ? 'Your offer' : o.by),
        h('div', { class: 'versus' }, h('div', {}, h('div', { class: 'dim' }, o.mine ? 'You give' : 'You get'), side(o.give, o.giveMoney)), h('div', {}, h('div', { class: 'dim' }, o.mine ? 'You want' : 'You give'), side(o.want.map((card) => ({ card })), o.wantMoney, (_, n) => (!o.mine && lack[n] ? { cls: 'missing' } : {})))),
        o.mine ? btn('Withdraw', () => act('offerCancel', { id: o.id }), { class: 'small', style: 'width:100%' }) : btn(canPay(o) ? '🔁 Trade' : 'You are missing something', () => act('offerTake', { id: o.id }), { class: 'good', style: 'width:100%', disabled: !canPay(o) })); }),
      !S.offers.length && h('p', { class: 'dim' }, 'No offers yet. Be the first!'),
    ];
  }
  panels.newoffer = {
    deps: ['me', 'market', 'money'], title: () => 'New trade offer',
    body: (d) => {
      draft = d;
      const redo = () => UI.renderSheet(true), cash = (k, other) => h('div', { class: 'row', style: 'justify-content:center;margin-top:6px' }, btn('−', () => { d[k] = Math.max(0, d[k] - (d[k] > 200 ? 50 : 10)); redo(); }, { class: 'small', disabled: !d[k] }), h('b', {}, `💵 $${d[k]}`), btn('+', () => { d[k] += d[k] >= 200 ? 50 : 10; d[other] = 0; redo(); }, { class: 'small', 'data-cash': k }));
      const give = d.give.map((r) => (r.slab ? S.me.slabs.find((x) => x.id === r.slab) : { card: r.card })).filter(Boolean);
      const sum = (l) => l.reduce((n, i) => n + C.slabPrice(i.card, i.grade), 0);
      return [
        h('div', { class: 'versus' },
          h('div', { class: 'box' }, h('b', {}, `You give · $${sum(give) + d.giveMoney}`), side(give, 0, (_, n) => ({ onClick: () => { d.give.splice(n, 1); redo(); } })), btn('＋ Card', () => open('pick', { purpose: 'give', draft: d, back: ['newoffer', d] }), { class: 'small', id: 'give-card', disabled: d.give.length >= 6 }), cash('giveMoney', 'wantMoney')),
          h('div', { class: 'box' }, h('b', {}, `You want · $${sum(d.want.map((card) => ({ card }))) + d.wantMoney}`), side(d.want.map((card) => ({ card })), 0, (_, n) => ({ onClick: () => { d.want.splice(n, 1); redo(); } })), btn('＋ Card', () => open('wanted', { draft: d, back: ['newoffer', d] }), { class: 'small', id: 'want-card', disabled: d.want.length >= 6 }), cash('wantMoney', 'giveMoney'))),
        btn('📌 Put it on the board', async () => { if (await act('offer', { give: d.give, want: d.want, giveMoney: d.giveMoney, wantMoney: d.wantMoney })) { Sound.stamp(); open('market', { tab: 'offers' }); } }, { class: 'primary', style: 'width:100%', id: 'post-offer', disabled: !(d.give.length || d.giveMoney) || !(d.want.length || d.wantMoney) }),
        h('p', { class: 'dim' }, 'What you offer is set aside until somebody accepts or you withdraw. Tap a card to remove it.')];
    },
  };
  const wish = { set: 'ember' };
  panels.wanted = {
    deps: ['market'], title: () => 'Which card do you want?',
    body: ({ draft: d }) => [h('div', { class: 'row wrap', style: 'margin-bottom:8px' }, Object.entries(C.SETS).map(([id, s]) => btn(s.name, () => { wish.set = id; UI.renderSheet(true); }, { class: 'small' + (wish.set === id ? ' on' : '') }))),
      h('div', { class: 'grid' }, C.SETS[wish.set].cards.map((c) => `${wish.set}-${c.n}`).reverse().map((key) => CardArt.el(key, { tag: S.me.cards[key] ? '✓' : '', onClick: () => { if (d.want.length < 6) d.want.push(key); open('newoffer', d); } })))],
  };

  /* ---------- grading ---------- */
  const lab = (g) => h('div', { class: 'box', 'data-grading': g.id }, h('div', { class: 'line' }, h('img', { src: CardArt.url(C.card(g.card)), alt: '' }), h('span', { class: 'grow' }, h('b', {}, C.card(g.card).name, g.card.endsWith('*') ? ' ★' : ''), h('span', { class: 'dim' }, C.GRADING[g.tier].name)), g.readyAt <= now() ? btn('🔍 Open', () => act('gradeOpen', { id: g.id }), { class: 'good', 'data-open': g.id }) : timer(g.readyAt)),
    g.readyAt > now() && h('div', { class: 'meter' }, h('i', { 'data-from': g.sentAt, 'data-to': g.readyAt, style: `width:${(now() - g.sentAt) / (g.readyAt - g.sentAt) * 100}%` })));
  function grading() {
    return [
      h('p', { class: 'dim' }, 'The lab checks centring, corners, edges and surface and gives a grade from 1 to 10. A 10 is worth five times the card, a bad grade less than before.'),
      btn('🔬 Send in a card', () => open('pick', { purpose: 'grade', back: ['market', { tab: 'grading' }] }), { class: 'primary', style: 'width:100%;margin-bottom:8px', id: 'send-grade', disabled: S.me.grading.length >= C.GRADING_MAX }),
      S.me.grading.map(lab),
      !S.me.grading.length && h('p', { class: 'dim' }, 'No cards at the lab.'),
      h('div', { class: 'box' }, h('b', {}, 'Grades'), h('div', { class: 'grades' }, Object.keys(C.GRADES).reverse().map((g) => h('span', { class: 'gr g' + g }, h('b', {}, g), `×${C.GRADES[g].mult}`)))),
    ];
  }
  panels.grade = {
    deps: ['me', 'money', 'market'], title: () => 'Get it graded',
    body: (a) => {
      if (!(S.me.cards[a.key] > 0)) return null;
      const p = C.price(a.key);
      return [CardArt.el(a.key, { cls: 'big' }), h('p', { style: 'text-align:center' }, `Now $${p} · as a 10: $${C.slabPrice(a.key, 10)} · as a 7: $${C.slabPrice(a.key, 7)}`),
        Object.entries(C.GRADING).map(([id, t]) => btn(`${t.name} · $${t.cost} · ${clock(t.seconds * 1000)}`, async () => { if (await act('gradeSend', { card: a.key, tier: id })) { Sound.stamp(); open('market', { tab: 'grading' }); } }, { class: id === 'normal' ? 'primary' : '', style: 'width:100%;margin-bottom:8px', 'data-tier': id, disabled: money() < t.cost })),
        h('p', { class: 'dim' }, 'The clock keeps running while you are away.')];
    },
  };
  // All graded cards, and one of them.
  function slabs() {
    const list = [...S.me.slabs].sort((x, y) => C.slabPrice(y.card, y.grade) - C.slabPrice(x.card, x.grade));
    return [h('p', { class: 'dim' }, `Worth $${list.reduce((n, x) => n + C.slabPrice(x.card, x.grade), 0)}`), h('div', { class: 'grid slabs' }, list.map((x) => CardArt.slab(x, { onClick: () => open('slab', { id: x.id, back: ['binder', { tab: 'slabs' }] }) }))),
      !list.length && h('p', { class: 'dim' }, 'No graded cards yet.'), btn('🔬 Send in a card', () => open('market', { tab: 'grading' }), { style: 'width:100%;margin-top:8px' })];
  }
  const PARTS = ['Centring', 'Corners', 'Edges', 'Surface'];
  panels.slab = {
    deps: ['me', 'display', 'market'], title: (a) => { const x = S.me.slabs.find((y) => y.id === a.id); return x ? `${C.card(x.card).name} · ${x.grade}` : ''; },
    body: (a) => {
      const x = S.me.slabs.find((y) => y.id === a.id);
      if (!x) return null;
      const value = C.slabPrice(x.card, x.grade), guest = S.role === 'visitor';
      return [CardArt.slab(x, { cls: 'big' }), h('p', { style: 'text-align:center' }, `market $${value}`),
        h('div', { class: 'box subs' }, x.subs.map((v, i) => h('div', {}, h('span', { class: 'dim' }, PARTS[i]), h('b', {}, v)))),
        !guest && UI.sellBox(a, { slab: x.id }, value),
        h('div', { class: 'row wrap' }, btn('🔨 Auction it', () => open('sell', { ref: { slab: x.id }, back: ['slab', a] }), { class: 'small grow' }), btn(`Sell to wholesaler · $${Math.max(1, Math.floor(value * 0.4))}`, async () => { await act('slabSell', { slab: x.id }); }, { class: 'small grow' }))];
    },
  };

  /* ---------- the reveal of a grade ---------- */
  function graded(m) {
    const x = m.slab, c = C.card(x.card), wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const old = document.getElementById('moment');
    if (old) old.remove();
    const big = h('div', { class: 'verdict' }, '?'), bars = PARTS.map((p) => h('div', { class: 'bar' }, h('span', {}, p), h('div', { class: 'meter' }, h('i', { style: 'width:0' })), h('b', {}, '–')));
    const word = h('div', { class: 'word' }), worth = h('div', { class: 'worth' }), holder = h('div', { class: 'holder' }, CardArt.el(x.card, { price: m.before }), h('div', { class: 'scan' }));
    let quick = false;
    const done = btn('Done', () => { el.remove(); clearInterval(beat); UI.release(); if (UI.isOpen()) open('market', { tab: 'grading' }); }, { class: 'primary', id: 'grade-done' });
    const el = h('div', { id: 'moment', on: { click: (e) => { if (e.target !== done) quick = true; } } }, holder, h('div', { class: 'report' }, h('h2', {}, 'The verdict'), bars, big, word, worth, done));
    done.style.visibility = 'hidden';
    document.body.append(el);
    const beat = setInterval(() => { if (!quick) Sound.heart(); }, 900);
    (async () => {
      await wait(500);
      for (let i = 0; i < 4; i++) {
        const v = x.subs[i];
        // By the clock, so a slow phone does not make it longer.
        const from = performance.now(), len = 520 + v * 45;
        for (let half = 0, k = 0; !quick && k < 1; await wait(24)) {
          k = Math.min(1, (performance.now() - from) / len);
          const at = Math.max(1, Math.round((1 - (1 - k) ** 2) * v * 2));
          if (at !== half) { half = at; bars[i].querySelector('i').style.width = `${half * 5}%`; bars[i].querySelector('b').textContent = half / 2; Sound.tick(); }
        }
        bars[i].querySelector('i').style.width = `${v * 10}%`; bars[i].querySelector('b').textContent = v;
        bars[i].classList.add(v >= 9 ? 'high' : v < 6 ? 'low' : 'mid');
        if (!quick) await wait(220);
      }
      if (!quick) { Sound.riser(0.9); FX.charge(big, x.grade === 10 ? 6 : x.grade >= 9 ? 4 : 3); await wait(950); }
      clearInterval(beat);
      if (!el.isConnected) return;
      Sound.stamp();
      big.textContent = x.grade; big.className = 'verdict in g' + x.grade;
      word.textContent = I18N.t(C.GRADES[x.grade].name).toUpperCase();
      worth.replaceChildren(`$${m.before} → `, h('b', { class: m.after >= m.before ? 'up' : 'down' }, `$${m.after}`));
      holder.replaceChildren(CardArt.slab(x));
      holder.classList.add('sealed');
      if (x.grade === 10) { FX.hit(big, { rank: 6 }); Sound.win(); setTimeout(() => Sound.reveal(6), 200); }
      else if (x.grade === 9) { FX.hit(big, { rank: 4 }); Sound.win(); } else if (x.grade >= 7) FX.hit(big, { rank: 2 }); else Sound.wrong();
      done.style.visibility = '';
    })();
  }

  panels.market = {
    deps: ['me', 'market', 'lots', 'offers', 'money'], title: () => 'Market',
    body: (a) => {
      a.tab = a.tab || 'prices';
      const ready = S.me.grading.filter((g) => g.readyAt <= now()).length;
      const bar = tabs([['prices', '📈 Prices'], ['auctions', '🔨 Auctions'], ['offers', '🔁 Trade board'], ['grading', '🔬 Grading', ready]], a.tab, (tab) => open('market', { tab }));
      if (a.tab === 'auctions') return [bar, auctions()];
      if (a.tab === 'offers') return [bar, offers()];
      if (a.tab === 'grading') return [bar, grading()];
      const p = prices();
      return [bar, p.head, h('div', { id: 'price-list' }, p.rows.map(priceRow))];
    },
  };

  return { init: (app) => { App = app; S = app.S; }, watch, again, chart, slabs, graded, clock, timer };
})();
