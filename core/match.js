// A whole match without a picture: the real rules for turns, orders, flight and damage, one after another.
import { Game, Field } from './game.js';
import { Catapult } from './catapult.js';
import { Walls } from './damage.js';
import { TowerCommands, sharedPoints, dig } from './commands.js';
import { duelRules, damageRules, gameRules } from './rules.js';
import { V, add, yaw } from './vec.js';
import { T, sink, spotAt } from './tower.js';
import { Flight, cupAt, applyHit, deadly } from './land.js';

export class Match {
  constructor(field = new Field()) {
    this.game = new Game(gameRules, field);
    this.walls = [new Walls(damageRules), new Walls(damageRules)];
    this.lowered = [false, false]; this.last = null; this.shots = this.hits = this.buriedBroken = 0;
    this.catapults = [0, 1].map(i => new Catapult(sharedPoints(this.game, i)));
    this.towers = [0, 1].map(i => {
      const t = new TowerCommands(this.game, i, this.catapults[i]);
      t.shoot = (kind, amount, size) => { const s = this.catapults[i].give(kind, amount, size); if (s.shot) this.fly(i, s.shot); return s; };
      t.platform = down => {
        if (this.lowered[i] === down) return { done: true, said: 'Already there.' };
        if (!this.game.trySpend(gameRules.platformCost)) return { done: false, said: 'Not enough action points.' };
        this.lowered[i] = down; return { done: true, said: 'Moving.' };
      };
      t.platformLowered = () => this.lowered[i];
      return t;
    });
    this.game.repairTower = (p, depth) => { this.walls[p].repairTurn(depth); this.score(p); dig(this.catapults[p], depth); };
  }
  score(p) { for (let f = 0; f < 3; f++) this.game.towers[p].integrity[f] = this.walls[p].integrity(f); }
  /** Middle of the tower's underside in the world. */
  belly(p) { const t = this.game.towers[p], f = this.game.field; return V(f.worldX(t.cell.x), T.belly - sink(t.depth), f.worldZ(t.cell.z)); }
  yaw(p) { return this.game.towers[p].heading * 90; }
  fly(shooter, shot) {
    const enemy = 1 - shooter, direction = this.yaw(shooter) + shot.bearing, at = this.belly(enemy), turn = this.yaw(enemy);
    const from = add(add(this.belly(shooter), V(0, 18, 0)), yaw(cupAt(shot.pitch), direction));
    const commander = this.lowered[enemy] ? null : add(add(at, V(0, 18, 0)), yaw(spotAt(0), turn));
    const target = { at, yaw: turn, walls: this.walls[enemy], spots: [0.4, 0.4, 0.4, 0.4], bearing: this.catapults[enemy].bearing, commander };
    this.shots++;
    const hit = new Flight(shot, from, direction).advance(30, this.game.field, target);
    this.last = { what: hit?.what ?? 'nothing', loss: 0, hit };
    if (!hit?.tower) return;
    this.hits++;
    const buried = this.walls[enemy].stones.filter(s => s.standing && s.center.y + at.y < 0);
    const result = applyHit(this.walls[enemy], hit, at, turn);
    this.buriedBroken += buried.filter(s => !s.standing).length;
    if (result) { this.last.loss = result.lost.reduce((a, b) => a + b); this.score(enemy); if (result.collapsed >= 0) this.game.destroyTower(enemy); }
    if (commander && deadly(hit, commander, duelRules.deadlyWithin)) this.game.killCommander(enemy);
  }
}
