'use strict';
// WebSocket connection that notices dead links and reconnects by itself.
const Net = (() => {
  let ws = null, tries = 0, timer = null, heard = Date.now(), opening = 0;
  const handlers = {};
  const fire = (name, arg) => handlers[name] && handlers[name](arg);

  function connect() {
    clearTimeout(timer);
    if (ws) return;
    ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws');
    opening = Date.now();
    ws.onopen = () => { tries = 0; heard = Date.now(); fire('open'); };
    ws.onmessage = (e) => { heard = Date.now(); const m = JSON.parse(e.data); fire(m.t, m); };
    ws.onclose = () => { ws = null; fire('down', tries); timer = setTimeout(connect, Math.min(4000, 400 * 2 ** tries++)); };
    ws.onerror = () => {};
  }
  function drop() {
    if (!ws) return connect();
    const old = ws;
    ws = null;
    old.onopen = old.onclose = old.onmessage = null;
    old.close();
    fire('down', 0);
    connect();
  }
  function send(m) {
    if (!ws || ws.readyState !== 1) return false;
    ws.send(JSON.stringify(m));
    return true;
  }
  // Coming back from a locked screen or a lost signal: check the link straight away.
  function wake() {
    tries = 0;
    if (!ws) return connect();
    const sent = Date.now();
    if (send({ t: 'ping' })) setTimeout(() => { if (heard < sent) drop(); }, 3500);
  }
  setInterval(() => {
    if (!ws) return;
    if (ws.readyState === 1) { if (Date.now() - heard > 10000) drop(); else send({ t: 'ping' }); }
    else if (ws.readyState === 0 && Date.now() - opening > 75000) drop(); // free hosts can take a minute to wake
  }, 3000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') wake(); });
  addEventListener('online', wake);

  return { connect, send, on: (name, fn) => { handlers[name] = fn; }, get up() { return !!ws && ws.readyState === 1; } };
})();
