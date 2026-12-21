'use strict';
// Original background music, played note by note in the browser: no audio files and nothing borrowed.
// Closed shop: a relaxed version. Open shop: drums, bouncy bass and the full tune.
const Music = (() => {
  const BPM = 100, STEP = 60 / BPM / 4, BAR = 16;
  let on = true;
  try { on = localStorage.getItem('foil.music') !== '0'; } catch {}

  // Chords: [bass note, the notes above it] as MIDI numbers.
  const C = [48, [64, 67, 71, 74]], Am = [45, [64, 67, 69, 72]], Dm = [50, [65, 69, 72, 76]], G = [43, [65, 69, 71, 76]];
  const F = [41, [64, 69, 72, 76]], Em = [40, [62, 67, 71, 74]], Fm = [41, [62, 65, 68, 72]];
  // Tune: for every bar a list of [start, length, note], counted in sixteenths.
  const A = {
    chords: [C, Am, Dm, G, C, Am, Dm, G],
    tune: [
      [[0, 3, 76], [3, 3, 79], [6, 2, 81], [8, 5, 79], [14, 2, 76]],
      [[0, 5, 72], [6, 2, 76], [8, 2, 74], [10, 2, 72], [12, 4, 69]],
      [[0, 3, 74], [3, 3, 77], [6, 4, 81], [10, 2, 79], [12, 4, 77]],
      [[0, 6, 79], [6, 2, 77], [8, 2, 76], [10, 5, 74]],
      [[0, 3, 76], [3, 3, 79], [6, 4, 84], [10, 2, 83], [12, 4, 79]],
      [[0, 6, 81], [6, 2, 79], [8, 4, 76], [12, 4, 72]],
      [[0, 2, 77], [2, 2, 76], [4, 2, 74], [6, 4, 77], [10, 5, 81]],
      [[0, 4, 83], [4, 2, 81], [6, 2, 79], [8, 3, 74], [12, 3, 79]],
    ],
  };
  const B = {
    chords: [F, Em, Dm, G, F, Fm, C, G],
    tune: [
      [[0, 8, 81], [8, 4, 84], [12, 4, 81]],
      [[0, 10, 79], [12, 4, 76]],
      [[0, 8, 77], [8, 4, 81], [12, 4, 77]],
      [[0, 11, 74], [12, 4, 79]],
      [[0, 6, 81], [6, 2, 83], [8, 8, 84]],
      [[0, 8, 80], [8, 8, 77]],
      [[0, 6, 79], [6, 6, 76], [12, 4, 72]],
      [[0, 4, 74], [4, 4, 76], [8, 4, 77], [12, 4, 74]],
    ],
  };
  // 32 bars, about 77 seconds, then round again with the tune on a different voice.
  const SONG = [A, A, B, A];
  const hz = (n) => 440 * Math.pow(2, (n - 69) / 12);

  // Everything one context needs to make the instruments.
  function rig(ctx) {
    const out = ctx.createDynamicsCompressor();
    const master = ctx.createGain();
    master.gain.value = 0;
    out.connect(master); master.connect(ctx.destination);
    // A short echo gives the tune some room.
    const send = ctx.createGain(), delay = ctx.createDelay(1), back = ctx.createGain(), soft = ctx.createBiquadFilter();
    delay.delayTime.value = STEP * 3; back.gain.value = 0.28; soft.type = 'lowpass'; soft.frequency.value = 2600;
    send.gain.value = 0.35;
    send.connect(delay); delay.connect(soft); soft.connect(back); back.connect(delay); soft.connect(out);
    const noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate), d = noise.getChannelData(0);
    for (let i = 0, seed = 1; i < d.length; i++) { seed = (seed * 16807) % 2147483647; d[i] = (seed / 2147483647) * 2 - 1; }
    return { ctx, out, master, send, noise };
  }

  // A note with a soft start that fades away.
  function note(r, t, freq, len, type, gain, { attack = 0.008, to = null, cut = 0, echo = false } = {}) {
    const o = r.ctx.createOscillator(), g = r.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (to) o.frequency.exponentialRampToValueAtTime(to, t + len);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + len);
    let end = g;
    if (cut) { const f = r.ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = cut; g.connect(f); end = f; }
    o.connect(g); end.connect(r.out);
    if (echo) end.connect(r.send);
    o.start(t); o.stop(t + attack + len + 0.05);
  }
  function hiss(r, t, len, gain, type, freq) {
    const s = r.ctx.createBufferSource(), f = r.ctx.createBiquadFilter(), g = r.ctx.createGain();
    s.buffer = r.noise; f.type = type; f.frequency.value = freq;
    g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    s.connect(f); f.connect(g); g.connect(r.out);
    s.start(t, (t * 7.3) % 0.7); s.stop(t + len + 0.02);
  }

  const kick = (r, t, gain) => note(r, t, 150, 0.16, 'sine', gain, { attack: 0.002, to: 45 });
  const snare = (r, t, gain) => { hiss(r, t, 0.14, gain, 'bandpass', 1900); note(r, t, 210, 0.07, 'triangle', gain * 0.6, { to: 140 }); };
  const hat = (r, t, gain, len = 0.04) => hiss(r, t, len, gain, 'highpass', 7500);
  // Electric piano: the note and a quiet octave above it.
  const keys = (r, t, n, len, gain) => { note(r, t, hz(n), len, 'sine', gain, { attack: 0.012 }); note(r, t, hz(n) * 2.001, len * 0.45, 'sine', gain * 0.28, { attack: 0.006 }); note(r, t, hz(n) * 0.999, len * 0.8, 'triangle', gain * 0.3, { cut: 1400 }); };

  // One sixteenth of the song. open = the shop is open.
  function play(r, step, t, open) {
    const bar = Math.floor(step / BAR), at = step % BAR, part = SONG[Math.floor(bar / 8) % SONG.length], i = bar % 8;
    const [root, chord] = part.chords[i], round = Math.floor(bar / 32);
    const swing = at % 2 ? STEP * 0.18 : 0, when = t + swing;

    // Chords: little pushes when open, long and calm when closed.
    const comp = open ? { 0: 4, 7: 2, 10: 3 } : { 0: 12 };
    if (at in comp) chord.forEach((n, k) => keys(r, when + k * (open ? 0.006 : 0.05), n - 12, comp[at] * STEP * 1.2, open ? 0.05 : 0.055));

    // Bass.
    const line = open ? { 0: [0, 3], 3: [0, 1], 6: [12, 2], 8: [7, 2], 11: [0, 2], 14: [i % 2 ? 10 : 7, 2] } : { 0: [0, 6], 8: [7, 6] };
    if (at in line) { const [up, len] = line[at]; note(r, when, hz(root + up), len * STEP, 'triangle', open ? 0.22 : 0.16, { cut: 900 }); note(r, when, hz(root + up) * 2, len * STEP * 0.6, 'sine', 0.035); }

    // Drums.
    if (open) {
      if (at === 0 || at === 8 || (at === 11 && i % 2)) kick(r, when, 0.42);
      if (at === 4 || at === 12) snare(r, when, 0.14);
      if (at % 2 === 0) hat(r, when, at % 4 === 2 ? 0.07 : 0.04);
      if (i === 7 && at >= 12) snare(r, when, 0.05 + (at - 12) * 0.022);
    } else {
      if (at === 0) kick(r, when, 0.2);
      if (at % 4 === 2) hat(r, when, 0.03);
      if (at === 8) hiss(r, when, 0.05, 0.05, 'bandpass', 2400);
    }

    // The tune. Closed, it only drops in now and then, like a music box.
    if (open || Math.floor(bar / 8) % 2 === 1) {
      for (const [start, len, n] of part.tune[i]) {
        if (start !== at) continue;
        if (!open) note(r, when, hz(n), 0.5, 'sine', 0.06, { echo: true });
        else if (round % 2) { note(r, when, hz(n), len * STEP * 1.1, 'sine', 0.085, { echo: true }); note(r, when, hz(n) * 3, 0.08, 'sine', 0.02); }
        else note(r, when, hz(n), len * STEP * 0.95, 'square', 0.04, { cut: 2400, echo: true });
      }
    }
  }

  /* ---------- live playback ---------- */
  let live = null, timer = null, mood = null, step = 0, next = 0;
  const wanted = () => on && mood && !Sound.muted && !document.hidden;
  function tick() {
    const ctx = Sound.context;
    if (!ctx || ctx.state !== 'running') return;
    if (!live || live.ctx !== ctx) live = rig(ctx);
    if (next < ctx.currentTime) next = ctx.currentTime + 0.05;
    while (next < ctx.currentTime + 0.3) { play(live, step++, next, mood === 'open'); next += STEP; }
    live.master.gain.setTargetAtTime(0.8, ctx.currentTime, 0.4);
  }
  function apply() {
    if (wanted()) { if (!timer) { timer = setInterval(tick, 60); next = 0; } return; }
    if (!timer) return;
    clearInterval(timer); timer = null;
    // Fade out what is already scheduled.
    if (live) live.master.gain.setTargetAtTime(0, live.ctx.currentTime, 0.08);
  }
  document.addEventListener('visibilitychange', () => apply());

  return {
    // 'open', 'calm' or null for silence. Safe to call every frame.
    want(value) { if (value !== mood) mood = value; apply(); },
    get on() { return on; },
    toggle() { on = !on; try { localStorage.setItem('foil.music', on ? '1' : '0'); } catch {} apply(); return on; },
    get playing() { return !!timer; },
    get notes() { return step; },
    // Renders into an offline context, for listening previews and checks.
    render(ctx, plan) {
      const r = rig(ctx);
      r.master.gain.value = 0.8;
      plan.forEach((open, bar) => { for (let s = 0; s < BAR; s++) play(r, bar * BAR + s, 0.05 + (bar * BAR + s) * STEP, open); });
    },
    barSeconds: BAR * STEP,
  };
})();
