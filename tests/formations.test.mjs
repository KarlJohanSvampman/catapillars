// Formations: where the men stand, whom they fight, groups, numbers and the soldiers.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DT, start, run, states, nextTurn, strong, finite, fight } from './boarding-help.mjs';
import { isFloor, nextStep } from '../core/tactics.js';
import { CrewSim } from '../core/crew.js';
import { random } from '../core/vec.js';

const out = m => Math.hypot(m.f.at.x, m.f.at.z), fighting = (b, foe) => b.standing(foe).filter(m => m.state === 'fight');
const fair = (spread, what) => assert.ok(spread, what);

test('orders hold for boarding, for being boarded, or for both, and for one group', () => {
  const d = start(), t = d.towers[0], words = () => [t.plan.words('attack'), t.plan.words('defend')], points = d.game.actionPoints;
  d.carry({ kind: 'formation', shape: 'star' }); assert.deepEqual(words(), ['star', 'star']);
  d.carry({ kind: 'formation', shape: 'double' }); assert.deepEqual(words(), ['star', 'double circle']);
  d.carry({ kind: 'formation', shape: 'flank', side: -1, target: 3, group: 'B' }); assert.deepEqual(words(), ['A star, B flank left 3, C star, D star', 'double circle']);
  assert.ok(!d.carry({ kind: 'formation', shape: 'flank' }).done, 'a flank needs a side'); assert.ok(!d.carry({ kind: 'formation', shape: 'star', group: 'F' }).done, 'nobody is in Foxtrot');
  assert.ok(d.carry({ kind: 'group', men: [1, 8], group: 'F' }).done); assert.deepEqual(d.status.battle.men.map(m => m.group).join(''), 'FABBCCDF');
  assert.ok(!d.carry({ kind: 'group', men: [9], group: 'A' }).done);
  assert.equal(d.game.actionPoints, points, 'battle orders are free');
  // Out there, back to back is for those who are out there
  d.carry({ kind: 'board' }); d.carry({ kind: 'formation', shape: 'double' }); assert.equal(t.plan.words('attack'), 'double circle');
  nextTurnAfter(d); assert.deepEqual(d.status.battle.attack, 'none', 'the other player has orders of their own');
});
const nextTurnAfter = d => { d.carry({ kind: 'fallBack' }); run(d, () => !d.boarding); nextTurn(d); };

test('a wide circle defends along the walls and a double circle back to back around the catapult', () => {
  for (const [shape, near, far] of [['circle', 4.2, 4.7], ['double', 2.4, 2.8]]) {
    const r = fight({ defend: [{ shape }], watch: true, seconds: 15.5 }), men = r.b.men.filter(m => !m.foe);
    assert.equal(new Set(men.map(m => JSON.stringify(m.place))).size, 8, 'everyone has a place of his own');
    const there = men.filter(m => Math.hypot(m.f.at.x - m.place.x, m.f.at.z - m.place.z) < 0.5);
    assert.ok(there.length >= 4, `${shape}: ${there.length} in place`); there.forEach(m => assert.ok(out(m) > near && out(m) < far, `${shape} ${out(m)}`));
    for (const m of there.filter(m => !m.target)) { const turned = Math.cos(m.f.yaw * Math.PI / 180 - Math.atan2(m.f.at.x, m.f.at.z)); assert.ok(shape === 'double' ? turned > 0.8 : turned < -0.8, `${shape} faces the wrong way`); }
  }
});
test('each attack shares out the enemies its own way', () => {
  // Men fall and arrive between deciding and looking, so a few odd frames are fine
  const look = (order, check, foe = true) => { let seen = 0, odd = 0; fight({ [foe ? 'attack' : 'defend']: [order], rnd: random(3), each: b => { const men = fighting(b, foe).filter(m => !m.helping && m.target), foes = b.standing(!foe); if (men.length > 3 && foes.length > 3) { seen++; try { check(men, foes, b); } catch (e) { if (++odd > 3 + seen * 0.03) throw e; } } } }); assert.ok(seen > 30, `${order.shape}: hardly seen`); };
  const targets = men => new Set(men.map(m => m.target)).size;
  look({ shape: 'focus' }, (men, foes) => { assert.equal(targets(men), 1); assert.equal(men[0].target.f.number, Math.max(...foes.map(t => t.f.number)), 'the highest number'); });
  look({ shape: 'focus', target: 2 }, (men, foes) => { const two = foes.find(t => t.f.number === 2); if (two) assert.ok(men.every(m => m.target === two)); });
  look({ shape: 'box' }, men => fair(targets(men) <= 2, 'two targets at a time'));
  look({ shape: 'box' }, men => fair(targets(men) <= 2, 'two targets at a time'), false);
  let all = 0, single = 0;
  look({ shape: 'star' }, (men, foes) => { all++; if (targets(men) >= Math.min(men.length, foes.length) - 1) single++; });
  assert.ok(single > all * 0.9, `one for each in ${single} of ${all}`);
});
test('a flank goes round the side it was told', () => {
  for (const side of [-1, 1]) {
    const gone = new Map(), was = new Map();
    // Their number 3 waits at a post beyond the catapult
    fight({ attack: [{ shape: 'flank', side, target: 3 }], seconds: 30, rnd: random(8), each: b => { for (const m of fighting(b, true)) { const a = Math.atan2(m.f.at.x, m.f.at.z) * 180 / Math.PI, turned = ((a - (was.get(m) ?? a)) % 360 + 540) % 360 - 180; if (m.way) { assert.equal(m.way, -side); gone.set(m, (gone.get(m) ?? 0) + turned); } was.set(m, a); } } });
    assert.ok(gone.size > 2); const sum = [...gone.values()].reduce((a, b) => a + b); assert.ok(sum * -side > 60, `went ${sum}`);
  }
});
test('groups fight their own way in the same fight', () => {
  let seen = 0;
  fight({ attack: [{ shape: 'star' }, { shape: 'focus', target: 1, group: 'A' }], rnd: random(4), each: b => { const a = fighting(b, true).filter(m => m.f.group === 'A' && !m.helping); if (a.length && a.every(m => m.target) && b.standing(false).some(t => t.f.number === 1)) { seen++; assert.ok(a.every(m => m.target.f.number === 1)); } } });
  assert.ok(seen > 20);
});
test('nobody walks through the platforms, the helm or the catapult, and every fight is decided', () => {
  let bad = 0, all = 0, n = 0;
  for (const a of ['free', 'circle', 'star', 'box', 'focus', 'flank']) for (const shape of ['free', 'circle', 'double', 'star', 'box']) {
    const r = fight({ attack: [{ shape: a, side: a === 'flank' ? 1 : 0 }], defend: [{ shape }], rnd: random(++n), each: b => { for (const m of [...fighting(b, true), ...fighting(b, false)]) { all++; if (!isFloor(m.f.at)) bad++; } } });
    assert.ok(!r.ours || !r.theirs, `${a} against ${shape} got stuck`);
  }
  console.log(`off the free floor ${(100 * bad / all).toFixed(1)} % of the time`); assert.ok(bad < all * 0.03);
});
test('a man finds his way from anywhere on the deck to anywhere else', () => {
  const rnd = random(2), sim = new CrewSim(), f = sim.figures[0], spot = () => { for (;;) { const p = { x: 9 * rnd() - 4.5, y: 0, z: 9 * rnd() - 4.5 }; if (isFloor(p)) return p; } };
  for (let i = 0; i < 3000; i++) {
    const from = f.at = spot(), to = spot(); let t = 0;
    for (; t < 8 && Math.hypot(f.at.x - to.x, f.at.z - to.z) > 0.05; t += 1 / 30) { const s = nextStep(f.at, to); f.arrived = false; sim.walk(f, s.to, 0, 3.4, 1 / 30, s.round); }
    assert.ok(t < 8, `stuck from ${JSON.stringify(from)} to ${JSON.stringify(to)} at ${JSON.stringify(f.at)}`);
  }
});
test('a soldier takes over when nobody is left to work the tower', () => {
  const d = start(), sim = d.towers[0].sim, gone = sim.figures.slice(0, 4);
  for (const f of gone) { sim.goLimp(f, { x: 0, y: 0, z: 0 }); f.state = 'dead'; }
  d.update(DT); assert.ok(!d.carry({ kind: 'turnRight' }).done);
  nextTurn(d); nextTurn(d); assert.equal(d.game.current, 0);
  assert.ok(d.carry({ kind: 'turnRight' }).done, d.reply); run(d, () => !d.busy);
  assert.ok(d.carry({ kind: 'load', size: 'small' }).done); run(d, () => !d.busy); finite(d);
  assert.ok(sim.pace < 0.5, 'alone he is slow'); assert.equal(sim.figures.filter(f => f.state === 'up').length, 4); assert.equal(new Set(sim.figures.map(f => f.number)).size, 8);
});
