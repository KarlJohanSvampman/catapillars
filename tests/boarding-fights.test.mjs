// Whole boarding fights, many times over.
import test from 'node:test';
import assert from 'node:assert/strict';
import { start, run } from './boarding-help.mjs';

test('200 fights to the end', () => {
  let won = 0, help = 0; const times = [], n = 200;
  for (let i = 0; i < n; i++) {
    const d = start(); d.rubble.update = () => {}; d.actors.update = () => {};
    const tell = d.heard.bind(d); d.heard = (b, what, m) => { if (what === 'help') help++; tell(b, what, m); };
    d.carry({ kind: 'board' }); run(d, () => d.boarding?.fight?.phase === 'fight', 100, 1 / 30);
    const t = run(d, () => d.game.phase !== 'playing', 95, 1 / 30); if (d.game.phase === 'over') times.push(t);
    if (d.game.winner === 0) won++;
    if (d.game.phase === 'over') assert.match(d.game.endReason, /no crew left/);
  }
  times.sort((a, b) => a - b);
  console.log(`${times.length} of ${n} decided in time. Attackers won ${won}. Fight, seconds: ${times[0].toFixed(0)} to ${times.at(-1).toFixed(0)}, middle ${times[times.length >> 1].toFixed(0)}. Calls for help: ${help}`);
  assert.ok(won > n * 0.35 && won < n * 0.65); assert.ok(help > n);
});
