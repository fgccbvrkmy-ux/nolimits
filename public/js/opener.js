'use strict';
// Opening your own packs, close up: rip the foil, then swipe through the cards one at a time.
const Opener = (() => {
  let v = null; // what is on screen for the current opening

  const reset = () => { if (v) { clearTimeout(v.timer); clearInterval(v.beat); } v = null; FX.stop(); };
  const PER = 5;

  function start(r, me) {
    const idx = r.idx;
    v = {
      id: r.id, set: r.set, n: r.n,
      // Which card is in your hand, or which pack is still sealed.
      at: idx ? idx - 1 : -1, sealed: idx ? null : 0,
      summary: false, key: '', owned: { ...me.cards }, hold: null, shown: idx - 1, root: null, parts: null, ripping: false,
    };
  }

  // True the first time you meet a card you did not own before this opening.
  const fresh = (cards, i) => !v.owned[cards[i]] && cards.indexOf(cards[i]) === i;
  const money = (keys) => keys.reduce((n, k) => n + Catalog.price(k), 0);

  function show(el, r, ctx) {
    if (!v || v.id !== r.id) start(r, ctx.me);
    v.r = r; v.ctx = ctx;
    if (!v.root) build();
    if (v.root.parentNode !== el) el.replaceChildren(v.root);
    el.classList.add('opening');
    el.hidden = false;
    draw();
  }

  function build() {
    const { h, btn } = UI;
    const parts = {
      title: h('h2', {}), count: h('p', { class: 'op-count' }), total: h('p', { class: 'op-total' }),
      rays: h('div', { class: 'op-rays' }), stage: h('div', { class: 'op-stage' }), flash: h('div', { class: 'op-flash' }),
      value: h('div', { class: 'op-value' }), buttons: h('div', { class: 'op-buttons' }),
    };
    v.parts = parts;
    v.root = h('div', { class: 'opener' }, parts.flash,
      h('div', { class: 'op-info' }, parts.title, parts.count, parts.total),
      h('div', { class: 'op-middle' }, parts.rays, parts.stage, parts.value),
      parts.buttons);
  }

  function draw() {
    const r = v.r, cards = r.rows[v.ctx.me.id] || [], p = v.parts, { h, btn } = UI;
    const screen = v.summary && r.done ? 'summary' : v.sealed !== null ? 'sealed' : 'card';
    // A big hit is dealt face down first. The heart beats, then it turns over.
    if (screen === 'card' && cards.length > v.at && v.shown < v.at) {
      v.shown = v.at;
      const rank = Catalog.card(cards[v.at]).rank;
      if (rank >= 3) suspend(rank);
    }
    const waiting = v.hold !== null;
    const key = screen === 'card' ? `card:${v.at}:${cards.length > v.at}:${waiting}` : screen === 'sealed' ? `sealed:${v.sealed}` : 'summary';
    if (key === v.key) return;
    v.key = key;
    v.root.dataset.screen = screen;
    const set = Catalog.SETS[r.set];
    p.title.textContent = I18N.t(screen === 'summary' ? 'Your pull' : set.name);
    const packs = r.n / PER;
    const later = () => btn('Later', () => v.ctx.later(), { class: 'ghost small' });

    if (screen !== 'sealed') FX.stop();
    if (screen === 'summary') {
      const got = r.rows[v.ctx.me.id];
      const news = got.filter((k, i) => fresh(got, i)).length;
      const best = got.reduce((a, k) => (Catalog.price(k) > Catalog.price(a) ? k : a), got[0]);
      p.count.textContent = I18N.t(`${got.length} cards · ${news} new`);
      p.total.textContent = `$${money(got)}`;
      p.rays.className = 'op-rays';
      p.value.replaceChildren();
      p.stage.replaceChildren(h('div', { class: 'op-grid' }, got.map((k, i) => CardArt.el(k, { cls: k === best ? 'op-best' : '', tag: fresh(got, i) ? 'NEW' : '' }))));
      const top = Math.max(...got.map((k) => Catalog.card(k).rank));
      if (top >= 4 && !v.party) { v.party = true; FX.confetti(top >= 5 ? 140 : 70, top === 4 ? FX.GOLD : undefined); Sound.win(); }
      const left = v.ctx.stock(r.set);
      p.buttons.replaceChildren(btn('Done', () => { v.ctx.done(); reset(); }, { class: 'primary' }),
        left > 0 ? btn(`🎁 Open another (${left})`, () => v.ctx.another(r.set), { class: 'good', id: 'another' }) : '');
      return;
    }

    if (screen === 'sealed') {
      p.count.textContent = I18N.t(packs > 1 ? `Pack ${v.sealed + 1} of ${packs}` : 'Booster · 5 cards');
      p.total.textContent = v.sealed ? `$${money(cards)}` : '';
      p.rays.className = 'op-rays';
      const luck = ((r.luck || {})[v.ctx.me.id] || [])[v.sealed] || 0;
      const node = pack(r.set);
      node.classList.add('luck' + luck);
      p.value.replaceChildren(h('span', { class: luck ? 'op-omen l' + luck : 'dim' }, ['Swipe across the top, or tap', 'It crackles a little…', 'Golden dust is falling out!', 'The foil is charged with lightning!', 'It shimmers in every colour!!', 'A DIVINE GLOW!!!'][luck]));
      p.stage.replaceChildren(node);
      FX.glow(node, luck);
      if (luck >= 3) Sound.zap(); else if (luck) Sound.quest();
      p.buttons.replaceChildren(btn('Rip it open', rip, { class: 'primary' }), later());
      return;
    }

    const at = v.at, shown = cards.length > at;
    const c = shown && !waiting ? Catalog.card(cards[at]) : null;
    p.count.textContent = I18N.t(`${packs > 1 ? `Pack ${Math.floor(at / PER) + 1}/${packs} · ` : ''}Card ${(at % PER) + 1} of ${PER}`);
    p.total.textContent = `$${money(cards.slice(0, at + (waiting ? 0 : 1)))}`;
    // The card leaving your hand flies off to the side.
    const old = p.stage.querySelector('.op-card');
    const under = PER - 1 - (at % PER);
    const backs = Array.from({ length: under }, (_, i) => h('div', { class: 'back op-under', style: `--d:${under - i}` }, '🎴'));
    let card = h('div', { class: 'back op-wait' + (waiting ? ` op-hold g${v.hold}` : '') }, waiting ? '✨' : '🎴');
    if (waiting) card.addEventListener('click', turn);
    if (c) {
      card = h('div', { class: 'op-card' + (c.rank >= 2 ? ' g' + c.rank : '') + (c.rank >= 3 && v.heard !== at ? ' op-turn' : ''), 'data-at': at }, CardArt.el(cards[at]), fresh(cards, at) ? h('span', { class: 'op-new' }, 'NEW!') : '');
      card.addEventListener('click', () => { if (!v.swiped) advance(); v.swiped = false; });
      tilt(card);
    }
    p.stage.replaceChildren(...backs, card);
    if (old && old.dataset.at !== String(at)) {
      old.classList.add('op-fling', v.flung < 0 ? 'left' : 'right');
      old.style.transform = '';
      p.stage.append(old);
      setTimeout(() => old.remove(), 380);
    }
    p.value.replaceChildren(...(c ? [h('b', { class: 'r' + c.rank }, `$${Catalog.price(cards[at])}`), h('span', {}, `${c.rarityName}${c.foil ? ' · FOIL' : ''}`)] : []));
    p.rays.className = 'op-rays' + (c && c.rank >= 3 ? ' on g' + c.rank : '');
    if (c && v.heard !== at) {
      v.heard = at;
      Sound.reveal(c.rank);
      FX.hit(card, c);
      if (c.rank >= 3) { Sound.boom(); v.root.classList.remove('op-shake'); void v.root.offsetWidth; if (c.rank >= 4) v.root.classList.add('op-shake'); p.flash.className = 'op-flash'; void p.flash.offsetWidth; p.flash.className = 'op-flash go g' + c.rank; }
    }
    const last = at + 1 >= r.n;
    p.buttons.replaceChildren(
      btn(waiting ? 'Turn it over!' : last ? 'See what you got ➜' : (at + 1) % PER === 0 ? 'Next pack ➜' : 'Next card ➜', advance, { class: 'primary', id: 'flip' }),
      r.done ? '' : btn('Reveal all', all, { id: 'flipall' }),
      r.done ? '' : later());
  }

  // Tension before a hit; a tap shortens it.
  function suspend(rank) {
    const mine = v;
    v.hold = rank;
    Sound.heart();
    v.beat = setInterval(() => { Sound.heart(); }, 520);
    if (rank >= 4) Sound.riser(1.2);
    setTimeout(() => { const el = mine === v && v.parts.stage.querySelector('.op-hold'); if (el) FX.charge(el, rank); }, 40);
    v.timer = setTimeout(() => { if (v === mine) turn(); }, 700 + (rank - 2) * 330);
  }
  function turn() {
    if (!v || v.hold === null) return;
    clearTimeout(v.timer); clearInterval(v.beat);
    v.hold = null;
    draw();
  }

  function advance(dir = 1) {
    if (v.hold !== null) return turn();
    const r = v.r, cards = r.rows[v.ctx.me.id] || [], next = v.at + 1;
    // The card you hold has to be there before you can put it aside.
    if (v.sealed !== null || cards.length <= v.at) return;
    v.flung = typeof dir === 'number' ? dir : 1;
    Sound.swish();
    if (next >= r.n) { if (r.done) v.summary = true; return draw(); }
    if (next % PER === 0 && cards.length <= next) v.sealed = next / PER;
    else { v.at = next; if (cards.length <= next) v.ctx.flip(false); }
    draw();
  }

  function all() { clearTimeout(v.timer); clearInterval(v.beat); v.hold = null; v.summary = true; v.sealed = null; v.ctx.flip(true); }

  function rip() {
    if (v.ripping || v.sealed === null) return;
    v.ripping = true;
    const which = v.sealed, mine = v;
    const node = v.parts.stage.querySelector('.foilpack');
    if (node) { node.classList.add('ripping'); FX.tear(node, Catalog.PRODUCTS['pack_' + v.set].color); }
    FX.stop();
    Sound.tear();
    const god = (((v.r.luck || {})[v.ctx.me.id] || [])[which]) === 5;
    if (god) { UI.toast('⚜️ GOD PACK! Every card is a hit!', 'now'); FX.confetti(180); Sound.win(); }
    setTimeout(() => {
      mine.ripping = false;
      if (v !== mine) return;
      mine.sealed = null;
      mine.at = which * PER;
      if ((mine.r.rows[mine.ctx.me.id] || []).length <= mine.at) mine.ctx.flip(false);
      draw();
    }, 640);
  }

  // The sealed pack. Drag along the top to tear the strip off.
  function pack(set) {
    const { h } = UI;
    const art = `url(${Render.packImage('pack_' + set)})`;
    const line = h('i', { class: 'op-line' });
    const top = h('span', { class: 'op-top', style: `background-image:${art}` });
    const node = h('button', { type: 'button', class: 'foilpack', id: 'tear', 'aria-label': 'Tear the pack open' },
      h('span', { class: 'op-slip' }, h('i', { class: 'back' }), h('i', { class: 'back' }), h('i', { class: 'back' })), h('span', { class: 'op-body', style: `background-image:${art}` }), top, line, h('span', { class: 'op-shine' }));
    let from = null;
    const amount = (e) => Math.min(1, Math.abs(e.clientX - from.x) / (node.offsetWidth * 0.75));
    node.addEventListener('pointerdown', (e) => { from = { x: e.clientX, y: e.clientY }; v.swiped = false; node.setPointerCapture(e.pointerId); });
    node.addEventListener('pointermove', (e) => {
      if (!from || v.ripping) return;
      const k = amount(e);
      if (k > 0.08) v.swiped = true;
      line.style.width = `${k * 100}%`;
      line.style.left = e.clientX < from.x ? `${(1 - k) * 100}%` : '0';
      top.style.transform = `translateY(${-k * 7}px) rotate(${(e.clientX < from.x ? 1 : -1) * k * 4}deg)`;
      if (k >= 1) { from = null; rip(); }
    });
    const stop = () => { if (!v || v.ripping) return; from = null; line.style.width = '0'; top.style.transform = ''; };
    node.addEventListener('pointerup', stop);
    node.addEventListener('pointercancel', stop);
    node.addEventListener('click', () => { if (!v.swiped) rip(); v.swiped = false; });
    return node;
  }

  // The card follows your finger, so the foil catches the light. A flick sends it away.
  function tilt(card) {
    let from = null;
    card.addEventListener('pointerdown', (e) => { from = { x: e.clientX, y: e.clientY }; v.swiped = false; card.setPointerCapture(e.pointerId); });
    card.addEventListener('pointermove', (e) => {
      const b = card.getBoundingClientRect(), x = (e.clientX - b.left) / b.width - 0.5, y = (e.clientY - b.top) / b.height - 0.5;
      if (from) {
        const dx = e.clientX - from.x;
        if (Math.abs(dx) > 8) v.swiped = true;
        card.style.transform = `translateX(${dx}px) rotate(${dx / 18}deg)`;
      } else card.style.transform = `rotateY(${x * 18}deg) rotateX(${-y * 18}deg)`;
    });
    const end = (e) => {
      if (!from) return;
      const dx = e.clientX - from.x;
      from = null;
      if (Math.abs(dx) > 55) return advance(Math.sign(dx));
      card.style.transform = '';
    };
    card.addEventListener('pointerup', end);
    card.addEventListener('pointercancel', () => { from = null; card.style.transform = ''; });
    card.addEventListener('pointerleave', () => { if (!from) card.style.transform = ''; });
  }

  addEventListener('keydown', (e) => {
    if (!v || !v.root || !v.root.isConnected || document.getElementById('overlay').hidden) return;
    if (![' ', 'Enter', 'ArrowRight'].includes(e.key) || (document.activeElement && document.activeElement.tagName === 'BUTTON')) return;
    e.preventDefault();
    if (v.sealed !== null) rip(); else if (!v.summary) advance();
  });

  return { show, reset, get waiting() { return !!v && !v.summary && !!v.root && v.root.isConnected && !document.getElementById('overlay').hidden; } };
})();
