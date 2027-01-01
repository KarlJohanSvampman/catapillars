// How men find their way on a crowded deck, and how each formation places them and shares out the enemies.
// Orders come from core/formations.js. core/boarding.js moves, strikes and keeps score.
import { V, mul, yaw, ahead, clamp, wrap, DEG } from './vec.js';

// ---------- the free floor of a deck ----------
// A ring round the catapult, and a bay on each of the four sides between the raised platforms.
export const RING = 2.78;
const INNER = 2.45, TIGHT = 3, OUTER = 4.5;
/** The side (0 front, 1 right, 2 back, 3 left) a point is nearest to, and the point seen from there: x along, z out. */
export function bay(p) { const side = (Math.round(Math.atan2(p.x, p.z) / DEG / 90) + 4) % 4; return { side, at: yaw(p, -side * 90) }; }
/** Room to stand: not in the catapult, a platform, the helm, the rack of rocks or the hatch of the cage. */
export function isFloor(p) {
  const r = Math.hypot(p.x, p.z), { side, at } = bay(p), x = Math.abs(at.x);
  if (r < INNER || at.z > OUTER) return false;
  if (r > TIGHT && x > at.z - 1.2) return false;
  return !(side === 0 && at.z > 3.6 && x < 1.25 || side === 2 && at.z > 3.65 && x < 1.45 || side === 3 && at.z > 2.95 && x < 0.75);
}
const clear = (a, b) => { for (let k = 1; k <= 5; k++) if (!isFloor(V(a.x + (b.x - a.x) * k / 6, 0, a.z + (b.z - a.z) * k / 6))) return false; return true; };
/** Where the bay that is nearest to a point opens onto the ring. */
export const mouth = p => { const { side, at } = bay(p); return yaw(V(clamp(at.x, -0.9, 0.9), 0, RING), side * 90); };
const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z), angleOf = p => Math.atan2(p.x, p.z) / DEG, outOf = p => Math.hypot(p.x, p.z);
/** The next point to walk to on the way from a to b, and whether to follow the ring there. */
export function nextStep(a, b) {
  if (flat(a, b) < 0.5 || clear(a, b)) return { to: b, round: false };
  // Past the mouth of the right bay, and on the right side of what stands in it: straight on
  const from = bay(a), goal = bay(b);
  if (outOf(b) > TIGHT + 0.1 && from.side === goal.side && from.at.x * goal.at.x > 0 && Math.abs(from.at.x) > 0.55) return { to: b, round: false };
  if (outOf(a) > TIGHT + 0.1) { const m = mouth(a); if (flat(a, m) > 0.35) return { to: m, round: false }; }
  if (outOf(b) > TIGHT + 0.1) { const m = mouth(b); return flat(a, m) > 0.3 ? { to: m, round: true } : { to: b, round: false }; }
  return { to: b, round: true };
}

/** Eight places along the walls, two in each bay, and eight close around the catapult. Clockwise. */
const WALL = [0, 1, 2, 3].flatMap(side => [-1.65, 1.65].map(x => yaw(V(x, 0, 4.1), side * 90)));
const CORE = Array.from({ length: 8 }, (_, k) => mul(ahead(22.5 + 45 * k), 2.6));

export const tacticRules = {   // guesses, tuned in tests/formations-odds.test.mjs
  spreadSeconds: 4,            // how long a wide circle takes at most before it closes in
  wallLeash: 2.6, wallLoosen: 0.8,      // metres from his place at which a defender goes for someone, and how much that grows for each idle second
  coreLeash: 2.4, coreLoosen: 0.8,
  flankSeconds: 6              // how long a man keeps going round at most
};

export class Tactics {
  constructor(boarding) { this.b = boarding; this.memory = new WeakMap(); }
  get rules() { return tacticRules; }
  planOf(m) { const p = (m.foe ? this.b.attacker : this.b.defender).plan?.of(m.f, m.foe ? 'attack' : 'defend'); return p && p.shape !== 'free' ? p : null; }

  /** Decides for everybody who is fighting. Sets target (whom), post (where to stand without one) and face. */
  think(dt) {
    for (const foe of [true, false]) {
      const men = this.b.standing(foe).filter(m => m.state === 'fight'), foes = this.b.standing(!foe).filter(t => t.state !== 'climb'), squads = new Map();
      for (const m of men) {
        m.post = null; m.outside = false; m.way = 0;
        if (m.helping && !foes.includes(m.helping)) m.helping = null;
        const plan = this.planOf(m);
        if (plan !== m.plan) { m.plan = plan; m.target = null; m.place = undefined; m.idle = m.going = 0; m.round = false; }
        if (m.helping) { m.target = m.helping; continue; }
        if (!plan || !foes.length && foe) { this.b.choose(m); continue; }   // on his own, or only men on the ground are left
        if (!squads.has(plan)) squads.set(plan, []);
        squads.get(plan).push(m);
      }
      for (const [plan, squad] of squads) {
        if (!this.memory.has(plan)) this.memory.set(plan, { focus: [], spread: 0 });
        for (const m of squad) if (!foes.includes(m.target)) m.target = null;
        this[plan.shape](squad, foes, plan, this.memory.get(plan), dt, foe);
      }
    }
  }
  get entry() { return this.b.sideOfThem; }
  /** Someone is still on the way over. */
  get coming() { return !this.b.retreat && this.b.men.some(o => o.foe && ['toBridge', 'hop', 'bridge'].includes(o.state)); }
  highest(foes, but = null) { return foes.filter(t => t !== but).reduce((a, t) => !a || t.f.number > a.f.number ? t : a, null); }
  named(foes, plan) { return plan.target && foes.find(t => t.f.number === plan.target) || this.highest(foes); }

  /** Gives each man of a squad one of eight places and keeps him to it. Fewer men stand just as evenly. */
  places(squad, list) {
    const loose = squad.filter(m => m.place === undefined);
    if (loose.length) {
      const n = squad.length, free = squad.map((_, k) => list[Math.floor(k * list.length / n)]);
      // Everyone takes the nearest place that is left, those who are closest first
      const pairs = squad.flatMap(m => free.map((p, k) => ({ m, k, d: flat(m.f.at, p) }))).sort((a, b) => a.d - b.d), done = new Set(), used = new Set();
      for (const { m, k } of pairs) if (!done.has(m) && !used.has(k)) { done.add(m); used.add(k); m.place = free[k]; }
    }
  }
  /** Holds a place, and takes on whoever comes near it or at him. */
  guard(m, foes, squad, dt, leash, loosen) {
    const on = t => squad.filter(o => o !== m && o.target === t).length, from = t => flat(m.post, t.f.at);
    if (!m.target) m.idle = foes.length ? (m.idle ?? 0) + dt : 0;
    const room = leash + loosen * m.idle;
    if (m.target && m.target.target !== m && from(m.target) > room + 1) m.target = null;
    if (m.target) return;
    const list = foes.filter(t => from(t) < room || t.target === m && flat(t.f.at, m.f.at) < 2.2);
    m.target = list.reduce((a, t) => !a || from(t) + on(t) < from(a) + on(a) ? t : a, null);
  }
  /** One man for each enemy. Only when every enemy has one do others join in, unless more are still coming. */
  pair(squad, foes, wait) {
    const on = t => squad.filter(o => o.target === t).length;
    for (const m of squad) {
      const alone = foes.filter(t => !on(t));
      if (m.target && on(m.target) > 1 && alone.length && flat(m.f.at, m.target.f.at) > this.b.rules.reach) m.target = null;
      if (m.target) continue;
      const list = alone.length ? alone : wait ? foes.filter(t => t.target === m) : foes, cost = t => 6 * on(t) + flat(m.f.at, t.f.at);
      m.target = list.reduce((a, t) => !a || cost(t) < cost(a) ? t : a, null);
    }
  }

  // ---------- the formations ----------
  circle(squad, foes, plan, memory, dt, foe) {
    this.places(squad, WALL);
    for (const m of squad) { m.post = m.place; m.face = angleOf(m.post) + 180; }
    if (!foe) { for (const m of squad) this.guard(m, foes, squad, dt, this.rules.wallLeash, this.rules.wallLoosen); return; }
    // First around them along the walls, then everyone closes in at once
    if (!memory.closing) {
      memory.spread += dt;
      if (!this.coming && (memory.spread > this.rules.spreadSeconds || squad.every(m => flat(m.f.at, m.post) < 0.5))) memory.closing = true;
      for (const m of squad) m.target = foes.find(t => t.target === m && flat(t.f.at, m.f.at) < 1.6) ?? null;
      if (!memory.closing) return;
    }
    for (const m of squad) m.outside = true;
    this.pair(squad, foes, false);
  }
  double(squad, foes, plan, memory, dt) {
    this.places(squad, CORE);
    for (const m of squad) { m.post = m.place; m.face = angleOf(m.post); this.guard(m, foes, squad, dt, this.rules.coreLeash, this.rules.coreLoosen); }
  }
  star(squad, foes, plan, memory, dt, foe) {
    if (!foe) for (const m of squad) if (m.wait !== undefined) { m.post = mul(ahead(m.wait), RING); m.face = this.entry; }
    this.pair(squad, foes, !foe && this.coming);
  }
  box(squad, foes, plan, memory, dt, foe) {
    // Halves stay as they are until one of them is empty
    const half = k => squad.filter(m => m.half === k);
    if (squad.some(m => m.half === undefined || m.halfOf !== plan) || squad.length > 1 && (!half(0).length || !half(1).length))
      [...squad].sort((a, b) => a.f.number - b.f.number).forEach((m, i) => { m.half = i < squad.length / 2 ? 0 : 1; m.halfOf = plan; });
    for (const k of [0, 1]) {
      const men = half(k), other = memory.focus[1 - k];
      if (!foe) men.forEach((m, i) => { m.post = mul(ahead(this.entry + (k ? 1 : -1) * (85 + 17 * i)), RING); m.face = this.entry; });
      if (!foes.includes(memory.focus[k])) {
        const left = foes.filter(t => t !== other || foes.length === 1);
        memory.focus[k] = !men.length ? null : foe ? k === 0 ? this.named(left, plan) : this.highest(left)
          : left.reduce((a, t) => !a || flat(t.f.at, men[0].f.at) < flat(a.f.at, men[0].f.at) ? t : a, null);
      }
      for (const m of men) m.target = memory.focus[k];
    }
  }
  focus(squad, foes, plan) { const t = this.named(foes, plan); for (const m of squad) m.target = t; }
  flank(squad, foes, plan, memory, dt) {
    const t = this.named(foes, plan);
    for (const m of squad) {
      m.target = t;
      if (m.round) continue;
      // Seen from the plank, going left is clockwise round the deck
      const way = -plan.side, gap = ((way * (angleOf(t.f.at) - angleOf(m.f.at))) % 360 + 360) % 360;
      m.going = (m.going ?? 0) + dt;
      if (gap < 40 || m.going > this.rules.flankSeconds) m.round = true; else m.way = way;
    }
  }

  // ---------- getting there ----------
  /** One step towards a place. True once he is there. */
  step(m, goal, face, speed, dt) {
    const { to, round } = nextStep(m.f.at, goal);
    return this.b.go(m, to, face, speed, dt, round) && to === goal;
  }
  /** Closes in on an enemy and takes a free spot around him. */
  approach(m, t, dt) {
    const a = m.f.at, b = t.f.at, d = flat(a, b), { reach } = this.b.rules, face = Math.atan2(b.x - a.x, b.z - a.z) / DEG;
    if (m.way) {
      m.closing = true;
      const on = mul(ahead(angleOf(a) + m.way * 50), RING);
      return this.step(m, on, face, 3.8, dt);
    }
    if (d <= reach && !(m.closing && d > reach - 0.12)) { m.closing = false; this.b.stay(m, dt, t); return; }
    m.closing = true; m.look = (m.look ?? 0) - dt;
    if (m.look <= 0 || m.spotBy !== t) {
      m.look = 0.3; m.spotBy = t;
      const friends = this.b.standing(m.foe).filter(o => o !== m);
      let best = null, least = Infinity;
      for (let k = 0; k < 12; k++) {
        const way = mul(ahead(k * 30), 0.98), p = V(b.x + way.x, 0, b.z + way.z);
        if (!isFloor(p)) continue;
        let cost = flat(a, p) + (clear(a, p) ? 0 : 1);
        for (const o of friends) { if (flat(o.f.at, p) < 0.6) cost += 2; if (o.target === t && o.spot && flat(o.spot, p) < 0.6) cost += 2; }
        if (m.outside && outOf(p) < outOf(b)) cost += 1.5;
        if (cost < least) { least = cost; best = way; }
      }
      m.near = best;
    }
    m.spot = m.near ? V(b.x + m.near.x, 0, b.z + m.near.z) : b;
    this.step(m, m.spot, face, 3.4, m.near ? dt : Math.min(dt, Math.max(0, d - 0.95) / 3.4));
  }
}
