// What the boarding tests share.
import assert from 'node:assert/strict';
import { Duel } from '../app/duel.js';
import { CrewSim } from '../core/crew.js';
import { BattlePlan } from '../core/formations.js';
import { Boarding } from '../core/boarding.js';
export const DT = 1 / 60;
export const beside = '. . . . .\n. . . . .\n. . 2 . .\n. . 1 . .\n. . . . .';
export const start = (map = beside) => { const d = new Duel(map); d.update(DT); d.ready(); d.update(DT); return d; };
export const run = (d, until, limit = 100, dt = DT) => { let t = 0; while (!until() && t < limit) { d.update(dt); t += dt; } assert.ok(t < limit, 'took too long'); return t; };
export const finite = d => assert.ok(d.actors.places.data.every(Number.isFinite), 'a place is not a number');
export const states = t => t.sim.figures.map(f => f.state);
export const nextTurn = d => { d.endTurn(); run(d, () => d.canStart); d.ready(); d.update(DT); };
export const strong = (t, n = 99) => t.sim.figures.forEach(f => { f.health = f.most = n; });
/** A fight without a picture, to the last man or the bell. orders are battle orders for the attackers and the defenders. */
export function fight({ attack = [], defend = [], rnd = Math.random, seconds = 80, watch = null, each = null, tell = () => {} }) {
  const towers = [0, 1].map(player => { const sim = new CrewSim(); sim.tick(DT); return { player, sim, plan: new BattlePlan(sim.figures) }; });
  for (const t of towers) for (const f of t.sim.figures) f.health = f.most = rnd() < 0.5 ? 2 : 3;
  attack.forEach(o => assert.ok(towers[0].plan.give({ kind: 'formation', style: 'attack', ...o }).done)); defend.forEach(o => assert.ok(towers[1].plan.give({ kind: 'formation', style: 'defend', ...o }).done));
  const b = new Boarding({ attacker: towers[0], defender: towers[1], side: 0, theirSide: 2, rnd, tell });
  if (!watch) for (const t of towers) t.sim.show = t.sim.tick = () => {};   // joints and limp bodies take nearly all the time
  const left = foe => b.men.filter(m => m.foe === foe && m.f.state !== 'dead').length;
  let t = 0;
  for (; t < seconds && left(true) && left(false); t += 1 / 30) { b.tick(1 / 30); for (const x of towers) x.sim.tick(1 / 30); each?.(b, t); }
  return { b, towers, t, ours: left(true), theirs: left(false) };
}
