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

  // Outside: the street runs along the west wall (x < 0). The only way through that wall is the doorway.
  const GAP = [5.86, 7.14];
  const STREET = { x0: -11, end: 9, spawn: 8.6 };
  const OUTSIDE = [-0.75, 6.5], INSIDE = [0.55, 6.5];
  // Things on the pavements you have to walk round, as [x0, z0, x1, z1]. H is the depth of the shop.
  const furniture = (H) => [
    [-2.62, -4.2, -2.28, -3.86], [-2.62, H + 3.4, -2.28, H + 3.74], [-9.0, 1.83, -8.66, 2.17], [-9.0, H - 1.17, -8.66, H - 0.83],
    [-2.6, -1.75, -2.1, -1.25], [-2.6, H + 1.0, -2.1, H + 1.5], [-10.6, -5.3, -10.1, -4.8], [-10.6, 5.2, -10.1, 5.7], [-10.6, H + 4, -10.1, H + 4.5],
    [-2.52, 4.45, -2.08, 4.95], [-2.55, 8.75, -2.15, 9.15], [-10.9, 8.2, -10.4, 9.9],
  ];
  const size = (s) => { const [W, H] = C.EXPANSIONS[s.expansion].size; return { W, H }; };
  const layerOf = (f) => (f.type === 'shelf' ? 'solid' : C.DECOR[f.kind].layer);
  const rectOf = (f) => ({ x: f.x, y: f.y, w: 1, h: 1 });
  const inRect = (x, y, r) => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h;

  function grid(s) {
    const { W, H } = size(s), cells = new Uint8Array(W * H);
    const fill = (r) => { for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) cells[y * W + x] = 1; };
    fill(COUNTER); fill(DISPLAY);
    for (const f of s.fixtures) if (layerOf(f) === 'solid') fill(rectOf(f));
    return { W, H, cells, furniture: furniture(H) };
  }
  const solidAt = (g, x, y) => x < 0 || y < 0 || x >= g.W || y >= g.H || g.cells[y * g.W + x] === 1;
  const offStreet = (g, x, y) => x < STREET.x0 || y < -STREET.end || y > g.H + STREET.end;
  function blocked(g, x, y) {
    const x0 = Math.floor(x - RADIUS), x1 = Math.floor(x + RADIUS), y0 = Math.floor(y - RADIUS), y1 = Math.floor(y + RADIUS);
    if (x - RADIUS >= 0) return solidAt(g, x0, y0) || solidAt(g, x1, y0) || solidAt(g, x0, y1) || solidAt(g, x1, y1);
    if (x + RADIUS < 0) {
      return offStreet(g, x - RADIUS, y - RADIUS) || offStreet(g, x, y + RADIUS) ||
        g.furniture.some(([a, b, c, d]) => x + RADIUS > a && x - RADIUS < c && y + RADIUS > b && y - RADIUS < d);
    }
    // Standing in the doorway.
    return y - RADIUS < GAP[0] || y + RADIUS > GAP[1] || (x + RADIUS >= 0 && (solidAt(g, x1, y0) || solidAt(g, x1, y1)));
  }
  // Is this single point somewhere a person can be?
  const walkable = (g, x, y) => (x < 0 ? !offStreet(g, x, y) : !solidAt(g, Math.floor(x), Math.floor(y)));
  // A step from one side of the west wall to the other has to go through the doorway.
  function throughDoor(x0, y0, x1, y1) {
    if ((x0 < 0) === (x1 < 0)) return true;
    const y = y0 + (y1 - y0) * (x0 / (x0 - x1));
    return y > GAP[0] && y < GAP[1];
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
  // A walk from anywhere to anywhere, going in and out through the door.
  function route(g, x, y, tx, ty) {
    const out = x < 0, toOut = tx < 0;
    if (out && toOut) return [[tx, ty]];
    if (out) { const p = pathTo(g, INSIDE[0], INSIDE[1], tx, ty); return p && [OUTSIDE, INSIDE, ...p]; }
    if (toOut) { const p = pathTo(g, x, y, INSIDE[0], INSIDE[1]); return p && [...p, INSIDE, OUTSIDE, [tx, ty]]; }
    return pathTo(g, x, y, tx, ty);
  }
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
    if (next.fixtures.some((f) => (f.type === 'shelf' || f.kind === 'vitrine') && !approach(g, from[0], from[1], rectOf(f)))) return 'That would wall in a shelf or cabinet';
    return null;
  }

  return { GAP, STREET, OUTSIDE, INSIDE, furniture, walkable, throughDoor, route, RADIUS, SPEED, REACH, COUNTER, DISPLAY, DOOR, DELIVERY, QUEUE, CASHIER, size, layerOf, rectOf, inRect, grid, solidAt, blocked, step, clearLine, pathTo, approach, distToRect, canPlace, reserved };
});
