// Breakable walls. A floor's integrity is the share of its stones that still stands, so what the player sees and
// what the game counts are the same thing. Tower space here: origin at the middle of the tower's underside.
import { V, add, sub, mul, mad, dot, len, len2, dist } from './vec.js';
import { damageRules, gameRules } from './rules.js';

const TAN = Math.tan(Math.PI / 8), FLOOR = 6, SHAFT = 4.9;
export const BATTLEMENTS = 3;
export const sideOut = s => V(Math.sin(s * Math.PI / 4), 0, Math.cos(s * Math.PI / 4));

/** Cuts the tower into stones. floor 0 is the metal base, 1 and 2 are stone, 3 is the battlements. */
export function layStones() {
  const all = [];
  const row = (floor, row, y0, y1, r0, r1, thick, cuts, diagonalThick = 0) => {
    const gap = 0.03;
    for (let k = 0; k + 1 < cuts.length; k++)
      for (let side = 0; side < 8; side++) {
        const n = sideOut(side), t = V(n.z, 0, -n.x), p = [];
        for (let i = 0; i < 8; i++) {
          const radius = i & 4 ? r1 : r0, y = i & 4 ? y1 - gap : y0 + gap;
          const z = i & 2 ? radius : radius - (diagonalThick > 0 && side % 2 === 1 ? diagonalThick : thick);
          const x = i & 1 ? cuts[k + 1] * z * TAN - gap : cuts[k] * z * TAN + gap;
          p.push(add(add(mul(n, z), mul(t, x)), V(0, y, 0)));
        }
        const center = mul(p.reduce(add), 1 / 8), corners = p.map(c => sub(c, center));
        const reach = axis => Math.max(...corners.map(c => Math.abs(dot(c, axis))));
        all.push({
          index: all.length, floor, side, row, center, out: n, along: t, corners, weight: cuts[k + 1] - cuts[k],
          diagonal: dist(p[0], p[7]), standing: true, near: [], half: V(reach(t), reach(V(0, 1, 0)), reach(n)), shade: (row * 3 + side * 5 + k * 2)
        });
      }
  };
  for (let r = 0; r < 3; r++) row(0, r, r * 2, r * 2 + 2, 5.7 - r * .25, 5.45 - r * .25, .6, r % 2 ? [-1, -.5, .5, 1] : [-1, 0, 1]);
  for (let f = 1; f <= 2; f++)
    for (let r = 0; r < 5; r++) {
      const y = FLOOR * f + r * 1.2;
      // The platform shafts reach 2.9 m down on the diagonal sides, so the wall is thin there.
      row(f, r, y, y + 1.2, SHAFT, SHAFT, .8, r % 2 ? [-1, -2 / 3, 0, 2 / 3, 1] : [-1, -1 / 3, 1 / 3, 1], f === 2 && r >= 2 ? .25 : .8);
    }
  const d = FLOOR * 3;
  row(3, 0, d - .7, d + .3, 5.55, 5.55, .65, [-1, 0, 1]);
  row(3, 1, d + .3, d + 1, 5.5, 5.5, .5, [-1, 0, 1]);
  row(3, 2, d + 1, d + 1.8, 5.5, 5.5, .5, [-.86, -.3]);
  row(3, 2, d + 1, d + 1.8, 5.5, 5.5, .5, [.3, .86]);
  return all;
}

export class Walls {
  constructor(rules = damageRules, repairPerLevel = gameRules.repairPercentPerLevel) {
    this.rules = rules; this.repairPerLevel = repairPerLevel; this.destroyed = false;
    this.stones = layStones();
    this.floors = [0, 1, 2, 3].map(f => this.stones.filter(s => s.floor === f));
    for (const g of this.floors) {
      const sum = g.reduce((a, s) => a + s.weight, 0);
      g.topRow = Math.max(...g.map(s => s.row));
      for (const s of g) {
        s.percent = 100 * s.weight / sum;
        s.near = g.filter(o => o !== s && dist(o.center, s.center) < .45 * (o.diagonal + s.diagonal));
      }
    }
  }
  /** What the score shows. A fallen tower has nothing left above its base. */
  integrity(floor) { return this.floors[floor].reduce((a, s) => a + (s.standing ? s.percent : 0), 0); }

  /**
   * struck is the stone the boulder touched. point and velocity are in tower space.
   * Stones below groundLine are buried and safe.
   */
  hit(struck, point, velocity, size, groundLine = -Infinity) {
    const r = this.rules, result = { broken: [], lost: [0, 0, 0, 0], squareness: 0, normal: struck.out, slide: V(), collapsed: -1 };
    const speed = len(velocity);
    if (this.destroyed || speed < .01) return result;
    const dir = mul(velocity, 1 / speed);
    // Through a hole the boulder can strike the far wall from the inside.
    const n = dot(struck.out, dir) > 0 ? mul(struck.out, -1) : struck.out;
    const square = Math.min(1, -dot(n, dir)), slide = mad(dir, n, square), stretch = len(slide);
    const along = stretch > .05 ? mul(slide, 1 / stretch) : V();
    Object.assign(result, { squareness: square, normal: n, slide });
    const energy = Math.min(1, speed * speed / r.fullDamageSpeed ** 2);
    const budget = r[size] * (r.grazeShare + (1 - r.grazeShare) * square) * energy, crush = r.crush[size] * 1.25;
    const reach = 5.5, order = [];
    for (const s of this.stones) {
      if (!s.standing || s.center.y < groundLine) continue;
      const d = sub(s.center, point), front = dot(d, along);
      // A glancing boulder tears a longer groove in its direction of travel.
      const distance = Math.sqrt(Math.max(0, len2(d) - (front > 0 ? .65 * stretch * front * front : 0)));
      if (distance < reach) order.push({ stone: s, distance, crushed: distance < crush && s.floor !== 0, unsupported: false });
    }
    order.sort((a, b) => a.distance - b.distance);
    const take = b => { b.stone.standing = false; result.lost[b.stone.floor] += b.stone.percent; result.broken.push(b); };
    let spent = 0;
    for (const b of order) {
      const cost = b.stone.percent / (b.stone.floor === 0 ? Math.max(.01, r.metalShare) : 1);
      if (spent + cost / 2 > budget) break;
      spent += cost; take(b);
    }
    for (const s of this.unsupported()) if (s.center.y >= groundLine) take({ stone: s, distance: reach, crushed: false, unsupported: true });
    // Battlements can be shot to pieces but never bring the tower down.
    for (let f = 0; f < BATTLEMENTS; f++)
      if (this.integrity(f) <= r.collapseAtPercent) { result.collapsed = f; this.destroyed = true; break; }
    return result;
  }
  /** The wall a boulder tumbles against after landing on a floor inside. */
  nearest(point, groundLine = -Infinity) {
    let best = null, least = Infinity;
    for (const s of this.stones) {
      if (!s.standing || s.floor >= BATTLEMENTS || s.center.y < groundLine) continue;
      const d = len2(sub(s.center, point));
      if (d < least) { least = d; best = s; }
    }
    return best;
  }
  /** Stones with no chain of neighbours to the bottom or top row of their own floor. */
  unsupported() {
    const held = new Set(), queue = [];
    const hold = s => { if (s.standing && !held.has(s)) { held.add(s); queue.push(s); } };
    for (const s of this.stones) if (s.row === 0 || (s.floor !== BATTLEMENTS && s.row === this.floors[s.floor].topRow)) hold(s);
    while (queue.length) queue.pop().near.forEach(hold);
    return this.stones.filter(s => s.standing && !held.has(s));
  }
  /** One turn burrowed. Returns the stones that went back into the wall. */
  repairTurn(depth) {
    const back = [];
    if (this.destroyed || depth <= 0) return back;
    for (let f = 0; f < 4; f++) {
      let give = Math.min(this.repairPerLevel * depth, 100 - this.integrity(f));
      while (give > 0) {
        let best = null, most = -1;
        for (const s of this.floors[f]) {
          if (s.standing) continue;
          const n = s.near.filter(o => o.standing).length;
          if (n > most || n === most && s.row < best.row) { most = n; best = s; }
        }
        if (!best || best.percent / 2 > give) break;
        give -= best.percent; best.standing = true; back.push(best);
      }
    }
    return back;
  }
}
