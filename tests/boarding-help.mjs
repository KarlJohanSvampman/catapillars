// What the boarding tests share.
import assert from 'node:assert/strict';
import { Duel } from '../app/duel.js';
export const DT = 1 / 60;
export const beside = '. . . . .\n. . . . .\n. . 2 . .\n. . 1 . .\n. . . . .';
export const start = (map = beside) => { const d = new Duel(map); d.update(DT); d.ready(); d.update(DT); return d; };
export const run = (d, until, limit = 100, dt = DT) => { let t = 0; while (!until() && t < limit) { d.update(dt); t += dt; } assert.ok(t < limit, 'took too long'); return t; };
export const finite = d => assert.ok(d.actors.places.data.every(Number.isFinite), 'a place is not a number');
export const states = t => t.sim.figures.map(f => f.state);
export const nextTurn = d => { d.endTurn(); run(d, () => d.canStart); d.ready(); d.update(DT); };
export const strong = (t, n = 99) => t.sim.figures.forEach(f => { f.health = f.most = n; });
