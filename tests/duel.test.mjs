import test from 'node:test';
import assert from 'node:assert/strict';
import { Field, stepCell, sameCell } from '../core/game.js';
import { Match } from '../core/match.js';
import { Shot } from '../core/catapult.js';
import { SIZES } from '../core/rules.js';
import { cupAt } from '../core/land.js';
import { DEG, wrap, random, clamp } from '../core/vec.js';

const facing = squares => {
  const m = new Match(new Field('. . . . .\n'.repeat(3) + '. . 2 . .\n' + '. . . . .\n'.repeat(squares - 1) + '. . 1 . .'));
  m.game.ready(); return m;
};
/** A pitch that reaches the enemy at this distance, or null when the rock can't. */
function solvePitch(size, distance, height) {
  for (let p = 5; p <= 75; p += 0.25) {
    const shot = new Shot(size, 0, p), from = cupAt(p);
    if (Math.abs(from.y + shot.up((distance - 5 - from.z) / shot.vAlong) - height) < 0.5) return p;
  }
  return null;
}
const BIG_FIRST = ['large', 'medium', 'small'];

test('the field is the same for both players', () => {
  const f = new Field();
  assert.equal(f.width, 24); assert.equal(f.depth, 24);
  for (let x = 0; x < 24; x++) for (let z = 0; z < 24; z++) assert.equal(f.at({ x, z }), f.at({ x: 23 - x, z: 23 - z }));
});
test('helm and catapult share the action points', () => {
  let m = facing(4); const [a, b] = m.towers;
  a.carry({ kind: 'forward', amount: 2 });
  const r = a.carry({ kind: 'aimBy', amount: 10 });
  assert.ok(m.game.actionPoints === 3 && r.done && r.cost === 1);
  assert.ok(!b.carry({ kind: 'aimBy', amount: 5 }).done && m.catapults[1].bearing === 0);
  assert.ok(!a.carry({ kind: 'fire' }).done && m.game.actionPoints === 3);
  a.carry({ kind: 'load', size: 'small' }); a.carry({ kind: 'pitchTo', amount: 20 }); a.carry({ kind: 'fire' });
  assert.ok(m.game.actionPoints === 0 && m.shots === 1);
  assert.ok(!a.carry({ kind: 'aimBy', amount: 5 }).done);
  for (let n = 1; n <= 6; n++) { m = facing(8); m.towers[0].carry({ kind: 'forward', amount: n }); assert.ok(m.game.towers[0].cell.z === n && m.game.actionPoints === 6 - n); }
  m = facing(8); m.towers[0].carry({ kind: 'forward', amount: 0 }); assert.equal(m.game.towers[0].cell.z, 6);
  m = facing(4); m.towers[0].carry({ kind: 'endTurn' }); assert.ok(m.game.phase === 'ready' && m.game.current === 1);
});
test('an order can be undone', () => {
  const m = facing(4), g = m.game, c = m.catapults[0], undo = [g.remember(0), c.remember()];
  m.towers[0].carry({ kind: 'forward', amount: 1 }); m.towers[0].carry({ kind: 'load', size: 'large' });
  undo.forEach(u => u());
  assert.ok(g.towers[0].cell.z === 0 && c.loaded === null && c.ammo.large === 2);
});
test('bigger rocks fly less far and break more', () => {
  const ranges = SIZES.map(s => new Shot(s, 0, 40).range(24)), losses = SIZES.map(size => {
    const away = size === 'large' ? 3 : 4, m = facing(away);
    m.towers[0].carry({ kind: 'pitchTo', amount: solvePitch(size, away * 20, 13 - 22) }); m.towers[0].carry({ kind: 'load', size }); m.towers[0].carry({ kind: 'fire' });
    assert.equal(m.last.what, 'stone');
    return m.last.loss;
  });
  console.log('ranges', ranges.map(r => r.toFixed(0)), 'losses', losses.map(l => l.toFixed(1)));
  assert.ok(ranges[0] > ranges[1] && ranges[1] > ranges[2] && losses[0] > 0 && losses[0] < losses[1] && losses[1] < losses[2]);
});
test('the farthest throws go three times as far as at first, and flat ones still hit close by', () => {
  // Measured from the middle of the deck to flat ground, before the throws were made stronger
  const farthest = size => { let far = 0; for (let p = 5; p <= 75; p += 0.5) { const c = cupAt(p); far = Math.max(far, c.z + new Shot(size, 0, p).range(22 + c.y)); } return far; };
  const before = { small: 153.6, medium: 118.7, large: 85.0 };
  for (const size of SIZES) assert.ok(Math.abs(farthest(size) / before[size] - 3) < 0.03, `${size}: ${farthest(size)}`);
  for (const size of SIZES) for (const away of [2, 3]) {
    const m = facing(away);
    m.towers[0].carry({ kind: 'pitchTo', amount: 5 }); m.towers[0].carry({ kind: 'load', size }); m.towers[0].carry({ kind: 'fire' });
    assert.ok(!['ground', 'tree'].includes(m.last.what), `${size} at ${away}: ${m.last.what}`);
  }
});
test('a dug-in tower keeps its buried floors, mends and still falls in the end', () => {
  const m = facing(4), g = m.game;
  g.give('burrow'); g.give('burrow');
  assert.equal(m.belly(0).y, -12);
  g.endTurn(); g.ready();
  const small = m.catapults[0].ammo.small;
  for (let turn = 0; turn < 12 && g.phase !== 'over'; turn++) {
    m.catapults[1].ammo.large += 5;
    m.towers[1].carry({ kind: 'pitchTo', amount: solvePitch('large', 80, 3 - 22) });
    if (turn > 0) m.towers[1].carry({ kind: 'aimTo', amount: turn % 3 - 2 });
    for (let i = 0; i < 2 && g.phase !== 'over'; i++) {
      if (i) m.towers[1].carry({ kind: 'aimBy', amount: 3 });
      m.towers[1].carry({ kind: 'load', size: 'large' }); m.towers[1].carry({ kind: 'fire' });
      assert.ok(['stone', 'floor', 'edge'].includes(m.last.what), m.last.what);
    }
    if (g.phase === 'over') break;
    const before = m.walls[0].integrity(2);
    g.endTurn(); g.ready(); g.endTurn(); g.ready();
    assert.ok(m.walls[0].integrity(2) >= before);
  }
  assert.ok(m.walls[0].integrity(0) > 99.9 && m.walls[0].integrity(1) > 99.9 && m.buriedBroken === 0);
  assert.ok(g.phase === 'over' && g.winner === 1 && m.catapults[0].ammo.small > small && m.towers[1].report().turnId === -1);
});

function path(m, from, to) {
  const key = c => c.x * 100 + c.z, came = new Map([[key(from), null]]), queue = [from];
  while (queue.length) {
    const c = queue.shift();
    for (let h = 0; h < 4; h++) {
      const n = stepCell(c, h);
      if (came.has(key(n)) || !sameCell(n, to) && m.game.whatBlocks(n)) continue;
      came.set(key(n), { h, c });
      if (sameCell(n, to)) { const list = []; for (let s = came.get(key(n)); s; s = came.get(key(s.c))) list.unshift(s.h); return list; }
      queue.push(n);
    }
  }
  return [];
}
/** One turn of a commander who judges distance and angle by eye, so with an error. */
function playTurn(m, rnd, aimed) {
  const me = m.game.current, self = m.game.towers[me], c = m.catapults[me], g = m.game, foe = 1 - me;
  const give = (kind, amount, size) => m.towers[me].carry({ kind, amount, size });
  const hurt = Math.min(...self.integrity) < 68;
  for (let guard = 0; guard < 14 && g.phase === 'playing' && g.actionPoints > 0; guard++) {
    const a = m.belly(me), b = m.belly(foe), dx = b.x - a.x, dz = b.z - a.z, distance = Math.hypot(dx, dz), bearing = wrap(Math.atan2(dx, dz) / DEG - m.yaw(me));
    if (hurt && self.depth < 2 && g.actionPoints >= 2) { give('burrow'); continue; }
    const floor = [0, 1, 2].filter(f => b.y + f * 6 + 3 > 0).sort((p, q) => g.towers[foe].integrity[p] + (p ? 0 : 20) - g.towers[foe].integrity[q] - (q ? 0 : 20))[0];
    const usable = BIG_FIRST.filter(s => c.ammo[s] > 0 || c.loaded === s);
    let size = null, pitch = 0;
    for (const height of [b.y + floor * 6 + 3 - (a.y + 18), b.y - a.y]) if (!size) for (const s of usable) { const p = solvePitch(s, distance, height); if (p !== null) { size = s; pitch = p; break; } }
    if (!size && !usable.length) { if (self.depth === 2 || g.actionPoints < 2) break; give('burrow'); continue; }
    if (!size && self.depth === 0 && distance < 60) { if (!give('forward', 1).done && !give('turnRight').done) break; continue; }
    if (!size || distance > 90 && !hurt) {
      if (self.depth > 0) { if (!hurt && g.actionPoints >= 2) { give('rise'); continue; } break; }
      const way = path(m, self.cell, g.towers[foe].cell);
      if (way.length < 2) break;
      const turn = (way[0] - self.heading + 4) % 4;
      if (turn) { if (!give([, 'turnRight', 'turnAround', 'turnLeft'][turn]).done) break; continue; }
      let straight = 0; while (way[straight] === way[0]) straight++;
      if (!give('forward', Math.min(straight, 3)).done) break;
      continue;
    }
    const wanted = bearing + (rnd() * 2 - 1) * 4 / distance / DEG, off = wrap(wanted - c.bearing);
    if (aimed[me] !== m.shots && Math.abs(off) >= 0.1) { if (!give('aimBy', off).cost) break; aimed[me] = m.shots; continue; }
    if (Math.abs(pitch - c.pitch) > 1.6) { if (!give('pitchTo', clamp(pitch + (rnd() - 0.5) * 3, 5, 75)).cost) break; continue; }
    if (c.loaded !== size) { if (!give('load', 0, size).cost) break; continue; }
    if (!give('fire').cost) break;
  }
}
test('150 whole matches', () => {
  let walls = 0, commander = 0, open = 0, first = 0, buried = 0; const lengths = [], rates = [], struck = {};
  for (let seed = 0; seed < 150; seed++) {
    const m = new Match(), rnd = random(seed), aimed = [-1, -1]; let turns = 0;
    while (m.game.phase !== 'over' && turns < 120) {
      m.game.ready(); playTurn(m, rnd, aimed);
      assert.ok(m.game.actionPoints >= 0);
      if (m.last) struck[m.last.what] = (struck[m.last.what] ?? 0) + 1;
      m.game.endTurn(); turns++;
    }
    buried += m.buriedBroken;
    if (m.game.phase !== 'over') { open++; continue; }
    lengths.push(turns); rates.push(m.hits / m.shots); if (m.game.winner === 0) first++;
    if (m.game.towers[1 - m.game.winner].destroyed) walls++; else commander++;
  }
  lengths.sort((a, b) => a - b);
  console.log(`${walls} by collapse, ${commander} by hitting the commander, ${open} open. Player 1 won ${first}. Turns: shortest ${lengths[0]}, middle ${lengths[lengths.length >> 1]}, longest ${lengths.at(-1)}. ${(100 * rates.reduce((a, b) => a + b) / rates.length).toFixed(0)}% hit.`, struck);
  assert.ok(walls + commander >= 140); assert.equal(buried, 0);
});
