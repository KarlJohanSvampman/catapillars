// The match: joins the rules, both towers, the boulder in the air and the clock. It doesn't know who is watching or how orders are given.
import * as THREE from 'three';
import { Game, Field } from '../core/game.js';
import { duelRules, gameRules, boardingRules, SIZES } from '../core/rules.js';
import { bearingWords, deg } from '../core/catapult.js';
import { dig } from '../core/commands.js';
import { Boarding, deckPlan, onSide } from '../core/boarding.js';
import { Flight, applyHit, deadly } from '../core/land.js';
import { V, mul, mad, sub, dot, add } from '../core/vec.js';
import { Actors } from '../view/parts.js';
import { Rubble } from '../view/rubble.js';
import { buildField } from '../view/field.js';
import { Tower } from './tower.js';

export const clock = s => { s = Math.ceil(s); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

/** Orders on one tower play one after another, so the catapult never throws from a tower that is still walking. */
class WorkQueue {
  constructor() { this.waiting = []; this.running = null; }
  get busy() { return this.waiting.length > 0 || !!this.running?.(); }
  add(start, busy, undo) { this.waiting.push({ start, busy, undo }); this.advance(); }
  advance() { if (this.waiting.length && !this.running?.()) { const next = this.waiting.shift(); this.running = next.busy; next.start(); } }
  /** Drops what hasn't been started, last first. */
  cancel() { const n = this.waiting.length; while (this.waiting.length) this.waiting.pop().undo(); return n; }
}

export class Duel {
  constructor(map) {
    this.game = new Game(gameRules, new Field(map)); this.scene = new THREE.Group();
    this.actors = new Actors(); this.towers = [0, 1].map(i => new Tower(this, i)); this.actors.build();
    this.actors.update();
    this.rubble = new Rubble(this.game.field, this.towers); this.rubble.root = this.actors.root;
    this.scene.add(buildField(this.game.field), this.actors.mesh, this.rubble.mesh);
    this.work = [new WorkQueue(), new WorkQueue()]; this.standingOn = 0; this.ending = this.timeUp = false; this.overFor = 0; this.watchFor = 0;
    this.boarding = null;   // { player, side, theirSide, fight } from the order until the plank is back in its place
    this.flight = null; this.pointedSpot = -1; this.reply = ''; this.time = 0; this.log = [];
    this.game.onPhase.push(() => {
      this.ending = this.timeUp = false;
      if (this.game.phase !== 'over') this.reply = '';
      if (this.game.phase === 'ready') for (const t of this.towers) t.sim.clearDead();
      for (const t of this.towers) {
        const own = this.game.phase === 'playing' && this.game.current === t.player;
        if (own === !!t.ownTurn) continue;
        t.ownTurn = own;
        if (own) t.sim.turnStarted(); else t.sim.turnEnded();
      }
    });
    this.game.repairTower = (p, depth) => { this.rubble.putBack(this.towers[p].walls.repairTurn(depth)); this.score(p); dig(this.towers[p].catapult, depth); };
  }
  get current() { return this.towers[this.game.current]; }
  /** The tower the commander stands on. It changes once everything has come to rest. */
  get own() { return this.towers[this.standingOn]; }
  get busy() { return this.work.some(w => w.busy) || this.towers.some(t => t.busy) || !!this.flight || this.watchFor > 0; }
  get canStart() { return this.game.phase === 'ready' && !this.busy && this.standingOn === this.game.current; }
  get canOrder() { return this.game.phase === 'playing' && !this.ending; }
  /** The players get a moment to watch the tower fall first. */
  get showResult() { return this.game.phase === 'over' && this.overFor > 8; }
  get boulder() { return this.flight?.at ?? null; }

  say(speaker, text) { this.reply = `${speaker}: ${text}`; }
  /** One understood order for the current tower. */
  carry(command) { const r = this.current.carry(command); this.say(r.speaker, r.said); return r; }
  queue(player, start, busy, undo) { this.work[player].add(start, busy, undo); }
  ready() { if (this.canStart) this.game.ready(); }
  endTurn() {
    // Ending the turn would leave them to be captured, and that must not happen by a slip of the finger
    if (this.canOrder && this.boarding && !this.boarding.back) { const no = 'Our men are still boarding! Order them to fall back first.'; this.say('Crew', no); return no; }
    if (this.canOrder) { this.ending = true; if (this.busy) this.say('Helmsman', 'Ending the turn as soon as this is done.'); }
    return null;
  }
  teleport(spot) { if (this.game.phase === 'playing') this.current.standOn(spot); }
  score(p) { const t = this.towers[p]; t.state.integrity = [0, 1, 2].map(f => t.walls.destroyed && f > 0 ? 0 : t.walls.integrity(f)); }

  // ---------- boarding ----------
  /** Why this player can't board now, or null. */
  whyNotBoard(player) {
    const sides = this.game.boardingSides(player), sim = this.towers[player].sim;
    return this.boarding ? 'We are already at it, commander!' : sides.why ? sides.why : !sim.figures.some((f, i) => sim.fit(i)) ? 'Nobody is on their feet to do that, commander.' : null;
  }
  board(tower) {
    const player = tower.player, no = this.whyNotBoard(player);
    if (no) return { done: false, said: no };
    if (!this.game.trySpend(boardingRules.cost)) return { done: false, said: `Boarding takes ${boardingRules.cost} action points and we have ${this.game.actionPoints}.` };
    const b = this.boarding = { player, ...this.game.boardingSides(player), fight: null, back: false }, enemy = this.towers[1 - player];
    this.queue(player, () => {
      b.fight = new Boarding({ attacker: tower, defender: enemy, side: b.side, theirSide: b.theirSide, tell: (what, m) => this.heard(b, what, m) });
      if (b.back) b.fight.fallBack();
    }, () => this.boarding === b, () => { this.boarding = null; });
    return { done: true, said: 'To the plank! Swords ready!' };
  }
  fallBack(tower) {
    const b = this.boarding;
    if (b?.player !== tower.player) return { done: false, said: 'None of our men are over there.' };
    if (b.back) return { done: true, said: 'We are coming back already!' };
    b.back = true; b.fight?.fallBack();
    return { done: true, said: 'Fall back! Everyone back to the tower!' };
  }
  heard(b, what, m) {
    const enemy = this.towers[1 - b.player], ours = m?.foe;
    if (what === 'down') { this.say('Crew', 'The plank is down! Over we go!'); this.rubble.dust(enemy.fromDeck(onSide(b.theirSide, V(0, deckPlan.plankTop, 5.2))), 6, 0.5); }
    if (what === 'help' && ours) this.say('Crew', 'Help! Over here!');
    if (what === 'dead') this.say('Crew', ours ? 'We lost a man!' : 'One of theirs is down!');
    if (what === 'freed') this.say('Crew', 'The cage is open! Our men are free!');
    if (what === 'taken') this.say('Helmsman', 'They have captured our men!');
    if (what === 'stowed') b.back = true;
  }
  stepBoarding(dt) {
    const b = this.boarding, f = b?.fight;
    if (f) {
      if (this.timeUp) f.timeUp();
      f.tick(dt);
      const own = this.towers[b.player], enemy = this.towers[1 - b.player];
      own.planks[b.side] = { raised: f.raised, tipped: f.tipped, crank: f.crankAngle }; enemy.hatch = f.hatch;
      if (f.over) { this.boarding = null; for (const t of this.towers) t.sim.standIn(); }
    }
    // Without a crew the match is lost, whatever took them
    for (const t of this.towers) if (this.game.phase !== 'over' && t.sim.started && t.sim.allGone) this.game.lose(t.player, `Player ${t.player + 1} has no crew left.`);
  }

  launch(tower, shot, from, direction) { this.flight = new Flight(shot, from, direction); this.flight.target = this.towers[1 - tower.player]; }
  land(hit) {
    const enemy = this.flight.target;
    this.flight = null; this.rubble.flying(null); this.watchFor = 2.5;   // long enough to see the stones fall
    let after = mul(mad(hit.velocity, hit.normal, -2 * dot(hit.velocity, hit.normal)), 0.25);
    if (hit.tower) {
      const commander = enemy.target.commander, result = applyHit(enemy.walls, hit, enemy.at, enemy.turn);
      if (result) { after = this.rubble.strike(enemy.player, hit, result); this.score(enemy.player); }
      else this.rubble.dust(hit.point, 5, 0.6);
      enemy.shake(hit);
      if (result?.collapsed >= 0) { enemy.giveWay(result.collapsed ? 0.9 * result.collapsed + 0.4 : 0); this.game.destroyTower(enemy.player); }
      else if (commander && deadly(hit, commander, duelRules.deadlyWithin)) { enemy.killed(); this.game.killCommander(enemy.player); }
    } else this.rubble.dust(hit.point, 4, 0.5);
    this.rubble.spent(add(hit.point, mul(hit.normal, hit.radius + 0.02)), after, hit.radius);
    this.last = hit;
    this.say('Crew', hit.tower ? 'A hit, commander!' : hit.what === 'tree' ? 'Into the trees, commander.' : 'Missed, commander.');
  }

  update(dt) {
    const g = this.game;
    this.time += dt; this.watchFor = Math.max(0, this.watchFor - dt);
    for (const w of this.work) w.advance();
    if (g.phase === 'playing') {
      if (!this.timeUp) {
        g.secondsLeft = Math.max(0, g.secondsLeft - dt);
        if (g.secondsLeft === 0) {
          // What the crew is doing right now gets finished. The rest was too much for one turn.
          this.timeUp = this.ending = true;
          this.say('Helmsman', this.work[g.current].cancel() ? "Out of time! We didn't get to everything." : 'Out of time!');
        }
      }
      // The turn never changes while a boulder is in the air or the tower is moving
      if (this.ending && !this.busy) g.endTurn();
    }
    if (g.phase === 'ready' && this.standingOn !== g.current && !this.busy) this.standingOn = g.current;
    if (g.phase === 'over') this.overFor += dt;
    this.stepBoarding(dt);
    for (const t of this.towers) t.update(dt);
    if (this.flight) {
      const hit = this.flight.advance(dt, g.field, this.flight.target.target);
      if (hit) this.land(hit);
      else if (this.flight.time > 30) { this.flight = null; this.rubble.flying(null); }
      else this.rubble.flying(this.flight.at, this.flight.shot.radius, this.flight.time * 2);
    }
    this.stackLabels();
    // Yellow markers over the spots the commander can go to
    for (const t of this.towers) t.nodes.markers.forEach((m, i) => {
      m.visible = t.ownTurn && !t.walls.destroyed && i !== t.spot; m.scale.setScalar(i === this.pointedSpot ? 1.7 : 1); m.rotation.y = this.time * 2;
    });
    this.actors.update(); this.rubble.update(dt);
  }
  /** In a crowd, numbers that would hide each other are put in rows, as the viewer sees them. */
  stackLabels() {
    const shown = this.towers.flatMap(t => t.nodes.crew.map(g => g.label)).filter(l => l.visible && l.way !== undefined);
    if (!shown.length) return;
    const first = shown[0].way; for (const l of shown) l.off = Math.atan2(Math.sin(l.way - first), Math.cos(l.way - first));
    const ends = [];
    for (const l of shown.sort((a, b) => a.off - b.off)) {
      const fits = r => ends[r] === undefined || l.off - l.wide / 2 > ends[r];
      // He keeps his row while there is room in it, so that the numbers don't jump about
      let row = fits(l.row) && l.row <= ends.length ? l.row : 0; while (!fits(row)) row++;
      l.row = row; ends[row] = l.off + l.wide / 2;
    }
  }
  get catapultStatus() {
    const c = this.current.catapult;
    return `Aim ${bearingWords(c.bearing)}, pitch ${deg(c.pitch)}, ${c.loaded ? c.loaded + ' rock loaded' : 'cup empty'}`;
  }
  /** What the screens show, in plain data, so that it can also be sent to a watching computer. */
  get status() {
    const g = this.game, c = this.current.catapult;
    return {
      phase: g.phase, player: g.current, turn: g.turnNumber, points: g.actionPoints, seconds: Math.ceil(g.secondsLeft), reply: this.reply, catapult: this.catapultStatus,
      ammo: { ...c.ammo }, canStart: this.canStart, canOrder: this.canOrder, showResult: this.showResult, winner: g.winner, reason: g.endReason, standing: this.standingOn, spot: this.own.spot,
      towers: this.towers.map(t => ({ at: t.at, turn: t.turn, depth: t.state.depth, integrity: t.state.integrity.map(Math.round), spot: t.spotPlace(t.spot), down: t.lowered[t.spot], fallen: t.walls.destroyed })),
      battle: { attack: this.current.plan.words('attack'), defend: this.current.plan.words('defend'), men: this.current.sim.figures.map(f => ({ n: f.number, group: f.group, gone: f.state === 'dead' || f.state === 'captured' })).sort((a, b) => a.n - b.n) },
      boarding: { on: !!this.boarding, back: !!this.boarding?.back, why: g.phase === 'playing' ? this.whyNotBoard(g.current) : '' },
      crew: this.towers.map(t => ({ up: t.sim.figures.filter((_, i) => !t.sim.isGone(i)).length, all: t.sim.figures.length, held: t.sim.figures.filter((_, i) => t.sim.isCaptured(i)).length })),
      boulder: this.boulder
    };
  }
}
export { SIZES };
