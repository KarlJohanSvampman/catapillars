// Everything that moves is drawn in two large meshes: one for the parts of towers and crews, one for the wall stones.
// Each vertex knows which part it belongs to, and a small texture holds every part's place. That keeps both towers,
// eight knights and 750 stones at a handful of draw calls, which is what a Quest 2 needs.
// Shapes and places are in the game's axes (+Z ahead); the shader mirrors Z for WebGL.
import * as THREE from 'three';
import { V, add, sub, mul, dot, cross, len, norm } from '../core/vec.js';

const INK = '0.13, 0.11, 0.14';

/** Collects convex solids as flat-shaded, coloured triangles with outline directions. */
export class Shape {
  constructor() { this.pos = []; this.nor = []; this.grow = []; this.col = []; this.part = []; this.index = []; this.current = 0; }
  /** What is added from here on belongs to this part. */
  for(part) { this.current = part; return this; }
  vertex(p, n, g, c) {
    this.pos.push(p.x, p.y, p.z); this.nor.push(n.x, n.y, n.z); this.grow.push(g.x, g.y, g.z);
    this.col.push(c >> 16 & 255, c >> 8 & 255, c & 255, 255); this.part.push(this.current);
  }
  /** A flat face, seen from the side its corners run clockwise from. No outline unless grow is given. */
  face(color, points, grow = null) {
    let n = V();
    for (let i = 1; i + 1 < points.length; i++) n = add(n, cross(sub(points[i], points[0]), sub(points[i + 1], points[0])));
    n = norm(n);
    const s = this.part.length;
    points.forEach((p, i) => this.vertex(p, n, grow ? grow[i] : V(), color));
    for (let i = 1; i + 1 < points.length; i++) this.index.push(s, s + i + 1, s + i);
    return this;
  }
  /** A convex solid through two or more rings with the same number of points. The first and last ring are capped. */
  solid(color, outline, ...rings) {
    const n = rings[0].length, all = rings.flat(), centre = mul(all.reduce(add), 1 / all.length), faces = [all.map((_, i) => i).slice(0, n), all.map((_, i) => i).slice(-n)];
    for (let k = 0; k + 1 < rings.length; k++) for (let j = 0; j < n; j++) { const m = (j + 1) % n; faces.push([k * n + j, k * n + m, (k + 1) * n + m, (k + 1) * n + j]); }
    const touching = all.map(() => []);
    const normals = faces.map(face => {
      let normal = V(), middle = V();
      face.forEach((i, k) => { normal = add(normal, cross(all[i], all[face[(k + 1) % face.length]])); middle = add(middle, mul(all[i], 1 / face.length)); });
      normal = norm(normal);
      if (dot(normal, sub(middle, centre)) < 0) { face.reverse(); normal = mul(normal, -1); }
      face.forEach(i => touching[i].push(normal));
      return normal;
    });
    const grow = touching.map(list => {
      if (!outline) return V();
      const sum = norm(list.reduce(add));
      return mul(sum, 1 / Math.max(0.5, Math.min(1, ...list.map(m => dot(sum, m)))));
    });
    faces.forEach((face, f) => {
      const s = this.part.length;
      face.forEach(i => this.vertex(all[i], normals[f], grow[i], color));
      for (let i = 2; i < face.length; i++) this.index.push(s, s + i, s + i - 1);
    });
    return this;
  }
  box(color, c, size, outline = true) {
    const { x, y, z } = mul(size, 0.5), ring = h => [V(-x, h, -z), V(x, h, -z), V(x, h, z), V(-x, h, z)].map(p => add(c, p));
    return this.solid(color, outline, ring(-y), ring(y));
  }
  /** A round or square bar between two points. Four sides make a square bar with its flats level. */
  bar(color, from, to, w0, w1 = w0, sides = 4, outline = true) {
    const along = norm(sub(to, from)), side = norm(cross(Math.abs(along.y) > 0.99 ? V(0, 0, 1) : V(0, 1, 0), along)), up = cross(along, side), corner = 1 / Math.cos(Math.PI / sides);
    const ring = (at, w) => Array.from({ length: sides }, (_, i) => { const a = (i + 0.5) * 2 * Math.PI / sides; return add(at, mul(add(mul(side, Math.cos(a)), mul(up, Math.sin(a))), w / 2 * corner)); });
    return this.solid(color, outline, ring(from, w0), ring(to, w1));
  }
  /** Upright n-sided block with a bottom and top radius. Flat sides face the compass directions. */
  prism(color, sides, y0, y1, r0, r1, at = V(), outline = true) {
    const corner = 1 / Math.cos(Math.PI / sides);
    const ring = (y, r) => Array.from({ length: sides }, (_, i) => { const a = (i + 0.5) * 2 * Math.PI / sides; return add(at, V(Math.sin(a) * Math.max(r, 0.01) * corner, y, Math.cos(a) * Math.max(r, 0.01) * corner)); });
    return this.solid(color, outline, ring(y0, r0), ring(y1, r1));
  }
  /** A ball with flat faces. rough above zero makes it look like a rock. */
  ball(color, centre, diameter, sides = 10, rough = 0, layers = 6) {
    const rings = [];
    for (let k = 0; k < layers; k++) {
      const tilt = Math.PI * (k + 0.35) / (layers - 0.3), shrink = 1 - rough * ((k * 7 + 3) % 5) / 5;
      rings.push(Array.from({ length: sides }, (_, i) => { const a = (i + rough * k) * 2 * Math.PI / sides; return add(centre, mul(V(Math.sin(tilt) * Math.cos(a), -Math.cos(tilt), Math.sin(tilt) * Math.sin(a)), diameter / 2 * shrink)); }));
    }
    return this.solid(color, true, ...rings);
  }
  geometry() {
    const g = new THREE.BufferGeometry(), f = (name, list, n, type = Float32Array, unit = false) => g.setAttribute(name, new THREE.BufferAttribute(new type(list), n, unit));
    f('position', this.pos, 3); f('normal', this.nor, 3); f('grow', this.grow, 3); f('tint', this.col, 4, Uint8Array, true); f('part', this.part, 1);
    g.setIndex(this.part.length > 65535 ? new THREE.BufferAttribute(new Uint32Array(this.index), 1) : new THREE.BufferAttribute(new Uint16Array(this.index), 1));
    return g;
  }
}

/** Places of many parts, three texels each: the rows of a 3 x 4 matrix. All zero hides a part. */
export class Places {
  constructor(count) {
    this.count = count; this.width = 192;   // 64 parts to a row
    this.data = new Float32Array(this.width * Math.ceil(count * 3 / this.width) * 4);
    this.texture = new THREE.DataTexture(this.data, this.width, this.data.length / 4 / this.width, THREE.RGBAFormat, THREE.FloatType);
    this.texture.needsUpdate = true;
  }
  /** From a column-major 4 x 4 matrix, as three.js keeps them. */
  set(i, m) {
    const d = this.data, o = i * 12;
    for (let r = 0; r < 3; r++) { d[o + r * 4] = m[r]; d[o + r * 4 + 1] = m[4 + r]; d[o + r * 4 + 2] = m[8 + r]; d[o + r * 4 + 3] = m[12 + r]; }
  }
  hide(i) { this.data.fill(0, i * 12, i * 12 + 12); }
  shown(i) { const o = i * 12, d = this.data; return d[o] !== 0 || d[o + 1] !== 0 || d[o + 2] !== 0; }
  changed() { this.texture.needsUpdate = true; }
}

const vertex = (outline, parts) => `
precision highp float; precision highp int; precision highp sampler2D;
in vec3 position, normal, grow; in vec4 tint; ${parts ? 'in float part; uniform sampler2D places; uniform float hidden;' : ''}
uniform mat4 projectionMatrix, viewMatrix; uniform vec3 eye; uniform float thick, least, zoom;
out mediump vec3 shade;
void main() {
  ${parts ? `int k = int(part + 0.5) * 3; ivec2 t = ivec2(k % 192, k / 192);
  vec4 a = texelFetch(places, t, 0), b = texelFetch(places, t + ivec2(1, 0), 0), c = texelFetch(places, t + ivec2(2, 0), 0);
  if (part == hidden) { a = b = c = vec4(0.0); }
  vec4 p = vec4(position, 1.0); vec3 at = vec3(dot(a, p), dot(b, p), dot(c, p));
  #define TURN(v) vec3(dot(a.xyz, v), dot(b.xyz, v), dot(c.xyz, v))` : `vec3 at = position;
  #define TURN(v) (v)`}
  ${outline ? `vec3 g = TURN(grow); float l = length(g);
  // Widens with distance, so that far towers keep a visible line
  if (l > 0.0) at += g / l * length(grow) * clamp(distance(at, eye) * thick * zoom, least, 0.32);
  shade = vec3(${INK});` : `vec3 n = TURN(normal); float lit = dot(n / max(length(n), 1e-5), vec3(-0.449, 0.798, -0.399));
  shade = tint.rgb * (lit > 0.25 ? 1.0 : lit > -0.2 ? 0.874 : 0.72);`}
  gl_Position = projectionMatrix * viewMatrix * vec4(at.x, at.y, -at.z, 1.0);
}`;
const fragment = 'precision mediump float; in mediump vec3 shade; out vec4 color; void main() { color = vec4(shade, 1.0); }';
export const eye = { value: new THREE.Vector3() };         // the camera, in the game's axes
export const zoom = { value: 1 };                          // below 1 for a camera that brings things closer
export const hidden = { value: -1 };                       // the part that is the viewer's own body

/** One or two draw calls: the filled shape, and the same shape blown up and inside out as its outline. */
export function toon(shape, places = null, { outline = true, thick = 0.0024, least = 0.011 } = {}) {
  const geometry = shape.geometry ? shape.geometry() : shape, group = new THREE.Group();
  for (const line of outline ? [false, true] : [false]) {
    const material = new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3, vertexShader: vertex(line, !!places), fragmentShader: fragment, side: line ? THREE.BackSide : THREE.FrontSide,
      uniforms: { places: { value: places?.texture }, eye, hidden, zoom, thick: { value: thick }, least: { value: least } }
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false; mesh.matrixAutoUpdate = false; mesh.renderOrder = line ? 1 : 0;
    group.add(mesh);
  }
  return group;
}
