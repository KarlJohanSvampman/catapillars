// Boarding interrupted at every moment.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DT, start, run, states, strong } from './boarding-help.mjs';

test('called back or out of time at any moment', () => {
  for (let k = 0; k < 60; k++) for (const how of ['fallBack', 'time']) {
    const d = start(); d.rubble.update = () => {}; d.towers.forEach(t => strong(t));
    d.carry({ kind: 'board' }); for (let t = 0; t < k * 0.33; t += 1 / 30) d.update(1 / 30);
    if (how === 'time') d.game.secondsLeft = 0.01; else d.carry({ kind: 'fallBack' });
    d.update(DT); run(d, () => !d.boarding || d.game.phase === 'over', 40, 1 / 30);
    const s = states(d.towers[0]);
    assert.ok(s.every(x => x === 'up' || how === 'time' && x === 'captured' || d.game.phase === 'over'), `${how} after ${k * 0.33}: ${s}`);
    d.towers[0].sim.figures.forEach(f => assert.equal(f.aboard, f.state === 'captured' || d.game.phase === 'over' && f.aboard));
  }
});
