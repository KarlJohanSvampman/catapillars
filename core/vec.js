// Small vectors and quaternions for the rules. No three.js here, so everything in core/ also runs in Node.
// The game's own axes: +X right, +Y up, +Z ahead, yaw clockwise seen from above. The drawing code mirrors Z for WebGL.
export const V = (x = 0, y = 0, z = 0) => ({ x, y, z });
export const add = (a, b) => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
export const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
export const mul = (a, s) => ({ x: a.x * s, y: a.y * s, z: a.z * s });
/** a + b * s */
export const mad = (a, b, s) => ({ x: a.x + b.x * s, y: a.y + b.y * s, z: a.z + b.z * s });
export const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
export const cross = (a, b) => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });
export const len2 = a => a.x * a.x + a.y * a.y + a.z * a.z;
export const len = a => Math.sqrt(len2(a));
export const dist = (a, b) => len(sub(a, b));
export const norm = a => { const l = len(a); return l > 0 ? mul(a, 1 / l) : V(); };
export const lerp = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t });

export const DEG = Math.PI / 180;
export const clamp = (x, lo, hi) => x < lo ? lo : x > hi ? hi : x;
export const clamp01 = x => clamp(x, 0, 1);
export const smooth = x => { x = clamp01(x); return x * x * (3 - 2 * x); };
export const mix = (a, b, t) => a + (b - a) * t;
export const fraction = x => x - Math.floor(x);
/** An angle in degrees between -180 and 180. */
export const wrap = d => d - 360 * Math.floor((d + 180) / 360);
export const towards = (from, to, step) => Math.abs(to - from) <= step ? to : from + Math.sign(to - from) * step;

export const Q = (x = 0, y = 0, z = 0, w = 1) => ({ x, y, z, w });
export const qmul = (a, b) => ({
  x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
  y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
  z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
  w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z });
export const qnorm = q => { const l = 1 / Math.sqrt(q.x * q.x + q.y * q.y + q.z * q.z + q.w * q.w); return { x: q.x * l, y: q.y * l, z: q.z * l, w: q.w * l }; };
export const qyaw = d => ({ x: 0, y: Math.sin(d * DEG / 2), z: 0, w: Math.cos(d * DEG / 2) });
/** Positive tips the top forward. */
export const qlean = d => ({ x: Math.sin(d * DEG / 2), y: 0, z: 0, w: Math.cos(d * DEG / 2) });
export const rot = (v, q) => {
  const tx = 2 * (q.y * v.z - q.z * v.y), ty = 2 * (q.z * v.x - q.x * v.z), tz = 2 * (q.x * v.y - q.y * v.x);
  return { x: v.x + q.w * tx + q.y * tz - q.z * ty, y: v.y + q.w * ty + q.z * tx - q.x * tz, z: v.z + q.w * tz + q.x * ty - q.y * tx };
};
/** Turns v about the upright axis. */
export const yaw = (v, degrees) => {
  const s = Math.sin(degrees * DEG), c = Math.cos(degrees * DEG);
  return { x: v.x * c + v.z * s, y: v.y, z: v.z * c - v.x * s };
};
export const ahead = d => ({ x: Math.sin(d * DEG), y: 0, z: Math.cos(d * DEG) });
/** From three axes that stand square on each other. */
export function qaxes(X, Y, Z) {
  const t = X.x + Y.y + Z.z;
  if (t > 0) { const s = 0.5 / Math.sqrt(t + 1); return { w: 0.25 / s, x: (Y.z - Z.y) * s, y: (Z.x - X.z) * s, z: (X.y - Y.x) * s }; }
  if (X.x > Y.y && X.x > Z.z) { const s = 2 * Math.sqrt(1 + X.x - Y.y - Z.z); return { w: (Y.z - Z.y) / s, x: 0.25 * s, y: (Y.x + X.y) / s, z: (Z.x + X.z) / s }; }
  if (Y.y > Z.z) { const s = 2 * Math.sqrt(1 + Y.y - X.x - Z.z); return { w: (Z.x - X.z) / s, x: (Y.x + X.y) / s, y: 0.25 * s, z: (Z.y + Y.z) / s }; }
  const s = 2 * Math.sqrt(1 + Z.z - X.x - Y.y); return { w: (X.y - Y.x) / s, x: (Z.x + X.z) / s, y: (Z.y + Y.z) / s, z: 0.25 * s };
}
/** The turn that points a part made along +Y in a direction. */
export const qalong = d => {
  d = norm(d);
  if (d.y < -0.9999) return Q(1, 0, 0, 0);
  return qnorm({ x: d.z, y: 0, z: -d.x, w: 1 + d.y });
};

/** Repeatable random numbers from 0 to 1. */
export function random(seed) {
  let a = (seed + 1) * 0x9E3779B9 | 0;
  return () => {
    a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
