// The wall stones of both towers, and everything that has come loose: stones, crumbs, dust and spent boulders.
// Loose pieces are real rigid bodies against the ground and the floors of a tower, but not against each other, which keeps it light.
import * as THREE from 'three';
import { V, add, sub, mul, mad, dot, cross, len, len2, norm, rot, qmul, qnorm, Q, clamp, clamp01 } from '../core/vec.js';
import { groundHeight, groundNormal, octagon } from '../core/land.js';
import { damageRules, SIZES } from '../core/rules.js';
import { T } from '../core/tower.js';
import { yaw } from '../core/vec.js';
import { Shape, Places, toon } from './mesh.js';
import { boulder } from './parts.js';

const COLORS = [[0x55736F, 0x4C6966, 0x5C7A75], [0xD8CDB0, 0xCFC3A4, 0xE0D6BB], [0xD8CDB0, 0xCFC3A4, 0xE0D6BB], [0xC9BB98, 0xD3C6A5, 0xBFB08C]];
const BRASS = 0xD79A35, WINDOW = 0x33424A, CRUMBS = 60, DUST = 40, BOULDERS = 4, G = 9.81;
const rnd = (a, b) => a + Math.random() * (b - a), inBall = () => { let p; do p = V(rnd(-1, 1), rnd(-1, 1), rnd(-1, 1)); while (len2(p) > 1); return p; };
const m4 = new THREE.Matrix4(), one = new THREE.Vector3(1, 1, 1), size3 = new THREE.Vector3(), tp = new THREE.Vector3(), tq = new THREE.Quaternion();

function stoneShape(s, stone) {
  const c = stone.corners, ring = [0, 1, 3, 2];
  s.solid(COLORS[stone.floor][stone.shade % 3], true, ring.map(i => c[i]), ring.map(i => c[i + 4]));
  const plate = (color, y0, y1, out, x0 = 0, x1 = 1, outline = true) => {
    // On the outer face, given as shares of its height and width
    const at = (x, y, o) => { const low = add(c[2], mul(sub(c[3], c[2]), x)), high = add(c[6], mul(sub(c[7], c[6]), x)); return mad(add(low, mul(sub(high, low), y)), stone.out, o); };
    s.solid(color, outline, [at(x0, y0, -0.05), at(x1, y0, -0.05), at(x1, y0, out), at(x0, y0, out)], [at(x0, y1, -0.05), at(x1, y1, -0.05), at(x1, y1, out), at(x0, y1, out)]);
  };
  if (stone.floor === 0 && stone.row === 0) plate(BRASS, 0, 0.28, 0.1);
  if (stone.floor === 0 && stone.row === 2) plate(BRASS, 0.8, 1, 0.1);
  if (stone.floor > 0 && stone.floor < 3 && stone.row === 2 && stone.side % 2 === 0 && Math.abs(dot(stone.center, stone.along)) < 0.1 && !(stone.side === 0 && stone.floor === 2)) {
    plate(BRASS, 0.02, 0.98, 0.05, 0.22, 0.78); plate(WINDOW, 0.1, 0.92, 0.07, 0.3, 0.7, false);
  }
}

export class Rubble {
  /** towers: [{ walls, nodes }], in player order. */
  constructor(field, towers) {
    this.field = field; this.towers = towers; this.bodies = []; this.sleeping = []; this.wrecks = []; this.puffs = [];
    this.stoneCount = towers[0].walls.stones.length;
    const s = new Shape();
    towers.forEach((t, i) => t.walls.stones.forEach(st => { st.place = i * this.stoneCount + st.index; st.mode = 'wall'; stoneShape(s.for(st.place), st); }));
    this.crumb0 = towers.length * this.stoneCount; this.dust0 = this.crumb0 + CRUMBS; this.boulder0 = this.dust0 + DUST;
    for (let i = 0; i < CRUMBS; i++) s.for(this.crumb0 + i).box(COLORS[1][i % 3], V(), V(1, 1, 1));
    for (let i = 0; i < DUST; i++) s.for(this.dust0 + i).ball(0xF6F0E0, V(), 1, 7, 0, 4);
    for (let i = 0; i < BOULDERS; i++) boulder(s.for(this.boulder0 + i));
    this.places = new Places(this.boulder0 + BOULDERS); this.mesh = toon(s, this.places);
    this.nextCrumb = this.nextDust = this.nextBoulder = 0; this.last = towers.map(() => new Float32Array(16)); this.dirty = true;
  }

  // ---------- hits ----------
  /** Plays a hit that core/land.js has already taken out of the walls. */
  strike(player, hit, result) {
    const t = this.towers[player], turn = v => rot(v, t.quat), n = turn(result.normal), slide = turn(result.slide), speed = len(hit.velocity), k = SIZES.indexOf(hit.size);
    const reach = 1 + damageRules.crush[hit.size] * 3;
    for (const b of result.broken) {
      const s = b.stone;
      if (b.unsupported) { this.loosen(t, s, mul(turn(s.out), 1.4), 0.5); continue; }
      const push = speed * (0.1 + 0.1 * k) / (1 + b.distance / reach), side = Math.random() < 0.62 ? 1 : -0.8;   // most fly out, some fall inside
      const v = add(add(mul(n, side * (rnd(1.5, 3) + push * result.squareness * 0.6)), mul(slide, push * 1.5)), V(rnd(-1, 1), rnd(0, 2.5), rnd(-1, 1)));
      if (b.crushed) this.crush(t, s, v); else this.loosen(t, s, v, 5);
    }
    this.dust(hit.point, 4 + k * 3, 0.5 + damageRules.crush[hit.size]);
    if (result.collapsed >= 0) this.collapse(t, result.collapsed);
    const through = result.squareness > 0.6 && result.broken.length > 0;
    return add(mul(slide, speed * 0.6), mul(n, speed * result.squareness * (through ? -0.32 : 0.25)));
  }
  /** Stones that repair has put back. */
  putBack(stones) {
    const back = new Set(stones);
    const keep = b => !back.has(b.stone);
    this.bodies = this.bodies.filter(keep); this.sleeping = this.sleeping.filter(keep);
    for (const s of stones) s.mode = 'wall';
    this.dirty = true;
  }
  world(t, p) { return add(rot(p, t.quat), t.at); }
  body(o) {
    const reach = Math.max(...o.corners.map(len));
    const b = { q: Q(), v: V(), w: V(), still: 0, life: Infinity, scale: 1, ...o, reach, spin: 18 / (4 * reach * reach) };
    this.bodies.push(b); return b;
  }
  loosen(t, s, v, spin) {
    if (s.mode === 'loose' || s.mode === 'gone') return;
    const w = s.mode === 'wreck' ? t.wreck : null;
    s.mode = 'loose';
    this.body({ stone: s, place: s.place, tower: t, corners: s.corners, p: w ? add(w.p, rot(sub(s.center, w.pivot), w.q)) : this.world(t, s.center), q: { ...(w ? w.q : t.quat) }, v, w: mul(inBall(), spin), leaving: Math.sign(dot(v, w ? rot(s.out, w.q) : rot(s.out, t.quat))) || 1 });
  }
  crush(t, s, v) {
    const at = this.world(t, s.center);
    s.mode = 'gone'; this.places.hide(s.place);
    for (let i = 0; i < 3; i++) {
      const k = this.nextCrumb++ % CRUMBS, h = rnd(0.12, 0.3), place = this.crumb0 + k;
      this.bodies = this.bodies.filter(b => b.place !== place); this.sleeping = this.sleeping.filter(b => b.place !== place);
      this.body({ place, scale: h * 2, corners: [-h, h].flatMap(x => [-h, h].flatMap(y => [-h, h].map(z => V(x, y, z)))), p: add(at, mul(inBall(), 0.4)), v: add(v, mul(inBall(), 3)), w: mul(inBall(), 9), life: 20 });
    }
  }
  dust(at, count, size) {
    for (let i = 0; i < count; i++) this.puffs.push({ place: this.dust0 + this.nextDust++ % DUST, at: add(at, mul(inBall(), size)), size: size * rnd(1.2, 2.4), age: 0 });
    while (this.puffs.length > DUST) this.puffs.shift();
  }
  /** A boulder that has hit something tumbles on. */
  spent(at, v, radius) {
    const place = this.boulder0 + 1 + this.nextBoulder++ % (BOULDERS - 1), r = radius * 0.95, d = r * 0.57;
    this.bodies = this.bodies.filter(b => b.place !== place);
    return this.body({ place, scale: radius, corners: [V(r, 0, 0), V(-r, 0, 0), V(0, r, 0), V(0, -r, 0), V(0, 0, r), V(0, 0, -r), V(d, -d, d), V(-d, -d, -d), V(d, d, -d), V(-d, d, d)], p: at, v, w: mul(inBall(), 6), life: 8 });
  }
  /** The boulder in the air, or null. */
  flying(at, radius, turned = 0) {
    if (!at) { this.places.hide(this.boulder0); return; }
    this.write(this.boulder0, at, Q(Math.sin(turned), 0, 0, Math.cos(turned)), radius);
  }

  // ---------- collapse ----------
  // The failed floor bursts, everything above tips toward the weak side as one body, breaks up floor by floor as it lands,
  // and brings down the stone floors below.
  collapse(t, floor) {
    let weak = t.walls.floors[floor].reduce((a, s) => s.standing ? a : mad(a, s.out, s.weight), V());
    weak = rot(weak, t.quat); weak.y = 0;
    if (len(weak) < 0.3) { const a = rnd(0, 6.28); weak = V(Math.sin(a), 0, Math.cos(a)); }
    weak = norm(weak);
    const pivot = V(0, T.floor * (floor + 1), 0);
    const w = t.wreck = { t, pivot, p: this.world(t, pivot), q: { ...t.quat }, v: add(mul(weak, 1.6), V(0, -0.5, 0)), w: mul(cross(V(0, 1, 0), weak), 0.42), floor: floor + 1, wait: 0.35, clock: 0, nodes: [] };
    for (let f = floor + 1; f < 4; f++) for (const s of t.walls.floors[f]) if (s.mode === 'wall') s.mode = 'wreck';
    const carry = (node, f, height) => { this.root.attach(node); w.nodes.push({ node, floor: f, offset: V(0, height - pivot.y, 0) }); };
    for (const f of [1, 2]) if (f > floor) carry(t.nodes.inner[f - 1], f, T.floor * f - 0.05);
    carry(t.nodes.top, 3, 3 * T.floor);
    this.burst(t, floor, 3); this.wake(t);
    const later = []; let time = 1.15;
    for (let f = floor - 1; f >= 1; f--, time += 0.8) later.push([time, f]);
    this.wrecks.push(Object.assign(w, { later }));
  }
  burst(t, floor, power) {
    for (const s of t.walls.floors[floor]) if (s.mode === 'wall' && this.world(t, s.center).y >= 0) this.loosen(t, s, add(mul(rot(s.out, t.quat), rnd(0.4, 1) * power), inBall()), 2);
    if (floor > 0) this.dropNode(t, t.nodes.inner[floor - 1]);
    this.dust(this.world(t, V(0, T.floor * floor + 2, 0)), 9, 4.2);
  }
  dropNode(t, node, v = V(), radius = 4) {
    if (node.loose || node.parent !== t.nodes.body) return;
    this.root.attach(node); this.nodeBody(node, v, V(), radius); this.wake(t);
  }
  /** Stones lying on a floor inside fall when that floor goes. */
  wake(t) {
    const up = b => b.tower === t && b.p.y > 1.5;
    for (const b of this.sleeping) if (up(b)) { b.still = 0; this.bodies.push(b); }
    this.sleeping = this.sleeping.filter(b => !up(b));
  }
  nodeBody(node, v, w, radius) {
    node.loose = true;
    const corners = [-0.17, 0.17].flatMap(y => Array.from({ length: 8 }, (_, i) => V(Math.sin((i + 0.5) * Math.PI / 4) * radius * 1.08, y, Math.cos((i + 0.5) * Math.PI / 4) * radius * 1.08)));
    this.body({ node, corners, p: { ...pick(node.position) }, q: { x: node.quaternion.x, y: node.quaternion.y, z: node.quaternion.z, w: node.quaternion.w }, v, w });
  }
  fallApart(w, dt) {
    const { t } = w;
    w.clock += dt; w.wait -= dt;
    while (w.later.length && w.clock >= w.later[0][0]) this.burst(t, w.later.shift()[1], 2.4);
    if (w.floor > 3) return w.later.length > 0;
    w.v.y -= G * dt; w.p = mad(w.p, w.v, dt); w.q = turnBy(w.q, w.w, dt);
    // What is under its rim: the ground, or the top of a floor that still stands
    const lowest = T.floor * w.floor - w.pivot.y;
    let deep = 0;
    for (let i = 0; i < 8; i++) {
      const p = add(w.p, rot(V(Math.sin(i * Math.PI / 4) * 4.9, lowest, Math.cos(i * Math.PI / 4) * 4.9), w.q));
      let h = groundHeight(this.field, p.x, p.z);
      if (Math.hypot(p.x - t.at.x, p.z - t.at.z) < 5) for (let f = 0; f < w.floor; f++) if (t.walls.floors[f].some(s => s.mode === 'wall')) h = Math.max(h, t.at.y + T.floor * (f + 1));
      deep = Math.max(deep, h - p.y);
    }
    if (deep > 0) {
      w.p.y += deep * 0.5; w.v = V(w.v.x * 0.9, Math.max(w.v.y * 0.45, -8), w.v.z * 0.9); w.w = mul(w.w, 1.08);
      if (w.wait <= 0) {
        w.wait = 0.28;
        for (const s of t.walls.floors[w.floor]) if (s.mode === 'wreck') {
          const r = rot(sub(s.center, w.pivot), w.q);
          this.loosen(t, s, add(mul(add(w.v, cross(w.w, r)), 0.7), mul(inBall(), 2)), 3);
        }
        this.dust(add(w.p, rot(V(0, lowest + 2, 0), w.q)), 8, 3.4);
        for (const n of w.nodes) if (n.floor === w.floor) this.nodeBody(n.node, mul(w.v, 0.7), mul(w.w, 0.7), n.floor === 3 ? 5 : 4);
        w.nodes = w.nodes.filter(n => n.floor !== w.floor);
        w.floor++;
      }
    }
    for (const n of w.nodes) { const p = add(w.p, rot(n.offset, w.q)); n.node.position.set(p.x, p.y, p.z); n.node.quaternion.set(w.q.x, w.q.y, w.q.z, w.q.w); }
    m4.compose(tp.set(w.p.x, w.p.y, w.p.z), tq.set(w.q.x, w.q.y, w.q.z, w.q.w), one);
    for (const s of t.walls.stones) if (s.mode === 'wreck') this.moved(m4.elements, s.place, sub(s.center, w.pivot));
    this.dirty = true;
    return true;
  }

  // ---------- every frame ----------
  /** Highest solid thing under a point that is at height y. */
  support(b, x, y, z) {
    let h = groundHeight(this.field, x, z);
    for (const t of this.towers) {
      const dx = x - t.at.x, dz = z - t.at.z;
      if (dx * dx + dz * dz > 17) continue;
      for (const f of [1, 2]) { const n = t.nodes.inner[f - 1], top = t.at.y + T.floor * f + 0.12; if (!n.loose && n.parent === t.nodes.body && n !== b.node && y > top - 0.7) h = Math.max(h, top); }
    }
    return h;
  }
  step(b, dt) {
    b.v.y -= G * dt;
    if (b.stone) {
      // Slip off the wall below, outward or into the tower
      const t = b.tower, d = V(b.p.x - t.at.x, 0, b.p.z - t.at.z), o = octagon(yaw(d, -t.turn));
      if (o > 3.7 && o < 5.7 && b.p.y > 0.8) b.v = mad(b.v, norm(d), b.leaving * 9 * dt);
    }
    b.p = mad(b.p, b.v, dt); b.q = turnBy(b.q, b.w, dt);
    let deepest = 0, touching = false;
    if (b.p.y - b.reach < 12 || Math.abs(b.p.y - this.support(b, b.p.x, b.p.y, b.p.z)) < b.reach + 1)
      for (const c of b.corners) {
        const r = rot(c, b.q), x = b.p.x + r.x, y = b.p.y + r.y, z = b.p.z + r.z, h = this.support(b, x, y, z);
        if (y >= h) continue;
        touching = true; deepest = Math.max(deepest, h - y);
        const n = h > 0 && h < 14 && groundHeight(this.field, x, z) === h ? groundNormal(this.field, x, z) : V(0, 1, 0);
        const speed = add(b.v, cross(b.w, r)), into = dot(speed, n);
        if (into >= 0) continue;
        const rn = cross(r, n), j = -(1 + (into < -2 ? 0.25 : 0)) * into / (1 + b.spin * len2(rn));
        b.v = mad(b.v, n, j); b.w = mad(b.w, rn, j * b.spin);
        const after = add(b.v, cross(b.w, r)), slip = mad(after, n, -dot(after, n)), s = len(slip);
        if (s > 1e-3) { const way = mul(slip, -1 / s), rt = cross(r, way), f = Math.min(0.6 * j, s / (1 + b.spin * len2(rt))); b.v = mad(b.v, way, f); b.w = mad(b.w, rt, f * b.spin); }
      }
    b.p.y += deepest * 0.7;
    if (touching) { b.w = mul(b.w, 1 - 1.5 * dt); b.v = mul(b.v, 1 - 0.8 * dt); }
    const top = 22; if (len2(b.w) > top * top) b.w = mul(norm(b.w), top);
    b.still = touching && len2(b.v) < 0.09 && len2(b.w) < 0.3 ? b.still + dt : 0;
  }
  update(dt) {
    // Stones in the wall go along with their tower
    this.towers.forEach((t, i) => {
      const e = t.nodes.body.matrixWorld.elements, was = this.last[i];
      if (!this.dirty && !e.some((x, k) => Math.abs(x - was[k]) > 1e-5)) return;
      if (!this.dirty) this.wake(t);
      was.set(e); this.touched = true;
      for (const s of t.walls.stones) if (s.mode === 'wall') this.moved(e, s.place, s.center);
    });
    this.dirty = false;
    this.wrecks = this.wrecks.filter(w => this.fallApart(w, dt));
    if (this.bodies.length) {
      const h = Math.min(dt, 1 / 30);
      this.bodies = this.bodies.filter(b => {
        this.step(b, h); b.life -= dt;
        if (b.node) { b.node.position.set(b.p.x, b.p.y, b.p.z); b.node.quaternion.set(b.q.x, b.q.y, b.q.z, b.q.w); }
        else if (b.life <= 0) { this.places.hide(b.place); return false; }
        else this.write(b.place, b.p, b.q, b.scale);
        if (b.still > 0.5 && b.life === Infinity) { this.sleeping.push(b); return false; }
        return true;
      });
      // Old stones on the ground vanish when there are too many
      while (this.bodies.length + this.sleeping.length > 560 && this.sleeping.length) { const b = this.sleeping.shift(); if (b.place !== undefined) this.places.hide(b.place); }
      this.touched = true;
    }
    this.puffs = this.puffs.filter(p => {
      p.age += dt / 1.3;
      if (p.age >= 1) this.places.hide(p.place); else this.write(p.place, add(p.at, V(0, p.age * 1.2, 0)), Q(), p.size * Math.sin(Math.PI * Math.sqrt(p.age)));
      this.touched = true;
      return p.age < 1;
    });
    if (this.touched) { this.places.changed(); this.touched = false; }
  }
  write(place, p, q, scale) { this.places.set(place, m4.compose(tp.set(p.x, p.y, p.z), tq.set(q.x, q.y, q.z, q.w), size3.setScalar(scale)).elements); this.touched = true; }
  /** A piece at an offset inside something with matrix e. */
  moved(e, place, c) {
    const d = this.places.data, o = place * 12;
    for (let r = 0; r < 3; r++) { d[o + r * 4] = e[r]; d[o + r * 4 + 1] = e[4 + r]; d[o + r * 4 + 2] = e[8 + r]; d[o + r * 4 + 3] = e[r] * c.x + e[4 + r] * c.y + e[8 + r] * c.z + e[12 + r]; }
  }
  get busy() { return this.wrecks.length > 0; }
}
const pick = ({ x, y, z }) => ({ x, y, z });
function turnBy(q, w, dt) {
  const a = len(w) * dt;
  if (a < 1e-6) return q;
  const k = Math.sin(a / 2) / (a / dt), d = { x: w.x * k, y: w.y * k, z: w.z * k, w: Math.cos(a / 2) };
  return qnorm(qmul(d, q));
}
