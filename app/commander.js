// The commander in the headset: stands on one of the four platforms, with the orders on the left hand and a pointer in the right.
import * as THREE from 'three';
import { V, add, sub, yaw, wrap } from '../core/vec.js';
import { T } from '../core/tower.js';
import { hidden } from '../view/mesh.js';
import { GLASS, Spyglass, slide, looksInto } from '../view/spyglass.js';
import { OrderBoard, BigPanel } from './board.js';

const DEG = Math.PI / 180, REACH = 0.4, HANGING = -40, SEATED = 1.35;
// The spyglass hangs on the right of the belt, seen from the eyes. A hand takes it within REACHED of its middle.
const BELT = { right: 0.2, down: 0.5, ahead: 0.26 }, REACHED = 0.18, IN_HAND = 0.2, NEAR = 0.1;
const game = v => V(v.x, v.y, -v.z);
const p3 = new THREE.Vector3(), d3 = new THREE.Vector3(), q3 = new THREE.Quaternion();
const paint = (color, extra) => new THREE.MeshBasicMaterial({ color, ...extra });

export class Commander {
  constructor(renderer, camera, control) {
    this.renderer = renderer; this.camera = camera; this.control = control;
    this.rig = new THREE.Group(); this.turned = 0; this.stand = { x: 0, z: 0, raise: 0 }; this.dark = 1; this.hands = {}; this.held = null;
    this.board = new OrderBoard(); this.panel = new BigPanel(); this.code = '';
    // A curtain close to the eyes. It is only drawn while it covers something.
    this.curtain = new THREE.Mesh(new THREE.SphereGeometry(0.4, 12, 8), paint(0x1b2430, { side: THREE.BackSide, transparent: true, depthTest: false, depthWrite: false }));
    this.curtain.renderOrder = 20; this.curtain.frustumCulled = false;
    this.ray = new THREE.Mesh(new THREE.BoxGeometry(0.0025, 0.0025, 1).translate(0, 0, -0.5), paint(0xffd23f, { transparent: true, depthTest: false })); this.ray.renderOrder = 23;
    this.dot = new THREE.Mesh(new THREE.SphereGeometry(0.005, 10, 8), paint(0xffffff, { transparent: true, depthTest: false })); this.dot.renderOrder = 24;
    for (const m of [this.panel.mesh.material, this.board.mesh.material]) m.depthTest = false;
    this.glass = new Spyglass(); this.glassHand = null; this.body = 0;
    this.rig.add(this.panel.mesh, this.dot, this.glass.root);
    this.controllers = [0, 1].map(i => {
      const c = renderer.xr.getController(i), glove = new THREE.Group();
      // A gauntlet: cuff and fist, with its outline as an inside-out shell
      for (const [w, l, z, color] of [[0.075, 0.07, 0.03, 0xb9c2c9], [0.09, 0.07, 0.1, 0x7c858d]]) for (const line of [0, 1]) {
        const g = new THREE.Mesh(new THREE.BoxGeometry(w + line * 0.008, w * 0.8 + line * 0.008, l + line * 0.008), paint(line ? 0x221c24 : color, { side: line ? THREE.BackSide : THREE.FrontSide }));
        g.position.z = z; glove.add(g);
      }
      c.add(glove); c.userData.glove = glove; this.rig.add(c);
      c.addEventListener('connected', e => { c.userData.input = e.data; this.hands[e.data.handedness] = c; if (e.data.handedness === 'left') { c.add(this.board.mesh); this.board.mesh.position.set(0, 0.16, -0.06); this.board.mesh.rotation.x = -0.6; } else c.add(this.ray); });
      c.addEventListener('disconnected', () => { for (const h in this.hands) if (this.hands[h] === c) delete this.hands[h]; if (this.glassHand === c) this.glassHand = null; c.userData.input = null; });
      c.addEventListener('selectstart', () => this.trigger(c));
      c.addEventListener('squeezestart', () => { if (this.takeGlass(c)) return; const p = this.armOf(c); if (p && this.duel.canOrder) { this.control.aimAt(p); this.buzz(c, 0.6, 40); } });
      c.addEventListener('squeezeend', () => { if (this.glassHand === c) { this.glassHand = null; this.buzz(c, 0.2, 15); } });
      return c;
    });
    this.keys = new Map();
    control.pointing = () => this.active ? this.pointing() : null;
  }
  get duel() { return this.control.duel; }
  get active() { return this.renderer.xr.isPresenting; }
  static async supported() { try { return !!navigator.xr && await navigator.xr.isSessionSupported('immersive-vr'); } catch { return false; } }

  async enter() {
    const session = await navigator.xr.requestSession('immersive-vr', { requiredFeatures: ['local-floor'] });
    const xr = this.renderer.xr;
    xr.setReferenceSpaceType('local-floor');
    await xr.setSession(session);
    xr.setFoveation(1);
    try { if (session.supportedFrameRates?.includes(72)) await session.updateTargetFrameRate(72); } catch { /* keeps its own rate */ }
    this.rig.add(this.camera); this.camera.add(this.curtain); this.dark = 1; this.settle = 0; this.gone = null; this.was = ''; this.centre();
    session.addEventListener('end', () => { this.rig.remove(this.camera); this.camera.remove(this.curtain); hidden.value = -1; this.held = null; this.glassHand = null; this.glass.live = false; this.camera.near = NEAR; this.camera.updateProjectionMatrix(); this.keys.clear(); this.control.voice?.stop(); this.duel.pointedSpot = -1; this.onEnd?.(); });
  }
  leave() { this.renderer.xr.getSession()?.end(); }

  // ---------- where the commander stands ----------
  /** The headset in the room: position, and the way it faces, clockwise. */
  get inRoom() { const m = this.camera.matrix.elements, p = p3.setFromMatrixPosition(this.camera.matrix); return { x: p.x, y: p.y, z: -p.z, yaw: Math.atan2(-m[8], m[10]) / DEG }; }
  /** Puts the head over the middle of the platform, whatever way the player moved in the room. */
  centre() { const h = this.inRoom; this.stand = { x: h.x, z: h.z, raise: this.stand.raise }; }
  /** At the start of a turn: facing the tower's front, and lifted when sitting, so that everyone sees over the wall. */
  measure() { const h = this.inRoom; this.turned = -h.yaw; this.stand = { x: h.x, z: h.z, raise: h.y < SEATED && h.y > 0.3 ? T.eye - h.y : 0 }; this.body = h.yaw; }
  placeRig() {
    const t = this.duel.own;
    // When the tower falls, the commander stays in the air and watches, because falling with it would make anyone sick
    if (!t.walls.destroyed || !this.gone) this.gone = { at: t.spotPlace(t.spot), turn: t.turn };
    const turn = this.gone.turn + this.turned, at = sub(this.gone.at, yaw(V(this.stand.x, 0, this.stand.z), turn));
    this.rig.position.set(at.x, at.y + this.stand.raise, -at.z); this.rig.rotation.y = -turn * DEG;
  }

  // ---------- hands ----------
  buzz(c, strength, ms) { try { c.userData.input?.gamepad?.hapticActuators?.[0]?.pulse(strength, ms); } catch { /* no buzzing on this one */ } }
  lineOf(c) { c.updateWorldMatrix(true, false); return { from: p3.setFromMatrixPosition(c.matrixWorld).clone(), way: d3.set(0, 0, -1).applyQuaternion(q3.setFromRotationMatrix(c.matrixWorld)).clone() }; }
  /** Where a hand points, in degrees from the tower's front and above the horizon. */
  armOf(c) { const { way } = this.lineOf(c); return { bearing: Math.round(wrap(Math.atan2(way.x, -way.z) / DEG - this.duel.current.turn)), pitch: Math.round(Math.asin(Math.max(-1, Math.min(1, way.y))) / DEG) }; }
  /** The arm stretched out furthest, or null. The pointing arm is read when the talk button is let go. */
  pointing() {
    const head = new THREE.Vector3().setFromMatrixPosition(this.camera.matrixWorld); let best = null, furthest = REACH;
    for (const c of Object.values(this.hands)) {
      const { from } = this.lineOf(c), reach = Math.hypot(from.x - head.x, from.z - head.z), p = this.armOf(c);
      if (reach >= furthest && p.pitch >= HANGING) { furthest = reach; best = p; }
    }
    return best;
  }
  // ---------- the spyglass ----------
  /** How far a hand is from the spyglass on the belt. */
  fromGlass(c) { return p3.set(0, 0, -GLASS.length / 2).applyMatrix4(this.glass.root.matrix).distanceTo(c.position); }
  takeGlass(c) {
    if (!this.glass.root.visible || this.glassHand || this.fromGlass(c) > REACHED) return false;
    this.glassHand = c; this.nearGlass = null; this.buzz(c, 0.5, 30); return true;
  }
  placeGlass(dt, there) {
    const g = this.glass, r = g.root, h = this.inRoom, c = this.glassHand; r.visible = there;
    if (!there) this.glassHand = null;
    // The belt follows the head only when it turns far, so that looking down at it doesn't push it away
    const off = wrap(h.yaw - this.body); if (Math.abs(off) > 40) this.body = wrap(h.yaw - Math.sign(off) * 40);
    let live = false;
    for (const x of this.controllers) x.userData.glove.position.z = 0;
    if (this.glassHand) {
      r.scale.setScalar(1); r.quaternion.copy(c.quaternion); r.position.set(0, 0, IN_HAND).applyQuaternion(c.quaternion).add(c.position); r.updateMatrix();
      const eyes = () => { const back = r.matrix.clone().invert(); return [-0.032, 0.032].map(x => new THREE.Vector3(x, 0, 0).applyMatrix4(this.camera.matrix).applyMatrix4(back)); };
      const push = slide(eyes()); if (push) { r.position.add(d3.set(0, 0, -push).applyQuaternion(r.quaternion)); r.updateMatrix(); c.userData.glove.position.z = -push; }   // the fist goes along
      live = looksInto(eyes());
    } else {
      const a = this.body * DEG, s = Math.sin(a), k = Math.cos(a);
      r.position.set(h.x + s * BELT.ahead + k * BELT.right, h.y - BELT.down + GLASS.length / 2, -(h.z + k * BELT.ahead - s * BELT.right));
      r.rotation.set(-Math.PI / 2, 0, 0); r.updateMatrix();
      const was = this.nearGlass; this.nearGlass = there ? Object.values(this.hands).find(x => this.fromGlass(x) < REACHED) ?? null : null;
      if (this.nearGlass && this.nearGlass !== was) this.buzz(this.nearGlass, 0.15, 10);
      r.scale.setScalar(this.nearGlass ? 1.12 : 1);
    }
    g.aim(dt, live);
    const near = this.glassHand ? 0.03 : NEAR; if (this.camera.near !== near) { this.camera.near = near; this.camera.updateProjectionMatrix(); }
  }
  trigger(c) {
    if (c !== this.pointer) return;
    if (this.aimed?.b) {
      const b = this.aimed.b; this.buzz(c, 0.5, 25);
      if (b.do === 'page') this.board.page = b.page;
      else { if (b.do === 'ready') this.measure(); this.control.press(b); }
    } else if (this.duel.pointedSpot >= 0) { this.duel.teleport(this.duel.pointedSpot); this.centre(); this.dark = 1; this.buzz(c, 0.4, 25); }
  }
  get pointer() { return this.hands.right ?? this.hands.none ?? this.hands.left; }
  point(big) {
    const c = this.pointer, was = this.aimed?.id ?? this.duel.pointedSpot; this.aimed = null; this.duel.pointedSpot = -1;
    const busy = !c || c === this.glassHand || this.glass.live;
    this.ray.visible = this.dot.visible = !busy; for (const b of [this.board, this.panel]) b.hover = null;
    if (busy) return;
    const { from, way } = this.lineOf(c), caster = this.caster ??= new THREE.Raycaster(); caster.set(from, way);
    let far = 3;
    const panels = [big ? this.panel : null, this.board.mesh.visible && this.hands.left && c !== this.hands.left ? this.board : null].filter(Boolean);
    for (const b of panels) {
      const hit = caster.intersectObject(b.mesh, false)[0];
      if (hit) { far = hit.distance; this.aimed = b.at(hit.uv) ?? { id: 'panel' }; b.hover = this.aimed.id; this.dot.position.copy(this.rig.worldToLocal(hit.point)); }
    }
    this.dot.visible = !!this.aimed;
    if (!this.aimed && this.duel.canOrder) {
      let nearest = 0.7;
      const t = this.duel.own;
      for (let i = 0; i < 4; i++) if (i !== t.spot) {
        const p = add(t.spotPlace(i), V(0, 1.1, 0)), to = d3.set(p.x, p.y, -p.z).sub(from), along = to.dot(way), off = Math.sqrt(Math.max(0, to.lengthSq() - along * along));
        if (along > 0 && off < nearest) { nearest = off; this.duel.pointedSpot = i; far = along; }
      }
    }
    this.ray.scale.z = far;
    const now = this.aimed?.id ?? this.duel.pointedSpot;
    if (now !== was && now !== -1 && now !== 'panel') this.buzz(c, 0.15, 10);
  }
  buttons() {
    for (const c of this.controllers) {
      const g = c.userData.input?.gamepad; if (!g) continue;
      // A or X, held down to speak
      const talk = !!g.buttons[4]?.pressed;
      if (talk && !this.held) { this.held = c; this.control.talk(true); this.buzz(c, 0.3, 20); } else if (!talk && this.held === c) { this.held = null; this.control.talk(false); this.buzz(c, 0.2, 10); }
      const x = g.axes[2] ?? 0, push = Math.abs(x) > 0.7 ? Math.sign(x) : 0;
      if (push && !this.keys.get(c)) { this.turned += push * 45; this.centreKeepingFace(); }
      this.keys.set(c, push);
    }
  }
  centreKeepingFace() { this.centre(); this.dark = Math.max(this.dark, 0.6); }

  // ---------- every frame ----------
  /** After the duel has moved, before drawing. */
  update(dt, status) {
    const d = this.duel, s = status, over = s.phase === 'over', big = s.phase === 'ready' || s.showResult;
    if (this.settle < 20) { this.settle++; if (this.settle === 20) { this.measure(); this.panelPut = false; } }   // the first frames have no headset position
    this.placeRig(); this.rig.updateMatrixWorld(true);
    // Each player starts from a dark view, so that nobody sees the other's plans, and turning the tower doesn't make anyone sick
    const goal = s.phase === 'ready' ? (this.settle < 20 || s.standing !== s.player ? 1 : 0.88) : d.own.turning ? 0.93 : 0;
    this.dark += Math.max(-dt * 2.5, Math.min(dt * 5, goal - this.dark));
    this.curtain.visible = this.dark > 0.01; this.curtain.material.opacity = this.dark;
    hidden.value = d.own.nodes.commander.part;
    this.panel.mesh.visible = big; this.placeGlass(dt, !big);
    this.board.mesh.visible = !big && !over && !this.glass.live && this.glassHand !== this.hands.left;
    const moment = `${s.phase}${s.player}${s.showResult}`;
    if (big && (this.was !== moment || !this.panelPut)) {
      // In front of the face, wherever the last player left it
      const h = this.inRoom, a = h.yaw * DEG; this.panel.mesh.position.set(h.x + Math.sin(a) * 1.7, h.y - 0.1, -(h.z + Math.cos(a) * 1.7)); this.panel.mesh.rotation.y = -a; this.panelPut = this.settle >= 20;
      this.panel.mesh.updateMatrixWorld(true);
    }
    this.was = moment;
    // While men are out, the way back is one press away
    if (s.boarding.on !== this.wasBoarding) { if (s.boarding.on) this.board.page = 'boarding'; this.wasBoarding = s.boarding.on; }
    this.point(big); this.buttons();
    if (big) this.panel.show({ s: { phase: s.phase, player: s.player, winner: s.winner, reason: s.reason, canStart: s.canStart }, code: this.code, canWatch: true });
    else if (!over) this.board.show({ s: { ...s, boulder: null, towers: s.towers.map(t => ({ depth: t.depth, down: t.down, integrity: t.integrity })), missed: 0, problems: 0 }, page: this.board.page });
  }
  /** For a watching computer. */
  get head() {
    const p = game(p3.setFromMatrixPosition(this.camera.matrixWorld)), w = d3.set(0, 0, -1).applyQuaternion(q3.setFromRotationMatrix(this.camera.matrixWorld));
    return { at: p, yaw: Math.atan2(w.x, -w.z) / DEG, pitch: Math.asin(Math.max(-1, Math.min(1, w.y))) / DEG };
  }
}
