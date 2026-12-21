'use strict';
// Two separate browser processes (PC and phone) play one shop through the real UI.
// Run: NODE_PATH=$(npm root -g) node test/e2e.js [screenshotDir]
const fs = require('fs');
const os = require('os');
const net = require('net');
const path = require('path');
const assert = require('assert');
const { chromium, devices } = require('playwright');
const { start } = require('../server.js');

const shots = process.argv[2] || path.join(os.tmpdir(), 'foil-shots');
fs.mkdirSync(shots, { recursive: true });
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'foil-e2e-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const errors = [];
const step = (s) => console.log('✔', s);

// A slow, breakable link for the phone: adds delay each way and can lose signal.
function slowLink(target, delay) {
  const sockets = new Set();
  let down = false;
  const server = net.createServer((client) => {
    if (down) return client.destroy();
    const upstream = net.connect(target.port, '127.0.0.1');
    for (const [from, to] of [[client, upstream], [upstream, client]]) {
      sockets.add(from);
      from.on('data', (d) => setTimeout(() => !to.destroyed && to.write(d), delay));
      from.on('close', () => { sockets.delete(from); setTimeout(() => to.destroy(), delay); });
      from.on('error', () => {});
    }
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({
    port: server.address().port,
    cut() { down = true; sockets.forEach((s) => s.destroy()); },
    restore() { down = false; },
    close() { sockets.forEach((s) => s.destroy()); server.close(); },
  })));
}

async function device(name, options, url) {
  const browser = await chromium.launch(); // one process per device
  const context = await browser.newContext(options);
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(`${name}: ${e.stack || e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|WebSocket connection/.test(m.text())) errors.push(`${name}: ${m.text()}`); });
  page.on('dialog', (d) => d.accept());
  await page.goto(url);
  // This machine has no graphics chip: draw as cheaply as possible so the test stays quick.
  await page.evaluate(() => window.__foil.quality(0));
  return { name, browser, context, page, touch: !!options.hasTouch };
}
const state = (d, fn, arg) => d.page.evaluate(fn, arg);
const until = (d, fn, arg, timeout = 15000) => d.page.waitForFunction(fn, arg, { timeout, polling: 50 }).catch(async (e) => {
  await d.page.screenshot({ path: path.join(shots, 'failure.png'), timeout: 5000 }).catch(() => {});
  const info = await d.page.evaluate(() => JSON.stringify({ others: [...window.__foil.S.others.values()], shop: !!window.__foil.S.shop, ready: window.__foil.S.ready, toasts: document.querySelector('#toasts').textContent }));
  throw new Error(`${d.name} never satisfied ${fn} | ${info}`);
});
const press = async (d, selector) => { const el = d.page.locator(selector).first(); await el.waitFor({ state: 'visible', timeout: 10000 }); if (d.touch) await el.tap(); else await el.click(); };
const nav = (d, label) => press(d, `[data-nav="${label}"]`);
const closeSheet = async (d) => { if (await d.page.locator('#sheet:not([hidden])').count()) await press(d, '#sheet [aria-label="Close"]'); };
async function touch(d, p) {
  const size = d.page.viewportSize();
  assert(p.x > 0 && p.x < size.width && p.y > 0 && p.y < size.height, `${d.name}: target off screen ${JSON.stringify(p)}`);
  if (d.touch) await d.page.touchscreen.tap(p.x, p.y); else await d.page.mouse.click(p.x, p.y);
}
// Look at a spot on the floor (tile coordinates), tap it on the real canvas and walk there.
async function walkTo(d, x, y) {
  if (!d.touch) {
    // With a keyboard and mouse you face the spot and hold W.
    await state(d, ([x, y]) => { const S = window.__foil.S; S.turn = null; Object.assign(S.cam, { yaw: Math.atan2(x - S.pos.x, -(y - S.pos.y)), pitch: -0.4 }); }, [x, y]);
    await d.page.keyboard.down('w');
    await until(d, ([x, y]) => Math.hypot(window.__foil.S.pos.x - x, window.__foil.S.pos.y - y) < 0.45, [x, y]);
    await d.page.keyboard.up('w');
    return sleep(400);
  }
  await state(d, ([x, y]) => { const S = window.__foil.S, dx = x - S.pos.x, dz = y - S.pos.y; S.turn = null; Object.assign(S.cam, { yaw: Math.atan2(dx, -dz), pitch: -Math.atan2(1.55, Math.max(0.6, Math.hypot(dx, dz))) }); }, [x, y]);
  await sleep(300);
  await touch(d, await state(d, ([x, y]) => window.__foil.project(x, 0, y), [x, y]));
  await until(d, ([x, y]) => Math.hypot(window.__foil.S.pos.x - x, window.__foil.S.pos.y - y) < 0.3, [x, y]);
  await sleep(400);
}
// Look at a piece of the shop and tap it.
async function tapThing(d, kind, id) {
  assert(await state(d, ([k, i]) => window.__foil.aim(k, i === null ? undefined : i), [kind, id ?? null]), `no ${kind}`);
  await sleep(300);
  await touch(d, await state(d, ([k, i]) => window.__foil.point(k, i === null ? undefined : i), [kind, id ?? null]));
}
const button = (d, text) => d.page.locator('#context button', { hasText: text }).first();
// Keep the action button pressed, like holding your finger on it.
async function hold(d, text, ms) {
  await button(d, text).waitFor({ state: 'visible', timeout: 10000 });
  await button(d, text).dispatchEvent('pointerdown');
  await sleep(ms);
  await d.page.evaluate(() => dispatchEvent(new Event('pointerup')));
  await sleep(500);
}
const tear = async (d) => { await d.page.locator('#tear').click({ force: true }); };
// Scan every item, then give the right change or type the card total.
async function payTill(d, picture) {
  await d.page.locator('#till:not([hidden])').waitFor({ timeout: 15000 });
  await sleep(900);
  if (picture) await shot(d, `${picture}-scan`);
  while (await d.page.locator('[data-scan]').count()) await press(d, '[data-scan]');
  await sleep(700);
  if (picture) await shot(d, `${picture}-pay`);
  if (await d.page.locator('#card-screen').count()) {
    const total = (await d.page.textContent('#till-total')).slice(1);
    for (const k of total) await press(d, `[data-key="${k}"]`);
    await press(d, '[data-key="✓"]');
    return 'card';
  }
  let due = await d.page.locator('#due').count() ? Number((await d.page.textContent('#due')).slice(1)) : 0;
  if (due) assert(await d.page.isDisabled('#give'), 'change must be exact');
  for (const n of [100, 50, 20, 10, 5, 2, 1]) while (due >= n) { await press(d, `[data-note="${n}"]`); due -= n; }
  await press(d, '#give');
  return 'cash';
}
const shot = (d, name) => d.page.screenshot({ path: path.join(shots, `${name}.png`) }).catch((e) => { throw new Error(`screenshot ${name}: ${e.message}`); });
const myCards = (d) => state(d, () => Object.values(window.__foil.S.me.cards).reduce((a, b) => a + b, 0));

(async () => {
  let app = await start({ PORT: 0, HOST: '127.0.0.1', DATA_DIR: dir, SAVE_MS: 200 });
  const port = app.port;
  const link = await slowLink({ port }, 125);
  const room = () => [...app.hub.live][0];

  const pc = await device('PC', { viewport: { width: 1100, height: 700 } }, `http://127.0.0.1:${port}/`);
  await pc.page.fill('input[aria-label="Your name"]', 'Alex');
  await press(pc, '#create');
  await until(pc, () => window.__foil.S.shop);
  await press(pc, '#friend');
  const code = (await pc.page.textContent('#invite-code')).trim();
  const invite = await pc.page.inputValue('#invite-link');
  assert.match(code, /^\d{6}$/);
  assert.equal(invite, `http://127.0.0.1:${port}/?join=${code}`);
  await shot(pc, '01-pc-invite');
  await closeSheet(pc);
  // Smelly customers come by chance; here one is sent in when the test wants it.
  room().sinceStinker = -1e9;
  step(`PC created a shop. Code ${code}`);

  const phone = await device('iPhone', { ...devices['iPhone 13 landscape'] }, invite.replace(`:${port}/`, `:${link.port}/`));
  await phone.page.fill('input[aria-label="Your name"]', 'Sam');
  await shot(phone, '02-phone-invited');
  await press(phone, '#join-link');
  await until(phone, () => window.__foil.S.shop);
  await until(pc, () => [...window.__foil.S.others.values()].some((o) => o.name === 'Sam' && o.x !== null));
  await until(phone, () => [...window.__foil.S.others.values()].some((o) => o.name === 'Alex' && o.x !== null));
  assert.equal(await state(phone, () => window.__foil.S.shop.id), await state(pc, () => window.__foil.S.shop.id));
  step('Phone joined through the link; both see each other in one shop');

  // Held upright, a phone is asked to turn; sideways the shop is free to use.
  assert(!(await phone.page.isVisible('#rotate')), 'no turn request sideways');
  const sideways = phone.page.viewportSize();
  await state(phone, () => document.fullscreenElement && document.exitFullscreen());
  await sleep(400);
  await phone.page.setViewportSize({ width: 390, height: 664 });
  await phone.page.waitForSelector('#rotate', { state: 'visible' });
  await shot(phone, '02-phone-upright');
  await phone.page.setViewportSize(sideways);
  await phone.page.waitForSelector('#rotate', { state: 'hidden' });
  step('An upright phone is asked to turn sideways, and the request goes away when it does');

  const before = await state(pc, () => [...window.__foil.S.others.values()][0].x);
  await walkTo(phone, 4.5, 6.5);
  await until(pc, (x) => Math.abs([...window.__foil.S.others.values()][0].x - 4.5) < 0.3 && x !== 4.5, before);
  await phone.page.waitForSelector('#joystick:not([hidden])');
  step('Tap-to-walk on the phone moves the character on the PC');
  const from = await state(pc, () => ({ ...window.__foil.S.pos }));
  await pc.page.keyboard.down('s');
  await until(pc, (p) => Math.hypot(window.__foil.S.pos.x - p.x, window.__foil.S.pos.y - p.y) > 0.6, from);
  await pc.page.keyboard.up('s');
  await sleep(500);
  const at = await state(pc, () => window.__foil.S.pos);
  assert(Math.hypot(at.x - from.x, at.y - from.y) > 0.5, 'keyboard moved the PC player');
  await until(phone, (p) => { const o = [...window.__foil.S.others.values()][0]; return Math.hypot(o.x - p.x, o.y - p.y) < 0.2; }, at);
  step('Keyboard movement on the PC shows on the phone');

  await nav(pc, 'Stock');
  await press(pc, '[data-product="pack_ember"] button.primary');
  await until(phone, () => window.__foil.S.shop.money === 392 && document.querySelector('#money').textContent.includes('392'), null, 3000);
  await closeSheet(pc);
  step('PC order: phone money updated to $392');
  room().s.deliveries[0].readyAt = 0;
  await until(phone, () => window.__foil.S.shop.deliveries.some((d) => d.arrived));
  await sleep(500);
  const mark = await state(phone, () => window.__foil.marks().find((m) => m.kind === 'delivery'));
  await phone.page.touchscreen.tap(mark.x, mark.y);
  await until(pc, () => window.__foil.S.shop.storage.pack_ember === 36 && !window.__foil.S.shop.deliveries.length);
  step('Phone walked to the door and unpacked; PC stock shows 36');

  // By hand: the phone still carries the carton it just unpacked.
  await until(pc, () => [...window.__foil.S.others.values()][0].hold === 'pack_ember');
  step('PC sees the friend carrying the carton');
  const shelves = room().s.fixtures.filter((f) => f.type === 'shelf');
  const ember = shelves.find((f) => f.product === 'pack_ember'), sleeves = shelves.find((f) => f.product === 'sleeves');
  await walkTo(phone, 5.5, 5.5);
  await tapThing(phone, 'shelf', ember.id);
  await until(pc, (id) => window.__foil.S.shop.fixtures.find((f) => f.id === id).count === 1, ember.id);
  await hold(phone, 'Put in', 3000);
  await shot(phone, '03-phone-stocking');
  const placed = ember.count;
  assert(placed >= 8, `holding the button keeps putting packs in (${placed})`);
  assert.equal(room().s.storage.pack_ember, 36 - placed);
  await until(pc, ([id, n]) => window.__foil.S.shop.fixtures.find((f) => f.id === id).count === n && window.__foil.S.shop.storage.pack_ember === 36 - n, [ember.id, placed]);
  await press(phone, '#context button:has-text("Put carton back")');
  await until(pc, () => !window.__foil.S.others.values().next().value.hold);
  step(`Phone put ${placed} packs on the shelf one by one; PC saw them appear`);

  await tapThing(pc, 'rack');
  await press(pc, '[data-carton="sleeves"]');
  await walkTo(pc, 7.5, 5.5);
  await tapThing(pc, 'shelf', sleeves.id);
  await until(phone, (id) => window.__foil.S.shop.fixtures.find((f) => f.id === id).count >= 1, sleeves.id);
  await button(pc, 'Put in').waitFor({ state: 'visible', timeout: 10000 });
  await pc.page.keyboard.down('e'); await sleep(2500); await pc.page.keyboard.up('e');
  await sleep(500);
  assert(sleeves.count >= 6, `holding E keeps putting items in (${sleeves.count})`);
  await until(phone, ([id, n]) => window.__foil.S.shop.fixtures.find((f) => f.id === id).count === n, [sleeves.id, sleeves.count]);
  await shot(pc, '03-pc-stocking');
  await pc.page.keyboard.press('q');
  step(`PC took a carton from storage and stocked ${sleeves.count} sleeves`);

  await press(phone, '#opensign');
  await until(pc, () => window.__foil.S.shop.open);
  const waitingToPay = () => room().customers.some((c) => c.state === 'queue' && c.basket.length && !c.path.length);
  for (let i = 0; i < 60 && !waitingToPay(); i++) { room().spawnIn = 0; await sleep(1000); }
  assert(waitingToPay(), 'a customer lines up');
  await sleep(800);
  const money = await state(pc, () => window.__foil.S.shop.money);
  await shot(phone, '04-phone-queue');
  await tapThing(phone, 'counter');
  await phone.page.locator('#till:not([hidden])').waitFor({ timeout: 15000 });
  await until(pc, () => window.__foil.S.shop.queue.some((q) => q.claimedBy));
  step('Phone started serving; the PC sees the customer is taken');
  const method = await payTill(phone, '04-phone-till');
  await until(pc, (m) => window.__foil.S.shop.money > m && window.__foil.S.shop.today.served >= 1, money);
  await sleep(1800);
  if (await phone.page.locator('#till:not([hidden])').count()) await press(phone, '#till [aria-label="Close register"]');
  await shot(pc, '05-pc-shop-open');
  await shot(phone, '06-phone-shop-open');
  step(`Scanned the goods and took the ${method} payment; PC money went up`);

  // Out of the door into the street and back.
  // Round the end of the counter first: a tap on the counter would open the till.
  if (await phone.page.locator('#till:not([hidden])').count()) await press(phone, '#till [aria-label="Close register"]');
  await walkTo(phone, 1.1, 2.6);
  await walkTo(phone, 1.3, 6.5);
  await walkTo(phone, -1.7, 6.5);
  await until(pc, () => [...window.__foil.S.others.values()][0].x < -1);
  await state(phone, () => { const S = window.__foil.S; S.turn = null; Object.assign(S.cam, { yaw: Math.atan2(4, -1.5), pitch: -0.05 }); });
  await sleep(1200);
  await shot(phone, '06b-phone-outside');
  await walkTo(phone, 1.5, 6.5);
  await until(pc, () => [...window.__foil.S.others.values()][0].x > 1);
  step('Phone walked out into the street and back in; the PC saw it');

  // The shop holds five at a time: send the waiting ones home so the next one fits.
  room().customers.length = 0; room().touch('queue');
  room().sinceStinker = 100; room().spawnIn = 0;
  for (let i = 0; i < 20 && !room().customers.some((c) => c.smell > 0); i++) await sleep(300);
  room().sinceStinker = -1e9;
  const smelly = room().customers.find((c) => c.smell > 0);
  assert(smelly, 'a smelly customer came');
  Object.assign(smelly, { path: [], x: 3.4, y: 6.5, state: 'look', timer: 600 });
  await until(pc, () => [...window.__foil.S.customers.values()].some((c) => c.smell && Math.abs(c.x - 3.4) < 0.3));
  await until(phone, () => [...window.__foil.S.customers.values()].some((c) => c.smell && Math.abs(c.x - 3.4) < 0.3));
  await state(phone, () => { const S = window.__foil.S; S.turn = null; Object.assign(S.cam, { yaw: Math.atan2(3.4 - S.pos.x, -(6.5 - S.pos.y)), pitch: -0.15 }); });
  await sleep(500);
  await shot(phone, '06c-phone-stinky');
  await hold(phone, 'Spray', 2500);
  assert(!(smelly.smell > 0), 'the smell is gone on the server');
  await until(pc, () => ![...window.__foil.S.customers.values()].some((c) => c.smell));
  step('A smelly customer showed up on both devices; spraying on the phone cleared it for both');

  // A pack straight off the shelf, opened by hand.
  await walkTo(phone, 5.5, 5.5);
  const shelfPacks = ember.count, cardsBefore = await myCards(phone), stored = room().s.storage.pack_ember;
  assert(await state(phone, (id) => window.__foil.aim('shelf', id), ember.id));
  await press(phone, '#context button:has-text("Open one")');
  await phone.page.waitForSelector('#tear');
  await shot(phone, '06d-phone-sealed');
  await tear(phone);
  await press(phone, '#flip');
  await sleep(600);
  await press(phone, '#flipall');
  await until(phone, () => window.__foil.S.finalReveal);
  await sleep(700);
  await shot(phone, '06e-phone-pull');
  assert.equal(await myCards(phone), cardsBefore + 5);
  assert(ember.count < shelfPacks, 'the pack came off the shelf');
  assert.equal(room().s.storage.pack_ember, stored);
  await press(phone, '#overlay button.primary');
  await phone.page.waitForSelector('#overlay', { state: 'hidden' });
  step('Phone took a pack off the shelf, ripped it open and kept the cards');

  const aCards = await myCards(pc);
  await nav(pc, 'Packs');
  await press(pc, '#sheet button.primary');
  await pc.page.waitForSelector('#tear');
  await press(phone, '.toast.watch');
  await phone.page.waitForSelector('#overlay:not([hidden])');
  await shot(pc, '07-pc-sealed-pack');
  await tear(pc);
  await until(phone, () => document.querySelectorAll('#overlay .tcg').length === 1);
  await press(pc, '#flip');
  await until(phone, () => document.querySelectorAll('#overlay .tcg').length === 2);
  await press(pc, '#flipall');
  await until(phone, () => window.__foil.S.finalReveal);
  assert.equal(await myCards(pc), aCards + 5);
  await shot(phone, '07-phone-watching');
  await press(phone, '#overlay button.primary');
  await press(pc, '#overlay button.primary');
  step('PC opened a pack while the phone watched card by card');

  await nav(phone, 'Packs');
  await press(phone, '#sheet button.primary');
  await press(phone, '#overlay button:has-text("Later")');
  await nav(phone, 'Packs');
  await press(phone, '#resume');
  await tear(phone);
  await press(phone, '#flipall');
  await until(phone, () => window.__foil.S.finalReveal);
  await press(phone, '#overlay button.primary');
  await closeSheet(phone);
  step('A pack opening put aside can be resumed');

  const bCards = await myCards(phone);
  await nav(pc, 'Together');
  await press(pc, '#sheet button:has-text("Open packs together")');
  await press(pc, '#sheet button.primary');
  await press(phone, '#accept');
  await pc.page.waitForSelector('#flip'); await phone.page.waitForSelector('#flip');
  await press(phone, '#flip'); await press(pc, '#flip');
  await until(pc, () => window.__foil.S.shop.reveals[0].idx === 2);
  await sleep(600);
  await shot(pc, '08-pc-pack-party');
  await shot(phone, '09-phone-pack-party');
  await press(phone, '#flipall');
  await until(pc, () => window.__foil.S.finalReveal);
  await until(phone, () => window.__foil.S.finalReveal);
  assert.equal(await myCards(pc), aCards + 15);
  assert.equal(await myCards(phone), bCards + 10);
  await press(pc, '#overlay button.primary'); await press(phone, '#overlay button.primary');
  step('Opened packs together, flipping from both devices');

  await nav(phone, 'Together');
  await press(phone, '#sheet button:has-text("Trade cards")');
  await press(pc, '#accept');
  const offered = async (d) => { await d.page.waitForSelector('#trade-binder .tcg'); const key = await d.page.locator('#trade-binder .tcg').first().getAttribute('data-card'); await press(d, '#trade-binder .tcg'); return key; };
  const total = [await myCards(pc), await myCards(phone)];
  const fromPc = await offered(pc);
  const fromPhone = await offered(phone);
  await until(pc, () => Object.values(window.__foil.S.shop.activity.offers).every((o) => o.length === 1));
  await until(phone, () => Object.values(window.__foil.S.shop.activity.offers).every((o) => o.length === 1));
  await press(pc, '#trade-ready'); await press(phone, '#trade-ready');
  await until(pc, () => !document.querySelector('#trade-confirm').disabled);
  await until(phone, () => !document.querySelector('#trade-confirm').disabled);
  await shot(phone, '10-phone-trade');
  const owned = (d, k) => state(d, (k) => window.__foil.S.me.cards[k] || 0, k);
  const expectPc = (await owned(pc, fromPhone)) + (fromPhone === fromPc ? 0 : 1);
  await press(pc, '#trade-confirm'); await press(phone, '#trade-confirm');
  await until(pc, () => !window.__foil.S.shop.activity);
  await sleep(500);
  assert.equal(await owned(pc, fromPhone), expectPc);
  assert.deepEqual([await myCards(pc), await myCards(phone)], total);
  step(`Traded ${fromPc} ↔ ${fromPhone} with double confirmation`);

  await nav(pc, 'Together');
  await press(pc, '#sheet button:has-text("Card tournament")');
  await press(phone, '#accept');
  for (const d of [pc, phone]) { await press(d, '#auto-deck'); await press(d, '#lock-deck'); }
  for (let round = 1; round <= 5; round++) {
    await until(pc, () => window.__foil.S.shop.activity.phase !== 'deck');
    await until(phone, () => window.__foil.S.shop.activity.phase !== 'deck');
    if (await state(pc, () => window.__foil.S.shop.activity.phase === 'done')) break;
    for (const d of [pc, phone]) { await press(d, '#hand .tcg:not(.used)'); await press(d, '#lock-in'); }
    for (const d of [pc, phone]) await until(d, (n) => window.__foil.S.shop.activity.history.length === n, round);
    if (round === 2) { await shot(phone, '11-phone-tournament'); await shot(pc, '12-pc-tournament'); }
  }
  await until(phone, () => window.__foil.S.shop.activity.phase === 'done');
  await press(pc, '#tourney-close');
  await pc.page.waitForSelector('#overlay', { state: 'hidden' });
  assert(await phone.page.isVisible('#tourney-close'), 'results stay open for the other player');
  await press(phone, '#tourney-close');
  step('Played a full card tournament across both devices');

  await nav(phone, 'Binder');
  await shot(phone, '13-phone-binder');
  await press(phone, '#sheet .tcg');
  await press(phone, '#sheet button.primary');
  await until(pc, () => window.__foil.S.shop.display.length === 1);
  await phone.page.waitForSelector('#sheet h2:has-text("Display case")');
  await nav(pc, 'Together');
  await press(pc, '#sheet button:has-text("Compare collections")');
  await shot(pc, '14-pc-compare');
  await closeSheet(pc);
  await nav(pc, 'Build');
  await press(pc, '#sheet button:has-text("Potted plant")');
  await state(pc, () => { const S = window.__foil.S, dx = 8.5 - S.pos.x, dz = 7.5 - S.pos.y; S.turn = null; Object.assign(S.cam, { yaw: Math.atan2(dx, -dz), pitch: -Math.atan2(1.55, Math.hypot(dx, dz)) }); });
  await sleep(300);
  await touch(pc, await state(pc, () => window.__foil.project(8.5, 0, 7.5)));
  await until(phone, () => window.__foil.S.shop.fixtures.some((f) => f.kind === 'plant'));
  step('Display case and decoration are shared');

  await nav(phone, 'Chat');
  await phone.page.fill('input[aria-label="Message"]', 'nice pulls!');
  await phone.page.keyboard.press('Enter');
  await until(pc, () => window.__foil.S.chat.some((m) => m.text === 'nice pulls!'));
  await closeSheet(phone);
  step('Chat works');

  // Signal loss
  link.cut();
  await phone.page.waitForSelector('#netbar:not([hidden])');
  await until(pc, () => window.__foil.S.shop.members.some((m) => m.name === 'Sam' && !m.online));
  await nav(pc, 'Stock');
  await press(pc, '[data-product="sleeves"] button.primary');
  await until(pc, () => window.__foil.S.shop.deliveries.length === 1);
  await closeSheet(pc);
  await sleep(1500);
  link.restore();
  await until(phone, () => document.querySelector('#netbar').hidden && window.__foil.S.shop.deliveries.length === 1, null, 20000);
  await until(pc, () => window.__foil.S.shop.members.every((m) => m.online));
  step('Phone lost signal, reconnected by itself and caught up');

  await phone.page.reload();
  await until(phone, () => window.__foil.S.shop && document.querySelector('#home').hidden);
  step('Reloading the phone page returns straight to the shop');

  // Server restart: same address, state only from disk.
  await closeSheet(pc);
  await press(phone, '#opensign');
  await until(pc, () => !window.__foil.S.shop.open);
  await sleep(600);
  const snap = () => state(pc, () => { const s = window.__foil.S; return JSON.stringify([s.shop.money, s.shop.storage, s.shop.day, s.shop.fixtures, s.shop.display, s.me.cards, s.shop.trophies.length]); });
  const saved = await snap();
  await app.close();
  await pc.page.waitForSelector('#netbar:not([hidden])');
  app = await start({ PORT: port, HOST: '127.0.0.1', DATA_DIR: dir, SAVE_MS: 200 });
  await until(pc, () => document.querySelector('#netbar').hidden && window.__foil.S.shop.members.every((m) => m.online), null, 30000);
  await until(phone, () => document.querySelector('#netbar').hidden, null, 30000);
  assert.equal(await snap(), saved);
  step('Server restarted: both reconnected, nothing lost');

  // The same player continuing on an Android phone, then a tablet, with the player link.
  const token = await state(phone, () => window.__foil.S.token);
  await phone.browser.close();
  for (const [name, preset] of [['Android-upright', devices['Pixel 7']], ['iPad', devices['iPad (gen 7)']], ['Android', devices['Pixel 7 landscape']]]) {
    const d = await device(name, { ...preset }, `http://127.0.0.1:${port}/#key=${token}`);
    await press(d, '[data-shop]');
    await until(d, () => window.__foil.S.shop && window.__foil.S.me.name === 'Sam');
    await until(pc, () => window.__foil.S.shop.members.every((m) => m.online));
    await sleep(900);
    // Someone who cannot turn the phone may still play upright.
    if (name === 'Android-upright') await press(d, '#stay-upright');
    await shot(d, `15-${name}`);
    await nav(d, 'Build');
    await shot(d, `16-${name}-build`);
    await d.browser.close();
    step(`${name} continued the same player with their player link`);
  }

  // Visitor from a third browser.
  const visitCode = await state(pc, () => window.__foil.S.shop.visitCode);
  const guest = await device('Visitor', { ...devices['Pixel 7 landscape'] }, `http://127.0.0.1:${port}/?visit=${visitCode}`);
  await guest.page.fill('input[aria-label="Your name"]', 'Vic');
  await press(guest, '#home .invited button');
  await until(guest, () => window.__foil.S.role === 'visitor' && window.__foil.S.shop.money === undefined);
  await sleep(900);
  await shot(guest, '17-visitor');
  step('A visitor can walk in with the visit link');
  await guest.browser.close();

  await pc.browser.close();
  link.close();
  await app.close();
  fs.rmSync(dir, { recursive: true, force: true });
  assert.deepEqual(errors, [], 'browser errors');
  console.log('\nALL END-TO-END CHECKS PASSED. Screenshots in', shots);
  process.exit(0);
})().catch((e) => { console.error('✘', e.message); if (errors.length) console.error(errors.join('\n')); process.exit(1); });
