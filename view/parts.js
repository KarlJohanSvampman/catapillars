// The shapes of a tower that aren't wall stones: deck, helm, catapult, platforms, legs, drill and crew.
// Actors keeps one tree of nodes for all of them, and copies every node's place to the mesh each frame.
import * as THREE from 'three';
import { V, add, mul, mix, lerp } from '../core/vec.js';
import { T, spotAt } from '../core/tower.js';
import { K, PARTS } from '../core/knight.js';
import { crewSizes, MEN } from '../core/crew.js';
import { deckPlan as P } from '../core/boarding.js';
import { Shape, Places, toon } from './mesh.js';

const STONE_DARK = 0xB3AA94, DECK = 0xB8AC92, PIT = 0x8A7F6C, METAL = 0x4F6B66, BRASS = 0xE0A030, WINDOW = 0x33424A, WOOD = 0xC98B4B, WOOD_DARK = 0x94602F, ROCK = 0x8E959B, ROPE = 0xE8D9A8;
const GREEN = 0x3FA34D, RED = 0xD8412F, ORANGE = 0xFF8A1F, YELLOW = 0xFFD23F, IRON = 0x55645C, STEEL = 0x8D98A0, DIRT = 0x9B6E45, HOLE = 0x5E4330;
const BEAM = 0xB88047, BEAM_DARK = 0x805430, BAR_IRON = 0x545E66, CLOTH = 0xC73D33;
const MAIL = 0x7C858D, HELM = 0xB9C2C9, DARK = 0x1E2226, LEATHER = 0x6B4226;
export const TEAM = [0xD8433B, 0x2F6FC4];
const HALF = Math.tan(Math.PI / 8);

export class Actors {
  constructor() { this.shape = new Shape(); this.root = new THREE.Object3D(); this.nodes = []; }
  /** A new node with its own shape. draw gets the Shape to add to. */
  node(parent, at = V(), draw = null) {
    const n = new THREE.Object3D();
    n.position.set(at.x, at.y, at.z); n.rotation.order = 'YXZ';   // the order Unity used
    (parent ?? this.root).add(n);
    if (draw) { n.part = this.nodes.length; this.nodes.push(n); draw(this.shape.for(n.part)); }
    return n;
  }
  build() { this.places = new Places(this.nodes.length); this.mesh = toon(this.shape, this.places); this.shape = null; }
  update() {
    this.root.updateMatrixWorld();
    for (const n of this.nodes) {
      let up = n; while (up && up.visible) up = up.parent;
      if (up) this.places.hide(n.part); else this.places.set(n.part, n.matrixWorld.elements);
    }
    this.places.changed();
  }
}

/** A point described from one flat side: distance outward, distance along the side, and height. */
const on = (side, out, along, y) => { const a = side * Math.PI / 4; return V(Math.sin(a) * out + Math.cos(a) * along, y, Math.cos(a) * out - Math.sin(a) * along); };
const wall = (s, color, side, in0, out0, y0, in1, out1, y1, outline = true) => {
  const ring = (i, o, y) => [on(side, i, -i * HALF, y), on(side, o, -o * HALF, y), on(side, o, o * HALF, y), on(side, i, i * HALF, y)];
  s.solid(color, outline, ring(in0, out0, y0), ring(in1, out1, y1));
};
const block = (s, color, side, in0, out0, a0, a1, y0, y1, outline = true) => {
  const ring = y => [on(side, in0, a0, y), on(side, out0, a0, y), on(side, out0, a1, y), on(side, in0, a1, y)];
  s.solid(color, outline, ring(y0), ring(y1));
};

function deck(s, player) {
  const edge = 5, thick = 0.3, half = T.spotWidth / 2 + T.spotGap, near = T.spotDistance - half, far = T.spotDistance + half;
  for (let side = 0; side < 8; side++) {
    if (side === P.hatchSide / 45) { cage(s, side, edge, thick); continue; }
    if (side % 2 === 0) { wall(s, DECK, side, 0.01, edge, -thick, 0.01, edge, 0, false); continue; }
    // Diagonal sides carry a platform, so the deck is built around a square hole.
    wall(s, DECK, side, 0.01, near, -thick, 0.01, near, 0, false); wall(s, DECK, side, far, edge, -thick, far, edge, 0, false);
    for (const k of [-1, 1]) {
      const ring = y => [on(side, near, k * half, y), on(side, far, k * half, y), on(side, far, k * far * HALF, y), on(side, near, k * near * HALF, y)];
      s.solid(DECK, false, ring(-thick), ring(0));
    }
    const skin = 0.1, bottom = -(T.spotTravel + 0.3);
    block(s, PIT, side, far, far + skin, -half - skin, half + skin, bottom, -0.02, false); block(s, PIT, side, near - skin, near, -half - skin, half + skin, bottom, -0.02, false);
    block(s, PIT, side, near, far, half, half + skin, bottom, -0.02, false); block(s, PIT, side, near, far, -half - skin, -half, bottom, -0.02, false);
    block(s, WINDOW, side, near, far, -half, half, bottom - 0.1, bottom, false);
    const rim = 0.08;
    block(s, BRASS, side, far, far + rim, -half - rim, half + rim, 0, 0.05); block(s, BRASS, side, near - rim, near, -half - rim, half + rim, 0, 0.05);
    block(s, BRASS, side, near, far, half, half + rim, 0, 0.05); block(s, BRASS, side, near, far, -half - rim, -half, 0, 0.05);
    block(s, YELLOW, side, far - 0.1, far, -0.1, 0.1, -0.75, -0.45);   // a lantern, so the lowered platform is not a blank box
  }
  // Flagstone joints give the eye a sense of size
  for (let side = 0; side < 8; side += 2) for (const o of side === P.hatchSide / 45 ? [] : [3, 4]) block(s, STONE_DARK, side, o, o + 0.03, -o * HALF * 0.95, o * HALF * 0.95, 0, 0.004, false);
  s.bar(METAL, V(), V(0, 0.06, 0), 4.4, 4.4, 24);
  // Helm stand and lever boxes
  const z = 4.05;
  s.box(WOOD_DARK, V(0, 0.05, z + 0.12), V(2.4, 0.1, 0.6)); s.bar(WOOD, V(0, 0.1, z + 0.2), V(0, 1.4, z + 0.2), 0.3, 0.22);
  for (const [x, c] of [[0.95, GREEN], [-0.95, RED]]) { s.box(METAL, V(x, 0.22, z), V(0.26, 0.24, 0.44)); s.box(c, V(x, 0.36, z), V(0.2, 0.04, 0.38)); }
  // Rack for the boulders, against the rear wall
  s.box(WOOD_DARK, V(0, 0.08, -4.45), V(2.8, 0.16, 0.95)); s.box(WOOD, V(0, 0.22, -4), V(2.8, 0.2, 0.08));
  // Banner on the front, and a flag at the back low enough to hide behind a hill with a dug-in tower
  s.box(TEAM[player], V(0, -3.6, 5.05), V(1.9, 4.4, 0.15)); s.box(YELLOW, V(0, -3.1, 5.14), V(0.9, 0.9, 0.04), false);
  s.prism(BRASS, 6, 0.9, 2.6, 0.07, 0.07, V(0, 0, -5.25)); s.box(TEAM[player], V(0.7, 2.15, -5.25), V(1.3, 0.8, 0.06));
}

/** The deck on one side with a hole in it, and under the hole a cage for captured crew. */
function cage(s, side, edge, thick) {
  const { hatchNear: near, hatchFar: far, hatchHalf: half, cageDeep: deep } = P;
  wall(s, DECK, side, 0.01, near, -thick, 0.01, near, 0, false); wall(s, DECK, side, far, edge, -thick, far, edge, 0, false);
  for (const k of [-1, 1]) {
    const ring = y => [on(side, near, k * half, y), on(side, far, k * half, y), on(side, far, k * far * HALF, y), on(side, near, k * near * HALF, y)];
    s.solid(DECK, false, ring(-thick), ring(0));
  }
  for (const [a, b, c, d] of [[far, far + 0.08, -half - 0.08, half + 0.08], [near - 0.08, near, -half - 0.08, half + 0.08], [near, far, half, half + 0.08], [near, far, -half - 0.08, -half]]) block(s, BAR_IRON, side, a, b, c, d, 0, 0.05);
  const n = 2.4, f = 3.98, w = 1.15, bar = (o, a) => s.bar(BAR_IRON, on(side, o, a, -deep), on(side, o, a, -thick), 0.06, 0.06, 4);
  block(s, WOOD_DARK, side, n - 0.05, f + 0.05, -w - 0.05, w + 0.05, -deep - 0.12, -deep);
  for (let k = 0; k <= 6; k++) { const a = -w + k * w / 3; bar(n, a); bar(f, a); }
  for (let k = 1; k <= 4; k++) { const o = n + k * (f - n) / 5; bar(o, -w); bar(o, w); }
}
/** Iron bars over the cage, hinged on the side of the wall. */
function hatch(s) {
  const w = P.hatchFar - P.hatchNear, h = P.hatchHalf;
  for (const z of [-0.04, -w / 2, -w + 0.04]) s.bar(BAR_IRON, V(-h, 0.03, z), V(h, 0.03, z), 0.07);
  for (let k = 0; k <= 5; k++) { const x = -h + 0.03 + k * (2 * h - 0.06) / 5; s.bar(BAR_IRON, V(x, 0.03, 0), V(x, 0.03, -w), 0.05); }
}
/** The boarding plank, standing up. z points away from the tower. */
const plank = (player, front) => s => {
  const l = P.plankLength, w = P.plankWidth, t = P.plankThick, n = 3;
  for (let k = 0; k < n; k++) s.box(k % 2 ? WOOD_DARK : WOOD, V((k - 1) * w / n, l / 2, t / 2), V(w / n - 0.02, l, t));
  for (let k = 0; k < 6; k++) s.box(BAR_IRON, V(0, 0.5 + k * (l - 1) / 5, t / 2), V(w + 0.06, 0.12, t + 0.05));
  // The front one hangs before the banner, so it carries the badge
  if (front) { s.box(TEAM[player], V(0, l - 4.1, t + 0.03), V(1, 1.3, 0.05)); s.box(YELLOW, V(0, l - 4.1, t + 0.07), V(0.7, 0.7, 0.04), false); }
};
const crankStand = s => { s.box(WOOD_DARK, V(0, 0.45, 0), V(0.16, 0.9, 0.3)); s.box(BRASS, V(0, 0.85, 0), V(0.2, 0.2, 0.36)); s.bar(ROPE, V(-0.35, 0.85, 0.05), V(-0.08, 0.85, 0.05), 0.2, 0.2, 8); };
const crankHandle = s => { const g = P.crankGrip; s.bar(BAR_IRON, V(-0.38, 0, 0), V(0.16, 0, 0), 0.07, 0.07, 6); s.bar(BAR_IRON, V(0.14, 0, 0), V(0.14, g, 0), 0.06); s.bar(WOOD, V(0.14, g, 0), V(0.52, g, 0), 0.07, 0.07, 6); };
const sword = s => { s.box(LEATHER, V(0, 0, 0), V(0.045, 0.2, 0.045)); s.box(BRASS, V(0, 0.11, 0), V(0.05, 0.05, 0.26)); s.box(HELM, V(0, 0.52, 0), V(0.025, 0.78, 0.075)); s.solid(HELM, true, [V(-0.012, 0.91, -0.037), V(0.012, 0.91, -0.037), V(0.012, 0.91, 0.037), V(-0.012, 0.91, 0.037)], [V(-0.004, 1.02, -0.006), V(0.004, 1.02, -0.006), V(0.004, 1.02, 0.006), V(-0.004, 1.02, 0.006)]); };
// Numbers and letters over the men's heads, like the digits of a clock: top, top left, top right, middle, bottom left, bottom right, bottom.
export const STROKES = { 1: '0010010', 2: '1011101', 3: '1011011', 4: '0111010', 5: '1101011', 6: '1101111', 7: '1010010', 8: '1111111', A: '1111110', B: '0101111', C: '1100101', D: '0011111', E: '1101101', F: '1101100' };
// x is mirrored, because whoever reads it looks the other way
const stroke = (s, color, k) => { const w = 0.085, h = 0.085, t = 0.045, [x, y, flat] = [[0, 2, 1], [1, 1, 0], [-1, 1, 0], [0, 0, 1], [1, -1, 0], [-1, -1, 0], [0, -2, 1]][k]; s.box(color, V(x * w, y * h, 0.03), flat ? V(2 * w + t, t, 0.03) : V(t, 2 * h + t, 0.03), false); };
const label = (node, g, number, color) => {
  const l = node(g); l.plate = node(l, V(), s => s.box(color, V(), V(0.29, 0.46, 0.03)));
  l.number = node(l, V(), s => [...STROKES[number]].forEach((on, k) => +on && stroke(s, 0xFFFFFF, k)));
  l.letter = node(l, V(0.14, 0, 0)); l.strokes = Array.from({ length: 7 }, (_, k) => node(l.letter, V(), s => stroke(s, YELLOW, k)));
  return l;
};
const call = s => { s.bar(YELLOW, V(0, 0.16, 0), V(0, 0.5, 0), 0.07, 0.15); s.box(YELLOW, V(0, 0.05, 0), V(0.1, 0.1, 0.1)); };

function wheel(s) {
  const rim = 0.456, n = 12, at = (k, r) => V(Math.cos(k * 2 * Math.PI / n) * r, Math.sin(k * 2 * Math.PI / n) * r, 0);
  for (let i = 0; i < n; i++) {
    s.bar(WOOD, at(i - 0.52, rim), at(i + 0.52, rim), 0.08);
    if (i % 2 === 0) s.bar(i === 0 ? RED : WOOD_DARK, at(i, 0.05), at(i, 0.6), 0.045, 0.055, 6);
  }
  s.bar(BRASS, V(0, 0, -0.08), V(0, 0, 0.12), 0.18, 0.18, 10);
}
const lever = color => s => s.bar(BRASS, V(), V(0, 0.8, 0), 0.05, 0.05, 8).ball(color, V(0, 0.8, 0), 0.15, 8);

function platform(player) {
  return s => {
    const w = T.spotWidth;
    s.box(WOOD, V(0, -0.06, 0), V(w - 0.12, 0.12, w - 0.12)); s.box(TEAM[player], V(0, -0.1, 0), V(w, 0.14, w)); s.box(WOOD_DARK, V(0, -0.29, 0), V(w - 0.06, 0.24, w - 0.06));
    for (const k of [-1, 0, 1]) s.box(WOOD_DARK, V(k * w / 4, 0.001, 0), V(0.025, 0.006, w - 0.14), false);
    s.bar(BRASS, V(0, -(T.spotTravel + T.spotRaise + 0.2), 0), V(0, -0.4, 0), 0.25, 0.25, 10);
  };
}
const marker = s => s.bar(YELLOW, V(0, -0.25, 0), V(0, 0.1, 0), 0.02, 0.4, 8).bar(YELLOW, V(0, 0.1, 0), V(0, 0.4, 0), 0.16, 0.16, 8);

// The catapult: 3.6 m long, 2 m wide, 2.7 m high. The arm swings until the padded beam catches it, so an arm caught
// 40 degrees short of upright throws 40 degrees above the horizon.
function turntable(s) {
  s.bar(BEAM_DARK, V(0, 0.06, 0), V(0, 0.16, 0), 4.2, 4.2, 24); s.box(CLOTH, V(0, 0.17, 2), V(0.18, 0.06, 0.3));   // points where it aims
  for (const x of [-0.72, 0.72]) {
    const k = Math.sign(x);
    s.bar(BEAM, V(x, 0.55, -1.8), V(x, 0.55, 1.8), 0.24); s.bar(BEAM, V(x, 0.6, 0.35), V(x, 2.6, 0.35), 0.2);
    s.bar(BEAM, V(x, 2.4, 0.35), V(x, 0.65, -1.4), 0.14); s.bar(BEAM, V(x, 2.2, 0.4), V(x, 0.65, 1.3), 0.14);
    for (const z of [-1.25, 1.25]) { s.bar(BEAM_DARK, V(x + k * 0.13, 0.46, z), V(x + k * 0.27, 0.46, z), 0.6, 0.6, 14); s.bar(BRASS, V(x + k * 0.27, 0.46, z), V(x + k * 0.33, 0.46, z), 0.16, 0.16, 8); }
    // Bars for the crew to push
    const c = crewSizes, from = V(k * c.barInner, c.barInnerHeight, 0), to = V(k * c.barOuter, c.barOuterHeight, 0);
    s.bar(BEAM, from, to, 0.13, 0.09, 8); s.bar(BAR_IRON, from, lerp(from, to, 0.12), 0.19, 0.18, 8);
  }
  s.bar(BEAM, V(-0.72, 0.55, 1.7), V(0.72, 0.55, 1.7), 0.2); s.bar(BEAM, V(-0.95, 2.6, 0.4), V(0.95, 2.6, 0.4), 0.24);
  s.bar(BAR_IRON, V(-0.85, 0.9, 0), V(0.85, 0.9, 0), 0.2, 0.2, 10); s.bar(ROPE, V(-0.6, 0.9, 0), V(0.6, 0.9, 0), 0.27, 0.27, 10);
  s.bar(BEAM_DARK, V(-0.95, 0.8, -1.65), V(0.95, 0.8, -1.65), 0.2, 0.2, 10); s.bar(ROPE, V(-0.35, 0.8, -1.65), V(0.35, 0.8, -1.65), 0.27, 0.27, 10);
}
function cranks(s) {
  for (const x of [-0.95, 0.95]) for (const a of [45, 135]) { const k = a * Math.PI / 180, p = V(0, Math.cos(k) * 0.32, Math.sin(k) * 0.32); s.bar(WOOD, add(V(x, 0, 0), mul(p, -1)), add(V(x, 0, 0), p), 0.06, 0.06, 6); }
}
function stopBeam(s) {
  s.bar(CLOTH, V(-0.55, 1.25, 0.2), V(0.55, 1.25, 0.2), 0.2);
  for (const x of [-0.5, 0.5]) s.bar(BAR_IRON, V(x, 0, 0), V(x, 1.25, 0.2), 0.09);
}
const arm = s => s.bar(BEAM, V(0, -0.25, 0), V(0, 2, 0), 0.2, 0.16).bar(BEAM_DARK, V(0, 2.2, -0.12), V(0, 2.2, 0.02), 0.5, 0.75, 10);
export const boulder = s => s.ball(ROCK, V(), 2, 8, 0.12);

function drill(s) { s.prism(STEEL, 6, -1, 0, 1.5, 1.5); s.prism(BRASS, 6, -1.3, -1, 1.7, 1.7); s.prism(STEEL, 6, -2.9, -1.3, 0, 1.4); }
function upperLeg(s) { s.prism(BRASS, 8, -0.55, 0.5, 0.62, 0.62); s.prism(IRON, 6, 0.5, T.upperLeg - 0.4, 0.4, 0.55); s.prism(BRASS, 6, 2, 2.3, 0.55, 0.57); }
function lowerLeg(s) {
  const l = T.lowerLeg;
  s.prism(BRASS, 8, -0.6, 0.5, 0.7, 0.7); s.prism(IRON, 6, 0.5, l * 0.55, 0.55, 0.42); s.prism(BRASS, 6, l * 0.55, l * 0.6, 0.5, 0.5); s.prism(STEEL, 6, l * 0.6, l, 0.38, 0.08);
}
/** Ring of dug-up earth. Scaled up as the tower digs in. */
function dirt(s) {
  const n = 14, p = (i, r, y) => { const a = i * 2 * Math.PI / n, w = 1 + 0.05 * Math.sin((i % n) * 2.7); return V(Math.sin(a) * r * w, y, Math.cos(a) * r * w); };
  for (let i = 0; i < n; i++) {
    const j = i + 1, hi = 0.9 + 0.35 * Math.sin(i * 1.9), hj = 0.9 + 0.35 * Math.sin((j % n) * 1.9);
    s.face(DIRT, [p(j, 9.6, 0), p(i, 9.6, 0), p(i, 8.7, hi), p(j, 8.7, hj)].reverse()); s.face(HOLE, [p(i, 7.6, 0.05), p(j, 7.6, 0.05), p(j, 4.6, 0.05), p(i, 4.6, 0.05)]);
    s.face(DIRT, [p(i, 8.7, hi), p(j, 8.7, hj), p(j, 7.6, 0.05), p(i, 7.6, 0.05)]);
  }
}
const innerDeck = s => s.prism(0xB98046, 8, -0.175, 0.175, 4, 4);

const oval = (rx, rz, y, n = 10) => Array.from({ length: n }, (_, i) => { const a = (i + 0.5) * 2 * Math.PI / n; return V(Math.cos(a) * rx, y, Math.sin(a) * rz); });
/** One piece of a knight, around its own joint. Only the helmsman wears a crest. */
function knight(name, crest, team) {
  const k = name.endsWith('L') ? -1 : 1;
  const flap = face => s => {
    const row = (h, y, z) => [V(-h, y, z - 0.015), V(h, y, z - 0.015), V(h, y, z + 0.015), V(-h, y, z + 0.015)];
    s.solid(team, true, row(0.195, 0, 0), row(0.23, -0.44, face * 0.05));
  };
  return {
    body: s => { s.solid(MAIL, true, oval(0.17, 0.12, -0.12), oval(0.2, 0.13, 0.02), oval(0.23, 0.135, 0.4), oval(0.12, 0.1, 0.54)); s.solid(LEATHER, true, oval(0.232, 0.172, -0.005), oval(0.232, 0.172, 0.055)); s.box(BRASS, V(0, 0.025, 0.175), V(0.08, 0.075, 0.02)); },
    head: s => {
      s.solid(HELM, true, oval(0.145, 0.155, -0.02, 12), oval(0.175, 0.185, 0.08, 12), oval(0.17, 0.18, 0.3, 12), oval(0.1, 0.11, 0.385, 12));
      for (const x of [-0.078, 0.078]) s.box(DARK, V(x, 0.215, 0.17), V(0.115, 0.032, 0.05), false);
      s.box(BRASS, V(0, 0.17, 0.185), V(0.036, 0.27, 0.03), false); s.box(BRASS, V(0, 0.262, 0.178), V(0.24, 0.034, 0.03), false);
      const comb = x => [V(x, 0.36, 0.12), V(x, 0.47, 0.09), V(x, 0.49, -0.05), V(x, 0.42, -0.17), V(x, 0.3, -0.18)];
      if (crest) s.solid(BRASS, true, comb(-0.025), comb(0.025));
    },
    tabardTop: s => s.solid(team, true, oval(0.225, 0.165, -0.02), oval(0.245, 0.165, 0.36), oval(0.2, 0.135, 0.49), oval(0.13, 0.115, 0.54)),
    tabardFront: flap(1), tabardBack: flap(-1),
    upperArm: s => s.ball(HELM, V(k * 0.01, 0.01, 0), 0.19, 8).bar(MAIL, V(0, -0.03, 0), V(0, -K.upperArm, 0), 0.13, 0.115, 6),
    forearm: s => s.ball(HELM, V(), 0.125, 6, 0, 4).bar(MAIL, V(), V(0, -0.17, 0), 0.11, 0.1, 6).bar(HELM, V(0, -0.24, 0), V(0, -0.14, 0), 0.1, 0.15, 6).box(HELM, V(0, -K.forearm + 0.02, 0), V(0.1, 0.13, 0.11)),
    thigh: s => s.bar(MAIL, V(0, 0.02, 0), V(0, -K.upperLeg, 0), 0.17, 0.14, 6),
    shin: s => s.ball(HELM, V(0, 0, 0.015), 0.16, 6, 0, 4).bar(MAIL, V(), V(0, -K.lowerLeg + 0.08, 0), 0.14, 0.12, 6).box(LEATHER, V(0, -K.lowerLeg + 0.05, 0.05), V(0.13, 0.1, 0.28))
  }[name.replace(/[LR]$/, '')];
}
function star(s) {
  const flat = z => Array.from({ length: 10 }, (_, i) => { const a = i * Math.PI / 5, r = i % 2 ? 0.045 : 0.09; return V(Math.sin(a) * r, Math.cos(a) * r, z); });
  s.solid(YELLOW, true, flat(-0.015), flat(0.015));
}
/** The commander as others see them. */
const commander = player => s => {
  s.prism(TEAM[player], 8, 0, 1.35, 0.34, 0.2); s.prism(0xF0BE94, 8, 1.38, 1.66, 0.13, 0.13); s.prism(BRASS, 8, 1.62, 1.8, 0.17, 0.2);
};

/** Shows which way the tower faces, and so which way it walks. Lies flat here, pointing along +Z. */
const frontArrow = s => {
  const h = 0.09, head = y => [V(-0.75, y, 0.1), V(0.75, y, 0.1), V(0, y, 1.1)];
  s.box(ORANGE, V(0, 0, -0.45), V(0.6, 2 * h, 1.1)); s.solid(ORANGE, true, head(-h), head(h));
};

/** All the nodes of one tower. */
export function buildTower(actors, player) {
  const n = {}, node = (parent, at, draw) => actors.node(parent, at, draw);
  n.tower = node(null); n.body = node(n.tower); n.top = node(n.body, V(0, 3 * T.floor, 0));
  n.drill = node(n.body, V(), drill); n.dirt = node(n.tower, V(), dirt);
  n.upper = []; n.lower = [];
  for (let i = 0; i < T.legs; i++) { n.upper.push(node(n.tower, V(), upperLeg)); n.lower.push(node(n.tower, V(), lowerLeg)); }
  n.inner = [1, 2].map(f => node(n.body, V(0, T.floor * f - 0.05, 0), innerDeck));
  n.deck = node(n.top, V(), s => deck(s, player));
  n.spots = [0, 1, 2, 3].map(i => { const p = node(n.top, spotAt(i), platform(player)); p.rotation.y = (45 + 90 * i) * Math.PI / 180; return p; });
  n.markers = n.spots.map(p => node(p, V(0, 1.1, 0), marker));
  n.wheel = node(n.top, V(0, 1.25, 4.05), wheel);
  n.forward = node(n.top, V(0.95, 0.3, 4.05), lever(GREEN)); n.drillLever = node(n.top, V(-0.95, 0.3, 4.05), lever(RED));
  // Over the helm, with the tip raised so that it reads as an arrow from every standing spot. Stays below the lowest throw and inside the plank.
  n.front = node(n.top, V(0, 2.45, 4.1), frontArrow); n.front.rotation.x = -25 * Math.PI / 180;
  // The same arrow on the grass before its feet, for the cameras outside and for the other player
  n.frontOnGround = node(n.tower, V(0, 0.18, 14.2), frontArrow); n.frontOnGround.scale.set(4, 2, 4);
  n.turntable = node(n.top, V(), turntable); n.winch = node(n.turntable, V(0, 0.8, -1.65), cranks);
  n.stop = node(n.turntable, V(0, 0.9, 0), stopBeam); n.arm = node(n.turntable, V(0, 0.9, 0), arm); n.cup = node(n.arm, V(0, 2.2, 0.3), boulder);
  const r = crewSizes;
  n.rack = { small: [[0.75, -4.3, 0.2], [1.15, -4.6, 0.2]], medium: [[0.1, -4.45, 0.3]], large: [[-0.85, -4.45, 0.4]] };
  for (const size in n.rack) n.rack[size] = n.rack[size].map(([x, z, radius]) => { const b = node(n.top, V(x, 0.14 + radius, z), boulder); b.scale.setScalar(radius); return b; });
  n.carried = node(n.top, V(), boulder);
  n.crew = Array.from({ length: MEN }, (_, i) => { const g = node(n.top); g.parts = PARTS.map(p => node(g, V(), knight(p, i === 0, TEAM[player]))); g.stars = [0, 1, 2].map(() => node(g, V(), star));
    g.sword = node(g, V(), sword); g.bar = node(g); g.back = node(g.bar, V(), s => s.box(DARK, V(), V(0.66, 0.17, 0.03)));
    g.pips = [0, 1, 2].map(() => node(g.bar, V(0, 0, 0.02), s => s.box(0x86F05A, V(), V(0.17, 0.11, 0.03), false))); g.call = node(g, V(), call); g.label = label(node, g, i + 1, TEAM[player]); return g;
  });
  // One plank and one crank on each of the four sides that can face another tower
  const sides = [0, 1, 2, 3].map(i => { const q = node(n.top); q.rotation.y = i * Math.PI / 2; return q; });
  n.planks = sides.map((q, i) => node(q, V(0, P.plankTop - P.plankLength, P.plankOut), plank(player, i === 0)));
  n.cranks = sides.map(q => { const at = V(P.crankAlong - 0.33, 0, P.crankOut); node(q, at, crankStand); return node(q, add(at, V(0, P.crankHeight, 0)), crankHandle); });
  const lid = node(n.top, V(-P.hatchFar, 0, 0)); lid.rotation.y = P.hatchSide * Math.PI / 180; n.hatch = node(lid, V(), hatch);
  n.commander = node(n.spots[0], V(), commander(player));
  return n;
}
