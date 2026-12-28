// A 1.76 m knight made of 13 rigid pieces, posed by where the hands and feet are (inverse kinematics),
// and a limp version of the same body for when a boulder lands close.
import { V, add, sub, mul, mad, dot, cross, len, len2, norm, dist, lerp, rot, yaw, qmul, qnorm, qyaw, qlean, qaxes, mix, clamp, DEG } from './vec.js';

export const PARTS = ['body', 'head', 'tabardTop', 'tabardFront', 'tabardBack', 'upperArmL', 'upperArmR', 'forearmL', 'forearmR', 'thighL', 'thighR', 'shinL', 'shinR'];
const BODY = 0, HEAD = 1, TOP = 2, FRONT = 3, BACK = 4, UPPER_ARM = 5, FOREARM = 7, THIGH = 9, SHIN = 11;
export const K = { hips: 0.84, upperLeg: 0.42, lowerLeg: 0.42, upperArm: 0.30, forearm: 0.31, shoulderUp: 0.44, shoulderOut: 0.25, neck: 0.53, hipOut: 0.1, hinge: 0.02 };
const UP = V(0, 1, 0), DOWN = V(0, -1, 0);

export const place = (at, turn) => ({ at, turn });
/** A point of a placed part, in the world of that part. */
export const pointOf = (p, local) => add(p.at, rot(local, p.turn));

/** Hands are seen from the feet: +X right, +Z ahead. Angles in degrees. */
export const stance = s => ({ crouch: 0, lean: 0, twist: 0, headYaw: 0, headPitch: 0, handL: V(), handR: V(), ...s });
export const blend = (a, b, t) => ({
  crouch: mix(a.crouch, b.crouch, t), lean: mix(a.lean, b.lean, t), twist: mix(a.twist, b.twist, t),
  headYaw: mix(a.headYaw, b.headYaw, t), headPitch: mix(a.headPitch, b.headPitch, t),
  handL: lerp(a.handL, b.handL, t), handR: lerp(a.handR, b.handR, t)
});

/** The turn that makes a limb, which hangs along -Y, point along a direction with its front to a hint. */
function limb(along, front) {
  const y = mul(norm(along), -1);
  let z = mad(front, y, -dot(front, y));
  if (len2(z) < 1e-6) z = add(mad(UP, y, -y.y), V(1e-3, 0, 0));
  z = norm(z);
  return qaxes(cross(y, z), y, z);
}

/** Finds the elbow or knee so that the end lands on the target. miss is how far the end falls short. */
function reach(root, target, bend, upper, lower) {
  const to = sub(target, root), wanted = len(to), along = wanted > 1e-4 ? mul(to, 1 / wanted) : DOWN;
  const d = Math.min(Math.max(wanted, Math.abs(upper - lower) + 0.02), upper + lower - 0.001);
  const a = (upper * upper + d * d - lower * lower) / (2 * d), h = Math.sqrt(Math.max(0, upper * upper - a * a));
  let side = mad(bend, along, -dot(bend, along));
  side = norm(len2(side) > 1e-6 ? side : add(cross(along, V(1, 0, 0)), V(0, 0, 1e-3)));
  return { joint: mad(mad(root, along, a), side, h), end: mad(root, along, d), miss: Math.abs(wanted - d) };
}

const flap = (body, z, swing) => place(pointOf(body, V(0, -K.hinge, z)), qnorm(qmul(body.turn, qlean(swing))));

/** Works out every piece from a stance. Returns the largest distance by which a hand misses its target. */
export function solve(feet, face, s, footL, footR, into) {
  const turn = qyaw(face), front = yaw(V(0, 0, 1), face), right = yaw(V(1, 0, 0), face);
  // Leaning moves the seat back a little, so that the knight stays over the feet.
  const hips = mad(add(feet, V(0, K.hips - 0.02 - s.crouch, 0)), front, -0.1 * Math.sin(s.lean * DEG));
  const body = place(hips, qnorm(qmul(qmul(turn, qyaw(s.twist)), qlean(s.lean))));
  into[BODY] = into[TOP] = body;
  into[HEAD] = place(pointOf(body, V(0, K.neck, 0)), qnorm(qmul(qmul(turn, qyaw(s.headYaw)), qlean(s.headPitch))));
  let swingFront = 0, swingBack = 0, miss = 0;
  for (let k = 0; k < 2; k++) {
    const side = k ? 1 : -1;
    // Legs hang from the hips and end on the feet. The knee bends forward.
    const hip = mad(hips, right, side * K.hipOut), leg = reach(hip, k ? footR : footL, mad(front, right, side * 0.15), K.upperLeg, K.lowerLeg);
    into[THIGH + k] = place(hip, limb(sub(leg.joint, hip), front));
    into[SHIN + k] = place(leg.joint, limb(sub(leg.end, leg.joint), front));
    const thigh = norm(sub(leg.joint, hip)), swing = Math.atan2(dot(thigh, front), -thigh.y) / DEG;
    swingFront = Math.max(swingFront, swing); swingBack = Math.max(swingBack, -swing);
    // Arms start at the shoulder and end in the gauntlet. The elbow bends down and outward.
    const shoulder = pointOf(body, V(side * K.shoulderOut, K.shoulderUp, 0)), hand = add(feet, yaw(k ? s.handR : s.handL, face));
    const arm = reach(shoulder, hand, mad(mad(DOWN, right, side * 0.6), front, -0.35), K.upperArm, K.forearm);
    miss = Math.max(miss, arm.miss);
    into[UPPER_ARM + k] = place(shoulder, limb(sub(arm.joint, shoulder), front));
    into[FOREARM + k] = place(arm.joint, limb(sub(arm.end, arm.joint), mad(front, UP, 0.5)));
  }
  // The cloth rides on whichever thigh pushes it out.
  into[FRONT] = flap(body, 0.15, -Math.min(85, swingFront + 3) - s.lean);
  into[BACK] = flap(body, -0.15, Math.min(60, swingBack + 3) - s.lean);
  return miss;
}

/** The solid things on the tower top that a falling body can land on. Measured from the deck centre. */
export class DeckSolid {
  constructor() { this.bearing = 0; this.groundY = -22; this.spots = [0.4, 0.4, 0.4, 0.4]; }
  static inner = 5; static outer = 5.5;
  static out(p) {
    let best = -Infinity, along = 0;
    for (let i = 0; i < 8; i++) {
      const a = i * Math.PI / 4, s = Math.sin(a), c = Math.cos(a), d = p.x * s + p.z * c;
      if (d > best) { best = d; along = p.x * c - p.z * s; }
    }
    DeckSolid.along = along;
    return best;
  }
  floor(p) {
    for (let i = 0; i < 4; i++) {
      const q = yaw(p, -45 - 90 * i);
      if (Math.abs(q.x) < 0.75 && Math.abs(q.z - 3.8) < 0.75) return this.spots[i];
    }
    return p.x * p.x + p.z * p.z < 2.1 * 2.1 ? 0.16 : 0;
  }
  /** Moves a ball out of anything solid, changing p. True when it touched something. */
  pushOut(p, r) {
    const { inner, outer } = DeckSolid, d = DeckSolid.out(p), along = DeckSolid.along;
    const outward = d > 0.01 ? norm(V(p.x, 0, p.z)) : V(0, 0, 1), move = v => { p.x = v.x; p.y = v.y; p.z = v.z; };
    if (d > outer || p.y < -0.5 && d > inner - 0.6) {
      const wall = d < outer + r && p.y < 1;
      if (wall) move(mad(p, outward, outer + r - d));
      if (p.y >= this.groundY + r) return wall;
      p.y = this.groundY + r;
      return true;
    }
    let touched = false;
    if (d > inner - r) {
      const top = Math.abs(Math.abs(along) - 1.14) < 0.55 ? 1.8 : 1, up = top + r - p.y, inward = d - (inner - r);
      if (up > 0) {
        if (d > inner + 0.1 && up < 0.45 || up < inward) p.y += up; else move(mad(p, outward, -inward));
        touched = true;
      }
    }
    // The catapult's frame, as one box that turns with it.
    const q = yaw(p, -this.bearing), x = 0.95 + r - Math.abs(q.x), z = 1.8 + r - Math.abs(q.z), y = 0.75 + r - q.y;
    if (x > 0 && z > 0 && y > 0) {
      if (y < x && y < z) q.y += y; else if (x < z) q.x += x * (q.x < 0 ? -1 : 1); else q.z += z * (q.z < 0 ? -1 : 1);
      move(yaw(q, this.bearing));
      touched = true;
    }
    const floor = this.floor(p) + r;
    if (p.y < floor) { p.y = floor; touched = true; }
    return touched;
  }
}

const HIP = 0, SHOULDER = 2, CHEST = 4, SKULL = 5, ELBOW = 6, HAND = 8, KNEE = 10, FOOT = 12, COUNT = 14;
const TORSO = [V(-K.hipOut, 0, 0), V(K.hipOut, 0, 0), V(-K.shoulderOut, K.shoulderUp, 0), V(K.shoulderOut, K.shoulderUp, 0), V(0, 0.28, 0.14), V(0, K.neck + 0.2, 0)];
const SIZE = [0.12, 0.12, 0.1, 0.1, 0.05, 0.18, 0.07, 0.07, 0.06, 0.06, 0.08, 0.08, 0.06, 0.06];
const BONES = [];   // from, to, length, at least
for (let i = 0; i < 5; i++) for (let j = 0; j < i; j++) BONES.push([i, j, dist(TORSO[i], TORSO[j]), false]);
{
  const neck = dist(TORSO[SKULL], TORSO[SHOULDER]);
  BONES.push([SKULL, 2, neck, false], [SKULL, 3, neck, false], [SKULL, 0, 0.62, true], [SKULL, 1, 0.62, true], [SKULL, CHEST, 0.36, true]);
  for (let k = 0; k < 2; k++)
    BONES.push([SHOULDER + k, ELBOW + k, K.upperArm, false], [ELBOW + k, HAND + k, K.forearm, false], [HIP + k, KNEE + k, K.upperLeg, false], [KNEE + k, FOOT + k, K.lowerLeg, false],
      [SHOULDER + k, HAND + k, 0.25, true], [HIP + k, FOOT + k, 0.4, true], [CHEST, KNEE + k, 0.4, true], [CHEST, HAND + k, 0.16, true]);
  BONES.push([KNEE, KNEE + 1, 0.18, true], [FOOT, FOOT + 1, 0.15, true]);
}
const STEP = 1 / 120;
const jointsOf = parts => {
  const p = TORSO.map(t => pointOf(parts[BODY], t));
  for (let k = 0; k < 2; k++) {
    p[ELBOW + k] = { ...parts[FOREARM + k].at }; p[HAND + k] = pointOf(parts[FOREARM + k], V(0, -K.forearm, 0));
    p[KNEE + k] = { ...parts[SHIN + k].at }; p[FOOT + k] = pointOf(parts[SHIN + k], V(0, -K.lowerLeg, 0));
  }
  return p;
};
function hold(p) {
  for (const [i, j, length, atLeast] of BONES) {
    const a = p[i], b = p[j], x = b.x - a.x, y = b.y - a.y, z = b.z - a.z, d = Math.sqrt(x * x + y * y + z * z);
    if (atLeast && d >= length) continue;
    if (d > 1e-4) { const f = (d - length) / d / 2; a.x += x * f; a.y += y * f; a.z += z * f; b.x -= x * f; b.y -= y * f; b.z -= z * f; }
    else { a.y += length / 2; b.y -= length / 2; }
  }
}
function show(p, into) {
  const hips = lerp(p[0], p[1], 0.5), up = norm(sub(lerp(p[2], p[3], 0.5), hips)), right = add(sub(p[3], p[2]), sub(p[1], p[0])), front = norm(cross(right, up));
  const body = place(hips, limb(mul(up, -1), front));
  into[BODY] = into[TOP] = body;
  const neck = pointOf(body, V(0, K.neck, 0));
  into[HEAD] = place(neck, limb(sub(neck, p[SKULL]), front));
  let forward = 0, back = 0;
  const bone = (part, from, to, hint) => { into[part] = place({ ...p[from] }, limb(sub(p[to], p[from]), hint)); };
  for (let k = 0; k < 2; k++) {
    bone(UPPER_ARM + k, SHOULDER + k, ELBOW + k, front); bone(FOREARM + k, ELBOW + k, HAND + k, mad(front, up, 0.5));
    bone(THIGH + k, HIP + k, KNEE + k, front); bone(SHIN + k, KNEE + k, FOOT + k, front);
    const thigh = sub(p[KNEE + k], p[HIP + k]), swing = Math.atan2(dot(thigh, front), -dot(thigh, up)) / DEG;
    forward = Math.max(forward, swing); back = Math.max(back, -swing);
  }
  into[FRONT] = flap(body, 0.15, -Math.min(95, forward + 3));
  into[BACK] = flap(body, -0.15, Math.min(70, back + 3));
}

/** A limp knight: joints with weight, held together by bones of fixed length. */
export class Ragdoll {
  constructor() { this.at = null; this.before = null; this.spare = 0; this.passesBattlements = false; }
  get hips() { return lerp(this.at[0], this.at[1], 0.5); }
  get middle() { return mul(add(add(this.at[0], this.at[1]), add(this.at[2], this.at[3])), 0.25); }
  /** Goes limp in the pose the knight has now, flying off at a speed in metres per second. */
  drop(parts, velocity) {
    this.at = jointsOf(parts); this.before = this.at.map(p => ({ ...p }));
    this.shove(velocity); this.passesBattlements = false; this.spare = 0;
  }
  shove(velocity) {
    // The top takes more of the push than the feet, so the body tips over.
    for (let i = 0; i < COUNT; i++) this.before[i] = mad(this.before[i], velocity, -STEP * (i >= 2 && i <= SKULL ? 1.15 : i >= KNEE ? 0.7 : 1));
  }
  tick(dt, deck) {
    const { at, before } = this;
    for (this.spare += Math.min(dt, 0.1); this.spare >= STEP; this.spare -= STEP) {
      for (let i = 0; i < COUNT; i++) {
        const a = at[i], b = before[i], x = (a.x - b.x) * 0.999, y = (a.y - b.y) * 0.999, z = (a.z - b.z) * 0.999;
        b.x = a.x; b.y = a.y; b.z = a.z;
        a.x += x; a.y += y - 9.81 * STEP * STEP; a.z += z;
      }
      for (let round = 0; round < 8; round++) {
        hold(at);
        for (let i = 0; i < COUNT; i++) {
          if (this.passesBattlements && at[i].y > -1) continue;
          // Whatever touches stone loses most of its slide.
          if (deck.pushOut(at[i], SIZE[i])) before[i] = lerp(before[i], at[i], round === 0 ? 0.16 : 0.02);
        }
      }
    }
  }
  /** From lying to kneeling, for getting up. t runs 0 to 1. */
  showRising(kneeling, t, into) {
    const goal = jointsOf(kneeling).map((g, i) => lerp(this.at[i], g, t));
    if (t < 0.999) for (let round = 0; round < 12; round++) hold(goal);
    show(goal, into);
  }
  show(into) { show(this.at, into); }
}
