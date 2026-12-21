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
  page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|WebSocket connection/.test(m.text())) errors.push(`${name}: ${m.text()}`); });
  page.on('dialog', (d) => d.accept());
  await page.goto(url);
  return { name, browser, context, page, touch: !!options.hasTouch };
}
const state = (d, fn, arg) => d.page.evaluate(fn, arg);
const until = (d, fn, arg, timeout = 15000) => d.page.waitForFunction(fn, arg, { timeout, polling: 50 }).catch(async (e) => {
  await d.page.screenshot({ path: path.join(shots, 'failure.png') });
  const info = await d.page.evaluate(() => JSON.stringify({ others: [...window.__foil.S.others.values()], shop: !!window.__foil.S.shop, ready: window.__foil.S.ready, toasts: document.querySelector('#toasts').textContent }));
  throw new Error(`${d.name} never satisfied ${fn} | ${info}`);
});
const press = async (d, selector) => { const el = d.page.locator(selector).first(); await el.waitFor({ state: 'visible', timeout: 10000 }); if (d.touch) await el.tap(); else await el.click(); };
const nav = (d, label) => press(d, `[data-nav="${label}"]`);
const closeSheet = async (d) => { if (await d.page.locator('#sheet:not([hidden])').count()) await press(d, '#sheet [aria-label="Close"]'); };
// Tap a point on the shop floor (in tile coordinates) on the real canvas.
async function tapWorld(d, x, y, z = 0) {
  await sleep(500); // let the camera settle
  const p = await state(d, ([x, y, z]) => window.__foil.screen(x, y, z), [x, y, z]);
  const size = d.page.viewportSize();
  assert(p.x > 0 && p.x < size.width && p.y > 0 && p.y < size.height, `${d.name}: target off screen ${JSON.stringify(p)}`);
  if (d.touch) await d.page.touchscreen.tap(p.x, p.y); else await d.page.mouse.click(p.x, p.y);
}
const shot = (d, name) => d.page.screenshot({ path: path.join(shots, `${name}.png`) });
const myCards = (d) => state(d, () => Object.values(window.__foil.S.me.cards).reduce((a, b) => a + b, 0));

(async () => {
  let app = await start({ PORT: 0, HOST: '127.0.0.1', DATA_DIR: dir, SAVE_MS: 200 });
  const port = app.port;
  const link = await slowLink({ port }, 125);
  const room = () => [...app.hub.live][0];

  const pc = await device('PC', { viewport: { width: 1366, height: 820 } }, `http://127.0.0.1:${port}/`);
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
  step(`PC created a shop. Code ${code}`);

  const phone = await device('iPhone', { ...devices['iPhone 13'] }, invite.replace(`:${port}/`, `:${link.port}/`));
  await phone.page.fill('input[aria-label="Your name"]', 'Sam');
  await shot(phone, '02-phone-invited');
  await press(phone, '#join-link');
  await until(phone, () => window.__foil.S.shop);
  await until(pc, () => [...window.__foil.S.others.values()].some((o) => o.name === 'Sam' && o.x !== null));
  await until(phone, () => [...window.__foil.S.others.values()].some((o) => o.name === 'Alex' && o.x !== null));
  assert.equal(await state(phone, () => window.__foil.S.shop.id), await state(pc, () => window.__foil.S.shop.id));
  step('Phone joined through the link; both see each other in one shop');

  const before = await state(pc, () => [...window.__foil.S.others.values()][0].x);
  await tapWorld(phone, 4.5, 6.5);
  await until(pc, (x) => Math.abs([...window.__foil.S.others.values()][0].x - 4.5) < 0.2 && x !== 4.5, before);
  await phone.page.waitForSelector('#joystick:not([hidden])');
  step('Tap-to-walk on the phone moves the character on the PC');
  const y0 = await state(pc, () => window.__foil.S.pos.y);
  await pc.page.keyboard.down('s'); await sleep(450); await pc.page.keyboard.up('s');
  const at = await state(pc, () => window.__foil.S.pos);
  assert(at.y > y0 + 0.4, 'keyboard moved the PC player');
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

  await tapWorld(pc, 6.5, 4.5, 25);
  await press(pc, '#sheet button.good');
  await until(phone, () => window.__foil.S.shop.fixtures[0].count === 20 && window.__foil.S.shop.storage.pack_ember === 16);
  await shot(pc, '03-pc-shelf');
  await closeSheet(pc);
  step('PC restocked a shelf; phone sees 20 on the shelf');

  await press(phone, '#opensign');
  await until(pc, () => window.__foil.S.shop.open);
  room().spawnIn = 0;
  await sleep(2500); room().spawnIn = 0; await sleep(2500); room().spawnIn = 0;
  await until(pc, () => window.__foil.S.customers.size >= 2);
  await tapWorld(phone, 3, 3.5, 20);
  await phone.page.waitForSelector('#sheet:not([hidden])', { timeout: 10000 });
  for (let i = 0; i < 40; i++) { if (room().customers.some((c) => c.state === 'queue' && c.basket.length)) break; room().spawnIn = 0; await sleep(1000); }
  const money = await state(pc, () => window.__foil.S.shop.money);
  await shot(phone, '04-phone-register');
  await press(phone, '#sheet button.primary');
  await until(pc, (m) => window.__foil.S.shop.money > m && window.__foil.S.shop.today.served >= 1, money);
  await closeSheet(phone);
  await shot(pc, '05-pc-shop-open');
  await shot(phone, '06-phone-shop-open');
  step('Customer paid at the phone register; PC money went up');

  const aCards = await myCards(pc);
  await nav(pc, 'Packs');
  await press(pc, '#sheet button.primary');
  await pc.page.waitForSelector('#flip');
  await press(phone, '.toast.watch');
  await phone.page.waitForSelector('#overlay:not([hidden])');
  await press(pc, '#flip');
  await until(phone, () => document.querySelectorAll('#overlay .tcg').length === 1);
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
  await tapWorld(pc, 8.5, 7.5);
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
  for (const [name, preset] of [['Android', devices['Pixel 7']], ['iPad', devices['iPad (gen 7)']], ['Android-landscape', devices['Pixel 7 landscape']]]) {
    const d = await device(name, { ...preset }, `http://127.0.0.1:${port}/#key=${token}`);
    await press(d, '[data-shop]');
    await until(d, () => window.__foil.S.shop && window.__foil.S.me.name === 'Sam');
    await until(pc, () => window.__foil.S.shop.members.every((m) => m.online));
    await sleep(900);
    await shot(d, `15-${name}`);
    await nav(d, 'Build');
    await shot(d, `16-${name}-build`);
    await d.browser.close();
    step(`${name} continued the same player with their player link`);
  }

  // Visitor from a third browser.
  const visitCode = await state(pc, () => window.__foil.S.shop.visitCode);
  const guest = await device('Visitor', { ...devices['Pixel 7'] }, `http://127.0.0.1:${port}/?visit=${visitCode}`);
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
