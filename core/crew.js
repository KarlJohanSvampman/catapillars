// The eight men on one tower top: a helmsman, one at the catapult's winch, two who push it round and fetch rocks, and four soldiers.
// Told what is about to happen, the crew walks there and keeps its hands on the moving parts.
// Everything is measured in metres from the deck centre, +Z front.
import { V, add, sub, mul, mad, dot, len, len2, norm, dist, lerp, yaw, ahead, clamp, clamp01, smooth, mix, fraction, wrap, DEG } from './vec.js';
import { boardingRules } from './rules.js';
import { START_GROUPS } from './formations.js';
import { K, PARTS, solve, stance, blend, pointOf, Ragdoll, DeckSolid } from './knight.js';

export const crewSizes = {
  wheelHeight: 1.25, wheelAhead: 4.05, wheelRim: 0.456,
  leverSide: 0.95, leverPivotHeight: 0.3, leverLength: 0.8, leverRest: -15, leverFull: 22, leverPulled: -35,   // degrees, positive is pushed forward
  axleHeight: 0.9, armLength: 2.2, cupOffset: 0.3, armRest: 100,
  winchHeight: 0.8, winchBehind: 1.65, winchSide: 0.97, winchGrip: 0.25,
  barInner: 0.8, barOuter: 2.5, barInnerHeight: 0.6, barOuterHeight: 1.02,   // two bars on the turntable to push
  rackBehind: 4.45, rackTop: 0.14, rackStand: 3.7, rackSide: [0.75, 0.1, -0.85], rackBack: [-0.15, 0, 0], rockRadius: [0.2, 0.3, 0.4],
  ring: 2.78,               // the clear path between the catapult and the standing spots
  walkSpeed: 3.8, carrySpeed: [3.2, 2.8, 2.2]
};
/** What boulders do to the crew. Apart from what Karl-Johan decided, these are guesses. */
export const hitRules = {
  speedAtPoint: 9, directSpeed: 5.5, hardestHit: 220, halfDistance: 2, knockDown: 1.0, stagger: 0.2,
  downSeconds: 2, downSecondsPerSpeed: 1.6, downSecondsMost: 18, riseSeconds: 1.5,
  tooCloseToEdge: 1.4, edgeAngle: 60, fullCrew: 3
};
export const HELMSMAN = 0, WINCHMAN = 1, PORT = 2, STARBOARD = 3, CREW = 4, MEN = 8;   // the first CREW work the tower, the rest are soldiers
/** Where the soldiers stand: on both sides, clear of the catapult's path, the cage's hatch and the edge. */
const WATCH = [V(3.4, 0, 1.4), V(3.4, 0, -1.4), V(-3.4, 0, -1.4), V(-3.4, 0, 1.4)];
const NOWHERE = -1, FOREARM = 7;
const RACK = ['goToRack', 'lift', 'carryBack', 'putDown'], CUP = ['goToCup', 'lower', 'holdAtCup', 'grabFromCup'], CARRYING = [...RACK, ...CUP];
const stride = pace => clamp(0.3 + 0.16 * pace, 0.3, 0.8);

/** Hand over hand: turns is how far the wheel has gone in grips. While holding, along runs 0 to 1; then the hand comes off and goes back. */
function handOver(turns, held) {
  const u = fraction(turns);
  if (u < held) return { along: u / held, off: 0 };
  const back = (u - held) / (1 - held);
  return { along: 1 - smooth(back), off: Math.sin(back * Math.PI) };
}

export class CrewSim {
  constructor(sizes = crewSizes) {
    this.sizes = sizes; this.hits = hitRules;
    // What the catapult is doing. Set these before every tick.
    this.bearing = 0; this.armLean = 100; this.stopPitch = 45;
    // What the figures do to the tower. Read these after every tick.
    this.wheelAngle = 0; this.forwardLever = this.drillLever = sizes.leverRest; this.winchAngle = 0;
    this.carriedRock = -1; this.rockPosition = V();
    /** True when the hands are in place for the job last asked for, so the catapult or the tower may move. */
    this.crewReady = true; this.helmReady = true;
    /** Those on the floor only recover while a turn clock is running. */
    this.clockRunning = true;
    this.deck = new DeckSolid(); this.catapultHands = 3; this.onLost = null;
    this.figures = Array.from({ length: MEN }, (_, i) => ({
      number: i + 1, group: START_GROUPS[i],   // the number stays with the man, also when he takes over another's work
      at: V(), state: 'up', dazed: false, dazedJustNow: false, downLeft: 0, riseTime: 0, fallenFor: 0, stagger: 0, body: new Ragdoll(), kneeling: [],
      yaw: 0, arrived: false, doing: 'idle', pose: -1, sinceChange: 9, shown: null, left: null, phase: 0, pace: 0, way: V(), parts: [], miss: 0,
      // For boarding (core/boarding.js): hits he can still take, and whether he is on the other tower's deck
      health: 0, most: 0, aboard: false, sword: false, help: false, blade: V(0, 0.8, 0.6), deck: null
    }));
    for (const f of this.figures) f.health = f.most = boardingRules.hits[Math.floor(Math.random() * boardingRules.hits.length)];
    this.post = [0, 1, 2, 3]; this.ownTurn = false;
    this.job = null; this.next = null; this.turnWay = 1; this.nextWay = 0; this.rock = 0; this.nextRock = 0; this.loader = STARBOARD;
    this.winchSide = -1; this.loaderSide = 1; this.bringLeft = 9;
    this.jobTime = this.stepTime = this.clock = this.cranking = 0; this.sinceShot = 9; this.lastLean = 100; this.lastPitch = 45;
    this.started = false; this.watching = false;
    this.helm = null; this.helmTime = 0; this.helmSeconds = 1; this.helmAmount = 0; this.wheelFrom = 0; this.signalYaw = 0;
  }
  partsOf(i) { return this.figures[i].parts; }
  doingOf(i) { const f = this.figures[i]; return f.state !== 'up' ? f.state : i >= CREW ? f.doing : this.post[i] === HELMSMAN ? 'helm ' + (this.helm ?? 'none') : f.doing; }
  missOf(i) { const f = this.figures[i]; return f.sinceChange > 0.3 && f.arrived && f.state === 'up' && f.stagger <= 0 ? f.miss : 0; }
  isDazed(i) { return this.figures[i].dazed; }
  isLost(i) { return this.figures[i].state === 'dead'; }
  isVisible(i) { return this.figures[i].fallenFor < 4; }
  headOf(i) { return pointOf(this.figures[i].parts[1], V(0, 0.2, 0)); }
  working(i) { return this.figures[i].state === 'up'; }
  /** Able to work this turn, if not at this moment. */
  fit(i) { return !this.isGone(i) && !this.figures[i].dazed; }
  /** Dead, or in the other tower's cage. */
  isGone(i) { return this.figures[i].state === 'dead' || this.figures[i].state === 'captured'; }
  isCaptured(i) { return this.figures[i].state === 'captured'; }
  get allGone() { return this.figures.every((_, i) => this.isGone(i)); }
  /** Somebody can work the tower. Soldiers don't, until one of them stands in. */
  get anyoneFit() { return this.figures.some((_, i) => i < CREW && this.fit(i)); }
  /** With nobody left to work the tower, one soldier takes over. Alone he is as slow as any lone survivor. */
  standIn() {
    if (this.anyoneFit) return;
    const k = this.figures.findIndex((_, i) => i >= CREW && this.fit(i));
    if (k < 0) return;
    const gone = this.figures.findIndex((_, i) => this.isGone(i)), i = gone >= 0 && gone < CREW ? gone : HELMSMAN;
    [this.figures[i], this.figures[k]] = [this.figures[k], this.figures[i]];
    this.figures[i].arrived = false;
  }
  /** How fast the catapult works: 1 with three hands, two thirds with two, one third with one. */
  get pace() { return Math.max(1, this.catapultHands) / this.hits.fullCrew; }

  // ---- Orders for the helmsman. Wait for helmReady, then move the tower for the given seconds. ----
  /** Quarter turns of the tower, positive to the right. */
  steer(quarters, seconds) { this.startHelm('steer', quarters, seconds); }
  /** Speed 0 to 1: squares ordered out of the squares that could be afforded. */
  forward(speed, seconds) { this.startHelm('forward', clamp01(speed), seconds); }
  /** Down pushes the drill lever, up pulls it. */
  drill(down, seconds) { this.startHelm('drill', down ? 1 : -1, seconds); }
  /** Waves at a platform that goes up or down. */
  signal(towards, seconds) { if (!this.helm) { this.signalYaw = wrap(towards); this.startHelm('signal', 0, seconds); } }
  startHelm(what, amount, seconds) {
    this.helm = what; this.helmAmount = amount; this.helmSeconds = Math.max(seconds, 0.1);
    this.helmTime = 0; this.wheelFrom = this.wheelAngle; this.helmReady = false;
  }
  // ---- Orders for the catapult crew. Wait for crewReady, move the catapult, then call done. ----
  getReadyToTurn(degrees) { this.nextWay = degrees < 0 ? -1 : 1; this.ask('turn'); }
  getReadyToPitch() { this.ask('pitch'); }
  fetchRock(size) { this.nextRock = size; this.ask('load'); }
  /** Call when crewReady after fetchRock, with the rock in hand: how long it may take to bring it to the cup. */
  bringRock(seconds) { this.bringLeft = seconds; }
  takeRockOut(size) { this.nextRock = size; this.ask('unload'); }
  getReadyToFire() { this.ask('fire'); }
  ask(wanted) { this.next = wanted; this.crewReady = false; }
  /** The catapult has finished moving, or the rock now lies in the cup or has left it. */
  done() {
    const was = this.job; this.job = null;
    if (was === 'load') { this.carriedRock = -1; this.figures[this.loader].doing = 'idle'; }
    else if (was === 'unload') { this.carriedRock = this.rock; this.setStep('carryBack'); }
  }
  setStep(doing) { this.figures[this.loader].doing = doing; this.stepTime = 0; }
  get liftTime() { return (0.5 + 0.2 * this.rock) / this.pace; }
  get wedging() { return this.job === 'load' && this.figures[this.loader].doing === 'holdAtCup' && this.stepTime > 0.3; }

  tick(dt) {
    if (!this.started) this.begin();
    this.clock += dt; this.jobTime += dt; this.bringLeft -= dt; this.stepTime += dt; this.sinceShot += dt;
    // The winch turns with whatever it moves: winding the arm down, or setting the stop beam.
    let lean = this.armLean - this.lastLean; const pitch = this.stopPitch - this.lastPitch;
    this.lastLean = this.armLean; this.lastPitch = this.stopPitch;
    // An arm that is still up after a shot leans on the stop beam and goes along with it.
    if (Math.abs(lean - pitch) < 0.01) lean = 0;
    if (lean < -60 * dt) { this.sinceShot = 0; this.watching = true; }
    this.cranking = Math.max(0, this.cranking - dt);
    if (lean > 0.01) { this.winchAngle -= 18 * lean; this.cranking = 0.25; this.watching = false; }
    else if (Math.abs(pitch) > 0.001) { this.winchAngle -= 35 * pitch; this.cranking = 0.25; }
    if (this.sinceShot > 1.5) this.watching = false;

    this.deck.bearing = this.bearing;
    this.assignPosts();
    this.planCatapult();
    // While the loader wedges the rock, the winchman tightens the ropes for the throw.
    if (this.wedging && this.post[this.loader] !== WINCHMAN) { this.winchAngle -= 110 * this.pace * dt; this.cranking = 0.1; }
    this.stepHelm(dt);
    this.figures.forEach((f, i) => {
      if (f.state === 'away') return;   // moved by core/boarding.js
      if (f.state === 'captured') this.show(f, this.standing(f, i), 'captured', dt);
      else if (f.state !== 'up') this.fall(f, i, dt);
      else if (i >= CREW) this.stepSoldier(f, i, dt);
      else if (this.post[i] === HELMSMAN) this.stepHelmsman(f, dt);
      else this.stepHand(f, i, dt);
    });
    this.checkReady();
  }
  begin() {
    this.started = true; this.lastLean = this.armLean; this.lastPitch = this.stopPitch;
    this.figures[HELMSMAN].at = V(0, 0, this.sizes.wheelAhead - 0.55);
    for (let i = 1; i < CREW; i++) { this.figures[i].at = this.station(i); this.figures[i].yaw = this.bearing; }
    for (let i = CREW; i < MEN; i++) { const f = this.figures[i]; f.at = WATCH[i - CREW]; f.yaw = f.at.x < 0 ? -90 : 90; }
  }

  // ---- Who does what ----
  /**
   * Everyone works at their own post while the crew is complete. Someone from the catapult takes an empty helm,
   * and the rest cover what the job needs. A last one left goes wherever the next order is.
   */
  assignPosts() {
    const { post } = this;
    let fit = 0, only = -1;
    for (let i = 0; i < CREW; i++) { post[i] = this.working(i) ? i : NOWHERE; if (this.fit(i)) { fit++; only = i; } }
    const turning = this.job === 'turn' || this.next === 'turn', busy = this.job || this.next || this.cranking > 0 || this.carriedRock >= 0;
    if (fit === 1) {
      const atHelm = this.helm || only === HELMSMAN && !busy;
      if (this.working(only)) post[only] = atHelm ? HELMSMAN : turning ? STARBOARD : WINCHMAN;
      this.catapultHands = this.working(only) ? 1 : 0;
      return;
    }
    if (!this.fit(HELMSMAN))
      for (let i = CREW - 1; i > 0; i--) if (this.fit(i)) { post[i] = this.working(i) ? HELMSMAN : NOWHERE; break; }
    this.catapultHands = post.filter((p, i) => i > 0 && p > HELMSMAN).length;
    // The posts that matter most for this job are filled first.
    const first = turning ? PORT : WINCHMAN, second = turning ? STARBOARD : PORT;
    this.fill(first, first, second);
    if (this.catapultHands > 1) this.fill(second, first, second);
  }
  fill(wanted, keep1, keep2) {
    const { post } = this;
    for (let i = 1; i < CREW; i++) if (post[i] === wanted) return;
    for (let i = 1; i < CREW; i++)
      if (post[i] > HELMSMAN && (post[i] !== keep1 && post[i] !== keep2 || this.catapultHands === 1)) { post[i] = wanted; return; }
  }
  chooseLoader() {
    // The hand on the rack's side goes, and the winchman keeps to the other end of the winch, out of the way.
    const side = Math.abs(wrap(this.bearing)) < 25 ? -this.winchSide : wrap(180 - this.bearing) >= 0 ? 1 : -1;
    let best = -1;
    for (let i = 0; i < CREW; i++) {
      if (!this.working(i) || this.post[i] === HELMSMAN) continue;
      if (best < 0 || this.post[i] !== WINCHMAN && (this.post[best] === WINCHMAN || this.sideOf(this.post[i]) === side)) best = i;
    }
    if (best < 0) return;
    this.loader = best; this.loaderSide = side;
    if (this.post[best] !== WINCHMAN) this.winchSide = -side;
  }
  sideOf(where) { return where === WINCHMAN ? this.winchSide : where === PORT ? -1 : 1; }
  /** From the turntable's own directions to the deck's. */
  onTable(x, y, z) { return yaw(V(x, y, z), this.bearing); }
  station(where) { return where === WINCHMAN ? this.onTable(this.winchSide * 1.12, 0, -2.2) : this.onTable(this.sideOf(where) * 2.28, 0, -this.pushWay(where) * 0.46); }
  // Starboard walks towards the back of the turntable when port walks towards its front, each behind the own bar.
  pushWay(where) { return -this.sideOf(where) * this.turnWay; }
  get cup() {
    const a = this.armLean * DEG, s = this.sizes;
    return this.onTable(0, s.axleHeight + s.armLength * Math.cos(a) + s.cupOffset * Math.sin(a), -s.armLength * Math.sin(a) + s.cupOffset * Math.cos(a));
  }
  startLoading() { this.chooseLoader(); this.setStep(this.job === 'load' ? 'goToRack' : 'grabFromCup'); }
  planCatapult() {
    // A new job waits until the last rock has been put away.
    const away = this.carriedRock >= 0 && !this.job;
    if (this.next && !away) {
      this.job = this.next; this.next = null; this.jobTime = 0; this.turnWay = this.nextWay;
      if (this.job === 'load' || this.job === 'unload') { this.rock = this.nextRock; this.bringLeft = 9; this.startLoading(); }
    }
    const who = this.figures[this.loader];
    if (CARRYING.includes(who.doing) && !this.working(this.loader)) {
      // Knocked over with a rock: it rolls away, and somebody else starts again.
      who.doing = 'idle'; this.carriedRock = -1;
      if (this.job === 'load' || this.job === 'unload') this.startLoading();
      return;
    }
    const t = this.stepTime, there = who.arrived && t > 0.1;
    switch (who.doing) {
      case 'goToRack': if (there) this.setStep('lift'); break;
      case 'lift': if (t > this.liftTime) this.setStep('goToCup'); break;
      case 'goToCup': if (there) this.setStep('lower'); break;
      case 'lower': if (t > 0.4 / this.pace) this.setStep('holdAtCup'); break;
      case 'carryBack': if (there) this.setStep('putDown'); break;
      case 'putDown': if (t > this.liftTime) { this.carriedRock = -1; this.setStep('idle'); } break;
    }
  }
  checkReady() {
    if (this.crewReady || this.next) return;
    if (!this.anyoneFit) { this.crewReady = true; return; }
    if (this.catapultHands === 0) return;
    let there = true, settled = true;
    this.figures.forEach((f, i) => {
      if (i >= CREW || !this.working(i) || this.post[i] === HELMSMAN) return;
      there &&= f.arrived; settled &&= f.sinceChange > 0.28;
    });
    const who = this.figures[this.loader];
    this.crewReady = this.job === 'turn' || this.job === 'pitch' ? there && settled
      : this.job === 'fire' ? there && this.jobTime > 0.7
      : this.job === 'load' ? who.doing === 'goToCup' || who.doing === 'holdAtCup'
      : this.job === 'unload' ? who.arrived && who.sinceChange > 0.28 && this.stepTime > 0.4 : true;
  }

  // ---- Soldiers ----
  /** They keep a look-out over the wall, out of everyone's way. */
  stepSoldier(f, i, dt) {
    const goal = WATCH[i - CREW], out = Math.sign(goal.x), mouth = V(out * 2.7, 0, Math.sign(goal.z) * 0.8);
    f.doing = 'watch out';
    // Round the catapult on the clear path first, then out between the platforms
    const near = Math.hypot(f.at.x - goal.x, f.at.z - goal.z) < 1.3, at = near ? goal : mouth;
    this.walk(f, at, out * 90, this.sizes.walkSpeed * 0.7, dt, !near);
    if (!near) f.arrived = false;
    this.show(f, this.standing(f, i), 0, dt);
  }

  // ---- Catapult crew ----
  stepHand(f, i, dt) {
    const s = this.sizes, where = this.post[i] < 0 ? i : this.post[i], side = this.sideOf(where);
    const withRock = i === this.loader && CARRYING.includes(f.doing);
    if (!withRock)
      f.doing = this.job === 'turn' && where !== WINCHMAN ? 'push' : this.job === 'fire' && !this.watching && this.cranking <= 0 ? 'signal'
        : this.watching ? 'watch' : where === WINCHMAN && (this.job === 'pitch' || this.cranking > 0) ? 'crank' : 'idle';
    // A short crew is a tired crew: everything takes them longer, walking too.
    let goal = this.station(where), face = this.bearing, speed = s.walkSpeed * this.pace;
    if (f.doing === 'push') face = this.bearing + (this.pushWay(where) > 0 ? 0 : 180);
    else if (RACK.includes(f.doing)) { goal = V(s.rackSide[this.rock], 0, -s.rackStand); face = 180; if (f.doing === 'carryBack') speed = s.carrySpeed[this.rock] * this.pace; }
    else if (CUP.includes(f.doing)) { goal = this.onTable(0, 0, -s.ring); if (f.doing !== 'grabFromCup') speed = this.carrySpeed(f.at); }
    // Let the winchman change ends of the winch first.
    const winchman = this.figures[WINCHMAN];
    if (withRock && i !== WINCHMAN && this.working(WINCHMAN) && !winchman.arrived && dist(f.at, winchman.at) < 0.9) speed = 0.01;
    // Half way round, both ways are as long: keep to the loader's own side of the catapult.
    this.walk(f, goal, face, speed, dt, true, !withRock ? 0 : f.doing === 'goToCup' ? this.loaderSide : -this.loaderSide);
    this.rockAt = this.rockPosition;
    const { s: shown, kind } = this.poseOf(f, i, where, side);
    this.show(f, shown, kind, dt);
    // The rock follows the body during carrying, including the bend out of a lift.
    if (this.carriedRock >= 0 && i === this.loader) this.rockPosition = this.rockAt;
  }

  poseOf(f, i, where, side) {
    const z = this.sizes, { rock, stepTime, pace, clock } = this, r = z.rockRadius[rock];
    // Small rocks ride on a shoulder, medium ones at the chest, and large ones low against the belly.
    const small = rock === 0, large = rock === 2;
    const strain = large ? Math.sin(clock * 31) * 0.006 : 0, sway = large ? Math.sin(f.phase * 2 * Math.PI) * 0.035 : 0;
    const carried = small ? V(0.4, 1.55, -0.02) : V(sway, (large ? 0.95 : 1.02) + strain, 0.19 + r);
    const carryLean = large ? -7 : small ? 0 : -5, carryCrouch = large ? 0.12 : 0.02, cupLean = 40;
    const fromFeet = p => yaw(sub(p, f.at), -f.yaw), onDeck = p => add(f.at, yaw(p, f.yaw));
    // up is 0 when bent over the rock and 1 when carrying it.
    const holding = (at, lean, crouch, up) => {
      const s = stance({ lean, crouch, headPitch: Math.max(0, lean * 0.6), handL: add(at, V(-r * 0.9 - 0.03, -r * 0.35, -r * 0.45)), handR: add(at, V(r * 0.9 + 0.03, -r * 0.35, -r * 0.45)) });
      if (small && up > 0) {
        // One hand steadies the rock, the other swings free.
        s.handL = lerp(s.handL, V(-0.38, 0.92, 0.12), smooth(up * 1.6));
        s.handR = lerp(s.handR, add(at, V(0.08, -0.06, 0.2)), up);
      }
      return s;
    };
    const standing = (kind = 0) => ({ s: this.standing(f, i), kind });
    switch (f.doing) {
      case 'lift': case 'putDown': {
        const lifting = f.doing === 'lift', time = this.liftTime;
        let up = lifting ? smooth((stepTime - 0.2) / (time - 0.2)) : 1 - smooth(stepTime / (time - 0.2));
        if (large) up *= up;   // a large rock hardly moves at first
        const at = lerp(fromFeet(V(z.rackSide[rock], z.rackTop + r, -z.rackBehind - z.rackBack[rock])), carried, up);
        if (lifting && stepTime > 0.2) this.carriedRock = rock;
        if (this.carriedRock >= 0) this.rockAt = onDeck(at);
        return { kind: 100, s: holding(at, mix(small ? 62 : 50, carryLean, up * up), mix(small ? 0.32 : 0.24, carryCrouch, up), up) };
      }
      case 'goToCup': case 'carryBack': {
        // Coming from the cup, the rock swings to the chest first.
        const up = f.doing === 'carryBack' ? smooth(stepTime / 0.3) : 1;
        this.rockAt = lerp(this.cup, onDeck(carried), up);
        return { kind: 101, s: holding(fromFeet(this.rockAt), mix(cupLean, carryLean, up), mix(0.1, carryCrouch, up), up) };
      }
      case 'lower': case 'holdAtCup': {
        const down = f.doing === 'lower' ? smooth(stepTime * pace / 0.35) : 1;
        this.rockAt = lerp(onDeck(carried), this.cup, down);
        const s = holding(fromFeet(this.rockAt), mix(carryLean, cupLean, down), mix(carryCrouch, 0.1, down), 1 - down);
        if (f.doing === 'holdAtCup') {
          // Hands go over the rock in turn, wedging it so that it doesn't roll out.
          const begin = smooth(stepTime / 0.8), left = Math.sin(stepTime * 2.6), right = Math.sin(stepTime * 2.6 + 2);
          s.handL = mad(s.handL, V(0.35, 0.75, -0.1), r * begin * Math.max(0, left));
          s.handR = mad(s.handR, V(-0.35, 0.75, -0.1), r * begin * Math.max(0, right));
          s.lean += 3 * begin * left; s.headYaw = 10 * begin * right;
        }
        return { kind: 102, s };
      }
    }
    if (f.doing === 'idle' || !f.arrived && f.doing !== 'watch') return standing();
    switch (f.doing) {
      case 'grabFromCup': return { kind: 'grab', s: holding(fromFeet(this.cup), cupLean, 0.1, 0) };
      case 'push': {
        const bar = x => fromFeet(this.onTable(side * x, mix(z.barInnerHeight, z.barOuterHeight, (x - z.barInner) / (z.barOuter - z.barInner)) + 0.03, 0));
        const a = bar(2.06), b = bar(2.42);
        return { kind: 'push', s: stance({ lean: 24, crouch: 0.07, headPitch: 8, handL: a.x < b.x ? a : b, handR: a.x < b.x ? b : a }) };
      }
      case 'crank': {
        // Hand over hand on the spokes. Half a turn per grip keeps each hand on a spoke.
        const grip = (offset, x) => {
          const span = 108, { along, off } = handOver(this.winchAngle / 180 + offset, span / 180), a = (-135 + along * span) * DEG;
          return fromFeet(this.onTable(side * x, z.winchHeight + z.winchGrip * Math.cos(a), -z.winchBehind + z.winchGrip * Math.sin(a) - off * 0.1));
        };
        const inner = grip(0, z.winchSide - 0.03), outer = grip(0.5, z.winchSide + 0.07), bob = Math.sin(this.winchAngle * DEG * 2);
        return { kind: 'crank', s: stance({ lean: 28 + 4 * bob, crouch: 0.1 + 0.03 * bob, headPitch: 22, handL: side > 0 ? inner : outer, handR: side > 0 ? outer : inner }) };
      }
      case 'signal': {
        // The winchman raises an arm for the shot, the others hold their ears.
        const s = this.standing(f, i);
        s.headYaw = 0;
        if (where === WINCHMAN) { s.handR = V(0.34, 1.84, 0.06); s.headPitch = -6; }
        else Object.assign(s, { handL: V(-0.27, 1.52, 0.1), handR: V(0.27, 1.52, 0.1), crouch: 0.12, lean: 12, headPitch: 10 });
        return { kind: 'signal', s };
      }
      case 'watch': {
        const s = this.standing(f, i);
        s.headYaw = 0;
        if (where === WINCHMAN && this.sinceShot < 0.35) { s.handR = V(0.3, 1.05, 0.5); s.lean = 14; return { kind: 'watch', s }; }
        s.headPitch = -22;
        if (where !== WINCHMAN) s.handR = V(0.2, 1.72, 0.24);
        return { kind: 200, s };
      }
    }
    return standing();
  }
  standing(f, i) {
    const breath = Math.sin(this.clock * 1.9 + i * 2.1), quick = clamp01(f.pace / 2.5);
    // Arms swing against the legs while walking.
    const swing = Math.sin(f.phase * 2 * Math.PI) * 0.22 * quick, bend = 0.1 * quick, y = 0.8 + bend + 0.006 * breath;
    return stance({
      lean: 1 + breath * 0.8 + f.pace * 3, crouch: 0.01 + 0.004 * breath + 0.015 * f.pace, headYaw: f.pace > 0.3 ? 0 : 14 * Math.sin(this.clock * 0.5 + i * 1.7), headPitch: 2,
      handL: V(-0.33, y, 0.07 + swing + bend), handR: V(0.33, y, 0.07 - swing + bend)
    });
  }

  // ---- Helmsman ----
  get atLever() { return this.helm === 'forward' || this.helm === 'drill'; }
  stepHelm(dt) {
    if (this.helm && !this.helmReady) {
      // The clock of the order starts when somebody has hold of the right thing.
      this.figures.forEach((f, i) => { if (this.working(i) && this.post[i] === HELMSMAN && f.arrived && `${f.pose}`.startsWith('helm') && f.sinceChange > 0.28) this.helmReady = true; });
      if (!this.anyoneFit) { this.helmReady = true; this.helm = null; }
    } else this.helmTime += dt;
    const z = this.sizes, moving = clamp01(this.helmTime / this.helmSeconds);
    if (this.helm && this.helmTime > this.helmSeconds + (this.atLever ? 0.45 : 0)) this.helm = null;
    // Levers: pushed as the tower starts to move, and let back when it is done.
    const held = smooth(this.helmTime / 0.35) * (1 - smooth((this.helmTime - this.helmSeconds) / 0.4));
    this.forwardLever = this.drillLever = z.leverRest;
    if (this.helm === 'forward') this.forwardLever = mix(z.leverRest, z.leverFull, held * mix(0.15, 1, this.helmAmount));
    if (this.helm === 'drill') this.drillLever = mix(z.leverRest, this.helmAmount > 0 ? z.leverFull : z.leverPulled, held);
    if (this.helm === 'steer') this.wheelAngle = this.wheelFrom + this.helmAmount * 270 * moving;
  }
  stepHelmsman(f, dt) {
    const z = this.sizes, moving = clamp01(this.helmTime / this.helmSeconds), lever = this.atLever, side = this.helm === 'drill' ? -1 : 1;
    const face = this.helm === 'signal' ? this.signalYaw * 0.35 : 0;
    // Someone coming over from the catapult runs round it.
    const far = f.at.z < z.wheelAhead - 1.1;
    this.walk(f, V(lever ? side * 0.5 : 0, 0, z.wheelAhead - (lever ? 0.5 : 0.55)), face, far ? z.walkSpeed * this.pace : 1.8, dt, far);
    if (!f.arrived && far) { this.show(f, this.standing(f, 0), 0, dt); return; }
    const fromFeet = p => yaw(sub(p, f.at), -f.yaw);
    const rim = (degrees, off) => fromFeet(V(Math.cos(degrees * DEG) * z.wheelRim, z.wheelHeight + Math.sin(degrees * DEG) * z.wheelRim, z.wheelAhead - 0.05 - off * 0.12));
    // Seen by the helmsman, steering right turns the wheel clockwise, which makes the grip angles smaller.
    const span = 70, held = 0.62, steering = this.helm === 'steer';
    const L = handOver(-this.wheelAngle * held / span + 0.31, held), R = handOver(-this.wheelAngle * held / span + 0.81, held);
    const breath = Math.sin(this.clock * 1.7), sway = Math.sign(this.helmAmount) * Math.sin(moving * Math.PI);
    let kind = steering ? 'helm steer' : 'helm hold', s = stance({
      lean: 9 + breath * 0.5, crouch: 0.03, headPitch: 3, headYaw: steering ? 24 * sway : 8 * Math.sin(this.clock * 0.45), twist: steering ? 8 * sway : 0,
      handL: rim(160 + (L.along - 0.5) * span, steering ? L.off : 0), handR: rim(20 + (R.along - 0.5) * span, steering ? R.off : 0)
    });
    if (lever) {
      const degrees = this.helm === 'forward' ? this.forwardLever : this.drillLever, a = degrees * DEG;
      const knob = fromFeet(V(side * z.leverSide, z.leverPivotHeight + z.leverLength * Math.cos(a), z.wheelAhead + z.leverLength * Math.sin(a) - 0.02)), wheel = rim(side > 0 ? 25 : 155, 0);
      const look = 1 - smooth(this.helmTime / 0.4);
      kind = 'helm ' + this.helm;
      Object.assign(s, { lean: 8 + Math.max(0, degrees + 15) * 0.65, crouch: 0.05, twist: -side * 8, headYaw: side * 30 * look, headPitch: 4 + 22 * look });
      if (side > 0) { s.handR = knob; s.handL = wheel; } else { s.handL = knob; s.handR = wheel; }
    } else if (this.helm === 'signal') {
      const right = this.signalYaw >= 0, up = V((right ? 1 : -1) * 0.42, 1.68 + 0.1 * Math.sin(this.helmTime * 9), 0.12);
      kind = 'helm signal'; s = this.standing(f, HELMSMAN);
      if (right) s.handR = up; else s.handL = up;
      s.headYaw = clamp(this.signalYaw - f.yaw, -75, 75);
    }
    this.show(f, s, kind, dt);
  }

  // ---- Moving and showing ----
  walk(f, goal, face, speed, dt, round, way = 0) {
    const z = this.sizes, to = sub(goal, f.at), distance = Math.hypot(to.x, to.z);
    // Someone who has hold of a turning part goes along with it at any speed.
    const attached = f.arrived && distance < 0.35, before = f.at;
    if (attached || distance <= speed * dt) { f.at = goal; f.arrived = true; }
    else {
      f.arrived = false;
      let heading = mul(to, 1 / distance);
      if (round) {
        // Round the catapult instead of through it.
        const r = Math.hypot(f.at.x, f.at.z), goalR = Math.hypot(goal.x, goal.z), a = Math.atan2(f.at.x, f.at.z) / DEG;
        let turn = wrap(Math.atan2(goal.x, goal.z) / DEG - a);
        if (Math.abs(turn) > 140 && turn * way < 0) turn += 360 * way;
        const arc = Math.abs(turn) * DEG * r;
        if (arc > 0.5) {
          const want = mix(goalR, z.ring, clamp01((arc - 0.3) / 0.6));
          heading = norm(add(mul(ahead(a + 90), Math.sign(turn)), mul(ahead(a), clamp((want - r) * 4, -1.5, 1.5))));
        }
      }
      f.at = mad(f.at, heading, Math.min(distance, speed * dt));
    }
    const step = sub(f.at, before), gone = len(step), pace = dt > 0 ? gone / dt : 0;
    f.pace = mix(f.pace, pace, 1 - Math.exp(-dt * 14));
    if (pace > 0.05) f.way = norm(add(lerp(f.way, norm(step), 1 - Math.exp(-dt * 18)), V(1e-5, 0, 0)));
    f.phase = fraction(f.phase + gone / (2 * stride(f.pace)));
    if (!f.arrived && distance > 0.5 && round) face = Math.atan2(f.way.x, f.way.z) / DEG;
    const left = wrap(face - f.yaw);
    f.yaw = wrap(attached && Math.abs(left) < 12 ? face : f.yaw + clamp(left * (1 - Math.exp(-dt * 16)), -600 * dt, 600 * dt));
  }
  /** Walks to the cup in the time there is: no faster than the rock allows, and without dawdling. */
  carrySpeed(at) {
    const z = this.sizes, a = Math.atan2(at.x, at.z) / DEG, arc = Math.abs(wrap(this.bearing + 180 - a)) * DEG * z.ring;
    const left = Math.max(arc, dist(at, this.onTable(0, 0, -z.ring)));
    return Math.min(z.carrySpeed[this.rock], Math.max(0.9, left / Math.max(0.1, this.bringLeft - 0.6 / this.pace)));
  }
  show(f, ideal, kind, dt) {
    // Changing what the hands do slides them over instead of jumping.
    f.sinceChange += dt;
    if (kind !== f.pose) { f.left = f.pose === -1 ? ideal : f.shown; f.pose = kind; f.sinceChange = 0; }
    f.shown = blend(f.left, ideal, smooth(f.sinceChange / 0.28));
    const shown = { ...f.shown };
    if (f.stagger > 0) {
      // Shaken, but still on their feet.
      f.stagger = Math.max(0, f.stagger - dt / 0.9);
      shown.lean += 20 * f.stagger * Math.sin(f.stagger * 14); shown.crouch += 0.14 * f.stagger; shown.headPitch += 18 * f.stagger;
    }
    const length = stride(f.pace) * clamp01(f.pace / 0.8), lift = 0.13 * clamp01(f.pace / 1.5), right = yaw(V(1, 0, 0), f.yaw);
    const foot = (side, phase) => {
      const u = fraction(phase);
      // First half on the ground, sliding back under the body; second half in the air.
      const along = u < 0.5 ? 0.5 - 2 * u : -0.5 + smooth((u - 0.5) * 2), up = u < 0.5 ? 0 : Math.sin((u - 0.5) * 2 * Math.PI);
      return add(mad(mad(f.at, right, side * 0.12), f.way, along * length), V(0, up * lift, 0));
    };
    f.miss = solve(f.at, f.yaw, shown, foot(-1, f.phase), foot(1, f.phase + 0.5), f.parts);
  }

  // ---- What boulders do to the crew ----
  turnStarted() {
    this.ownTurn = true; this.standIn();
    for (const f of this.figures) if (f.state !== 'dead' && f.state !== 'captured') f.health = Math.min(f.most, f.health + boardingRules.healPerTurn);
  }
  /** Takes away the dead who lie on a deck. */
  clearDead() { for (const f of this.figures) if (f.state === 'dead' && f.body.at && f.body.hips.y > -1) f.fallenFor = 9; }
  /** This tower's own turn is over. A dazed figure has now missed it. */
  turnEnded() {
    this.ownTurn = false;
    for (const f of this.figures) {
      if (f.dazedJustNow) f.dazedJustNow = false;   // hit during this turn, so the next one is missed
      else if (f.dazed) { f.dazed = false; f.downLeft = Math.min(f.downLeft, 1); }
    }
  }
  /**
   * A boulder has hit this tower. Point and velocity are measured on the deck, with the velocity just before the hit.
   * The closer it lands, the harder everyone is thrown and the longer they stay down.
   */
  hit(point, velocity, kilojoules, radius) {
    const h = this.hits, way = len2(velocity) > 0.01 ? norm(velocity) : V(0, -1, 0);
    const sideHit = point.y < -0.2 || DeckSolid.out(point) > DeckSolid.inner - 0.15;
    for (const f of this.figures) {
      if (f.state === 'dead' || f.state === 'captured' || !f.parts.length) continue;
      const limp = f.state === 'down', middle = limp ? f.body.middle : pointOf(f.parts[0], V(0, 0.2, 0)), from = sub(middle, point), level = V(from.x, 0, from.z);
      // Direct: the rock's path runs through the body on its way in.
      const off = mad(from, way, -clamp(dot(from, way), -6, 0.5));
      const direct = Math.hypot(off.x, off.z) < 0.25 + radius && Math.abs(off.y) < (limp ? 0.3 : 0.85) + radius;
      const distance = len(from) / h.halfDistance;
      const speed = direct ? h.directSpeed : h.speedAtPoint * Math.sqrt(clamp(kilojoules / h.hardestHit, 0, 1)) / (1 + distance * distance);
      const outward = V(middle.x, 0, middle.z), p = V(point.x, 0, point.z);
      const sameSide = len2(p) >= 0.01 && len2(outward) >= 0.01 && dot(norm(p), norm(outward)) > Math.cos(h.edgeAngle * DEG);
      if (sideHit && DeckSolid.inner - DeckSolid.out(middle) < h.tooCloseToEdge && sameSide) {
        this.goLimp(f, add(mul(norm(outward), Math.max(3.6, speed * 0.6)), V(0, 6.2, 0)));
        f.body.passesBattlements = true; f.downLeft = 99;
      } else if (speed >= h.knockDown) {
        let push = len2(level) > 0.01 ? norm(level) : V(way.x, 0, way.z);
        if (direct) push = add(push, V(way.x, 0, way.z));
        if (len2(push) < 0.01) push = ahead(f.yaw + 180);
        this.goLimp(f, mul(norm(add(norm(push), V(0, 0.55, 0))), speed));
        f.downLeft = Math.max(f.downLeft, Math.min(h.downSecondsMost, h.downSeconds + h.downSecondsPerSpeed * speed));
      } else if (speed >= h.stagger && f.state === 'up') f.stagger = 0.4 + 0.6 * speed / h.knockDown;
      if (direct) { f.dazed = true; f.dazedJustNow = this.ownTurn; }
    }
  }
  /** Everyone loses their footing, as when the tower falls. */
  tumble() { for (const f of this.figures) if (f.state !== 'dead' && f.state !== 'captured' && f.parts.length) { this.goLimp(f, V(0, 1.5, 0)); f.downLeft = 99; } }
  goLimp(f, velocity) {
    if (f.state === 'down') f.body.shove(velocity); else f.body.drop(f.parts, velocity);
    f.state = 'down'; f.arrived = false; f.pace = 0; f.stagger = 0;
  }
  fall(f, i, dt) {
    if (f.state === 'rising') { this.rise(f, i, dt); return; }
    f.body.tick(dt, f.deck ?? this.deck); f.body.show(f.parts);
    const hips = f.body.hips;
    f.at = V(hips.x, 0, hips.z);
    if (f.state === 'dead') { if (hips.y < this.deck.groundY + 1) f.fallenFor += dt; return; }
    if (hips.y < -1) { f.state = 'dead'; f.dazed = f.dazedJustNow = false; this.onLost?.(i); return; }
    if (!this.clockRunning || f.dazed) return;
    f.downLeft -= dt;
    if (f.downLeft > 0) return;
    // Get up on the clear path, not inside the catapult or on the wall.
    f.state = 'rising'; f.riseTime = 0;
    const chest = sub(pointOf(f.parts[0], V(0, 0.5, 0)), hips), r = Math.max(0.01, len(f.at)), wanted = clamp(r, this.sizes.ring, 4.2);
    f.yaw = Math.atan2(chest.x, chest.z) / DEG;
    f.at = r < 0.1 ? V(0, 0, -this.sizes.ring) : mul(f.at, wanted / r);
  }
  rise(f, i, dt) {
    f.riseTime += dt;
    const t = f.riseTime / this.hits.riseSeconds, right = mul(yaw(V(1, 0, 0), f.yaw), 0.14);
    const kneel = stance({ crouch: 0.4, lean: 58, headPitch: 35, handL: V(-0.24, 0.09, 0.62), handR: V(0.24, 0.09, 0.62) });
    const s = t < 0.55 ? kneel : blend(kneel, this.standing(f, i), smooth((t - 0.55) / 0.45));
    solve(f.at, f.yaw, s, sub(f.at, right), add(f.at, right), f.kneeling);
    if (t < 0.55) f.body.showRising(f.kneeling, smooth(t / 0.55), f.parts); else f.parts = f.kneeling.slice();
    if (t < 1) return;
    Object.assign(f, { state: 'up', shown: s, pose: 0, sinceChange: 9, doing: 'idle' });
  }
}
/** Where star number 0, 1 or 2 is around a dazed head, and how far it has turned in degrees. */
export function starAt(head, n, seconds) {
  const a = n * 2 * Math.PI / 3 + seconds * 3.2;
  return { at: add(head, V(Math.sin(a) * 0.34, 0.24 + 0.04 * Math.sin(seconds * 5 + n * 2), Math.cos(a) * 0.34)), yaw: a / DEG };
}
export { PARTS };
