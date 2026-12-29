// Boarding: one crew cranks up a plank, runs over it and fights the other crew with swords, until it falls back or time runs out.
// Both towers stand still at the same height meanwhile. Everyone is measured from the deck of the tower they stand on,
// so a man changes from one deck's measures to the other's at the top of his own wall.
import { V, add, sub, mul, lerp, yaw, ahead, clamp, clamp01, smooth, wrap, DEG } from './vec.js';
import { stance, blend } from './knight.js';
import { CELL } from './game.js';
import { boardingRules } from './rules.js';

/** Where things are on a deck. Out is the distance from the deck's centre towards a side, along runs clockwise. */
export const deckPlan = {
  plankLength: 9.6, plankWidth: 1.1, plankThick: 0.15, plankOut: 5.62, plankTop: 1.0, lift: 0.16,   // lies just above the battlements when down
  crankOut: 4.7, crankAlong: 1.5, crankHeight: 0.85, crankGrip: 0.2,
  ring: 2.78, foot: V(-1.65, 0, 4.4), wallOut: 5.2,
  hatchSide: 270, hatchNear: 2.9, hatchFar: 4.05, hatchHalf: 0.7, cageDeep: 2.5,
  cell: [V(-0.75, -2.5, 3.6), V(0.75, -2.5, 3.6), V(-0.75, -2.5, 2.75), V(0.75, -2.5, 2.75)]
};
const D = deckPlan, WALK = D.plankTop + D.lift, UP_AND_OVER = 0.55;
/** A point of one side of the deck. x runs along the side, z outward. */
export const onSide = (side, p) => yaw(p, side * 90);

/** What one swing at an opponent comes to: 'hit', 'evade', 'block' or 'parry'. A parry is a block with a blow back that always hits. */
export function swing(rnd, r = boardingRules) {
  if (rnd() >= r.failShare) return 'hit';
  if (rnd() < r.evadeShare) return 'evade';
  return rnd() < r.parryShare ? 'parry' : 'block';
}

const REST = V(0.1, -0.75, 0.6), GUARD = V(-0.15, 0.8, 0.6), HIGH = V(0.1, 0.75, -0.65), DOWN = V(-0.25, -0.1, 1), ACROSS = V(-1, 0.25, 0.2);
const guard = breath => stance({ lean: 9, crouch: 0.07 + 0.01 * breath, headPitch: 2, handL: V(-0.3, 0.98, 0.24), handR: V(0.2, 1.05 + 0.02 * breath, 0.4) });
const wound = stance({ lean: -4, crouch: 0.04, twist: 25, headYaw: -10, handL: V(-0.32, 1.05, 0.3), handR: V(0.33, 1.6, -0.05) });
const struck = stance({ lean: 24, crouch: 0.1, twist: -18, handL: V(-0.36, 0.95, -0.05), handR: V(0.02, 1.1, 0.62) });
const dodge = side => stance({ lean: -20, crouch: 0.16, twist: 30 * side, headPitch: -6, handL: V(-0.42, 1.0, 0.18), handR: V(0.42, 0.95, 0.18) });
const shield = stance({ lean: 2, crouch: 0.12, headPitch: 6, handL: V(-0.3, 1.2, 0.3), handR: V(0.24, 1.42, 0.42) });
const LOOKS = { swing: 0.9, riposte: 0.6, evade: 0.55, block: 0.6 };
export const IMPACT = { swing: 0.42, riposte: 0.28 };

export class Boarding {
  /**
   * attacker and defender are { sim, player }. side and theirSide (0 front, 1 right, 2 back, 3 left) are the sides that face each other.
   * tell(event, man) hears about: 'crank', 'fall', 'down', 'help', 'dead', 'freed', 'home', 'taken', 'stowed'.
   */
  constructor({ attacker, defender, side, theirSide, rnd = Math.random, rules = boardingRules, tell = () => {} }) {
    Object.assign(this, { attacker, defender, side, theirSide, rnd, rules, tell });
    this.phase = 'crank'; this.time = 0; this.raised = 0; this.tipped = 0; this.crankAngle = 0; this.hatch = 0; this.freeing = 0;
    this.retreat = this.late = false; this.sinceHop = 9; this.clock = 0;
    const man = (tower, foe) => (f, i) => ({ sim: tower.sim, i, f, foe, state: 'home', act: null, target: null, helping: null, cool: 0.5 + rnd(), help: 0, t: 0 });
    this.men = [...attacker.sim.figures.map(man(attacker, true)), ...defender.sim.figures.map(man(defender, false))];
    this.turn = wrap(theirSide * 90 + 180 - side * 90); this.apart = mul(ahead(side * 90), CELL);
    for (const m of this.men) if (m.foe && m.f.state === 'up') this.take(m, 'ready');
  }
  get over() { return this.phase === 'done'; }
  /** Attackers who are not on their own tower. */
  get abroad() { return this.men.filter(m => m.foe && m.f.aboard && m.f.state === 'away'); }
  get sideOfThem() { return this.theirSide * 90; }

  // ---------- orders ----------
  fallBack() {
    if (this.retreat || this.phase === 'stow' || this.over) return;
    this.retreat = true;
    for (const m of this.men) if (m.foe) this.turnBack(m);
  }
  turnBack(m) {
    if (['ready', 'toBridge'].includes(m.state)) this.release(m);
    else if (['fight', 'free', 'climb'].includes(m.state)) { m.target = m.helping = null; if (m.state !== 'climb') m.state = 'leave'; }   // a man half out of the cage climbs on first
  }
  /** The clock has run out: whoever is still on the other deck is captured. Those on the plank make it home. */
  timeUp() {
    if (this.late) return;
    this.late = this.retreat = true;
    for (const m of this.men) {
      if (!m.foe || m.f.state !== 'away') continue;
      if (m.state === 'climb') { m.f.state = 'captured'; m.f.at = yaw(D.cell[m.f.slot], D.hatchSide); m.state = 'taken'; }
      else if (['fight', 'free', 'leave'].includes(m.state)) { m.state = 'surrender'; m.target = m.act = null; m.f.arrived = false; m.t = 0; }
      else this.turnBack(m);
    }
  }

  // ---------- one figure ----------
  take(m, state) { m.f.state = 'away'; m.f.doing = 'board'; m.f.arrived = false; m.state = state; m.t = 0; }
  release(m) { Object.assign(m.f, { state: 'up', arrived: false, doing: 'idle', sword: false }); m.state = 'home'; m.act = m.target = null; }
  /** Between the two decks' measures. */
  cross(m, aboard) {
    const f = m.f, turn = aboard ? this.turn : -this.turn;
    f.at = aboard ? yaw(sub(f.at, this.apart), turn) : add(yaw(f.at, turn), this.apart);
    f.yaw = wrap(f.yaw + turn); f.way = yaw(f.way, turn); f.aboard = aboard;
  }
  go(m, goal, face, speed, dt, round = false) { m.f.arrived = false; m.sim.walk(m.f, goal, face, speed, dt, round); return m.f.arrived; }
  jump(m, to, homeward, then) { Object.assign(m, { state: 'hop', from: m.f.at, to, homeward, then, t: 0 }); }
  onDeck(m) { return m.f.state === 'away' && ['fight', 'free', 'leave', 'climb'].includes(m.state) && (!m.foe || m.f.aboard); }
  standing(foe) { return this.men.filter(m => m.foe === foe && this.onDeck(m)); }
  /** Those lying on the deck, who can't defend themselves. */
  helpless() { return this.men.filter(m => !m.foe && (m.f.state === 'down' || m.f.state === 'rising')); }

  // ---------- every frame ----------
  tick(dt) {
    if (this.over) return;
    this.dt = dt; this.time += dt; this.clock += dt; this.sinceHop += dt;
    const step = { crank: 'cranking', fall: 'falling', fight: 'fighting', stow: 'stowing' }[this.phase];
    this[step](dt);
    for (const m of this.men) if (m.f.state === 'away') this.pose(m, dt);
  }
  to(phase) { this.phase = phase; this.time = 0; }

  cranking(dt) {
    const post = onSide(this.side, V(D.crankAlong, 0, D.crankOut - 0.55)), ready = this.men.filter(m => m.state === 'ready');
    if (!ready.length || this.retreat) { for (const m of ready) this.release(m); this.to('stow'); return; }
    if (!this.cranker || this.cranker.state !== 'ready') { const far = m => Math.hypot(m.f.at.x - post.x, m.f.at.z - post.z); this.cranker = ready.reduce((a, b) => far(b) < far(a) ? b : a); this.tell('crank', this.cranker); }
    this.gather(ready, dt, post);
    if (!this.cranker.f.arrived) return;
    this.crankAngle += 540 * dt; this.raised = Math.min(1, this.raised + dt / this.rules.crankSeconds);
    if (this.raised === 1) { this.to('fall'); this.tell('fall'); }
  }
  gather(ready, dt, post = null) {
    let n = 0;
    for (const m of ready) {
      if (m === this.cranker && post) { this.go(m, post, this.side * 90, 3.8, dt, true); continue; }
      const a = this.side * 90 + [-32, -8, 14, 34][n++]; this.go(m, mul(ahead(a), D.ring), this.side * 90, 3.8, dt, true);
    }
  }
  falling(dt) {
    const t = this.time / this.rules.fallSeconds;
    // Slow to start, then a thud and a small bounce
    this.tipped = t < 1 ? t ** 3 : 1 - 0.035 * Math.abs(Math.sin((t - 1) * 7)) * Math.max(0, 1 - (t - 1) * 1.4);
    if (t >= 1 && !this.landed) { this.landed = true; this.tell('down'); }
    for (const m of this.men) if (m.state === 'ready') m.f.sword = true;
    this.gather(this.men.filter(m => m.state === 'ready'), dt);
    if (t < 1.25) return;
    this.tipped = 1;
    for (const m of this.men) if (m.state === 'ready') { m.state = 'toBridge'; m.f.arrived = false; }
    // Any mates in their cage get a visit from the first man over
    this.captives = this.men.filter(m => m.foe && m.f.state === 'captured');
    this.to('fight');
  }
  stowing(dt) {
    this.tipped = Math.max(0, this.tipped - dt / 1.2); this.hatch = Math.max(0, this.hatch - dt * 2);
    if (this.tipped === 0) { this.raised = Math.max(0, this.raised - dt / 1.2); this.crankAngle -= 900 * dt; }
    if (this.raised > 0 || this.tipped > 0 || this.hatch > 0) return;
    for (const m of this.men) if (m.f.state === 'away' && !m.f.aboard) this.release(m);
    this.to('done'); this.tell('stowed');
  }

  fighting(dt) {
    let n = 0;
    for (const m of this.men) {
      if (m.f.state === 'away') this[m.state]?.(m, dt);
      // Defenders join in as soon as they are on their feet
      else if (!m.foe && m.f.state === 'up') { this.take(m, 'fight'); m.f.sword = true; m.wait = this.sideOfThem + [-40, 40, -105, 105][n]; }
      if (!m.foe) n++;
      m.help = Math.max(0, m.help - dt); m.f.help = m.help > 0;
    }
    this.push(dt);
    this.exchange(dt);
    this.hatch = clamp01(this.hatch + (this.freeing >= this.rules.freeSeconds || this.taking ? dt : -dt) * 2);
    this.taking = this.men.some(m => m.state === 'surrender');
    if (this.men.some(m => m.foe && m.f.state === 'away')) return;
    // Nobody is left out there
    for (const m of this.men) if (!m.foe && m.f.state === 'away') this.release(m);
    this.to('stow');
  }
  // ---- One method for each thing an attacker can be doing ----
  toBridge(m, dt) {
    if (this.go(m, onSide(this.side, D.foot), this.side * 90, 3.8, dt, true) && this.sinceHop > 0.55) { this.sinceHop = 0; this.jump(m, onSide(this.side, V(0, WALK, D.wallOut)), false, 'bridge'); }
  }
  bridge(m, dt) {
    const far = this.retreat ? CELL - D.wallOut : D.wallOut, goal = onSide(this.theirSide, V(0, WALK, far));
    if (!this.go(m, goal, this.sideOfThem + (this.retreat ? 0 : 180), 4.2, dt)) return;
    if (this.retreat) { this.cross(m, false); this.jump(m, onSide(this.side, D.foot), true, 'back'); }
    else this.jump(m, onSide(this.theirSide, D.foot), false, 'arrive');
  }
  arrive(m) { m.state = this.late ? 'surrender' : this.retreat ? 'leave' : 'fight'; m.f.arrived = false; }
  back(m) { this.release(m); this.tell('home', m); }
  leave(m, dt) {
    if (m.act && m.act.kind !== 'swing') return;
    m.act = null;
    if (this.go(m, onSide(this.theirSide, D.foot), this.sideOfThem, 3.8, dt, true) && this.sinceHop > 0.45) { this.sinceHop = 0; this.jump(m, onSide(this.theirSide, V(0, WALK, D.wallOut)), true, 'bridge'); }
  }
  free(m, dt) {
    // He keeps at it while they swing at him
    const post = mul(ahead(D.hatchSide), D.ring - 0.1);
    if (!this.go(m, post, D.hatchSide, 3.8, dt, true) && Math.hypot(m.f.at.x - post.x, m.f.at.z - post.z) > 0.5) return;
    this.freeing += dt;
    if (this.freeing < this.rules.freeSeconds) return;
    this.captives.forEach((c, k) => { this.take(c, 'climb'); c.t = -0.7 * k; c.from = c.f.at; c.to = yaw(V(k % 2 ? 1.0 : -1.0, 0, D.ring), D.hatchSide); });
    this.captives = []; m.state = 'fight'; m.f.arrived = false; this.tell('freed', m);
  }
  climb(m, dt) {
    if (this.hatch < 1) return;
    m.t += dt;
    const t = clamp01(m.t / 1.4), mouth = yaw(V(0, 0, (D.hatchNear + D.hatchFar) / 2), D.hatchSide);
    m.f.at = t < 0.6 ? { ...lerp(m.from, mouth, smooth(t / 0.3)), y: -D.cageDeep * (1 - smooth(t / 0.6)) } : lerp(mouth, m.to, smooth((t - 0.6) / 0.4));
    if (t === 1) { m.f.sword = true; m.f.freed = true; this.arrive(m); }
  }
  surrender(m, dt) {
    m.f.sword = false;
    if (!m.down) { if (this.go(m, mul(ahead(D.hatchSide), D.ring), D.hatchSide, 3.2, dt, true) && this.hatch === 1) { m.down = true; m.t = 0; m.from = m.f.at; m.f.slot = this.slot(); } return; }
    m.t += dt;
    const t = clamp01(m.t / 1.2), cell = yaw(D.cell[m.f.slot], D.hatchSide), mouth = yaw(V(0, 0, (D.hatchNear + D.hatchFar) / 2), D.hatchSide);
    m.f.at = t < 0.3 ? lerp(m.from, mouth, t / 0.3) : { ...lerp(mouth, cell, smooth((t - 0.6) / 0.4)), y: -D.cageDeep * smooth((t - 0.3) / 0.5) };
    if (t === 1) { m.f.at = cell; m.f.state = 'captured'; m.f.arrived = true; m.state = 'taken'; m.down = false; this.tell('taken', m); }
  }
  slot() { const used = this.attacker.sim.figures.filter(f => f.slot !== undefined && (f.state === 'captured' || f.state === 'away' && f.slot >= 0)).map(f => f.slot); return [0, 1, 2, 3].find(k => !used.includes(k)) ?? 0; }

  /** Fighting men look for someone to fight and close in. */
  fight(m, dt) {
    if (m.foe && this.captives?.length && !this.retreat && !this.men.some(o => o.state === 'free')) { m.state = 'free'; m.target = m.helping = null; return; }
    this.choose(m);
    const t = m.target;
    if (!t) {
      if (!m.foe && m.wait !== undefined) this.go(m, mul(ahead(m.wait), D.ring), this.sideOfThem, 3.4, dt, true);
      else this.stay(m, dt);
      return;
    }
    if (m.act) { this.stay(m, dt, t); return; }
    // Defenders hold their places while somebody is still on the way to them, which spreads the fight round the deck
    const coming = t.target === m || this.men.some(o => o.foe && ['toBridge', 'hop', 'bridge'].includes(o.state) && !this.retreat);
    if (!m.foe && !m.helping && m.wait !== undefined && coming && Math.hypot(m.f.at.x - t.f.at.x, m.f.at.z - t.f.at.z) > 1.9) { this.go(m, mul(ahead(m.wait), D.ring), this.sideOfThem, 3.4, dt, true); return; }
    const a = m.f.at, b = t.f.at, d = Math.hypot(a.x - b.x, a.z - b.z);
    if (d <= this.rules.reach && !(m.closing && d > this.rules.reach - 0.12)) { m.closing = false; this.stay(m, dt, t); return; }
    m.closing = true;
    const mine = Math.atan2(a.x, a.z) / DEG, theirs = Math.atan2(b.x, b.z) / DEG, taken = this.men.find(o => o !== m && o.target === t && this.onDeck(o) && Math.hypot(o.f.at.x - b.x, o.f.at.z - b.z) < 1.4);
    // A helper comes from the other side
    const way = taken ? -Math.sign(wrap(Math.atan2(taken.f.at.x, taken.f.at.z) / DEG - theirs)) || 1 : Math.sign(wrap(mine - theirs)) || 1;
    const r = clamp(Math.hypot(b.x, b.z), 2.6, 3), goal = taken || d > 2.2 ? mul(ahead(theirs + way * 1 / r / DEG), r) : b;
    this.go(m, goal, Math.atan2(b.x - a.x, b.z - a.z) / DEG, 3.4, Math.min(dt, Math.max(0, d - 0.95) / 3.4), true);
  }
  stay(m, dt, t = null) {
    const f = m.f, face = t ? Math.atan2(t.f.at.x - f.at.x, t.f.at.z - f.at.z) / DEG : this.sideOfThem;
    this.go(m, f.at, face, 1, dt);
  }
  choose(m) {
    const fits = t => t && t.f.state !== 'dead' && (this.onDeck(t) || !t.foe && m.foe && this.helpless().includes(t));
    if (m.helping && !fits(m.helping)) m.helping = null;
    if (fits(m.target) && (this.onDeck(m.target) || !this.standing(!m.foe).length)) return;
    m.target = null;
    const list = this.standing(!m.foe).filter(t => t.state !== 'climb'), at = t => this.men.filter(o => o.target === t).length;
    if (!list.length) { if (m.foe) m.target = this.helpless()[0] ?? null; return; }
    // Whoever comes at you comes first. Otherwise it is chance, though not everyone jumps on the same man.
    const coming = list.filter(t => t.target === m);
    if (coming.length) { m.target = coming[Math.floor(this.rnd() * coming.length)]; return; }
    const weights = list.map(t => 1 / (1 + 2 * at(t))); let pick = this.rnd() * weights.reduce((x, y) => x + y, 0);
    m.target = list.find((_, k) => (pick -= weights[k]) <= 0) ?? list[0];
  }
  /** Nobody stands inside another or walks into the catapult. */
  push(dt) {
    const list = this.men.filter(m => this.onDeck(m) && m.state !== 'climb');
    for (let i = 0; i < list.length; i++) for (let j = 0; j < i; j++) {
      const a = list[i].f, b = list[j].f, x = a.at.x - b.at.x, z = a.at.z - b.at.z, d = Math.hypot(x, z), near = 0.72;
      if (d >= near) continue;
      const s = Math.min((near - d) / 2, 2 * dt), ux = d > 0.01 ? x / d : 1, uz = d > 0.01 ? z / d : 0;
      a.at = this.keep(a.at, V(a.at.x + ux * s, 0, a.at.z + uz * s)); b.at = this.keep(b.at, V(b.at.x - ux * s, 0, b.at.z - uz * s));
    }
  }
  keep(was, p) {
    // Platforms stand on the diagonals, so there is less room there
    const r = Math.hypot(p.x, p.z), before = Math.hypot(was.x, was.z), off = Math.abs(wrap(4 * Math.atan2(p.x, p.z) / DEG)) / 4, most = off > 25 ? 2.95 : 3.6;
    const to = clamp(r, Math.min(before, 2.55), Math.max(before, most));
    return r > 0.01 ? V(p.x * to / r, 0, p.z * to / r) : was;
  }

  // ---------- swords ----------
  exchange(dt) {
    for (const m of this.men) {
      if (m.f.state !== 'away') { m.act = null; continue; }
      if (m.act) {
        const a = m.act; a.t += dt;
        if (!a.done && a.t >= (IMPACT[a.kind] ?? Infinity)) { a.done = true; this.land(m, a); }
        if (m.act === a && a.t >= LOOKS[a.kind]) m.act = null;
        continue;
      }
      if (m.state !== 'fight' || !m.target) continue;
      m.cool -= dt;
      const t = m.target, d = Math.hypot(m.f.at.x - t.f.at.x, m.f.at.z - t.f.at.z);
      if (m.cool > 0 || d > this.rules.reach + 0.1 || t.act || t.f.state === 'dead') continue;
      m.cool = this.rules.restSeconds * (0.5 + this.rnd());
      const result = this.onDeck(t) ? swing(this.rnd, this.rules) : 'hit';
      m.act = { kind: 'swing', t: 0, at: t, result, done: false };
      this.swings = (this.swings ?? 0) + 1;
      // The one who is swung at has no time to swing as well
      if (t.f.state === 'away' && t.state !== 'leave') t.act = { kind: result === 'hit' ? 'block' : result === 'evade' ? 'evade' : 'block', t: result === 'hit' ? -0.42 : -0.15, late: result === 'hit', side: this.rnd() < 0.5 ? -1 : 1 };
    }
  }
  land(m, a) {
    const t = a.at;
    if (t.f.state === 'dead' || t.f.state === 'captured') return;
    if (a.kind === 'riposte' || a.result === 'hit') { this.hurt(t, m); return; }
    if (a.result === 'parry') { t.act = { kind: 'riposte', t: 0, at: m, done: false }; m.act = { kind: 'block', t: -0.28, late: true }; }
  }
  hurt(m, by) {
    const f = m.f;
    f.health--; this.hits = (this.hits ?? 0) + 1;
    if (f.health <= 0) { this.die(m, by); return; }
    f.stagger = 0.8;
    if (f.health > 1 || !this.onDeck(m)) return;
    m.help = 2.5; this.tell('help', m);
    let best = null, least = this.rules.helpWithin;
    for (const o of this.standing(m.foe)) {
      const d = Math.hypot(o.f.at.x - f.at.x, o.f.at.z - f.at.z);
      if (o !== m && o.state === 'fight' && !o.helping && o.f.health > 1 && d < least) { best = o; least = d; }
    }
    if (best) { best.target = best.helping = by; best.f.arrived = false; }
  }
  die(m, by) {
    const f = m.f, from = sub(f.at, by.f.at), d = Math.hypot(from.x, from.z) || 1;
    m.sim.goLimp(f, V(from.x / d * 2.2, 1.2, from.z / d * 2.2));
    f.deck = this.defender.sim.deck; f.state = 'dead'; f.sword = f.help = f.dazed = f.dazedJustNow = false; m.state = 'dead'; m.act = m.target = null; m.help = 0;
    this.tell('dead', m);
  }

  // ---------- how it looks ----------
  pose(m, dt) {
    const f = m.f, sim = m.sim, a = m.act, walking = sim.standing(f, m.i);
    if (m.state === 'hop') {
      m.t = Math.min(1, m.t + dt / UP_AND_OVER);
      f.at = add(lerp(m.from, m.to, m.t), V(0, 0.45 * 4 * m.t * (1 - m.t) * (m.to.y > m.from.y ? 0.6 : 0.4), 0)); f.pace = 0;
      const to = sub(m.to, m.from); f.yaw = wrap(f.yaw + wrap(Math.atan2(to.x, to.z) / DEG - f.yaw) * Math.min(1, dt * 14));
      this.look(m, stance({ lean: 22, crouch: 0.2 * Math.sin(m.t * Math.PI) + 0.04, handL: V(-0.4, 1.1, 0.3), handR: V(0.4, 1.1, 0.25) }), 'hop', GUARD, dt);
      if (m.t < 1) return;
      const then = m.then;
      if (then === 'bridge') { if (!m.homeward) this.cross(m, true); m.state = 'bridge'; f.arrived = false; }
      else this[then](m);
      return;
    }
    if (m.state === 'surrender') { this.look(m, { ...walking, handL: V(-0.3, 1.75, 0.08), handR: V(0.3, 1.75, 0.08) }, 'surrender', REST, dt); return; }
    if (m.state === 'free' && f.arrived) { this.look(m, stance({ lean: 48, crouch: 0.3, headPitch: 25, handL: V(-0.15, 0.4, 0.6), handR: V(0.15, 0.4, 0.6) }), 'free', REST, dt); return; }
    if (m === this.cranker && this.phase === 'crank' && f.arrived) {
      const c = this.crankAngle * DEG, hand = x => yaw(sub(onSide(this.side, V(x, D.crankHeight + D.crankGrip * Math.cos(c), D.crankOut + D.crankGrip * Math.sin(c))), f.at), -f.yaw);
      this.look(m, stance({ lean: 27 + 5 * Math.sin(c), crouch: 0.12 - 0.05 * Math.cos(c), headPitch: 12, handL: hand(D.crankAlong - 0.1), handR: hand(D.crankAlong + 0.12) }), 'board crank', REST, dt); return;
    }
    if (a && a.t >= 0 && !a.late) {
      const t = a.t;
      if (a.kind === 'evade') { const k = Math.sin(clamp01(t / LOOKS.evade) * Math.PI); this.look(m, blend(guard(0), dodge(a.side), k), 'evade', GUARD, dt); return; }
      if (a.kind === 'block') { this.look(m, shield, 'shield', ACROSS, dt); return; }
      const hit = IMPACT[a.kind], up = smooth(t / (hit * 0.6)), down = smooth((t - hit * 0.65) / (hit * 0.35)), rest = smooth((t - hit - 0.12) / 0.3);
      this.look(m, blend(blend(blend(guard(0), wound, up), struck, down), guard(0), rest), 'swing', t < hit * 0.65 ? HIGH : rest < 0.5 ? DOWN : GUARD, dt, 30); return;
    }
    const near = this.phase === 'fight' && this.onDeck(m) && m.state === 'fight' && f.pace < 1.2;
    if (near) this.look(m, m.foe && !m.target && !this.standing(false).length ? { ...walking, handR: V(0.3, 1.85, 0.1) } : guard(Math.sin(this.clock * 3 + m.i)), 'guard', GUARD, dt);
    else this.look(m, f.sword ? { ...walking, lean: walking.lean + 4, handR: V(0.34, 1.0, 0.3) } : walking, f.sword ? 'run' : 0, f.sword ? GUARD : REST, dt);
  }
  look(m, s, kind, blade, dt, quick = 14) {
    m.f.blade = lerp(m.f.blade, blade, 1 - Math.exp(-dt * quick));
    m.sim.show(m.f, s, kind, dt);
  }
}
