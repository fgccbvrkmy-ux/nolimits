'use strict';
// The newer features, played for real in two browsers: a PC (English) and a phone (German), in two different shops.
// Run: NODE_PATH=$(npm root -g) node test/e2e-new.js [screenshotDir]
const fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert');
const { chromium, devices } = require('playwright');
const { start } = require('../server.js');
const C = require('../shared/catalog.js'), W = require('../shared/world.js'), sim = require('../server/sim.js');
const shots = process.argv[2] || path.join(os.tmpdir(), 'foil-shots-new'); fs.mkdirSync(shots, { recursive: true });
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'foil-n-')), sleep = (ms) => new Promise((r) => setTimeout(r, ms)), errors = [];
const step = (s) => console.log('✔', s);
async function device(name, options, url) {
  const browser = await chromium.launch(), page = await (await browser.newContext(options)).newPage();
  page.on('pageerror', (e) => errors.push(`${name}: ${e.stack}`)); page.on('console', (m) => { if (m.type() === 'error') errors.push(`${name}: ${m.text()}`); }); page.on('dialog', (d) => d.accept());
  await page.goto(url); await page.evaluate(() => window.__foil.quality(0));
  return { name, browser, page, touch: !!options.hasTouch };
}
const until = (d, fn, arg, timeout = 15000) => d.page.waitForFunction(fn, arg, { timeout, polling: 50 }).catch(async () => { await d.page.screenshot({ path: path.join(shots, 'failure.png') }).catch(() => {}); throw new Error(`${d.name} never: ${fn} ${await d.page.evaluate(() => document.querySelector('#toasts').textContent)}`); });
const press = async (d, sel) => { const el = d.page.locator(sel).first(); await el.waitFor({ state: 'visible', timeout: 12000 }).catch(async (e) => { await d.page.screenshot({ path: path.join(shots, 'failure.png') }); throw new Error(`${d.name}: no ${sel}`); }); if (d.touch) await el.tap(); else await el.click(); };
const nav = (d, l) => press(d, `[data-nav="${l}"]`), shot = (d, n) => d.page.screenshot({ path: path.join(shots, n + '.png') });
const closeSheet = async (d) => { if (await d.page.locator('#sheet:not([hidden])').count()) await press(d, '#sheet .head button:last-child'); };
const S = (d, fn, a) => d.page.evaluate(fn, a);

(async () => {
  const app = await start({ PORT: 0, HOST: '127.0.0.1', DATA_DIR: dir, SAVE_MS: 200 }), url = `http://127.0.0.1:${app.port}/`, eco = app.hub.economy;
  eco.stockHouse = () => {};
  const pc = await device('PC', { viewport: { width: 1200, height: 760 }, locale: 'en-US' }, url);
  const phone = await device('Handy', { ...devices['iPhone 13 landscape'], locale: 'de-DE' }, url);
  for (const [d, n] of [[pc, 'Alex'], [phone, 'Sam']]) { await d.page.fill('#name', n); await press(d, '#create'); await until(d, () => window.__foil.S.shop); }
  const roomOf = async (d) => { const id = await S(d, () => window.__foil.S.shop.id); return [...app.hub.live].find((r) => r.s.id === id); };
  const [A, B] = [await roomOf(pc), await roomOf(phone)], alex = [...A.members.values()][0], sam = [...B.members.values()][0];
  for (const r of [A, B]) { r.sinceStinker = -1e9; r.noThieves = true; r.s.money = 3000; r.s.challenges = []; r.touch('money', 'challenges'); }
  alex.cards = { 'ember-24': 1, 'ember-22': 2, 'ember-3': 3 }; sam.cards = { 'tide-24': 1, 'tide-3': 2, 'tide-30': 1 }; app.hub.touchPlayer(alex); app.hub.touchPlayer(sam);
  assert.equal((await phone.page.textContent('#opensign')).trim(), '🔴 Zu');
  step('Two players in two shops; the phone speaks German');

  await nav(pc, 'Market'); await pc.page.fill('#price-search', 'solv'); await until(pc, () => document.querySelectorAll('#price-list .line').length === 1);
  await press(pc, '#price-list .line'); await pc.page.waitForSelector('.chart svg polyline'); await shot(pc, 'n01-pc-info');
  step('Price search and price chart');

  await press(pc, '#sheet button:has-text("You own 1")'); await press(pc, '#to-grade'); await press(pc, '[data-tier="fast"]');
  await pc.page.waitForSelector('[data-grading]'); alex.grading[0].readyAt = Date.now(); alex.grading[0].grade = 9;
  await press(pc, '[data-open]'); await pc.page.waitForSelector('.verdict.in.g9', { timeout: 30000 }); await shot(pc, 'n02-pc-grade'); await press(pc, '#grade-done');
  assert.equal(alex.slabs.length, 1); step('Card sent to grading, opened, grade 9 revealed');

  await press(pc, '[data-tab="auctions"]'); await press(pc, '#new-auction'); await press(pc, '#sheet .slab'); await press(pc, '#start-auction');
  await until(pc, () => window.__foil.S.lots && window.__foil.S.lots.length === 1); eco.w.lots[0].bots = [];
  await nav(phone, 'Market'); await press(phone, '[data-tab="auctions"]'); await press(phone, '[data-bid]');
  await until(pc, () => window.__foil.S.lots[0].leader === 'Sam', null, 4000); await shot(phone, 'n03-phone-auction');
  const bid = eco.w.lots[0].bid; assert.equal(B.s.money, 3000 - bid); eco.w.lots[0].ends = Date.now() + 300;
  await until(phone, () => window.__foil.S.me.slabs.length === 1); await until(pc, (m) => window.__foil.S.shop.money === m, 3000 - 90 + bid - Math.floor(bid * 0.05));
  step(`Phone bid $${bid} live, won the graded card; the PC shop was paid`);

  await press(phone, '[data-tab="offers"]'); await press(phone, '#new-offer'); await press(phone, '#give-card'); await press(phone, '#sheet [data-card="tide-3"]');
  await press(phone, '#want-card'); await press(phone, '#sheet [data-card="ember-22"]'); await press(phone, '[data-cash="wantMoney"]'); await shot(phone, 'n04-phone-offer'); await press(phone, '#post-offer');
  await press(pc, '[data-tab="offers"]'); await press(pc, '[data-offer] button.good');
  await until(pc, () => window.__foil.S.me.cards['tide-3'] === 1); await until(phone, () => window.__foil.S.me.cards['ember-22'] === 1 && window.__foil.S.me.cards['tide-3'] === 1);
  step('Trade offer posted on the phone and taken on the PC');

  await nav(pc, 'Goals'); await press(pc, '#claim-gift'); await until(pc, () => document.querySelector('#claim-gift').disabled);
  await press(pc, '[data-tab="ach"]'); await press(pc, '[data-ach="graded"] button'); await until(pc, () => window.__foil.S.me.goals.ach.graded === 1); await shot(pc, 'n05-pc-goals');
  step('Daily gift and an achievement collected');

  await nav(phone, 'Binder'); await press(phone, '[data-tab="album"]'); await phone.page.waitForSelector('.album .pocket'); await press(phone, '[aria-label="Nächste Seite"]'); await shot(phone, 'n06-phone-album'); await press(phone, '[data-tab="slabs"]'); await press(phone, '#sheet .slab'); await closeSheet(phone);
  step('Album pages turn; graded cards have their own page');

  // Building: a cabinet, placed on the real floor, filled and shown to the other player.
  await nav(pc, 'Build'); await press(pc, '[data-style="tiles"]'); await until(pc, () => window.__foil.S.shop.style.floor === 'tiles');
  await press(pc, '#sheet button:has-text("Glass cabinet")');
  await S(pc, () => { const s = window.__foil.S, dx = 7.5 - s.pos.x, dz = 7.5 - s.pos.y; s.turn = null; Object.assign(s.cam, { yaw: Math.atan2(dx, -dz), pitch: -Math.atan2(1.55, Math.hypot(dx, dz)) }); }); await sleep(500);
  const p = await S(pc, () => window.__foil.project(7.5, 0, 7.5)); await pc.page.mouse.click(p.x, p.y);
  await until(pc, () => window.__foil.S.shop.fixtures.some((f) => f.kind === 'vitrine'));
  const cab = A.s.fixtures.find((f) => f.kind === 'vitrine').id;
  await S(pc, (id) => UI.open('display', { at: id }), cab); await press(pc, '#sheet button.primary'); await press(pc, '#sheet [data-card="ember-22"]'); await press(pc, '#sheet button.primary');
  await until(pc, (id) => window.__foil.S.shop.display.some((d) => d.at === id), cab); await closeSheet(pc); await sleep(500); await shot(pc, 'n07-pc-cabinet');
  step('New floor; glass cabinet built and filled');

  // Friends.
  await nav(pc, 'Together'); await press(pc, '#to-friends'); const code = (await pc.page.textContent('#my-friend-code')).trim();
  await nav(phone, 'Together'); await press(phone, '#to-friends'); await phone.page.fill('#friend-code', code); await press(phone, '#friend-add');
  await press(pc, '[data-accept]'); await phone.page.waitForSelector('[data-friend]'); await shot(phone, 'n08-phone-friends');
  await press(phone, '[data-visit]'); await until(phone, () => window.__foil.S.role === 'visitor' && window.__foil.S.shop.name === "Alex's Cards");
  await until(pc, () => [...window.__foil.S.others.values()].some((o) => o.name === 'Sam'));
  step('Friend added by code; the phone walked into the friend’s shop');

  await nav(phone, 'Cards'); await press(phone, '#sheet button.good'); await until(phone, () => window.__foil.S.me.cards['ember-22'] === 2); await closeSheet(phone);
  step('Visitor bought a card out of the glass cabinet');

  await press(pc, `[data-trade="${sam.id}"]`); await press(phone, '#accept'); await press(phone, '#trade-slabs .slab'); await press(pc, '#cash-up'); await until(phone, (id) => window.__foil.S.shop.activity.money[id] === 10, alex.id);
  await sleep(300); await shot(pc, 'n09-pc-trade'); await press(pc, '#trade-ready'); await press(phone, '#trade-ready'); await until(pc, () => !document.querySelector('#trade-confirm').disabled); await until(phone, () => !document.querySelector('#trade-confirm').disabled);
  await press(pc, '#trade-confirm'); await press(phone, '#trade-confirm'); await until(pc, () => window.__foil.S.me.slabs.length === 1); await until(phone, () => window.__foil.S.me.slabs.length === 0);
  step('Live trade with a visitor: graded card against money'); await closeSheet(pc);

  // Haggler at the real register.
  const shelf = A.s.fixtures.find((f) => f.type === 'shelf'); shelf.product = 'pack_ember'; shelf.count = 12; A.s.open = true; A.spawnIn = 1e9; A.touch('open', 'fixtures');
  const h = sim.spawn(A, 'haggler'); Object.assign(h, { x: 2.5, y: 5.5, path: [], basket: [{ fixtureId: shelf.id, product: 'pack_ember', qty: 1, price: 14, label: 'Ember Dawn packs' }] }); sim.joinQueue(A, h);
  await until(pc, () => window.__foil.S.shop.queue.length === 1); await S(pc, () => UI.app.register());
  await press(pc, '[data-haggle="yes"]'); await press(pc, '[data-scan]'); await until(pc, (n) => document.querySelector('#till-total').textContent === '$' + n, h.deal); await shot(pc, 'n10-pc-haggle');
  await S(pc, () => Till.cancel()); A.customers.length = 0; A.touch('queue'); step('Haggler: offer accepted, lower total at the till');

  const t = sim.spawn(A, 'thief'); Object.assign(t, { x: 5.5, y: 6.5, path: [] }); sim.grab(A, t, shelf, 5); t.path = Array.from({ length: 80 }, (_, i) => [5 + (i % 2), 6.5]); // paces up and down: this test machine draws too slowly for a fair race
  await until(phone, () => [...window.__foil.S.customers.values()].some((c) => c.flee)); await press(pc, '#context button:has-text("Catch")');
  await until(pc, () => window.__foil.S.me.stats.caught === 1, null, 40000); assert.equal(shelf.count, 12); step('Shoplifter chased and caught; both devices saw it');

  // A full opening with a secret card at the end.
  A.s.storage.pack_ember = 3; A.touch('storage'); await nav(pc, 'Packs'); await press(pc, '#sheet .box button.primary'); await pc.page.waitForSelector('#tear');
  const r = A.s.reveals[0]; r.cards[alex.id][4] = 'ember-29'; await pc.page.locator('#tear').click({ force: true });
  await until(pc, () => document.querySelector('.op-card')); for (let i = 0; i < 4; i++) { const at = i + 1; await press(pc, '#flip'); await until(pc, (n) => window.__foil.S.finalReveal || (window.__foil.S.shop.reveals[0] || {}).idx > n, at); await sleep(250); }
  await pc.page.waitForSelector('.op-hold'); assert(!(await pc.page.textContent('#toasts')).includes('Auroflare'), 'no spoiler before the turn');
  await pc.page.waitForSelector('.op-card.g6', { timeout: 15000 }); assert(await S(pc, () => FX.count) > 20, 'fireworks'); await shot(pc, 'n11-pc-secret'); await press(pc, '#flip'); await press(pc, '#overlay button.primary');
  await until(pc, () => window.__foil.S.me.cards['ember-29'] === 1); step('Pack with a Secret: tension, turn, fireworks, card in the binder');

  // More owners.
  await press(pc, '#friend'); await press(pc, '[data-seats="3"]'); await until(pc, () => window.__foil.S.shop.seats === 3); await closeSheet(pc);
  await nav(pc, 'Together'); await press(pc, '#to-friends'); await sleep(400); await press(pc, '[data-call]'); await press(phone, '#call-go'); await until(phone, () => window.__foil.S.role === 'owner' && window.__foil.S.shop.members.length === 2);
  step('Friend invited straight into the shop as co-owner');
  // Upright phone and reload.
  await phone.page.reload(); await until(phone, () => window.__foil.S.shop && window.__foil.S.shop.members.length === 2); await S(phone, () => document.body.classList.add('upright')); await phone.page.setViewportSize({ width: 390, height: 760 }); await nav(phone, 'Market'); await sleep(500); await shot(phone, 'n12-phone-upright'); await nav(phone, 'Goals'); await sleep(300); await shot(phone, 'n13-phone-upright-goals');
  const wide = await S(phone, () => document.documentElement.scrollWidth <= innerWidth && document.querySelector('#nav').scrollWidth <= innerWidth); assert(wide, 'nothing runs off an upright phone');
  step('Works upright too, and after a reload');

  await app.close(); assert.deepEqual(errors.filter((e) => !/WebSocket|ERR_CONNECTION/.test(e)), []); fs.rmSync(dir, { recursive: true, force: true });
  console.log('\nALL NEW-FEATURE CHECKS PASSED'); process.exit(0);
})().catch((e) => { console.error('✘', e.message, errors.join('\n')); process.exit(1); });
