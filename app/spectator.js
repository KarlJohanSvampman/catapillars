// The computer's view. It needs only the scene and a status, so it works the same for a match played here and one watched from a headset.
import { V, add, sub, mul, yaw, clamp, mix, wrap } from '../core/vec.js';
import { groundHeight } from '../core/land.js';
import { CELL } from '../core/game.js';
import { T } from '../core/tower.js';

const DEG = Math.PI / 180;
export const CAMERAS = ['Commander', 'Behind the tower', 'From the side', 'Whole field', 'Free camera', 'Follow the rock'];
/** The way a camera looks, yaw clockwise from +Z, pitch up. */
const ahead = (y, p) => V(Math.sin(y * DEG) * Math.cos(p * DEG), Math.sin(p * DEG), Math.cos(y * DEG) * Math.cos(p * DEG));
const ease = (dt, speed) => 1 - Math.exp(-dt * speed);

export class Spectator {
  constructor(field, element) {
    this.field = field; this.size = Math.max(field.width, field.depth) * CELL;
    this.at = null; this.pointers = new Map(); this.choose(1);
    element.addEventListener('contextmenu', e => e.preventDefault());
    element.addEventListener('pointerdown', e => { element.setPointerCapture(e.pointerId); this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY }); });
    const up = e => this.pointers.delete(e.pointerId);
    element.addEventListener('pointerup', up); element.addEventListener('pointercancel', up);
    element.addEventListener('pointermove', e => {
      const was = this.pointers.get(e.pointerId); if (!was) return;
      const now = { x: e.clientX, y: e.clientY }, dx = now.x - was.x, dy = now.y - was.y;
      if (this.pointers.size === 2) {
        // Two fingers: spread to zoom, move to pan
        const other = [...this.pointers].find(([id]) => id !== e.pointerId)[1], far = p => Math.hypot(p.x - other.x, p.y - other.y);
        this.zoom(Math.max(far(was), 1) / Math.max(far(now), 1)); this.pan(dx / 2, dy / 2);
      } else if (e.buttons & 6 || e.shiftKey) this.pan(dx, dy);
      else this.rotate(dx, dy);
      this.pointers.set(e.pointerId, now);
    });
    element.addEventListener('wheel', e => { e.preventDefault(); this.zoom(Math.exp(clamp(e.deltaY, -200, 200) * 0.0015)); }, { passive: false });
  }
  /** Switches the camera and forgets how it was turned. The free camera starts where the last one was. */
  choose(i) {
    const free = i === 4 && this.shown;
    this.camera = i; this.glass = false; this.turned = 0; this.tilt = 0; this.offset = V();
    this.distance = [0, 42, 46, this.size * 1.05, free ? Math.max(20, this.shown.distance) : 60, 24][i];
    if (i === 4) { this.fixed = free ? { at: this.shown.centre, yaw: this.shown.yaw, pitch: this.shown.pitch } : { at: V(0, 10, 0), yaw: 30, pitch: -25 }; }
    this.at = null;
  }
  rotate(dx, dy) { const k = this.camera === 0 ? this.glass ? 0.02 : 0.12 : 0.25; this.turned += dx * k * (this.camera === 0 ? -1 : 1); this.tilt += dy * k * (this.camera === 0 ? 1 : -1); }
  zoom(by) { if (this.camera === 0) this.lens = clamp((this.lens ?? 65) * by, 20, 85); else this.distance = clamp(this.distance * by, 6, this.size * 2.2); }
  pan(dx, dy) {
    if (this.camera === 0 || !this.shown) return;
    const k = this.distance * 0.0016, side = yaw(V(1, 0, 0), this.shown.yaw), away = yaw(V(0, 0, 1), this.shown.yaw), steep = Math.sin(-this.shown.pitch * DEG);
    this.offset = add(this.offset, add(mul(side, -dx * k), add(mul(away, dy * k * Math.max(steep, 0)), V(0, dy * k * (1 - Math.max(steep, 0)), 0))));
  }
  /** What to look at right now, before anyone turned the camera. */
  subject(s) {
    const t = s.towers[s.phase === 'over' ? 1 - s.winner : s.standing], deck = add(t.at, V(0, 3 * T.floor, 0));
    switch (this.camera) {
      case 0: return { at: add(t.spot, V(0, T.eye, 0)), yaw: t.turn, pitch: 0 };
      case 1: return { at: add(deck, V(0, -9, 0)), yaw: t.turn, pitch: -17 };
      case 2: return { at: add(deck, V(0, -13, 0)), yaw: t.turn + 90, pitch: -8 };
      case 3: return { at: V(0, 0, -70), yaw: 0, pitch: -52 };
      case 4: return this.fixed;
    }
    if (s.boulder) {
      const v = this.lastRock ? sub(s.boulder, this.lastRock) : V();
      if (v.x * v.x + v.z * v.z > 1e-6) this.rockYaw = Math.atan2(v.x, v.z) / DEG;
      this.lastRock = s.boulder; this.landed = s.boulder; this.landedFor = 0;
      return { at: s.boulder, yaw: this.rockYaw ?? t.turn, pitch: -14 };
    }
    this.lastRock = null;
    if (this.landed && this.landedFor < 4) return { at: this.landed, yaw: this.rockYaw ?? t.turn, pitch: -14 };
    return { at: add(deck, V(0, -2, 0)), yaw: t.turn, pitch: -16 };
  }
  /** Places a three.js camera. head is the headset's real pose, when there is one: { at, yaw, pitch }. */
  place(camera, s, dt, head = null) {
    this.landedFor = (this.landedFor ?? 0) + dt;
    const real = this.camera === 0 && head && s.phase !== 'over', want = real ? head : this.subject(s), k = ease(dt, this.camera === 5 ? 14 : real ? 12 : 7);
    if (!this.at || Math.hypot(want.at.x - this.at.x, want.at.y - this.at.y, want.at.z - this.at.z) > 90) { this.at = want.at; this.yaw = want.yaw; this.pitch = want.pitch; }
    this.at = add(this.at, mul(sub(want.at, this.at), k)); this.yaw += wrap(want.yaw - this.yaw) * k; this.pitch = mix(this.pitch, want.pitch, k);
    this.tilt = clamp(this.tilt, -89 - this.pitch, 89 - this.pitch);
    const y = this.yaw + this.turned, p = this.pitch + this.tilt, centre = add(this.at, this.offset);
    let eye = sub(centre, mul(ahead(y, p), this.distance));
    // Never inside a hill or under the ground
    eye = V(eye.x, Math.max(eye.y, groundHeight(this.field, eye.x, eye.z) + 1.5), eye.z);
    this.shown = { centre, yaw: y, pitch: p, distance: this.distance };
    camera.position.set(eye.x, eye.y, -eye.z);
    if (this.distance > 0) camera.lookAt(centre.x, centre.y, -centre.z); else camera.rotation.set(p * DEG, -y * DEG, 0, 'YXZ');
    const lens = this.camera === 0 ? this.glass ? 65 : this.lens ?? 65 : 50;
    if (camera.fov !== lens) { camera.fov = lens; camera.updateProjectionMatrix(); }
  }
}
