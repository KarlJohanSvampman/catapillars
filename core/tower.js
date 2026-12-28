// Sizes of the tower in metres, and where its body and eight legs go while standing, walking and burrowing.
// Tower space: y = 0 is the ground, +Z is the way the tower faces.
import { V, add, sub, mul, mad, dot, len, norm, smooth, clamp } from './vec.js';

export const T = {
  legs: 8, floor: 6, belly: 4, deck: 22, wall: 1.8,
  baseRadius: 5.9, shaftRadius: 4.9, crownRadius: 5.5,
  hipRadius: 6.1, hipUp: 1, upperLeg: 4.6, lowerLeg: 7.6, footRadius: 9.3, foldRadius: 7,
  // Standing spots, which are also the lowering platforms: on the diagonals, numbered clockwise from the front right.
  spotDistance: 3.8, spotWidth: 1.5, spotRaise: 0.4, spotTravel: 2.6, spotSpeed: 0.6, spotGap: 0.05,
  eye: 1.63
};
const UP = V(0, 1, 0);

/** How far the tower has sunk. One level is one floor, plus the clearance for the first. */
export const sink = depth => depth <= 1 ? depth * (T.belly + T.floor) : T.belly + depth * T.floor;
export const spotAt = i => { const a = (45 + 90 * i) * Math.PI / 180; return V(Math.sin(a) * T.spotDistance, T.spotRaise, Math.cos(a) * T.spotDistance); };
export const legAngle = leg => (22.5 + 45 * leg) * Math.PI / 180;

/** depth 0 to 2, fractions while digging. shift moves the planted foot, for walking. */
export function legPose(leg, depth, shift) {
  const a = legAngle(leg), outward = V(Math.sin(a), 0, Math.cos(a)), belly = T.belly - sink(depth);
  const hip = add(mul(outward, T.hipRadius), V(0, belly + T.hipUp, 0)), foot = add(mul(outward, T.footRadius), shift);
  // Two-bone reach with the knee up and out.
  const toFoot = sub(foot, hip), d = clamp(len(toFoot), T.lowerLeg - T.upperLeg + 0.05, T.upperLeg + T.lowerLeg - 0.05);
  const dir = norm(toFoot), up = norm(mad(UP, outward, 0.35)), bend = norm(mad(up, dir, -dot(up, dir)));
  const along = (T.upperLeg ** 2 - T.lowerLeg ** 2 + d * d) / (2 * d), off = Math.sqrt(Math.max(0, T.upperLeg ** 2 - along * along));
  let upper = norm(add(mul(dir, along), mul(bend, off)));
  let lower = norm(sub(mad(hip, dir, d), mad(hip, upper, T.upperLeg)));
  // Digging folds the legs flat against the walls, like a closing umbrella, so they follow the tower down.
  const fold = smooth((1.6 - belly) / 3.2);
  if (fold > 0) {
    upper = swing(upper, norm(mad(UP, outward, (T.foldRadius - T.hipRadius) / T.upperLeg)), outward, fold);
    lower = swing(lower, norm(mad(V(0, -1, 0), outward, 0.06)), outward, fold);
  }
  const knee = mad(hip, upper, T.upperLeg);
  return { hip, knee, foot: mad(knee, lower, T.lowerLeg) };
}
function swing(from, to, outward, t) {
  const a = Math.atan2(from.y, dot(from, outward)), b = Math.atan2(to.y, dot(to, outward)), c = a + (b - a) * t;
  const side = mad(V(from.x, 0, from.z), outward, -dot(from, outward));
  return norm(add(add(mul(outward, Math.cos(c)), V(0, Math.sin(c), 0)), mul(side, 1 - t)));
}
/** Foot movement for a walk cycle. Half the legs push while the other half swing. */
export function legStep(leg, cycles, weight, way, stride) {
  let p = cycles + (leg % 2) * 0.5; p -= Math.floor(p);
  const along = p < 0.5 ? 0.25 - p : -0.25 + (p - 0.5), lift = p < 0.5 ? 0 : Math.sin((p - 0.5) * 2 * Math.PI) * 1.3;
  return mul(add(mul(way, along * stride), V(0, lift, 0)), weight);
}
export function legTurnStep(leg, cycles, weight, radiansPerCycle) {
  const a = legAngle(leg);
  return legStep(leg, cycles, weight, V(Math.cos(a), 0, -Math.sin(a)), radiansPerCycle * T.footRadius);
}
/** Steady speed in the middle and short ramps, which is easier on the stomach than long easing. */
export function ramp(x) {
  const r = 0.12, v = 1 / (1 - r);
  if (x < r) return 0.5 * v * x * x / r;
  if (x > 1 - r) return 1 - 0.5 * v * (1 - x) * (1 - x) / r;
  return v * (x - r * 0.5);
}
