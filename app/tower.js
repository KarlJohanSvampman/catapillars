// One whole tower in the duel. It plays accepted orders one after another: the helmsman takes the wheel or a lever before
// the tower moves, and the crew walks up to the catapult before it does.
import { V, add, sub, rot, yaw, qyaw, qalong, mix, smooth, clamp01, towards, wrap } from '../core/vec.js';
import { T, sink, legPose, legStep, legTurnStep, ramp } from '../core/tower.js';
import { CELL } from '../core/game.js';
import { SIZES, catapultRules as R, walkTimes, gameRules, damageRules } from '../core/rules.js';
import { Catapult } from '../core/catapult.js';
import { Walls } from '../core/damage.js';
import { TowerCommands, sharedPoints } from '../core/commands.js';
import { CrewSim, MEN, starAt } from '../core/crew.js';
import { BattlePlan } from '../core/formations.js';
import { cupAt } from '../core/land.js';
import { pointOf, K } from '../core/knight.js';
import { deckPlan } from '../core/boarding.js';
import { eye } from '../view/mesh.js';
import { buildTower, STROKES } from '../view/parts.js';

const DEG = Math.PI / 180, STRIDES = 5, STRIDES_TURN = 3, SAG = 3.2;
/** Runs generators that yield once a frame. */
class Routine { constructor(work) { this.stack = [work]; } step() { while (this.stack.length) { const { done, value } = this.stack.at(-1).next(); if (done) this.stack.pop(); else if (value) this.stack.push(value); else return true; } return false; } }

export class Tower {
  constructor(duel, player) {
    this.duel = duel; this.player = player; this.game = duel.game;
    const state = this.state = this.game.towers[player], f = this.game.field;
    this.nodes = buildTower(duel.actors, player);
    this.ground = V(f.worldX(state.cell.x), 0, f.worldZ(state.cell.z)); this.turn = state.heading * 90; this.depth = 0; this.sag = 0; this.sagWait = -1;
    this.walls = new Walls(damageRules); this.sim = new CrewSim();
    this.plan = new BattlePlan(this.sim.figures);   // who is in which group, and how they fight
    this.catapult = new Catapult(sharedPoints(this.game, player));
    this.spot = 0; this.lowered = [false, false, false, false]; this.spotHeight = [0, 0, 0, 0].map(() => T.spotRaise);
    this.moves = []; this.moving = null; this.turning = false;                // helm
    this.acts = []; this.acting = null; this.arm = R.startPitch; this.armLean = 100; this.armUp = false; this.stopPitch = R.startPitch; this.bearing = 0; this.rock = null;
    this.shownAmmo = { ...this.catapult.ammo }; this.dead = false; this.time = 0; this.labelsFor = 0;
    this.commands = new TowerCommands(this.game, player, this.catapult);
    Object.assign(this.commands, {
      canOrder: () => duel.canOrder && this.game.current === player,
      helm: (kind, squares) => {
        const undo = this.game.remember(player), r = this.game.give(kind, squares);
        if (r.accepted) duel.queue(player, () => this.moves.push(r), () => this.moves.length > 0 || !!this.moving, undo);
        return r;
      },
      shoot: (kind, amount, size) => {
        const undo = this.catapult.remember(), step = this.catapult.give(kind, amount, size);
        if (step.done && step.cost > 0) duel.queue(player, () => this.acts.push(step), () => this.acts.length > 0 || !!this.acting, undo);
        return step;
      },
      platform: down => this.movePlatform(down),
      platformLowered: () => this.lowered[this.spot],
      endTurn: () => duel.endTurn(),
      board: () => duel.board(this), fallBack: () => duel.fallBack(this), boarding: () => duel.boarding?.player === player,
      battle: order => { this.labelsFor = 6; return this.plan.give(order, duel.boarding?.player === player); },
      refusal: () => duel.boarding ? 'Not while our men are boarding, commander.' : this.sim.anyoneFit ? null : 'Nobody is left on their feet to do that, commander.'
    });
    this.planks = [0, 1, 2, 3].map(() => ({ raised: 0, tipped: 0, crank: 0 })); this.hatch = 0;
    this.pose(0, 0, 0); this.showCatapult();
  }
  /** One order that has been understood. The contract is described in core/commands.js. */
  carry(command) { return this.commands.carry(command); }
  report() { return this.commands.report(); }

  get at() { return V(this.ground.x, this.nodes.body.position.y, this.ground.z); }
  get quat() { return qyaw(this.turn); }
  get busy() { return this.moves.length > 0 || !!this.moving || this.acts.length > 0 || !!this.acting || this.spotHeight.some((h, i) => h !== this.spotGoal(i)); }
  /** A point given from the deck's centre, in the world. */
  fromDeck(p) { return add(add(this.at, V(0, 3 * T.floor, 0)), yaw(p, this.turn)); }
  /** The surface of a standing spot. */
  spotPlace(i) { const a = (45 + 90 * i) * DEG; return this.fromDeck(V(Math.sin(a) * T.spotDistance, this.spotHeight[i], Math.cos(a) * T.spotDistance)); }
  spotGoal(i) { return T.spotRaise - (this.lowered[i] ? T.spotTravel : 0); }
  /** What core/land.js needs to know to hit this tower. */
  get target() { return { at: this.at, yaw: this.turn, walls: this.walls, spots: this.spotHeight, bearing: this.bearing, commander: this.lowered[this.spot] ? null : this.spotPlace(this.spot) }; }

  movePlatform(down) {
    const i = this.spot;
    if (this.lowered[i] === down) return { done: true, said: down ? 'Your platform is already down.' : 'Your platform is already up.' };
    if (this.spotHeight[i] !== this.spotGoal(i)) return { done: false, said: 'Your platform is still moving.' };
    if (!this.game.trySpend(gameRules.platformCost)) return { done: false, said: 'Not enough action points to move the platform.' };
    this.lowered[i] = down;
    this.sim.signal(45 + 90 * i, 2.5);
    return { done: true, said: down ? 'Lowering your platform.' : 'Raising your platform.' };
  }
  standOn(spot) { this.spot = spot; this.nodes.spots[spot].add(this.nodes.commander); }
  killed() { this.dead = true; this.nodes.commander.rotation.x = -Math.PI / 2; this.nodes.commander.position.y = 0.3; }

  // ---------- walking, turning and digging ----------
  *move(order) {
    const sim = this.sim, k = order.kind, turn = { turnLeft: -1, turnRight: 1, turnAround: 2 }[k] ?? 0, dig = { burrow: 1, rise: -1 }[k] ?? 0;
    const time = turn ? Math.abs(turn) * walkTimes.quarterTurn : dig ? walkTimes.level : walkTimes.square * order.squaresMoved;
    if (turn) sim.steer(turn, time); else if (dig) sim.drill(dig > 0, time); else sim.forward(order.squaresMoved / order.affordable, time);
    while (!sim.helmReady) yield;
    const from = { ground: this.ground, turn: this.turn, depth: this.depth }, way = yaw(V(0, 0, 1), this.turn);
    this.turning = turn !== 0;
    for (let t = 0; t < 1;) {
      t = Math.min(1, t + this.dt / time);
      const s = ramp(t), weight = clamp01(Math.min(t, 1 - t) * 12), gone = s * order.squaresMoved * CELL;
      this.ground = add(from.ground, V(way.x * gone, 0, way.z * gone)); this.turn = from.turn + turn * 90 * s; this.depth = from.depth + dig * s;
      if (dig) this.nodes.drill.rotation.y += 9.4 * this.dt;
      this.pose(s * STRIDES * order.squaresMoved, s * STRIDES_TURN * turn, weight);
      if (t < 1) yield;
    }
    // Land exactly on the grid
    this.turn = wrap(Math.round(this.turn / 90) * 90); this.depth = Math.round(this.depth); this.turning = false;
    this.pose(0, 0, 0);
  }
  pose(walk, turn, weight) {
    const n = this.nodes, depth = this.sag > 0 ? this.sag / sink(1) : this.depth;
    n.tower.position.set(this.ground.x, 0, this.ground.z); n.tower.rotation.y = this.turn * DEG; n.body.position.y = T.belly - sink(depth);
    // The drill is drawn in while standing
    n.drill.position.y = mix(2.95, 0, smooth(this.depth * 6)); n.drill.visible = this.depth > 0;
    const heap = smooth(this.depth * 1.5 - 0.3);
    n.dirt.visible = heap > 0.01; n.dirt.scale.y = Math.max(heap, 0.01);
    for (let i = 0; i < T.legs; i++) {
      const shift = walk ? legStep(i, walk, weight, V(0, 0, 1), CELL / STRIDES) : turn ? legTurnStep(i, Math.abs(turn), weight, Math.sign(turn) * Math.PI / 2 / STRIDES_TURN) : V();
      const p = legPose(i, depth, shift), put = (node, at, to) => { const q = qalong(sub(to, at)); node.position.set(at.x, at.y, at.z); node.quaternion.set(q.x, q.y, q.z, q.w); };
      put(n.upper[i], p.hip, p.knee); put(n.lower[i], p.knee, p.foot);
    }
  }
  /** The legs give way under a falling tower. A dug-in tower has nowhere to go. */
  giveWay(delay) { if (this.depth === 0) this.sagWait = delay; this.sim.tumble(); }

  // ---------- catapult ----------
  *act(step) {
    const sim = this.sim, pace = () => Math.max(0.05, sim.pace), seconds = (d, speed) => Math.max(R.leastSeconds, Math.abs(d) / speed) / pace();
    const over = function* (time, each) { for (let t = 0; t < 1;) { yield; t = Math.min(1, t + this.dt / time); each?.(t); } }.bind(this);
    const ready = function* () { while (!sim.crewReady) yield; };
    const turnBy = wrap(step.bearing - this.bearing), pitchBy = step.pitch - this.stopPitch;
    if (Math.abs(turnBy) > 0.001) {
      sim.getReadyToTurn(turnBy); yield ready();
      const from = this.bearing;
      yield over(seconds(turnBy, R.turnSpeed), t => { this.bearing = from + turnBy * t; });
      this.bearing = step.bearing; sim.done();
    }
    if (Math.abs(pitchBy) > 0.001) {
      sim.getReadyToPitch(); yield ready();
      const from = this.stopPitch;
      yield over(seconds(pitchBy, R.pitchSpeed), t => { this.stopPitch = from + pitchBy * t; if (this.armUp) this.armLean = this.stopPitch; });
      sim.done();
    }
    if (step.shot) {
      sim.getReadyToFire(); yield ready();
      yield over(R.swingSeconds, t => { this.armLean = mix(100, this.stopPitch, t * t); });
      this.armUp = true; this.rock = null; sim.done();
      this.duel.launch(this, step.shot, this.fromDeck(yaw(cupAt(step.pitch), this.bearing)), this.turn + this.bearing);
      yield over(0.6);
    } else if (step.kind === 'load' || step.kind === 'unload') {
      if (this.armUp) {
        // The arm is still up from the last throw
        const from = this.armLean;
        yield over(R.windSeconds / pace(), t => { this.armLean = mix(from, 100, t); });
        this.armUp = false;
      }
      if (step.kind === 'load') { sim.fetchRock(SIZES.indexOf(step.size)); yield ready(); this.shownAmmo[step.size]--; const time = R.loadSeconds / pace(); sim.bringRock(time); yield over(time); }
      else { sim.takeRockOut(SIZES.indexOf(this.rock)); yield ready(); yield over(R.loadSeconds / pace()); }
      this.rock = step.loaded; sim.done();
    }
  }
  showCatapult() {
    const n = this.nodes, lean = (node, d) => { node.rotation.x = -d * DEG; };
    n.turntable.rotation.y = this.bearing * DEG; lean(n.arm, this.armLean); lean(n.stop, this.stopPitch);
    n.cup.visible = !!this.rock; if (this.rock) n.cup.scale.setScalar(R.radius[this.rock]);
    for (const s of SIZES) n.rack[s].forEach((b, i) => { b.visible = this.shownAmmo[s] > i; });
  }

  // ---------- every frame ----------
  update(dt) {
    this.dt = dt; this.time += dt;
    if (this.sagWait >= 0) {
      this.sagWait -= dt;
      if (this.sagWait < 0) this.sag = 0.001;
    }
    if (this.sag > 0 && this.sag < SAG) { this.sag = Math.min(SAG, this.sag + dt * (1 + this.sag * 2.4)); this.pose(0, 0, 0); }
    if (!this.walls.destroyed) {
      if (!this.moving && this.moves.length) this.moving = new Routine(this.move(this.moves.shift()));
      if (this.moving && !this.moving.step()) this.moving = null;
      if (!this.acting && this.acts.length) this.acting = new Routine(this.act(this.acts.shift()));
      if (this.acting && !this.acting.step()) this.acting = null;
    }
    if (!this.acting && !this.acts.length) this.shownAmmo = { ...this.catapult.ammo };
    this.spotHeight = this.spotHeight.map((h, i) => towards(h, this.spotGoal(i), T.spotSpeed * dt));
    this.showCatapult(); this.showCrew(dt); this.showPlanks();
  }
  showCrew(dt) {
    const { sim, nodes: n } = this, put = (node, p, q) => { node.position.set(p.x, p.y, p.z); if (q) node.quaternion.set(q.x, q.y, q.z, q.w); };
    this.spotHeight.forEach((h, i) => { n.spots[i].position.y = h; sim.deck.spots[i] = h; });
    Object.assign(sim, { bearing: this.bearing, armLean: this.armLean, stopPitch: this.stopPitch, clockRunning: this.game.phase === 'playing' });
    sim.deck.groundY = -(this.at.y + 3 * T.floor);
    sim.tick(dt); this.labelsFor = Math.max(0, this.labelsFor - dt);
    const boarding = !!this.duel.boarding, own = this.game.current === this.player;
    n.wheel.rotation.z = -sim.wheelAngle * DEG; n.forward.rotation.x = sim.forwardLever * DEG; n.drillLever.rotation.x = sim.drillLever * DEG; n.winch.rotation.x = sim.winchAngle * DEG;
    n.carried.visible = sim.carriedRock >= 0;
    if (n.carried.visible) { put(n.carried, sim.rockPosition); n.carried.scale.setScalar(sim.sizes.rockRadius[sim.carriedRock]); }
    for (let i = 0; i < MEN; i++) {
      const f = sim.figures[i], g = n.crew[f.number - 1], there = sim.isVisible(i), dazed = there && sim.isDazed(i);
      // A man on the other tower moves with that tower's deck
      const deck = f.aboard ? this.duel.towers[1 - this.player].nodes.top : n.top;
      if (g.parent !== deck) deck.add(g);
      g.visible = there;
      g.sword.visible = there && f.sword; if (f.sword) put(g.sword, pointOf(sim.partsOf(i)[8], V(0, -K.forearm, 0)), qalong(yaw(f.blade, f.yaw)));
      this.showHealth(g, f, sim.headOf(i), there && this.duel.boarding?.fight?.phase === 'fight' && f.state !== 'dead' && f.state !== 'captured');
      this.showLabel(g, f, sim.headOf(i), there && f.state !== 'dead' && f.state !== 'captured' && (boarding || own && this.labelsFor > 0), own);
      if (there) g.parts.forEach((part, k) => put(part, sim.partsOf(i)[k].at, sim.partsOf(i)[k].turn));
      g.stars.forEach((s, k) => { s.visible = dazed; if (dazed) { const a = starAt(sim.headOf(i), k, this.time); put(s, a.at); s.rotation.set(0, a.yaw * DEG, 0); } });
    }
  }
  /** His number, and on the player's own men the letter of their group too. It grows with the distance so that it can be read from the other tower. */
  showLabel(g, f, head, on, own) {
    const l = g.label; l.visible = on;
    if (!on) return;
    const deck = this.duel.towers[f.aboard ? 1 - this.player : this.player], at = deck.fromDeck(head), x = eye.value.x - at.x, z = eye.value.z - at.z, size = Math.min(2, Math.max(1, Math.hypot(x, z) / 11));
    l.way = Math.atan2(x, z); l.wide = (own ? 0.58 : 0.31) * size / Math.hypot(x, z); l.size = size; l.row ??= 0; l.lift = (l.lift ?? 0) + (l.row - (l.lift ?? 0)) * 0.2;
    l.position.set(head.x, head.y + 0.57 + (0.23 + 0.5 * l.lift) * size, head.z); l.rotation.set(0, Math.atan2(x, z) - deck.turn * DEG, 0); l.scale.setScalar(size);
    l.letter.visible = own; l.number.position.x = own ? -0.14 : 0; l.plate.scale.x = own ? 1.95 : 1;
    if (own) l.strokes.forEach((s, k) => { s.visible = STROKES[f.group][k] === '1'; });
  }
  /** One green block for each hit a man can still take, turned to whoever is looking. */
  showHealth(g, f, head, on) {
    g.bar.visible = on; g.call.visible = on && f.help;
    if (!on) return;
    const deck = this.duel.towers[f.aboard ? 1 - this.player : this.player], at = deck.fromDeck(head), face = Math.atan2(eye.value.x - at.x, eye.value.z - at.z) - deck.turn * DEG;
    g.bar.position.set(head.x, head.y + 0.42, head.z); g.bar.rotation.set(0, face, 0);
    g.pips.forEach((p, k) => { p.visible = k < f.health; p.position.x = (k - (f.most - 1) / 2) * 0.2; });
    g.bar.scale.x = 1; g.back.scale.x = f.most / 3;
    if (f.help) { g.call.position.set(head.x + 0.45 * Math.cos(face), head.y + 0.3 + 0.06 * Math.sin(this.time * 14), head.z - 0.45 * Math.sin(face)); g.call.rotation.set(0, face, 0); }
  }
  showPlanks() {
    this.nodes.planks.forEach((n, i) => {
      const p = this.planks[i], d = deckPlan;
      n.visible = !this.walls.destroyed; n.position.y = d.plankTop + mix(-d.plankLength, d.lift, smooth(p.raised)); n.rotation.x = p.tipped * Math.PI / 2;
      this.nodes.cranks[i].rotation.x = p.crank * DEG;
    });
    this.nodes.hatch.rotation.x = this.hatch * 1.9; this.nodes.front.visible = this.nodes.frontOnGround.visible = !this.walls.destroyed;
  }
  /** A boulder hit this tower somewhere. */
  shake(hit) {
    const local = p => yaw(p, -this.turn);
    this.sim.hit(local(sub(hit.point, this.fromDeck(V()))), local(hit.velocity), hit.energy / 1000, hit.radius);
  }
}
