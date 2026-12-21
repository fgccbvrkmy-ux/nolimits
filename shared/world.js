// Shop floor geometry. The server validates with it; the browser predicts with it.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./catalog.js'));
  else root.World = factory(root.Catalog);
})(this, function (C) {
  'use strict';
  const RADIUS = 0.24, SPEED = 3.4, REACH = 1.5;
  const COUNTER = { x: 2, y: 3, w: 2, h: 1 };
  const DISPLAY = { x: 5, y: 0, w: 2, h: 1 };
  const DOOR = { x: 0, y: 6, w: 1, h: 1 };
  const DELIVERY = { x: 0, y: 8, w: 1, h: 1 };
  const QUEUE = [[2.5, 4.5], [3.5, 4.5], [3.5, 5.5], [2.5, 5.5], [4.5, 5.5], [4.5, 4.5], [1.5, 5.5], [1.5, 4.5], [1.5, 3.5], [4.5, 3.5]];
  const CASHIER = [2.5, 2.5];

  const size = (s) => { const [W, H] = C.EXPANSIONS[s.expansion].size; return { W, H }; };
  const layerOf = (f) => (f.type === 'shelf' ? 'solid' : C.DECOR[f.kind].layer);
  const rectOf = (f) => ({ x: f.x, y: f.y, w: 1, h: 1 });
  const inRect = (x, y, r) => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h;

  function grid(s) {
    const { W, H } = size(s), cells = new Uint8Array(W * H);
    const fill = (r) => { for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) cells[y * W + x] = 1; };
    fill(COUNTER); fill(DISPLAY);
    for (const f of s.fixtures) if (layerOf(f) === 'solid') fill(rectOf(f));
    return { W, H, cells };
  }
  const solidAt = (g, x, y) => x < 0 || y < 0 || x >= g.W || y >= g.H || g.cells[y * g.W + x] === 1;
  function blocked(g, x, y) {
    const x0 = Math.floor(x - RADIUS), x1 = Math.floor(x + RADIUS), y0 = Math.floor(y - RADIUS), y1 = Math.floor(y + RADIUS);
    return solidAt(g, x0, y0) || solidAt(g, x1, y0) || solidAt(g, x0, y1) || solidAt(g, x1, y1);
  }
  // Move with wall sliding, in small steps so nothing is tunnelled through.
  function step(g, x, y, dx, dy) {
    const n = Math.max(1, Math.ceil(Math.hypot(dx, dy) / 0.15));
    for (let i = 0; i < n; i++) {
      if (!blocked(g, x + dx / n, y)) x += dx / n;
      if (!blocked(g, x, y + dy / n)) y += dy / n;
    }
    return [x, y];
  }
  function clearLine(g, x0, y0, x1, y1) {
    const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 0.12));
    for (let i = 1; i <= n; i++) if (blocked(g, x0 + (x1 - x0) * i / n, y0 + (y1 - y0) * i / n)) return false;
    return true;
  }
  // Breadth-first search over tiles; returns tile centres, or null when unreachable.
  function search(g, sx, sy, isGoal) {
    sx = Math.max(0, Math.min(g.W - 1, Math.floor(sx))); sy = Math.max(0, Math.min(g.H - 1, Math.floor(sy)));
    const prev = new Int32Array(g.W * g.H).fill(-2), queue = [sy * g.W + sx];
    prev[queue[0]] = -1;
    for (let head = 0; head < queue.length; head++) {
      const cur = queue[head], cx = cur % g.W, cy = (cur - cx) / g.W;
      if (isGoal(cx, cy)) {
        const path = [];
        for (let i = cur; prev[i] !== -1; i = prev[i]) path.push([(i % g.W) + 0.5, Math.floor(i / g.W) + 0.5]);
        return path.reverse();
      }
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]]) {
        const nx = cx + dx, ny = cy + dy;
        if (solidAt(g, nx, ny) || prev[ny * g.W + nx] !== -2) continue;
        if (dx && dy && (solidAt(g, cx + dx, cy) || solidAt(g, cx, cy + dy))) continue;
        prev[ny * g.W + nx] = cur; queue.push(ny * g.W + nx);
      }
    }
    return null;
  }
  const pathTo = (g, x, y, tx, ty) => search(g, x, y, (cx, cy) => cx === Math.floor(tx) && cy === Math.floor(ty));
  const distToRect = (x, y, r) => Math.hypot(Math.max(r.x - x, 0, x - r.x - r.w), Math.max(r.y - y, 0, y - r.y - r.h));
  // Path to the closest free tile beside an object (orthogonal neighbours only).
  const approach = (g, x, y, r) => search(g, x, y, (cx, cy) => !solidAt(g, cx, cy) && distToRect(cx + 0.5, cy + 0.5, r) <= 0.75);

  function reserved(x, y) {
    return (x >= 1 && x <= 4 && y >= 2 && y <= 5) || (y === 1 && (x === 5 || x === 6)) || inRect(x, y, COUNTER) || inRect(x, y, DISPLAY) ||
      (x <= 1 && (y === DOOR.y || y === DELIVERY.y));
  }
  function canPlace(s, item, x, y, ignoreId) {
    const { W, H } = size(s);
    if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x >= W || y >= H) return 'That spot is outside the shop';
    const layer = item === 'shelf' ? 'solid' : C.DECOR[item].layer;
    if (layer === 'wall') {
      if (x !== 0 && y !== 0) return 'Hang this on a back wall (the two far edges)';
      if (inRect(x, y, DISPLAY) || (x === 0 && y === DOOR.y)) return 'Something is already on that wall';
    } else if (reserved(x, y)) return 'Keep the counter, door and delivery area clear';
    if (s.fixtures.some((f) => f.id !== ignoreId && f.x === x && f.y === y && layerOf(f) === layer)) return 'That spot is taken';
    if (layer !== 'solid') return null;
    const next = { expansion: s.expansion, fixtures: s.fixtures.filter((f) => f.id !== ignoreId).concat({ type: item === 'shelf' ? 'shelf' : 'decor', kind: item, x, y }) };
    const g = grid(next), from = [DOOR.x + 0.5, DOOR.y + 0.5];
    const targets = [[2, 4], [2, 2], [5, 1], [0, DELIVERY.y]];
    if (targets.some(([tx, ty]) => !pathTo(g, from[0], from[1], tx, ty))) return 'That would block the way';
    if (next.fixtures.some((f) => f.type === 'shelf' && !approach(g, from[0], from[1], rectOf(f)))) return 'That would wall in a shelf';
    return null;
  }

  return { RADIUS, SPEED, REACH, COUNTER, DISPLAY, DOOR, DELIVERY, QUEUE, CASHIER, size, layerOf, rectOf, inRect, grid, solidAt, blocked, step, clearLine, pathTo, approach, distToRect, canPlace, reserved };
});
