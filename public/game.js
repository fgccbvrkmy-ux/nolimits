'use strict';
const S = SHARED, $ = id => document.getElementById(id);
const store = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch {} } };
const isTouch = matchMedia('(pointer: coarse)').matches;
let quality = +(store.get('quality') || (isTouch ? 1 : 1.5)); // render pixels per CSS pixel
const canvas = $('gl');
let R, world;
try { R = new Renderer(canvas, isTouch); world = buildWorld(); R.setStatic(world.lists); }
catch (e) { $('err').textContent = e.message; throw e; }

// ---------- state ----------
const me = { x: S.SPAWN[0], y: 0, z: S.SPAWN[1], vy: 0, yaw: Math.PI, vx: 0, vz: 0, speed: 0, driving: false, damage: 0, walk: 0 };
const car = { x: S.SPAWN[0] - 4, z: S.SPAWN[1], yaw: Math.PI };
let profile = null, roomCode = null, myId = 0, job = null, race = null, clockOffset = 0, camYaw = Math.PI, camPitch = .28, lookIdle = 9, muted = false;
const others = new Map();
const LOOK_DEFAULT = { skin: 0xc68863, hair: 0x2a1c12, shirt: 0x1f6fb2, pants: 0x23262f, shoes: 0xeeeeee, style: 0, acc: 0 };
let look = Object.assign({}, LOOK_DEFAULT);

// ---------- network ----------
let ws, pendingJoin = null;
function send(m) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(m)); }
const act = (name, extra) => send(Object.assign({ t: 'action', name }, extra));
function hello() { send({ t: 'hello', token: store.get('token'), name: $('name').value }); }
function connect() {
  ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host);
  ws.onopen = () => {
    $('err').textContent = '';
    if (roomCode) { hello(); send({ t: 'join', code: roomCode }); } // reconnect into the same room
  };
  ws.onclose = () => { $('err').textContent = 'Keine Verbindung zum Server, neuer Versuch …'; if (roomCode) chat('System', 'Verbindung verloren …'); dropPeers(); others.clear(); setTimeout(connect, 2000); };
  ws.onmessage = e => handle(JSON.parse(e.data));
}
function handle(m) {
  if (m.t === 'welcome') { store.set('token', m.token); if (pendingJoin) { send(pendingJoin); pendingJoin = null; } }
  else if (m.t === 'profile') {
    profile = m; if (m.look) look = Object.assign({}, LOOK_DEFAULT, m.look);
    hud(); if (!$('phone').classList.contains('hide')) renderPhone();
  } else if (m.t === 'joined') {
    roomCode = m.code; myId = m.id; clockOffset = m.now - Date.now(); dropPeers(); others.clear();
    m.players.forEach(addPlayer);
    $('menu').classList.add('hide'); $('hud').classList.remove('hide');
    if (isTouch) { $('touch').classList.remove('hide'); document.body.classList.add('touch'); }
    history.replaceState(null, '', '?room=' + m.code);
    chat('System', `Raum ${m.code} – lade Freunde über das Handy ein.`);
    if (profile && !profile.look) send({ t: 'look', look });
    hud(); audioStart();
  } else if (m.t === 'player') {
    const known = others.has(m.player.id); addPlayer(m.player);
    if (!known) { chat('System', m.player.name + ' ist beigetreten.'); if (mic) call(m.player.id); }
  } else if (m.t === 'left') { dropPeer(m.id); others.delete(m.id); chat('System', m.name + ' ist gegangen.'); }
  else if (m.t === 'state') { const o = others.get(m.id); if (o) { if (!o.seen) { o.x = m.x; o.z = m.z; o.seen = true; } o.to = m; } }
  else if (m.t === 'chat') chat(m.name, m.text);
  else if (m.t === 'info') chat('💰', m.text);
  else if (m.t === 'error') $('err').textContent = m.text;
  else if (m.t === 'job') { job = m.job; if (job) job.local = performance.now(); }
  else if (m.t === 'repaired') { me.damage = 0; chat('Werkstatt', 'Fahrzeug repariert.'); }
  else if (m.t === 'race') { race = { start: m.start - clockOffset, next: 0 }; chat('Rennen', 'Start in 8 Sekunden! Fahr zu den orangen Toren.'); }
  else if (m.t === 'checkpoint') { if (race) { race.next = m.next; beep(880); if (m.next >= S.RACE.length) race = null; } }
  else if (m.t === 'rtc') onSignal(m.from, m.data);
}
function addPlayer(p) {
  const old = others.get(p.id);
  others.set(p.id, Object.assign(old || { x: S.SPAWN[0], z: S.SPAWN[1], yaw: 0, walk: 0, speed: 0, to: null, seen: false, tag: null }, { id: p.id, name: p.name, level: p.level, look: Object.assign({}, LOOK_DEFAULT, p.look) }));
}

// ---------- voice chat (WebRTC mesh, signalled through the server) ----------
let mic = null;
const peers = new Map();
function peer(id) {
  let p = peers.get(id);
  if (p) return p;
  const pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] });
  const audio = new Audio(); audio.autoplay = true;
  p = { pc, audio, queue: [] }; peers.set(id, p);
  pc.onicecandidate = e => e.candidate && send({ t: 'rtc', to: id, data: { candidate: e.candidate } });
  pc.ontrack = e => { audio.srcObject = e.streams[0]; audio.play().catch(() => {}); };
  if (mic) mic.getTracks().forEach(t => pc.addTrack(t, mic)); else pc.addTransceiver('audio', { direction: 'recvonly' });
  return p;
}
async function call(id) {
  dropPeer(id);
  const { pc } = peer(id);
  await pc.setLocalDescription(await pc.createOffer());
  send({ t: 'rtc', to: id, data: { sdp: pc.localDescription } });
}
async function onSignal(from, d) {
  if (d.sdp) {
    if (d.sdp.type === 'offer') dropPeer(from);
    const p = peer(from);
    await p.pc.setRemoteDescription(d.sdp);
    for (const c of p.queue.splice(0)) await p.pc.addIceCandidate(c);
    if (d.sdp.type === 'offer') {
      if (mic) p.pc.getTransceivers().forEach(t => (t.direction = 'sendrecv'));
      await p.pc.setLocalDescription(await p.pc.createAnswer());
      send({ t: 'rtc', to: from, data: { sdp: p.pc.localDescription } });
    }
  } else if (d.candidate) {
    const p = peer(from);
    if (p.pc.remoteDescription) await p.pc.addIceCandidate(d.candidate); else p.queue.push(d.candidate);
  }
}
function dropPeer(id) { const p = peers.get(id); if (p) { p.pc.close(); peers.delete(id); } }
function dropPeers() { for (const id of [...peers.keys()]) dropPeer(id); }
async function toggleMic() {
  if (mic) { mic.getTracks().forEach(t => t.stop()); mic = null; }
  else {
    try { mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); }
    catch { return chat('System', 'Kein Mikrofonzugriff. Auf dem Handy braucht Voice eine https-Adresse.'); }
  }
  $('bMic').textContent = mic ? '🎙️ an' : '🎙️ aus';
  for (const id of others.keys()) call(id);
}

// ---------- audio (synthesised, no files) ----------
let ac, engineOsc, engineGain, rainGain, musicGain, master;
function audioStart() {
  if (ac) return;
  ac = new (window.AudioContext || window.webkitAudioContext)();
  master = ac.createGain(); master.gain.value = muted ? 0 : 1; master.connect(ac.destination);
  engineOsc = ac.createOscillator(); engineOsc.type = 'sawtooth';
  const lp = ac.createBiquadFilter(); lp.frequency.value = 500; engineGain = ac.createGain(); engineGain.gain.value = 0;
  engineOsc.connect(lp).connect(engineGain).connect(master); engineOsc.start();
  const buf = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const noise = (freq, vol) => { const s = ac.createBufferSource(); s.buffer = buf; s.loop = true; const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = freq; const g = ac.createGain(); g.gain.value = vol; s.connect(f).connect(g).connect(master); s.start(); return g; };
  noise(220, .05); // city hum
  rainGain = noise(3500, 0);
  musicGain = ac.createGain(); musicGain.gain.value = .035; musicGain.connect(master);
  let step = 0;
  setInterval(() => { // generative soundtrack, different scale per area
    if (ac.state !== 'running') return;
    const downtown = Math.hypot(me.x, me.z) < 190, beach = me.z > 360;
    const chords = beach ? [[0,4,7,11],[5,9,12,16]] : downtown ? [[0,3,7,10],[-4,0,3,7],[-2,2,5,9],[-5,-2,2,5]] : [[0,4,7,9],[2,5,9,12]];
    const c = chords[Math.floor(step / 8) % chords.length];
    tone(220 * 2 ** (c[[0,2,1,3,2,1,3,2][step % 8]] / 12), .35, 'triangle', musicGain);
    if (step % 4 === 0) tone(55 * 2 ** (c[0] / 12), .8, 'sine', musicGain, 2.5);
    step++;
  }, 270);
}
function tone(f, len, type, out, vol = 1) {
  const o = ac.createOscillator(), g = ac.createGain(); o.type = type; o.frequency.value = f;
  g.gain.setValueAtTime(vol, ac.currentTime); g.gain.exponentialRampToValueAtTime(.001, ac.currentTime + len);
  o.connect(g).connect(out); o.start(); o.stop(ac.currentTime + len);
}
const beep = f => ac && tone(f, .25, 'square', master, .08);

// ---------- input ----------
const keys = {}, stick = { x: 0, y: 0 }, held = {};
addEventListener('keydown', e => {
  if (!roomCode) return;
  if (document.activeElement === $('chatin')) {
    if (e.key === 'Enter') { send({ t: 'chat', text: $('chatin').value }); closeChat(); }
    if (e.key === 'Escape') closeChat();
    return;
  }
  if (e.code === 'Space') e.preventDefault();
  keys[e.code] = true;
  if (e.repeat) return;
  if (e.code === 'KeyE') enterExit();
  if (e.code === 'KeyP' || e.code === 'Tab') { e.preventDefault(); togglePhone(); }
  if (e.code === 'KeyV') toggleMic();
  if (e.code === 'Enter') { e.preventDefault(); openChat(); }
  if (e.code === 'Escape') $('phone').classList.add('hide');
});
addEventListener('keyup', e => (keys[e.code] = false));
addEventListener('blur', () => { for (const k in keys) keys[k] = false; });
function openChat() { $('chatin').classList.remove('hide'); $('chatin').focus(); for (const k in keys) keys[k] = false; }
function closeChat() { $('chatin').value = ''; $('chatin').blur(); $('chatin').classList.add('hide'); }
function chat(name, text) {
  const d = document.createElement('div'), b = document.createElement('b');
  b.textContent = name + ': '; d.append(b, text); $('chat').append(d);
  while ($('chat').children.length > 7) $('chat').firstChild.remove();
  setTimeout(() => d.remove(), 14000);
}
let drag = null;
canvas.addEventListener('pointerdown', e => { drag = { id: e.pointerId, x: e.clientX, y: e.clientY }; canvas.setPointerCapture(e.pointerId); if (ac) ac.resume(); });
canvas.addEventListener('pointermove', e => {
  if (!drag || e.pointerId !== drag.id) return;
  camYaw -= (e.clientX - drag.x) * .006; camPitch = Math.max(-.05, Math.min(1.2, camPitch + (e.clientY - drag.y) * .004));
  drag.x = e.clientX; drag.y = e.clientY; lookIdle = 0;
});
for (const t of ['pointerup', 'pointercancel']) canvas.addEventListener(t, () => (drag = null));
function moveStick(e) {
  const r = $('stick').getBoundingClientRect();
  let x = (e.clientX - r.left - r.width/2) / 50, y = (e.clientY - r.top - r.height/2) / 50;
  const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; }
  stick.x = x; stick.y = y; $('knob').style.transform = `translate(${x*40}px,${y*40}px)`;
}
$('stick').addEventListener('pointerdown', e => { $('stick').setPointerCapture(e.pointerId); held.stick = true; moveStick(e); });
$('stick').addEventListener('pointermove', e => held.stick && moveStick(e));
for (const t of ['pointerup', 'pointercancel']) $('stick').addEventListener(t, () => { held.stick = false; stick.x = stick.y = 0; $('knob').style.transform = ''; });
const hold = (id, k) => { $(id).addEventListener('pointerdown', () => (held[k] = true)); for (const t of ['pointerup', 'pointercancel', 'pointerleave']) $(id).addEventListener(t, () => (held[k] = false)); };
hold('tA', 'jump'); hold('tR', 'run');
$('tE').addEventListener('pointerdown', enterExit);
$('bPhone').onclick = togglePhone; $('bChat').onclick = openChat; $('bMic').onclick = toggleMic;
let padPrev = [];
function readInput(dt) {
  let fwd = (keys.KeyW || keys.ArrowUp ? 1 : 0) - (keys.KeyS || keys.ArrowDown ? 1 : 0) - stick.y;
  let side = (keys.KeyD || keys.ArrowRight ? 1 : 0) - (keys.KeyA || keys.ArrowLeft ? 1 : 0) + stick.x;
  let jump = keys.Space || held.jump, run = keys.ShiftLeft || keys.ShiftRight || held.run;
  const pad = navigator.getGamepads && [...navigator.getGamepads()].find(p => p);
  if (pad) {
    const dz = v => Math.abs(v) < .15 ? 0 : v, btn = i => pad.buttons[i] && pad.buttons[i].pressed, once = i => btn(i) && !padPrev[i];
    side += dz(pad.axes[0]); fwd -= dz(pad.axes[1]);
    if (me.driving) fwd += (pad.buttons[7]?.value || 0) - (pad.buttons[6]?.value || 0);
    camYaw -= dz(pad.axes[2] || 0) * dt * 2.6; camPitch = Math.max(-.05, Math.min(1.2, camPitch + dz(pad.axes[3] || 0) * dt * 1.6));
    if (dz(pad.axes[2] || 0) || dz(pad.axes[3] || 0)) lookIdle = 0;
    jump = jump || btn(0); run = run || btn(1) || btn(10);
    if (once(3)) enterExit(); if (once(9)) togglePhone();
    padPrev = pad.buttons.map(b => b.pressed);
  }
  return { fwd: Math.max(-1, Math.min(1, fwd)), side: Math.max(-1, Math.min(1, side)), jump, run };
}

function enterExit() {
  if (!profile) return;
  if (me.driving) {
    if (Math.abs(me.speed) > 6) return chat('System', 'Erst bremsen.');
    me.driving = false; car.x = me.x; car.z = me.z; car.yaw = me.yaw;
    me.x += Math.cos(me.yaw) * 2.4; me.z -= Math.sin(me.yaw) * 2.4; me.vx = me.vz = me.speed = 0; world.collide(me, .45);
  } else if (Math.hypot(me.x - car.x, me.z - car.z) < 5) {
    me.driving = true; me.x = car.x; me.z = car.z; me.y = 0; me.yaw = car.yaw; me.vx = me.vz = me.speed = 0;
  } else { // valet: bring the car to the player
    car.x = me.x + Math.cos(me.yaw) * 3; car.z = me.z - Math.sin(me.yaw) * 3; car.yaw = me.yaw; world.collide(Object.assign(car, { y: 0 }), 1.6);
    chat('Valet', 'Dein Fahrzeug steht neben dir.');
  }
}

// ---------- simulation ----------
function simulate(dt, inp) {
  if (me.driving) {
    const v = S.VEHICLES[profile.car], health = 1 - Math.min(.6, me.damage / 100);
    const fx = Math.sin(me.yaw), fz = Math.cos(me.yaw);
    let f = me.vx*fx + me.vz*fz, l = me.vx*fz - me.vz*fx;
    const top = v.top * health;
    if (inp.fwd > 0) f += (f < 0 ? 30 : v.acc * Math.max(0, 1 - f/top)) * inp.fwd * dt;
    else if (inp.fwd < 0) f += (f > .5 ? 30 : f > -10 ? v.acc*.6 : 0) * inp.fwd * dt;
    f -= f * (inp.fwd ? .06 : .45) * dt;
    const wet = 1 - env.rain * .4;
    l *= Math.exp(-(inp.jump ? 1.2 : v.grip * wet) * dt);
    if (inp.jump) f -= f * .5 * dt;
    const turn = -inp.side * Math.min(1, Math.abs(f)/7) * (inp.jump ? 2.8 : 2.1) * (1 - Math.min(.55, Math.abs(f)/110)) * Math.sign(f || 1);
    me.yaw += turn * dt;
    me.vx = fx*f + fz*l; me.vz = fz*f - fx*l;
    const steps = Math.ceil(Math.hypot(me.vx, me.vz) * dt / .5) || 1;
    for (let i = 0; i < steps; i++) {
      me.x += me.vx*dt/steps; me.z += me.vz*dt/steps;
      const n = world.collide(me, v.wid * .75);
      if (n) {
        const into = me.vx*n[0] + me.vz*n[1];
        if (into < 0) { me.vx -= 1.3*into*n[0]; me.vz -= 1.3*into*n[1]; if (-into > 7) { me.damage = Math.min(100, me.damage - into * .8); thud(); } }
      }
    }
    me.speed = me.vx*Math.sin(me.yaw) + me.vz*Math.cos(me.yaw);
    if (lookIdle > 1.2) camYaw += Math.atan2(Math.sin(me.yaw - camYaw), Math.cos(me.yaw - camYaw)) * Math.min(1, dt*3);
  } else {
    const fx = Math.sin(camYaw), fz = Math.cos(camYaw);
    let mx = fx*inp.fwd - fz*inp.side, mz = fz*inp.fwd + fx*inp.side;
    const l = Math.hypot(mx, mz), max = inp.run ? 9 : 4.2;
    if (l > 1) { mx /= l; mz /= l; }
    me.speed = Math.min(1, l) * max;
    if (l > .05) me.yaw += Math.atan2(Math.sin(Math.atan2(mx, mz) - me.yaw), Math.cos(Math.atan2(mx, mz) - me.yaw)) * Math.min(1, dt*12);
    me.x += mx*max*dt; me.z += mz*max*dt;
    if (inp.jump && me.y === 0) me.vy = 6.5;
    me.vy -= 19*dt; me.y = Math.max(0, me.y + me.vy*dt); if (me.y === 0) me.vy = 0;
    world.collide(me, .45);
    me.walk += me.speed * dt * 1.8;
  }
}
let lastThud = 0;
const thud = () => { if (ac && performance.now() - lastThud > 250) { lastThud = performance.now(); tone(70, .3, 'square', master, .25); } };

// ---------- characters and vehicles ----------
function drawPerson(x, y, z, yaw, lk, walk, speed) {
  const sin = Math.sin(yaw), cos = Math.cos(yaw);
  const at = (mesh, ox, oy, oz, sx, sy, sz, c, pitch = 0) => R.add(mesh, x + ox*cos + oz*sin, y + .05 + oy, z - ox*sin + oz*cos, sx, sy, sz, c, 0, yaw, pitch);
  const amp = Math.min(1, speed / 6), s = Math.sin(walk) * .75 * amp;
  for (const side of [-1, 1]) {
    const a = s * side, hip = .92, leg = .84;
    at('limb', side*.13, hip - Math.cos(a)*leg/2, -Math.sin(a)*leg/2, .22, leg, .22, lk.pants, a);
    at('sphere', side*.13, hip - Math.cos(a)*leg, -Math.sin(a)*leg + .06, .19, .14, .34, lk.shoes);
    const b = -a * .8, sh = 1.47, arm = .66;
    at('limb', side*.33, sh - Math.cos(b)*arm/2, -Math.sin(b)*arm/2, .15, arm, .15, lk.shirt, b);
    at('sphere', side*.33, sh - Math.cos(b)*arm, -Math.sin(b)*arm, .11, .13, .11, lk.skin);
  }
  at('sphere', 0, .93, 0, .4, .24, .27, lk.pants);
  at('torso', 0, 1.22, 0, .54, .6, .3, lk.shirt);
  at('sphere', 0, 1.49, 0, .6, .2, .31, lk.shirt);
  at('cyl', 0, 1.59, 0, .13, .12, .13, lk.skin);
  at('sphere', 0, 1.76, 0, .27, .33, .29, lk.skin);
  for (const side of [-1, 1]) at('sphere', side*.055, 1.785, .135, .035, .025, .02, 0x1a1a1a);
  if (lk.style === 0) at('sphere', 0, 1.85, -.015, .3, .2, .31, lk.hair);
  else if (lk.style === 1) { at('sphere', 0, 1.84, -.02, .32, .24, .33, lk.hair); at('sphere', 0, 1.66, -.11, .29, .4, .14, lk.hair); }
  else if (lk.style === 2) at('sphere', 0, 1.9, 0, .11, .2, .32, lk.hair);
  if (lk.acc === 1) at('box', 0, 1.785, .15, .23, .055, .02, 0x0a0a0a);
  if (lk.acc === 2) { at('sphere', 0, 1.87, 0, .31, .17, .32, 0xc0282c); at('box', 0, 1.86, .18, .2, .025, .14, 0xc0282c); }
}
function drawVehicle(x, z, yaw, type, color, lights) {
  const v = S.VEHICLES[type] || S.VEHICLES.hatch, sin = Math.sin(yaw), cos = Math.cos(yaw);
  const at = (mesh, ox, oy, oz, sx, sy, sz, c, m = 0, pitch = 0) => R.add(mesh, x + ox*cos + oz*sin, oy, z - ox*sin + oz*cos, sx, sy, sz, c, m, yaw, pitch);
  const wheel = (ox, oz, r) => {
    // cylinder axis turned sideways: a flat sphere reads as a tyre from every angle
    at('sphere', ox, r, oz, .34, r*2, r*2, 0x101012);
    at('sphere', ox + Math.sign(ox || 1)*.14, r, oz, .1, r*1.1, r*1.1, 0xb8bcc4, 4);
  };
  if (type === 'moto') {
    wheel(0, .78, .34); wheel(0, -.78, .34);
    at('body', 0, .68, 0, .45, .55, 1.6, color, 4); at('box', 0, .9, -.25, .3, .14, .7, 0x141414);
    at('box', 0, 1.12, .55, .8, .07, .07, 0x222222); at('sphere', 0, .95, .75, .24, .22, .2, 0xfff2cc, 5);
    return;
  }
  const h = v.hgt, big = type === 'van' || type === 'suv';
  at('body', 0, .42 + h*.33, 0, v.wid, h*.95, v.len, color, 4);
  const cl = type === 'van' ? v.len*.78 : big ? v.len*.62 : v.len*.5, ch = type === 'van' ? h*.55 : big ? h*.5 : h*.55;
  const cz = type === 'van' ? -.2 : big ? -.45 : -.35, cy = .42 + h*.62 + ch/2 - .03;
  at('cabin', 0, cy, cz, v.wid*.92, ch, cl, 0x0d1520, 7);
  at('box', 0, cy + ch/2 + .02, cz - cl*.06, v.wid*.72, .07, cl*.46, color, 4);
  for (const a of [-1, 1]) {
    wheel(a * v.wid*.47, v.len*.31, big ? .46 : .38); wheel(a * v.wid*.47, -v.len*.31, big ? .46 : .38);
    at('box', a*v.wid*.32, .45 + h*.34, v.len*.49, .42, .13, .08, 0xfff4d0, lights ? 5 : 7);
    at('box', a*v.wid*.32, .45 + h*.45, -v.len*.495, .45, .12, .08, 0xd01818, 5);
  }
  if (type === 'sport' || type === 'super') at('box', 0, .55 + h*.75, -v.len*.45, v.wid*.9, .07, .35, color, 4);
}
// traffic and pedestrians are a function of shared time, so every player sees them in the same place
const NPC_LOOKS = Array.from({ length: 12 }, (_, i) => ({ skin: [0xf1c8a5, 0xc68863, 0x8d5a3b, 0x5c3826][i % 4], hair: [0x2a1c12, 0x6b4a24, 0xd8b25a, 0x111111, 0x8a8a8a][i % 5], shirt: [0xb03a2e, 0x2e6da4, 0xe8e4dc, 0x333333, 0x3f8f5a, 0xd49a2a][i % 6], pants: [0x222833, 0x4a5568, 0x7a6a50][i % 3], shoes: 0x222222, style: i % 3, acc: i % 5 === 0 ? 1 : 0 }));
function loopPos(x0, z0, w, d, dist) {
  let s = ((dist % (2*(w + d))) + 2*(w + d)) % (2*(w + d));
  if (s < w) return [x0 + s, z0, Math.PI/2];
  if ((s -= w) < d) return [x0 + w, z0 + s, 0];
  if ((s -= d) < w) return [x0 + w - s, z0 + d, -Math.PI/2];
  return [x0, z0 + d - (s - w), Math.PI];
}
const TRAFFIC = Array.from({ length: 46 }, (_, k) => {
  const i = (k*7) % 8, j = (k*3) % 8, w = 1 + k % 3, d = 1 + (k >> 2) % 2;
  return { x: S.line(i) - 3.3, z: S.line(j) - 3.3, w: w*S.PITCH + 6.6, d: d*S.PITCH + 6.6, speed: 9 + k % 5, off: k*97, type: ['sedan', 'hatch', 'suv', 'van', 'sedan', 'sport'][k % 6], color: [0xe8e8ec, 0x20242c, 0x8c1f1f, 0x1f3f7a, 0x9aa0a8, 0xd8a61c, 0x2f6b4f][k % 7] };
});
const PEDS = Array.from({ length: 170 }, (_, k) => {
  const [cx, cz] = S.block((k*3) % 10, (k*7 + Math.floor(k/10)) % 10), half = (S.PITCH - S.ROAD)/2 - 2.2 - (k % 3)*.5;
  return { x: cx - half, z: cz - half, w: half*2, speed: (k % 2 ? 1 : -1) * (1.2 + (k % 4)*.25), off: k*41, look: NPC_LOOKS[k % NPC_LOOKS.length] };
});

// ---------- day, night, weather (shared by time) ----------
const env = { rain: 0, cloud: .2, night: 0, sunDir: [0, 1, 0], sunCol: [1, 1, 1], sky: [0, 0, 0], horizon: [0, 0, 0], fog: 1e-6, time: 0, hour: 12 };
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
function updateEnv(now) {
  const day = 20 * 60e3; // one game day lasts 20 minutes
  env.hour = ((now / day * 24) + 9) % 24;
  const a = (env.hour - 6) / 12 * Math.PI, el = Math.sin(a);
  env.night = Math.max(0, Math.min(1, (.12 - el) / .3));
  const slot = Math.floor(now / 180e3), kind = Math.abs(Math.sin(slot * 91.7) * 1000) % 1;
  const target = kind > .8 ? 1 : 0;
  env.rain += (target - env.rain) * .01;
  env.cloud += ((target ? 1 : kind > .5 ? .65 : .2) - env.cloud) * .01;
  const dusk = Math.max(0, 1 - Math.abs(el) / .32);
  const moon = el < -.05;
  const x = Math.cos(a), y = moon ? Math.max(.3, -el) : Math.max(.08, el), z = .45, len = Math.hypot(x, y, z);
  env.sunDir = [(moon ? -x : x)/len, y/len, z/len];
  env.sunCol = moon ? [.1, .14, .25] : mix([1.9, 1.75, 1.5], [1.9, .7, .28], dusk).map(v => v * Math.min(1, el*4 + .35) * (1 - env.cloud*.65));
  env.sky = mix(mix([.09, .24, .6], [.12, .12, .3], dusk), [.004, .007, .022], env.night);
  env.horizon = mix(mix([.48, .63, .82], [.95, .38, .17], dusk), [.028, .035, .07], env.night);
  const grey = mix([.22, .25, .29], [.01, .012, .018], env.night);
  env.sky = mix(env.sky, grey, env.cloud*.7); env.horizon = mix(env.horizon, grey, env.cloud*.6);
  env.fog = 1.1e-6 + env.rain * 8e-6;
  env.time = (now / 1000) % 1000;
}

// ---------- frame ----------
const drops = Array.from({ length: 700 }, () => [Math.random()*50 - 25, Math.random()*22, Math.random()*50 - 25]);
const labelEls = new Map();
function placeTag(key, text, x, y, z, max = 120) {
  let el = labelEls.get(key);
  if (!el) { el = document.createElement('div'); el.className = 'tag'; $('tags').append(el); labelEls.set(key, el); }
  el.seen = true;
  const m = R.vp, w = m[3]*x + m[7]*y + m[11]*z + m[15];
  if (w <= 0 || w > max) return (el.style.display = 'none');
  el.style.display = ''; if (el.textContent !== text) el.textContent = text;
  el.style.left = ((m[0]*x + m[4]*y + m[8]*z + m[12]) / w * .5 + .5) * innerWidth + 'px';
  el.style.top = (.5 - (m[1]*x + m[5]*y + m[9]*z + m[13]) / w * .5) * innerHeight + 'px';
}
let last = performance.now(), netT = 0, hudT = 0;
function frame(t) {
  const dt = Math.max(0, Math.min(.05, (t - last) / 1000)); last = t; lookIdle += dt;
  const now = Date.now() + clockOffset;
  updateEnv(now);
  R.begin();
  let cam;
  if (!roomCode) { // menu flyover
    const a = t * .00005;
    cam = { eye: [Math.sin(a)*330, 120, Math.cos(a)*330], target: [0, 30, 0], fov: .9 };
  } else {
    const inp = readInput(dt);
    simulate(dt, inp);
    for (let i = 0; i < TRAFFIC.length; i++) {
      const c = TRAFFIC[i], p = loopPos(c.x, c.z, c.w, c.d, c.off + now/1000*c.speed);
      // loopPos runs through x first; yaw already matches the direction of travel
      if (Math.hypot(p[0] - me.x, p[1] - me.z) > 240) continue;
      drawVehicle(p[0], p[1], p[2], c.type, c.color, env.night > .3);
      const dx = me.x - p[0], dz = me.z - p[1], d = Math.hypot(dx, dz), min = me.driving ? 3 : 2;
      if (d < min && d > .01 && me.y < 1.5) { me.x = p[0] + dx/d*min; me.z = p[1] + dz/d*min; if (me.driving) { if (Math.abs(me.speed) > 8) { me.damage = Math.min(100, me.damage + 6); thud(); } me.vx *= .5; me.vz *= .5; } }
    }
    for (const n of PEDS) {
      let [x, z, yaw] = loopPos(n.x, n.z, n.w, n.w, n.off + now/1000*n.speed);
      if (Math.hypot(x - me.x, z - me.z) > 110) continue;
      if (n.speed < 0) yaw += Math.PI;
      const dx = x - me.x, dz = z - me.z, d = Math.hypot(dx, dz), flee = me.driving && Math.abs(me.speed) > 4 ? 9 : 1.3;
      let fast = Math.abs(n.speed);
      if (d < flee) { x += dx/(d || 1)*(flee - d); z += dz/(d || 1)*(flee - d); if (me.driving) { fast = 7; yaw = Math.atan2(dx, dz); } }
      drawPerson(x, 0, z, yaw, n.look, now/1000*fast*2 + n.off, fast*2);
    }
    if (me.driving) {
      drawVehicle(me.x, me.z, me.yaw, profile.car, profile.cars[profile.car], env.night > .3);
    } else {
      drawPerson(me.x, me.y, me.z, me.yaw, look, me.walk, me.speed);
      if (profile) drawVehicle(car.x, car.z, car.yaw, profile.car, profile.cars[profile.car], false);
    }
    for (const o of others.values()) {
      if (!o.to) continue;
      const k = Math.min(1, dt * 12), s = o.to;
      const moved = Math.hypot(s.x - o.x, s.z - o.z);
      if (moved > 30) { o.x = s.x; o.z = s.z; } else { o.x += (s.x - o.x)*k; o.z += (s.z - o.z)*k; }
      o.yaw += Math.atan2(Math.sin(s.yaw - o.yaw), Math.cos(s.yaw - o.yaw))*k;
      o.walk += Math.abs(s.speed)*dt*1.8;
      if (s.car) drawVehicle(o.x, o.z, o.yaw, s.car, s.color, env.night > .3); else drawPerson(o.x, 0, o.z, o.yaw, o.look, o.walk, Math.abs(s.speed));
    }
    const beam = (p, color) => { R.add('cyl', p[0], 20, p[1], .7, 40, .7, color, 5); R.add('cyl', p[0], .25, p[1], 9 + Math.sin(t*.005), .12, 9 + Math.sin(t*.005), color, 5); };
    if (job) beam(job.step ? job.to : job.from, job.step ? 0x30ff70 : 0xffd030);
    if (race && race.next < S.RACE.length) {
      beam(S.RACE[race.next], 0xff6a10);
    }
    if (env.rain > .05) for (let i = 0; i < drops.length * env.rain; i++) {
      const d = drops[i]; d[1] -= dt*26; if (d[1] < 0) d[1] += 22;
      R.add('box', me.x + d[0], d[1], me.z + d[2], .018, .7, .018, 0xaabbd0, 0);
    }
    const dist = me.driving ? 9 + Math.abs(me.speed)*.04 : 5.2;
    const head = me.y + (me.driving ? 1.7 : 1.6);
    const eye = [me.x - Math.sin(camYaw)*Math.cos(camPitch)*dist, head + Math.sin(camPitch)*dist, me.z - Math.cos(camYaw)*Math.cos(camPitch)*dist];
    // pull the camera in when a building is in the way
    for (let i = 1; i <= 16; i++) {
      const k = i/16, x = me.x + (eye[0] - me.x)*k, z = me.z + (eye[2] - me.z)*k, y = head + (eye[1] - head)*k;
      if (world.solids.some(s => s.h > 2 && x > s.x0 - .3 && x < s.x1 + .3 && z > s.z0 - .3 && z < s.z1 + .3 && y < s.h)) {
        const b = Math.max(.12, (i - 1)/16); eye[0] = me.x + (eye[0] - me.x)*b; eye[1] = head + (eye[1] - head)*b; eye[2] = me.z + (eye[2] - me.z)*b; break;
      }
    }
    eye[1] = Math.max(.4, eye[1]);
    cam = { eye, target: [me.x, head, me.z], fov: 1.0 + (me.driving ? Math.abs(me.speed)*.003 : 0) };
    netT += dt;
    if (netT > .066 && profile) { netT = 0; send({ t: 'state', x: +me.x.toFixed(2), z: +me.z.toFixed(2), yaw: +me.yaw.toFixed(2), speed: +me.speed.toFixed(1), car: me.driving ? profile.car : null, color: profile.cars[profile.car] }); }
    if (ac) {
      const v = Math.abs(me.speed);
      engineOsc.frequency.setTargetAtTime(45 + (v % 16)*6 + v*1.2, ac.currentTime, .05);
      engineGain.gain.setTargetAtTime(me.driving ? .09 : 0, ac.currentTime, .1);
      rainGain.gain.setTargetAtTime(env.rain*.12, ac.currentTime, .5);
      if (!me.driving && me.speed > .5 && me.y === 0 && Math.floor(me.walk/Math.PI) !== me.step) { me.step = Math.floor(me.walk/Math.PI); tone(90, .06, 'triangle', master, .12); }
    }
    hudT += dt; if (hudT > .15) { hudT = 0; hud(); drawMap(); }
  }
  R.render(cam, env, Math.min(quality, devicePixelRatio || 1));
  for (const el of labelEls.values()) el.seen = false;
  if (roomCode) {
    for (const [name, x, y, z] of world.labels) placeTag(name, name, x, y, z, 140);
    for (const o of others.values()) placeTag('p' + o.id, `${o.name} · Lv ${o.level}`, o.x, 2.6, o.z, 300);
  }
  for (const [k, el] of labelEls) if (!el.seen) { el.remove(); labelEls.delete(k); }
  if (!window.manualFrames) requestAnimationFrame(frame);
}

// ---------- HUD, map, GPS ----------
function hud() {
  if (!profile) return;
  const h = Math.floor(env.hour), m = Math.floor((env.hour % 1) * 60);
  $('money').textContent = '$ ' + profile.money.toLocaleString('de-DE');
  $('stats').textContent = `Lv ${1 + Math.floor(Math.sqrt(profile.xp/100))} · ${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')} ${env.rain > .4 ? '🌧' : env.night > .5 ? '🌙' : '☀️'} · Raum ${roomCode || ''}`;
  $('speed').replaceChildren();
  if (me.driving) { const s = document.createElement('small'); s.textContent = `km/h · Schaden ${Math.round(me.damage)} %`; $('speed').append(Math.round(Math.abs(me.speed)*3.6), s); }
  let text = '';
  if (job) {
    const p = job.step ? job.to : job.from, d = Math.round(Math.hypot(p[0] - me.x, p[1] - me.z));
    const what = { delivery: ['Paket abholen', 'Paket liefern'], taxi: ['Fahrgast abholen', 'Fahrgast absetzen'], night: ['Ware abholen', 'Ware übergeben'] }[job.kind][job.step];
    text = `${what} · ${d} m · $${job.reward}`;
    if (job.step && job.limit) text += ` · ⏱ ${Math.max(0, Math.ceil(job.limit - (performance.now() - job.local)/1000))} s`;
  }
  if (race) { const w = race.start - Date.now(); text = w > 0 ? `Rennstart in ${Math.ceil(w/1000)}` : `Rennen · Tor ${race.next + 1}/${S.RACE.length}`; }
  $('job').textContent = text; $('job').classList.toggle('hide', !text);
}
const nearLine = v => Math.max(0, Math.min(S.N, Math.round((v - S.MIN) / S.PITCH)));
function route(a, b) { // follow the street grid
  const i = nearLine(a[0]), j = nearLine(b[1]);
  return [a, [S.line(i), a[1]], [S.line(i), S.line(j)], [b[0], S.line(j)], b];
}
function drawMap() {
  const g = $('map').getContext('2d'), k = .75;
  g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, 340, 340);
  g.save(); g.beginPath(); g.arc(170, 170, 170, 0, 7); g.clip();
  g.fillStyle = '#1b2430'; g.fillRect(0, 0, 340, 340);
  g.translate(170, 170); g.rotate(camYaw - Math.PI); g.scale(k, k); g.translate(-me.x, -me.z);
  g.fillStyle = '#0d4560'; g.fillRect(-700, 425, 1400, 500);
  g.strokeStyle = '#69758a'; g.lineWidth = S.ROAD;
  for (let i = 0; i <= S.N; i++) { g.beginPath(); g.moveTo(S.line(i), -377); g.lineTo(S.line(i), 377); g.moveTo(-377, S.line(i)); g.lineTo(377, S.line(i)); g.stroke(); }
  const dot = (x, z, c, r = 7) => { g.fillStyle = c; g.beginPath(); g.arc(x, z, r/k, 0, 7); g.fill(); };
  for (const [key, b] of Object.entries(S.BUSINESSES)) dot(b.pos[0], b.pos[1], profile && profile.biz[key] ? '#4dff88' : '#b070ff');
  dot(world.gas[0], world.gas[1], '#40c0ff');
  const goal = race ? S.RACE[race.next] : job && (job.step ? job.to : job.from);
  if (goal) {
    g.strokeStyle = '#ffd030'; g.lineWidth = 7; g.beginPath(); route([me.x, me.z], goal).forEach((p, i) => i ? g.lineTo(...p) : g.moveTo(...p)); g.stroke();
    dot(goal[0], goal[1], '#ffd030', 10);
  }
  for (const o of others.values()) dot(o.x, o.z, '#ff5a5a', 8);
  if (!me.driving) dot(car.x, car.z, '#ffffff', 5);
  g.restore();
  g.fillStyle = '#fff'; g.save(); g.translate(170, 170); g.rotate(camYaw - me.yaw); g.beginPath(); g.moveTo(0, -13); g.lineTo(9, 10); g.lineTo(-9, 10); g.fill(); g.restore();
}

// ---------- smartphone ----------
let tab = 'jobs';
const TABS = { jobs: 'Jobs', biz: 'Business', garage: 'Garage', crew: 'Freunde', look: 'Charakter', cfg: 'Optionen' };
function el(tag, text, parent) { const e = document.createElement(tag); if (text) e.textContent = text; if (parent) parent.append(e); return e; }
function item(title, sub, buttons = []) {
  const row = el('div', '', $('body')); row.className = 'item';
  const d = el('div', '', row); el('b', title, d); el('br', '', d); el('small', sub, d);
  for (const [label, fn] of buttons) el('button', label, row).onclick = fn;
}
function togglePhone() { $('phone').classList.toggle('hide'); if (!$('phone').classList.contains('hide')) renderPhone(); }
const money = n => '$' + n.toLocaleString('de-DE');
function renderPhone() {
  if (!profile) return;
  $('tabs').replaceChildren(); $('body').replaceChildren();
  for (const [k, label] of Object.entries(TABS)) { const b = el('button', label, $('tabs')); b.className = k === tab ? 'on' : ''; b.onclick = () => { tab = k; renderPhone(); }; }
  const x = el('button', '✕ Schließen', $('tabs')); x.style.gridColumn = 'span 3'; x.onclick = togglePhone;
  const go = (kind) => () => { act('job', { kind }); togglePhone(); };
  if (tab === 'jobs') {
    item('📦 Lieferung', 'Paket abholen und abliefern', [['Start', go('delivery')]]);
    item('🚕 Taxi', 'Fahrgast von A nach B, +20 %', [['Start', go('taxi')]]);
    item('🌒 Nachtfahrt', 'Heiße Ware, Zeitlimit, gut bezahlt', [['Start', go('night')]]);
    item('🏁 Straßenrennen', 'Für alle im Raum, 8 s Countdown', [['Start', () => { act('race'); togglePhone(); }]]);
    if (job) item('Aktueller Auftrag', 'läuft', [['Abbrechen', () => act('cancelJob')]]);
    item('Erledigt', `${profile.done} Aufträge. Crew in deiner Nähe bekommt einen Bonus.`);
  } else if (tab === 'biz') {
    item('Einnahmen', 'Sammeln sich bis zu 2 Stunden an', [['Kassieren', () => act('collect')]]);
    for (const [key, b] of Object.entries(S.BUSINESSES)) {
      const own = profile.biz[key], btn = [];
      if (!own) btn.push([money(b.price), () => act('buyBiz', { key })]);
      else {
        if (b.rate && own.lvl < 3) btn.push(['Upgrade ' + money(Math.round(b.price*.8*own.lvl)), () => act('upgradeBiz', { key })]);
        if (key === 'pent') btn.push(['Hinreisen', () => { if (me.driving) return; [me.x, me.z] = S.curb(b.pos); togglePhone(); }]);
      }
      item(b.name, own ? (b.rate ? `Stufe ${own.lvl} · ${money(b.rate*own.lvl)}/min · Kasse ${money(own.cash)}` : 'Gehört dir') : (b.rate ? `${money(b.rate)}/min` : 'Wohnung'), btn);
    }
  } else if (tab === 'garage') {
    for (const [key, v] of Object.entries(S.VEHICLES)) {
      const owned = key in profile.cars, btn = [];
      if (!owned) btn.push([money(v.price), () => act('buyCar', { key })]);
      else {
        btn.push([profile.car === key ? '✓ aktiv' : 'Nutzen', () => { act('useCar', { key }); }]);
        if (key !== 'hatch') btn.push(['Verkaufen', () => act('sellCar', { key })]);
      }
      item(v.name, `${Math.round(v.top*3.6)} km/h`, btn);
    }
    item('Lackieren', '$200, aktives Fahrzeug');
    swatches([0xb8231f, 0x2f6fd0, 0x111216, 0xf2f2f4, 0xe0a516, 0x1f7a4a, 0x7a2fb0, 0xff5a1f], color => act('paint', { color }));
    item('Reparieren', `Schaden ${Math.round(me.damage)} % · an der Werkstatt`, [['$100', () => { if (Math.hypot(me.x - world.gas[0], me.z - world.gas[1]) < 30) act('repair'); else chat('Werkstatt', 'Fahr zur Tankstelle (blauer Punkt).'); }]]);
  } else if (tab === 'crew') {
    const link = `${location.origin}/?room=${roomCode}`;
    item('Raumcode ' + roomCode, link, [['Link teilen', async () => {
      try { if (navigator.share) return await navigator.share({ title: 'NO LIMITS', url: link }); await navigator.clipboard.writeText(link); chat('System', 'Link kopiert.'); }
      catch { prompt('Link kopieren:', link); }
    }]]);
    item(profile.name + ' (du)', `${money(profile.money)} · ${profile.done} Aufträge`);
    for (const o of others.values()) item(o.name, `Level ${o.level}`);
    if (!others.size) item('Noch allein', 'Schick deinen Freunden den Link.');
  } else if (tab === 'look') {
    const part = (label, key, colors) => { el('small', label, $('body')); swatches(colors, c => { look[key] = c; send({ t: 'look', look }); }); };
    part('Haut', 'skin', [0xf1c8a5, 0xd9a47c, 0xc68863, 0x8d5a3b, 0x5c3826]);
    part('Haarfarbe', 'hair', [0x2a1c12, 0x111111, 0x6b4a24, 0xd8b25a, 0xa33a1a, 0xdddddd, 0x3060e0]);
    part('Oberteil', 'shirt', [0x1f6fb2, 0xb03a2e, 0x111111, 0xf0eee8, 0x3f8f5a, 0xd49a2a, 0x7a2fb0, 0xff5a8a]);
    part('Hose', 'pants', [0x23262f, 0x3b5a8a, 0x7a6a50, 0x111111, 0xd8d4c8]);
    part('Schuhe', 'shoes', [0xeeeeee, 0x111111, 0xc0282c, 0x6b4a24]);
    for (const [key, label, names] of [['style', 'Frisur', ['Kurz', 'Lang', 'Irokese', 'Glatze']], ['acc', 'Zubehör', ['Nichts', 'Sonnenbrille', 'Cap']]]) {
      item(label, names[look[key]] || names[0], [['Wechseln', () => { look[key] = (look[key] + 1) % names.length; send({ t: 'look', look }); renderPhone(); }]]);
    }
  } else {
    item('Grafikqualität', quality >= 1.5 ? 'Hoch' : quality >= 1 ? 'Mittel' : 'Niedrig', [['Wechseln', () => { quality = quality >= 1.5 ? .7 : quality >= 1 ? 1.5 : 1; store.set('quality', quality); renderPhone(); }]]);
    item('Ton', muted ? 'Aus' : 'An', [['Wechseln', () => { muted = !muted; if (master) master.gain.value = muted ? 0 : 1; renderPhone(); }]]);
    item('Spielstand', 'Code auf anderem Gerät einfügen, geheim halten', [['Kopieren', () => prompt('Dein Konto-Code:', store.get('token'))], ['Einfügen', () => { const c = prompt('Konto-Code:'); if (/^[a-f0-9]{32}$/.test(c || '')) { store.set('token', c); location.reload(); } }]]);
  }
}
function swatches(colors, fn) {
  const d = el('div', '', $('body')); d.className = 'sw';
  for (const c of colors) { const b = el('button', '', d); b.style.background = '#' + c.toString(16).padStart(6, '0'); b.setAttribute('aria-label', 'Farbe'); b.onclick = () => fn(c); }
}

// ---------- menu ----------
$('name').value = store.get('name') || '';
const invited = new URLSearchParams(location.search).get('room');
if (/^\d{6}$/.test(invited || '')) { $('code').value = invited; $('join').classList.add('main'); $('create').classList.remove('main'); }
function start(msg) {
  if (!ws || ws.readyState !== 1) return;
  const n = $('name').value.trim();
  if (!n) return ($('err').textContent = 'Bitte gib einen Namen ein.');
  store.set('name', n); $('err').textContent = ''; audioStart();
  if (profile) { hello(); return send(msg); }
  pendingJoin = msg; hello();
}
$('create').onclick = () => start({ t: 'create' });
$('join').onclick = () => start(/^\d{6}$/.test($('code').value) ? { t: 'join', code: $('code').value } : { t: 'join', code: '' });
connect();
requestAnimationFrame(frame);
