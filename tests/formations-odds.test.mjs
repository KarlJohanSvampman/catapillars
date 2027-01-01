// No formation may always win or always lose. Every attack meets every defence many times.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fight } from './boarding-help.mjs';
import { random } from '../core/vec.js';

test('the odds of every attack against every defence', () => {
  const attacks = ['free', 'circle', 'star', 'box', 'focus', 'flank'], defences = ['free', 'circle', 'double', 'star', 'box'], n = 60;
  const won = attacks.map(shape => defences.map((d, j) => { let w = 0; for (let i = 0; i < n; i++) { const r = fight({ attack: [{ shape, side: shape === 'flank' ? (i % 2 ? 1 : -1) : 0 }], defend: [{ shape: d }], rnd: random(i * 31 + j) }); if (!r.theirs) w++; } return Math.round(100 * w / n); }));
  console.log('attackers win, %'.padEnd(18) + defences.map(d => d.padStart(8)).join('')); attacks.forEach((a, i) => console.log(a.padEnd(18) + won[i].map(x => String(x).padStart(8)).join('')));
  for (const x of won.flat()) assert.ok(x > 10 && x < 90);
});
