'use strict';
// Working the register: scan every item, then take cash and count out change, or type the card amount.
const Till = (() => {
  let App, S, job = null;
  const el = () => document.getElementById('till');
  const NOTES = [100, 50, 20, 10, 5, 2, 1];

  function units(q) {
    const out = [];
    for (const it of q.items) for (let i = 0; i < it.qty; i++) out.push({ label: it.label, price: it.price, card: it.card, grade: it.grade });
    return out;
  }
  function payment(q) {
    const hash = [...q.id].reduce((n, ch) => (n * 31 + ch.charCodeAt(0)) >>> 0, 7);
    const notes = [5, 10, 20, 50, 100, 200, 500];
    let i = notes.findIndex((n) => n >= q.total);
    const paid = i < 0 ? Math.ceil(q.total / 100) * 100 : notes[Math.min(notes.length - 1, i + (hash % 5 === 0 ? 1 : 0))];
    return { method: hash % 3 === 0 ? 'card' : 'cash', paid };
  }

  async function open(q) {
    if (job) return;
    job = { id: q.id, name: q.name, total: q.total, items: units(q), scanned: new Set(), given: [], typed: '', busy: true, kind: q.kind, haggle: q.haggle, ...payment(q) };
    const mine = job;
    UI.close();
    const ok = await App.act('claim', { customer: q.id });
    if (job !== mine) return;
    if (!ok) { job = null; return; }
    job.busy = false;
    render();
  }
  function shut() { job = null; el().hidden = true; el().replaceChildren(); }
  function cancel() { if (job) App.act('unclaim', { customer: job.id }); shut(); }

  const sumScanned = () => [...job.scanned].reduce((n, i) => n + job.items[i].price, 0);
  const change = () => job.paid - job.total;
  const given = () => job.given.reduce((a, b) => a + b, 0);

  async function finish() {
    if (job.busy) return;
    const done = job;
    done.busy = true;
    if (!(await App.act('ringup', { customer: done.id }))) { if (job === done) shut(); return; }
    Sound.kaching();
    if (job !== done) return;
    shut();
    // The next person in line steps up.
    setTimeout(() => {
      const next = S.shop && S.shop.queue.find((x) => !x.wish && (!x.claimedBy || x.claimedBy === S.me.id) && x.id !== done.id);
      if (next && !job && App.atRegister()) open(next);
    }, 900);
  }

  function render() {
    if (!job || job.busy) return;
    const { h, btn } = UI, root = el();
    const all = job.scanned.size === job.items.length && !job.haggle;
    if (job.looking !== all) { job.looking = all; App.lookTill(all); }
    const receipt = h('div', { class: 'receipt' },
      [...job.scanned].map((i) => h('div', { class: 'row' }, h('span', { class: 'grow' }, job.items[i].label), h('span', {}, `$${job.items[i].price}`))),
      !job.scanned.size && h('div', { class: 'dim' }, 'Tap each item to scan it.'),
      all && job.deal && h('div', { class: 'row' }, h('span', { class: 'grow' }, '🤝 Agreed price'), h('span', {}, `$${job.total}`)));
    let body;
    if (job.haggle) {
      const g = job.haggle, say = async (answer) => {
        const mine = job;
        job.busy = true;
        await App.act('haggle', { customer: job.id, answer });
        if (job !== mine) return;
        // The new total arrives with the shop's next update; wait for it.
        for (let i = 0; i < 40 && job === mine; i++) {
          const q = S.shop.queue.find((x) => x.id === mine.id);
          if (!q) { shut(); return UI.toast('They walked off. Too bad!', 'bad'); }
          if (!q.haggle) { Object.assign(mine, { total: q.total, haggle: null, busy: false, deal: q.total !== g.full, ...payment(q) }); Sound.coin(); return render(); }
          await new Promise((r) => setTimeout(r, 50));
        }
        if (job === mine) { mine.busy = false; render(); }
      };
      body = h('div', { class: 'haggle' }, h('p', { class: 'customer-pays' }, `${job.name} wants to haggle: `, h('b', {}, `$${g.offer}`), ` instead of $${g.full}`),
        btn(`🤝 Accept $${g.offer}`, () => say('yes'), { class: 'good', 'data-haggle': 'yes' }),
        btn(`⚖️ Meet at $${g.middle}`, () => say('middle'), { class: 'primary', 'data-haggle': 'middle' }),
        btn(`✋ Full price $${g.full}`, () => say('no'), { class: 'bad', 'data-haggle': 'no' }),
        h('p', { class: 'dim' }, 'Meeting in the middle usually works. Insisting on the full price can cost you the sale.'));
    } else if (!all) {
      body = h('div', { class: 'scan' }, job.items.map((it, i) => job.scanned.has(i) ? null : h('button', { type: 'button', class: 'item', 'data-scan': i, on: { click: () => { job.scanned.add(i); Sound.beep(); render(); } } },
        it.card ? h('img', { src: CardArt.url(Catalog.card(it.card)), alt: '' }) : h('span', { class: 'box-art', style: `background:${(Object.values(Catalog.PRODUCTS).find((p) => p.name === it.label) || {}).color || '#888'}` }),
        h('span', {}, it.label))));
    } else if (job.method === 'cash') {
      const due = change(), have = given();
      body = h('div', {},
        h('p', { class: 'customer-pays' }, `${job.name} pays cash: `, h('b', {}, `$${job.paid}`)),
        due === 0 ? h('p', {}, 'Exact money, no change needed.') : h('p', {}, 'Change to give back: ', h('b', { id: 'due' }, `$${due}`), ' · in your hand: ', h('b', { id: 'have', style: have > due ? 'color:var(--red)' : have === due ? 'color:var(--green)' : '' }, `$${have}`)),
        due > 0 && h('div', { class: 'notes' }, NOTES.filter((n) => n <= Math.max(due, 10)).map((n) => btn(`$${n}`, () => { job.given.push(n); Sound.coin(); render(); }, { class: n >= 5 ? 'note' : 'coin', 'data-note': n }))),
        h('div', { class: 'row', style: 'margin-top:8px' },
          due > 0 && btn('⌫ Take back', () => { job.given.pop(); render(); }, { class: 'ghost', disabled: !job.given.length }),
          btn(due ? 'Give change' : 'Take money', () => finish(), { class: 'primary grow', id: 'give', disabled: have !== due })));
    } else {
      const press = (k) => () => {
        if (k === '⌫') job.typed = job.typed.slice(0, -1);
        else if (k !== '✓') { if (job.typed.length < 5) job.typed += k; }
        else if (Number(job.typed) === job.total) return finish();
        else { Sound.wrong(); job.typed = ''; UI.toast(`Wrong amount. The total is $${job.total}.`, 'bad'); }
        Sound.coin();
        render();
      };
      body = h('div', {},
        h('p', { class: 'customer-pays' }, `${job.name} pays by card. Type the total.`),
        h('div', { class: 'card-screen', id: 'card-screen' }, job.typed ? `$${job.typed}` : '$ ?'),
        h('div', { class: 'keypad' }, ['1', '2', '3', '4', '5', '6', '7', '8', '9', '⌫', '0', '✓'].map((k) => btn(k, press(k), { class: k === '✓' ? 'good' : '', 'data-key': k }))));
    }
    const waiting = S.shop.queue.filter((q) => q.id !== job.id).length;
    root.replaceChildren(
      h('div', { class: 'row head' }, h('h2', { class: 'grow' }, `🧾 ${Catalog.PEOPLE[job.kind || 'regular'].icon} ${job.name}`), waiting > 0 && h('span', { class: 'dim' }, `${waiting} more waiting`), btn('✕', cancel, { class: 'small ghost', 'aria-label': 'Close register' })),
      receipt,
      h('div', { class: 'row total' }, h('span', { class: 'grow' }, all ? 'TOTAL' : `Scanned ${job.scanned.size} of ${job.items.length}`), h('b', { id: 'till-total' }, `$${all ? job.total : sumScanned()}`)),
      body);
    root.hidden = false;
  }

  // The shop changed: give up if this customer is gone.
  function update() {
    if (!job || job.busy) return;
    const q = S.shop && S.shop.queue.find((x) => x.id === job.id);
    if (!q) { shut(); UI.toast('That customer is gone.', 'bad'); }
  }
  // What still lies on the counter.
  function onCounter() {
    if (job) return job.items.filter((_, i) => !job.scanned.has(i));
    const front = S.shop.queue && S.shop.queue.find((q) => !q.wish);
    return front ? front.items : [];
  }

  return { init: (app) => { App = app; S = app.S; }, open, close: shut, cancel, update, onCounter, isOpen: () => !!job, get customer() { return job && job.id; } };
})();
