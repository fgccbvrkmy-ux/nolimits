'use strict';
// Small sound effects made on the spot, no audio files.
const Sound = (() => {
  let ctx = null, muted = false;
  try { muted = localStorage.getItem('foil.muted') === '1'; } catch {}
  // Phones only allow sound after a touch.
  const wake = () => {
    if (!ctx) { const A = window.AudioContext || window.webkitAudioContext; if (A) ctx = new A(); }
    // iPhones also report "interrupted" after a call or an app switch.
    if (ctx && ctx.state !== 'running') { const p = ctx.resume(); if (p && p.catch) p.catch(() => {}); }
  };
  for (const type of ['pointerdown', 'touchend', 'click', 'keydown']) addEventListener(type, wake, true);
  function tone(freq, at, len, type = 'square', gain = 0.05, to = null) {
    if (!ctx || muted) return;
    const t = ctx.currentTime + at, o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t);
    if (to) o.frequency.exponentialRampToValueAtTime(to, t + len);
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + len);
    o.connect(g); g.connect(ctx.destination);
    o.start(t); o.stop(t + len + 0.02);
  }
  function noise(len, gain = 0.2) {
    if (!ctx || muted) return;
    const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * len), ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) * (i % 900 < 500 ? 1 : 0.3);
    const src = ctx.createBufferSource(), g = ctx.createGain();
    g.gain.value = gain; src.buffer = buf; src.connect(g); g.connect(ctx.destination); src.start();
  }
  return {
    beep: () => tone(1560, 0, 0.09),
    pop: () => tone(330, 0, 0.08, 'triangle', 0.12, 180),
    coin: () => tone(990, 0, 0.07, 'triangle', 0.08),
    wrong: () => tone(160, 0, 0.22, 'sawtooth', 0.07),
    kaching: () => { tone(1320, 0, 0.12, 'triangle', 0.1); tone(1760, 0.09, 0.3, 'triangle', 0.1); noise(0.12, 0.06); },
    tear: () => noise(0.4, 0.25),
    // A hiss from the deodorant can.
    spray: () => {
      if (!ctx || muted) return;
      const len = 0.24, buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * len), ctx.sampleRate), d = buf.getChannelData(0);
      let last = 0;
      for (let i = 0; i < d.length; i++) { const white = Math.random() * 2 - 1, k = i / d.length; d[i] = (white - last) * 0.5 * Math.min(1, k * 14) * (1 - k); last = white; }
      const src = ctx.createBufferSource(), g = ctx.createGain();
      g.gain.value = 0.22; src.buffer = buf; src.connect(g); g.connect(ctx.destination); src.start();
    },
    chime: () => { tone(1175, 0, 0.35, 'sine', 0.06); tone(880, 0.16, 0.5, 'sine', 0.06); },
    swish: () => tone(620, 0, 0.09, 'sine', 0.05, 220),
    // A low heartbeat while a good card waits face down.
    heart: () => { tone(62, 0, 0.16, 'sine', 0.4, 40); tone(55, 0.19, 0.2, 'sine', 0.3, 36); },
    riser: (len = 0.9) => { tone(180, 0, len, 'sawtooth', 0.025, 1500); tone(90, 0, len, 'triangle', 0.08, 720); },
    boom: () => { tone(120, 0, 0.7, 'sine', 0.45, 32); noise(0.5, 0.22); },
    zap: () => { noise(0.16, 0.2); tone(2200, 0, 0.14, 'sawtooth', 0.04, 160); },
    gavel: () => { for (const t of [0, 0.24]) { tone(210, t, 0.09, 'triangle', 0.28, 90); tone(900, t, 0.03, 'square', 0.05); } },
    stamp: () => { tone(95, 0, 0.2, 'sine', 0.45, 45); noise(0.09, 0.25); },
    tick: () => tone(1900, 0, 0.025, 'square', 0.03),
    alarm: () => { for (let i = 0; i < 3; i++) { tone(880, i * 0.24, 0.11, 'square', 0.05); tone(620, i * 0.24 + 0.12, 0.11, 'square', 0.05); } },
    win: () => { [523, 659, 784, 1047].forEach((f, i) => { tone(f, i * 0.09, 0.24, 'triangle', 0.1); tone(f * 1.5, i * 0.09 + 0.02, 0.2, 'sine', 0.04); }); },
    quest: () => { [784, 988, 1175].forEach((f, i) => tone(f, i * 0.07, 0.28, 'sine', 0.08)); },
    // Better cards get a longer, higher fanfare.
    reveal: (rank) => { [523, 659, 784, 1047, 1319, 1568, 2093].slice(0, 1 + rank).forEach((f, i) => tone(f, i * 0.085, 0.2, 'triangle', 0.09));
      if (rank >= 5) [523, 659, 784, 1047].forEach((f) => { tone(f, 0.62, 1.3, 'triangle', 0.05); tone(f * 2, 0.66, 1.1, 'sine', 0.03); });
    },
    get muted() { return muted; },
    get context() { return ctx; },
    toggle() { muted = !muted; try { localStorage.setItem('foil.muted', muted ? '1' : '0'); } catch {} return muted; },
  };
})();
