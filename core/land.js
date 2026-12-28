// Height of the ground, where the trees stand, and what a flying boulder strikes. The game and the test matches share this.
import { V, add, sub, mul, dot, len, len2, norm, yaw, smooth, clamp, random } from './vec.js';
import { CELL } from './game.js';
import { T } from './tower.js';

export const HILL = 10;

/** Hills rise over 7 m from the edge of their squares, and neighbouring hill squares join into one hill. */
export function groundHeight(f, wx, wz) {
  const gx = wx / CELL + f.width / 2, gz = wz / CELL + f.depth / 2, cx = Math.floor(gx), cz = Math.floor(gz);
  if (!f.isHill(cx, cz)) return 0;
  let nearest = 1;
  for (let dx = -1; dx <= 1; dx++)
    for (let dz = -1; dz <= 1; dz++) {
      if (f.isHill(cx + dx, cz + dz)) continue;
      const ex = Math.max(cx + dx - gx, gx - (cx + dx + 1), 0), ez = Math.max(cz + dz - gz, gz - (cz + dz + 1), 0);
      nearest = Math.min(nearest, Math.sqrt(ex * ex + ez * ez));
    }
  return HILL * (1 + 0.12 * Math.sin(wx * 0.21) * Math.cos(wz * 0.17)) * smooth(nearest * CELL / 7.5);
}
export function groundNormal(f, x, z) {
  const e = 0.3, h = groundHeight(f, x, z);
  return norm(V(h - groundHeight(f, x + e, z), e, h - groundHeight(f, x, z + e)));
}

/** Nine trees to a forest square: { x, z, size, dark }. */
export function treesOf(f, x, z) {
  const rnd = random(x * 71 + z * 1301), ox = f.worldX(x) - CELL / 2, oz = f.worldZ(z) - CELL / 2, list = [];
  for (let i = 0; i < 9; i++)
    list.push({ x: ox + (i % 3 + 0.25 + 0.5 * rnd()) * CELL / 3, z: oz + (Math.floor(i / 3) + 0.25 + 0.5 * rnd()) * CELL / 3, size: 0.85 + 0.4 * rnd(), dark: i % 2 === 0 });
  return list;
}
const forests = new WeakMap();
function treesNear(f, x, z) {
  const c = f.cellAt(x, z);
  if (f.at(c) !== 'f') return [];
  if (!forests.has(f)) forests.set(f, new Map());
  const known = forests.get(f), key = c.x * 100 + c.z;
  if (!known.has(key)) known.set(key, treesOf(f, c.x, c.z));
  return known.get(key);
}

/** Where the catapult lets go of the boulder, from the middle of the deck, for a turntable that faces ahead. */
export const cupAt = lean => { const a = lean * Math.PI / 180; return V(0, 0.9 + 2.2 * Math.cos(a) + 0.3 * Math.sin(a), -2.2 * Math.sin(a) + 0.3 * Math.cos(a)); };

/** Out from the centre of an eight-sided tower to a point, measured square on the nearest side. */
export function octagon(p) {
  let best = -Infinity;
  for (let i = 0; i < 8; i++) best = Math.max(best, p.x * Math.sin(i * Math.PI / 4) + p.z * Math.cos(i * Math.PI / 4));
  return best;
}

/**
 * What a ball of radius r touches at p while moving along v. tower is { at (middle of the underside), yaw, walls, spots (4 heights
 * above the deck), bearing, commander (feet, in the world) or null }. Returns null or { what, normal, stone }, normal in the world.
 */
export function touch(field, tower, p, v, r) {
  const at = tower.at, dx = p.x - at.x, dz = p.z - at.z, dy = p.y - at.y;
  if (dx * dx + dz * dz < 64 && dy < 24 && !tower.walls.destroyed) {
    const q = yaw(sub(p, at), -tower.yaw), w = yaw(v, -tower.yaw);
    const hit = (what, n, stone = null) => ({ what, normal: yaw(n, tower.yaw), stone });
    if (tower.commander) {
      const c = tower.commander, x = p.x - c.x, z = p.z - c.z, y = p.y - c.y;
      if (Math.hypot(x, z) < 0.3 + r && y > -r && y < 1.8 + r) return { what: 'commander', normal: norm(mul(v, -1)), stone: null };
    }
    let best = null, least = r;
    for (const s of tower.walls.stones) {
      if (!s.standing) continue;
      const d = sub(q, s.center);
      if (len2(d) > 9) continue;
      const a = Math.max(0, Math.abs(dot(d, s.along)) - s.half.x), b = Math.max(0, Math.abs(d.y) - s.half.y), c = Math.max(0, Math.abs(dot(d, s.out)) - s.half.z);
      const gap = Math.sqrt(a * a + b * b + c * c);
      if (gap < least) {
        least = gap; best = s;
        best.face = b > a && b > c ? V(0, Math.sign(d.y), 0) : a > c ? mul(s.along, Math.sign(dot(d, s.along))) : mul(s.out, Math.sign(dot(d, s.out)));
      }
    }
    if (best) return hit('stone', best.face, best);
    const o = octagon(q), deck = 3 * T.floor;
    for (let i = 0; i < 4; i++) {
      const m = yaw(q, -45 - 90 * i), top = deck + tower.spots[i];
      if (Math.abs(m.x) < T.spotWidth / 2 && Math.abs(m.z - T.spotDistance) < T.spotWidth / 2 && q.y - r < top && q.y > top - 0.6) return hit('deck', V(0, 1, 0));
    }
    const c = yaw(sub(q, V(0, deck, 0)), -tower.bearing);
    if (Math.abs(c.x) < 0.95 + r && Math.abs(c.z) < 1.8 + r && c.y > 0 && c.y < 2.5 + r) return hit('catapult', V(0, 1, 0));
    // The deck struck from above, or its edge behind a broken battlement
    if (o < 5 + r && q.y - r < deck && q.y > deck - 0.6) return hit(o < 4.9 && w.y < 0 ? 'deck' : 'edge', o < 4.9 ? V(0, 1, 0) : norm(V(q.x, 0, q.z)));
    for (const f of [1, 2]) if (o < 4 + r && Math.abs(q.y - T.floor * f + 0.05) < 0.18 + r) return hit('floor', V(0, Math.sign(-w.y) || 1, 0));
  }
  // Down through a hole at the foot of a dug-in tower's wall counts as a hit on that wall
  if (p.y - r < 0 && at.y < -5 && !tower.walls.destroyed && dx * dx + dz * dz < 64 && octagon(yaw(sub(p, at), -tower.yaw)) < 5.2) return { what: 'floor', normal: V(0, 1, 0), stone: null };
  if (p.y - r < groundHeight(field, p.x, p.z)) return { what: 'ground', normal: groundNormal(field, p.x, p.z), stone: null };
  if (p.y < 14)
    for (const t of treesNear(field, p.x, p.z)) {
      const d = Math.hypot(p.x - t.x, p.z - t.z) - r, y = p.y / t.size;
      const wide = y < 2 ? 0.45 : y < 5.2 ? 2.8 - (y - 2) * 0.44 : y < 11 ? Math.max(2.1 * (11 - y) / 5.8, y < 7 ? 2.8 - (y - 2) * 0.44 : 0) : 0;
      if (d < wide * t.size) return { what: 'tree', normal: norm(V(p.x - t.x, 1, p.z - t.z)), stone: null };
    }
  return null;
}

/** A boulder on its way. advance() moves it and returns what it struck, if anything. */
export class Flight {
  constructor(shot, from, direction) { this.shot = shot; this.from = from; this.way = V(Math.sin(direction * Math.PI / 180), 0, Math.cos(direction * Math.PI / 180)); this.time = 0; this.at = from; }
  position(t) { return add(this.from, add(mul(this.way, this.shot.along(t)), V(0, this.shot.up(t), 0))); }
  velocity(t) { return add(mul(this.way, this.shot.vAlong), V(0, this.shot.vUp - this.shot.gravity * t, 0)); }
  advance(dt, field, tower) {
    const end = this.time + dt;
    while (this.time < end - 1e-9) {
      // Short steps, so that a fast boulder can't skip through a wall
      this.time = Math.min(end, this.time + 0.1 / Math.max(10, len(this.velocity(this.time))));
      this.at = this.position(this.time);
      const velocity = this.velocity(this.time), hit = touch(field, tower, this.at, velocity, this.shot.radius);
      if (hit) {
        const { mass, radius, size } = this.shot;
        return { ...hit, tower: !['ground', 'tree'].includes(hit.what), point: sub(this.at, mul(hit.normal, radius)), velocity, size, mass, radius, energy: mass * len2(velocity) / 2 };
      }
    }
    return null;
  }
}

/** True when a boulder that struck here kills a commander standing with the feet at c. */
export function deadly(hit, c, within) {
  if (!hit.tower) return false;
  const nearest = V(c.x, c.y + clamp(hit.point.y - c.y, 0, 1.8), c.z);
  return len(sub(hit.point, nearest)) <= within + hit.radius;
}

/** Takes a hit out of the walls. at and turn are the tower's place and yaw. Returns the result of Walls.hit, or null for a hit that only bounces. */
export function applyHit(walls, hit, at, turn) {
  const point = yaw(sub(hit.point, at), -turn), line = -at.y;
  const stone = hit.what === 'stone' ? hit.stone : hit.what === 'floor' || hit.what === 'edge' ? walls.nearest(point, line) : null;
  return stone && !walls.destroyed ? walls.hit(stone, point, yaw(hit.velocity, -turn), hit.size, line) : null;
}
