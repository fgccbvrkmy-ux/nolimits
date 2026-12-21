// Data used by both server and browser.
(function (g) {
  const PITCH = 74, ROAD = 14, N = 10, MIN = -370;
  const line = i => MIN + i * PITCH;
  const block = (i, j) => [line(i) + PITCH / 2, line(j) + PITCH / 2];
  const VEHICLES = {
    hatch:  { name: 'Kompaktwagen',  price: 0,      top: 30, acc: 11, grip: 7,   len: 4.0, wid: 1.8,  hgt: 1.0 },
    moto:   { name: 'Motorrad',      price: 3000,   top: 46, acc: 19, grip: 8,   len: 2.2, wid: 0.6,  hgt: 0.7 },
    sedan:  { name: 'Limousine',     price: 6000,   top: 38, acc: 13, grip: 7,   len: 4.8, wid: 1.9,  hgt: 1.0 },
    van:    { name: 'Transporter',   price: 9000,   top: 30, acc: 9,  grip: 6,   len: 5.4, wid: 2.1,  hgt: 1.7 },
    suv:    { name: 'Geländewagen',  price: 15000,  top: 37, acc: 13, grip: 8,   len: 4.7, wid: 2.1,  hgt: 1.4 },
    sport:  { name: 'Sportwagen',    price: 38000,  top: 55, acc: 22, grip: 9,   len: 4.5, wid: 2.0,  hgt: 0.8 },
    super:  { name: 'Supersportler', price: 160000, top: 72, acc: 31, grip: 10,  len: 4.6, wid: 2.1,  hgt: 0.7 },
  };
  const BUSINESSES = {
    truck: { name: 'Imbisswagen', price: 2500,  rate: 40,   pos: block(4, 6) },
    diner: { name: 'Diner',       price: 12000, rate: 160,  pos: block(6, 4) },
    ware:  { name: 'Lagerhaus',   price: 30000, rate: 380,  pos: block(8, 8) },
    club:  { name: 'Nachtclub',   price: 90000, rate: 1100, pos: block(3, 3) },
    pent:  { name: 'Penthouse (Schnellreise)', price: 45000, rate: 0, pos: block(5, 3) },
  };
  // a point on the road next to a block centre
  const curb = p => [p[0] - PITCH / 2 + 3.5, p[1]];
  const RACE = [[1,1],[8,1],[8,5],[5,5],[5,8],[1,8],[1,1]].map(([i, j]) => [line(i), line(j)]);
  g.SHARED = { PITCH, ROAD, N, MIN, line, block, curb, VEHICLES, BUSINESSES, RACE, SPAWN: [line(5) + 9, line(5) + 20] };
  if (typeof module !== 'undefined') module.exports = g.SHARED;
})(typeof window !== 'undefined' ? window : global);
