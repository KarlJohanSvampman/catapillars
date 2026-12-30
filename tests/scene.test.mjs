// Runs the real scene code without drawing it: whole turns with crew, walls, rubble and clock.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Duel } from '../app/duel.js';
import { cupAt } from '../core/land.js';
import { Shot } from '../core/catapult.js';
import { DEG, wrap } from '../core/vec.js';

const rows = (n, inner) => Array(n).fill(inner).join('\n');
const facing = squares => `${rows(3, '. . . . .')}\n. . 2 . .\n${rows(squares - 1, '. . . . .')}\n. . 1 . .`;
const run = (d, until, limit = 200) => { let t = 0; while (!until() && t < limit) { d.update(1 / 60); t += 1 / 60; } assert.ok(t < limit, 'took too long'); return t; };
const solve = (size, distance, height) => { for (let p = 5; p <= 75; p += 0.25) { const s = new Shot(size, 0, p), c = cupAt(p); if (Math.abs(c.y + s.up((distance - 5 - c.z) / s.vAlong) - height) < 0.5) return p; } };
const finite = d => assert.ok(d.actors.places.data.every(Number.isFinite) && d.rubble.places.data.every(Number.isFinite), 'a place is not a number');

test('a full crew fits two shots in a turn, but not three', () => {
  const d = new Duel(facing(3)); d.update(1 / 60); d.ready();
  for (const kind of ['load', 'fire', 'load', 'fire']) d.carry({ kind, size: 'small' });
  run(d, () => !d.busy);
  console.log('two loads and shots leave', d.game.secondsLeft.toFixed(1), 's of 90');
  assert.ok(d.game.secondsLeft > 0 && d.game.secondsLeft < 25);
  finite(d);
});
test('one survivor can load and fire, but not also move and aim', () => {
  const d = new Duel(facing(5)); d.update(1 / 60); d.ready(); d.update(1 / 60);
  for (const i of [1, 2, 3]) d.current.sim.figures[i].state = 'dead', d.current.sim.figures[i].body.drop(d.current.sim.partsOf(i), { x: 0, y: 0, z: 0 });
  d.update(1 / 60);
  d.carry({ kind: 'load', size: 'small' }); d.carry({ kind: 'fire' });
  run(d, () => d.flight || d.game.phase !== 'playing');
  console.log('alone, the shot leaves with', d.game.secondsLeft.toFixed(1), 's of 90 left');
  assert.ok(d.flight && d.game.secondsLeft > 0);
  run(d, () => d.game.phase === 'ready' && d.canStart); d.ready();
d.endTurn(); run(d, () => d.canStart); d.ready();
  const before = d.current.state.cell.z;
  d.carry({ kind: 'forward', amount: 1 }); d.carry({ kind: 'aimBy', amount: 20 }); d.carry({ kind: 'load', size: 'small' }); d.carry({ kind: 'fire' });
  run(d, () => d.game.phase === 'ready');
  assert.equal(d.towers[0].state.cell.z, before + 1);
  assert.equal(d.towers[0].catapult.ammo.small + (d.towers[0].catapult.loaded ? 1 : 0), 5, 'the shot that did not fit was given back');
});
test('walking, turning, digging and a platform', () => {
  const d = new Duel(facing(6)); d.update(1 / 60); d.ready();
  d.carry({ kind: 'forward', amount: 2 }); d.carry({ kind: 'turnRight' }); d.carry({ kind: 'burrow' }); d.carry({ kind: 'lowerPlatform' });
  run(d, () => !d.busy);
  const t = d.towers[0];
  assert.ok(Math.abs(t.ground.z - d.game.field.worldZ(t.state.cell.z)) < 1e-6 && t.turn === 90 && t.depth === 1 && t.at.y === -6);
  assert.ok(Math.abs(t.spotHeight[0] + 2.2) < 1e-9);
  const m = t.nodes.front.matrixWorld.elements;   // its third column is where the arrow points
  assert.ok(m[8] > 0.8 && Math.abs(m[10]) < 1e-6, 'the arrow on the deck points east, the way the tower faces');
  finite(d);
});
test('a match by collapse, and the fallen tower comes to rest', () => {
  const d = new Duel(facing(3)); d.update(1 / 60);
  for (const t of d.towers) t.catapult.ammo.large = 60;
  let shots = 0, slowest = 0;
  while (d.game.phase !== 'over' && shots < 40) {
    run(d, () => d.canStart || d.game.phase === 'over'); if (d.game.phase === 'over') break;
    d.ready();
    if (d.game.current === 1) { d.endTurn(); continue; }
    d.carry({ kind: 'aimTo', amount: (shots % 5) * 1.6 - 3 }); d.carry({ kind: 'pitchTo', amount: solve('large', 60, 9 - 22) + (shots % 3) });
    d.carry({ kind: 'load', size: 'large' }); d.carry({ kind: 'fire' }); shots++;
    run(d, () => !d.busy && d.canOrder || d.game.phase !== 'playing');
    if (d.game.phase === 'playing') d.endTurn();
  }
  console.log(`fell after ${shots} large rocks; ${d.game.endReason}`);
  assert.equal(d.game.phase, 'over'); assert.equal(d.game.winner, 0);
  for (let i = 0; i < 60 * 15; i++) { const s = performance.now(); d.update(1 / 60); slowest = Math.max(slowest, performance.now() - s); }
  finite(d);
  const low = d.rubble.bodies.concat(d.rubble.sleeping).filter(b => b.p.y < -1.5).length;
  console.log(`rubble: ${d.rubble.bodies.length} moving, ${d.rubble.sleeping.length} at rest, ${low} under the ground, slowest frame ${slowest.toFixed(1)} ms`);
  const high = d.rubble.sleeping.filter(b => b.p.y > 6).length; assert.equal(high, 0, 'stones hang in the air');
  assert.equal(low, 0); assert.ok(d.showResult);
});
