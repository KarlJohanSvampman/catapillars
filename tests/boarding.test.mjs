// Boarding: the odds of a swing, where it is allowed, falling back, capture and rescue.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DT, beside, start, run, finite, states, nextTurn, strong } from './boarding-help.mjs';
import { swing } from '../core/boarding.js';
import { boardingRules } from '../core/rules.js';
import { random } from '../core/vec.js';

test('odds of a swing', () => {
  const rnd = random(5), n = 200000, count = { hit: 0, evade: 0, block: 0, parry: 0 };
  for (let i = 0; i < n; i++) count[swing(rnd)]++;
  const near = (a, b) => assert.ok(Math.abs(a / n - b) < 0.005, `${a / n} is not ${b}`);
  near(count.hit, 0.34); near(count.evade, 0.66 * 0.7); near(count.block, 0.66 * 0.3 / 2); near(count.parry, 0.66 * 0.3 / 2);
});
test('only from the next square, and at the same height', () => {
  const board = (map, before = () => {}) => { const d = start(map); before(d); return d.carry({ kind: 'board' }); };
  assert.ok(board(beside).done);
  assert.ok(!board('. . . .\n. 2 . .\n. . 1 .\n. . . .').done, 'diagonal');
  assert.ok(!board('. 2 .\n. . .\n. 1 .').done, 'two squares away');
  assert.ok(!board(beside, d => { d.game.towers[1].depth = 1; }).done, 'they are dug in');
  assert.ok(board(beside, d => { d.game.towers[1].depth = d.game.towers[0].depth = 1; }).done, 'both dug in');
  const d = start(); d.game.actionPoints = 1; assert.ok(!d.carry({ kind: 'board' }).done);
  assert.ok(!start().carry({ kind: 'fallBack' }).done);
});
test('from every side, everybody comes home on a fallback', () => {
  for (let own = 0; own < 4; own++) for (const theirs of [0, 1, 3]) {
    const d = start(); d.game.towers[0].heading = own; d.game.towers[1].heading = theirs;
    d.towers.forEach((t, i) => { t.turn = d.game.towers[i].heading * 90; t.pose(0, 0, 0); strong(t); });
    assert.ok(d.carry({ kind: 'board' }).done); assert.equal(d.game.actionPoints, 6 - boardingRules.cost);
    assert.ok(!d.carry({ kind: 'forward', amount: 1 }).done && !d.carry({ kind: 'load', size: 'small' }).done, 'the tower stays put');
    assert.ok(d.endTurn(), 'the turn does not end by mistake'); assert.ok(!d.ending);
    const there = run(d, () => d.boarding.fight?.standing(true).length === 8);
    run(d, () => d.boarding.fight.swings > 6);
    // Everyone is where they seem to be: attackers and defenders within the enemy's battlements
    for (const m of d.boarding.fight.men) assert.ok(Math.hypot(m.f.at.x, m.f.at.z) < 5 && m.f.at.y === 0, JSON.stringify(m.f.at));
    assert.ok(d.carry({ kind: 'fallBack' }).done);
    const back = run(d, () => !d.boarding);
    if (own + theirs === 0) console.log(`all over after ${there.toFixed(1)} s, back with the plank in place ${back.toFixed(1)} s after the order`);
    finite(d); run(d, () => !d.busy); for (let i = 0; i < 300; i++) d.update(DT);
    for (const t of d.towers) { assert.deepEqual(states(t), Array(8).fill('up')); assert.ok(t.sim.figures.every(f => !f.aboard && !f.sword && f.arrived), 'back at work'); }
    assert.ok(d.carry({ kind: 'load', size: 'small' }).done); run(d, () => !d.busy);
  }
});
test('left behind, captured, and freed by a later boarding', () => {
  const d = start(), [a, b] = d.towers;
  const eight = a.sim.figures[7];
  a.sim.goLimp(eight, { x: 0, y: 1, z: 0 }); eight.downLeft = 200;   // one stays at home
  strong(a); strong(b);
  d.carry({ kind: 'board' }); run(d, () => d.boarding.fight?.standing(true).length === 7);
  d.game.secondsLeft = 0.01; const t = run(d, () => d.canStart);
  console.log(`captured and ready for the next player ${t.toFixed(1)} s after the bell`);
  assert.ok(a.sim.figures.every(f => f.state === (f.number === 8 ? 'down' : 'captured')), 'all but the one at home'); assert.equal(d.game.current, 1); assert.equal(d.game.phase, 'ready');
  assert.deepEqual(new Set(a.sim.figures.filter(f => f !== eight).map(f => f.slot)).size, 7); assert.deepEqual(d.status.crew[0], { up: 1, all: 8, held: 7 });
  // They go where the other tower goes
  eight.downLeft = 0; d.ready(); d.carry({ kind: 'turnRight' }); run(d, () => !d.busy); finite(d);
  const p = a.nodes.crew[0].parts[0].getWorldPosition(new a.nodes.top.position.constructor()); assert.ok(Math.hypot(p.x - b.ground.x, p.z - b.ground.z) < 5 && p.y < b.at.y + 18);
  nextTurn(d); assert.equal(d.game.current, 0); strong(a); strong(b);
  assert.ok(d.carry({ kind: 'board' }).done, d.reply); run(d, () => d.boarding.fight?.standing(true).length === 8);
  d.carry({ kind: 'fallBack' }); run(d, () => !d.boarding);
  assert.deepEqual(states(a), Array(8).fill('up')); assert.ok(a.sim.figures.every(f => !f.aboard));
  assert.equal(b.hatch, 0); finite(d);
});
test('a crew that is captured to the last man has lost', () => {
  const d = start(); d.towers.forEach(t => strong(t));
  d.carry({ kind: 'board' }); run(d, () => d.boarding.fight?.standing(true).length === 8);
  d.game.secondsLeft = 0.01; run(d, () => d.game.phase === 'over');
  assert.equal(d.game.winner, 1); for (let i = 0; i < 600; i++) d.update(DT); finite(d);
});
test('time runs out before the plank order starts', () => {
  const d = start(); d.carry({ kind: 'aimBy', amount: 170 }); d.carry({ kind: 'board' }); d.game.secondsLeft = 0.01;
  run(d, () => d.game.phase === 'ready'); assert.equal(d.boarding, null);
});
