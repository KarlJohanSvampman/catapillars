// Whole boarding fights without formations, many times over.
import test from 'node:test';
import assert from 'node:assert/strict';
import { start, run, fight } from './boarding-help.mjs';

test('200 fights to the end', () => {
  let won = 0, help = 0; const times = [], n = 200;
  for (let i = 0; i < n; i++) {
    const r = fight({ seconds: 90, tell: what => { if (what === 'help') help++; } });
    if (!r.ours || !r.theirs) times.push(r.t); if (!r.theirs) won++;
  }
  times.sort((a, b) => a - b);
  console.log(`${times.length} of ${n} decided in 90 s. Attackers won ${won}. Seconds from the order: ${times[0].toFixed(0)} to ${times.at(-1).toFixed(0)}, middle ${times[times.length >> 1].toFixed(0)}. Calls for help: ${help}`);
  assert.ok(won > n * 0.35 && won < n * 0.65); assert.ok(help > n);
});
test('30 fights to the end in the whole game', () => {
  let over = 0;
  for (let i = 0; i < 30; i++) {
    const d = start(); d.rubble.update = () => {}; d.actors.update = () => {};
    d.carry({ kind: 'board' }); run(d, () => d.boarding?.fight?.phase === 'fight', 100, 1 / 30);
    run(d, () => d.game.phase !== 'playing', 95, 1 / 30);
    if (d.game.phase === 'over') { over++; assert.match(d.game.endReason, /no crew left/); }
  }
  assert.ok(over > 20);
});
