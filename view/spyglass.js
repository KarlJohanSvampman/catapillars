// The commander's spyglass: a brass tube with a camera at its far end, and that camera's picture on the glass at the near end.
// In three.js axes: the glass one looks into is at the origin, and the tube points along -Z.
import * as THREE from 'three';
import { eye, zoom } from './mesh.js';

export const GLASS = {
  length: 0.42, lens: 0.032,       // metres: the whole tube, and the radius of the glass one looks into
  field: 9,                        // degrees the camera sees. Smaller brings things closer
  relief: 0.07,                    // the glass never comes closer to the eye than this
  picture: 768,                    // pixels each way. The first thing to lower if the headset can't keep up
  steady: 14                       // how fast the picture follows the hand. Lower is calmer
};
const BRASS = 0xe0a63a, DARK = 0x9a6424, LEATHER = 0x7a4a33, INK = 0x221c24, SIDES = 20;
// Along the tube, from the eye outward: where a band starts and ends, its two radii and its colour
const BANDS = [
  [0, 0.022, 0.039, 0.039, BRASS], [0.022, 0.03, 0.039, 0.026, DARK], [0.03, 0.15, 0.026, 0.026, LEATHER], [0.15, 0.165, 0.031, 0.031, BRASS],
  [0.165, 0.28, 0.029, 0.029, DARK], [0.28, 0.295, 0.035, 0.035, BRASS], [0.295, 0.39, 0.032, 0.034, LEATHER], [0.39, GLASS.length, 0.041, 0.041, BRASS]
];

/** All bands in one shape. With line above zero it is that much fatter and all ink, for the outline. */
function tube(line = 0) {
  const pos = [], col = [], index = [], c = new THREE.Color();
  const ring = (z, r, color) => {
    for (let i = 0; i <= SIDES; i++) {
      const a = i / SIDES * 2 * Math.PI; pos.push(Math.cos(a) * r, Math.sin(a) * r, -z);
      c.set(color).multiplyScalar(line ? 1 : Math.sin(a + 0.5) > -0.2 ? 1 : 0.55); col.push(c.r, c.g, c.b);
    }
  };
  const join = (z0, r0, z1, r1, color) => {
    const s = pos.length / 3, n = SIDES + 1; ring(z0, r0, color); ring(z1, r1, color);
    for (let i = 0; i < SIDES; i++) index.push(s + i, s + n + i, s + n + i + 1, s + i, s + n + i + 1, s + i + 1);
  };
  // The rims at both ends lie flat around the glass
  join(line ? -line : 0, line ? 0.0001 : GLASS.lens, line ? -line : 0, 0.039 + line, BRASS);
  let last = null;
  for (const [z0, z1, r0, r1, color] of BANDS) {
    const from = z0 - (z0 === 0 ? line : 0), to = z1 + (z1 === GLASS.length ? line : 0);
    if (last) join(from, last + line, from, r0 + line, last > r0 ? BRASS : color);
    join(from, r0 + line, to, r1 + line, color); last = r1;
  }
  join(GLASS.length + line, 0.041 + line, GLASS.length + line, line ? 0.0001 : 0.034, BRASS);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(index);
  return g;
}

/** How far to push the tube away along its own length, so that the glass stays in front of the eye. eyes: their places in the tube's axes. */
export function slide(eyes) {
  const near = eyes.map(e => ({ z: e.z, off: Math.hypot(e.x, e.y) })).sort((a, b) => a.off - b.off)[0];
  if (near.z < -GLASS.length || near.z >= GLASS.relief) return 0;
  return (GLASS.relief - near.z) * Math.min(1, Math.max(0, (0.09 - near.off) / 0.03));
}
/** Whether an eye is where it can see into the glass. Only then is the picture worth drawing. */
export const looksInto = eyes => eyes.some(e => e.z > 0.01 && e.z < 0.5 && Math.hypot(e.x, e.y) < 0.05 + e.z * 0.8);

export class Spyglass {
  constructor() {
    this.root = new THREE.Group(); this.root.visible = false; this.live = false;
    this.camera = new THREE.PerspectiveCamera(GLASS.field, 1, 0.3, 2600);
    // How much larger things look than from the bare eye: lines must stay as thin as they are there
    this.power = Math.tan(25 * Math.PI / 180) / Math.tan(GLASS.field / 2 * Math.PI / 180);
    this.target = new THREE.WebGLRenderTarget(GLASS.picture, GLASS.picture, { samples: 4 });
    const plain = (color, side = THREE.FrontSide) => new THREE.MeshBasicMaterial({ color, side });
    const body = new THREE.Mesh(tube(), new THREE.MeshBasicMaterial({ vertexColors: true })), line = new THREE.Mesh(tube(0.002), plain(INK, THREE.BackSide));
    const far = new THREE.Mesh(new THREE.CircleGeometry(0.034, SIDES), plain(0xbfe6f2)); far.rotation.y = Math.PI; far.position.z = -GLASS.length;
    // The picture holds finished screen colours, so it is shown as it is
    this.lens = new THREE.Mesh(new THREE.CircleGeometry(GLASS.lens, 40), new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3, uniforms: { picture: { value: this.target.texture }, live: { value: 0 } },
      vertexShader: 'in vec3 position; in vec2 uv; uniform mat4 projectionMatrix, modelViewMatrix; out vec2 at; void main() { at = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `precision mediump float; in vec2 at; uniform sampler2D picture; uniform float live; out vec4 color;
void main() { vec3 c = mix(vec3(0.75, 0.9, 0.95), texture(picture, at).rgb, live); color = vec4(mix(c, vec3(0.13, 0.11, 0.14), smoothstep(0.455, 0.475, distance(at, vec2(0.5)))), 1.0); }`
    }));
    this.root.add(body, line, far, this.lens);
    for (const m of this.root.children) m.frustumCulled = false;
    this.steady = new THREE.Quaternion(); this.sky = new THREE.Color(); this.was = new THREE.Color();
  }
  /** After the tube has its place. live: someone looks into it. */
  aim(dt, live) {
    if (!live || !this.live) this.steady.copy(this.root.quaternion);
    else this.steady.slerp(this.root.quaternion, 1 - Math.exp(-dt * GLASS.steady));   // a hand shakes, and the glass would make it six times worse
    this.live = live; this.lens.material.uniforms.live.value = live ? 1 : 0;
  }
  /** Draws what the far end sees. Call it before the frame itself is drawn. */
  render(renderer, world) {
    if (!this.live || !this.root.visible) return;
    this.root.updateWorldMatrix(true, false);
    const c = this.camera; c.position.set(0, 0, -GLASS.length).applyMatrix4(this.root.matrixWorld);
    this.root.parent.getWorldQuaternion(c.quaternion).multiply(this.steady); c.updateMatrixWorld();
    const target = renderer.getRenderTarget(), xr = renderer.xr.enabled, alpha = renderer.getClearAlpha();
    renderer.getClearColor(this.was); this.sky.copy(this.was).convertLinearToSRGB();   // three.js would leave the sky too dark in a picture
    eye.value.set(c.position.x, c.position.y, -c.position.z); zoom.value = 1 / this.power;
    renderer.xr.enabled = false; renderer.setClearColor(this.sky, alpha); renderer.setRenderTarget(this.target);
    renderer.render(world, c);
    renderer.setRenderTarget(target); renderer.setClearColor(this.was, alpha); renderer.xr.enabled = xr; zoom.value = 1;
  }
}
