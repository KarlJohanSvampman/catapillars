// The ground with its grid, hills and trees. All of it stands still, so it is three draw calls.
import { V } from '../core/vec.js';
import { CELL } from '../core/game.js';
import { groundHeight, treesOf, HILL } from '../core/land.js';
import { Shape, toon } from './mesh.js';
import * as THREE from 'three';

const GRASS = [0x9CCB6A, 0x92C162], LINE = 0x6E9F49, HILL_SIDE = 0x7DB155, HILL_TOP = 0xB9CF77, TRUNK = 0x8A5B37, LEAF = 0x3F8A55, LEAF2 = 0x4E9C5C, MEADOW = 0x79A852;

export function buildField(f) {
  const flat = new Shape(), rect = (c, x0, z0, x1, z1, y = 0) => flat.face(c, [V(x0, y, z0), V(x0, y, z1), V(x1, y, z1), V(x1, y, z0)]);
  const w = f.width * CELL / 2, d = f.depth * CELL / 2, far = 1400, half = CELL / 2, line = 0.18;
  for (let x = 0; x < f.width; x++) for (let z = 0; z < f.depth; z++) {
    const cx = f.worldX(x), cz = f.worldZ(z);
    rect(GRASS[(x + z) % 2], cx - half + line, cz - half + line, cx + half - line, cz + half - line);
    // The lines are drawn as the gaps between the squares
    rect(LINE, cx - half, cz - half, cx - half + line, cz + half); rect(LINE, cx + half - line, cz - half, cx + half, cz + half);
    rect(LINE, cx - half + line, cz - half, cx + half - line, cz - half + line); rect(LINE, cx - half + line, cz + half - line, cx + half - line, cz + half);
  }
  // Meadow outside the playing field, so that the world doesn't stop at the edge
  rect(MEADOW, -far, d, far, far); rect(MEADOW, -far, -far, far, -d); rect(MEADOW, -far, -d, -w, d); rect(MEADOW, w, -d, far, d);

  const s = new Shape(), n = 6, step = CELL / n;
  for (let x = 0; x < f.width; x++) for (let z = 0; z < f.depth; z++) {
    const ox = f.worldX(x) - half, oz = f.worldZ(z) - half, kind = f.at({ x, z });
    if (kind === 'h') {
      const inside = (v, lo) => Math.min(Math.max(v, lo + 0.001), lo + CELL - 0.001);
      const at = (i, k) => V(ox + i * step, groundHeight(f, inside(ox + i * step, ox), inside(oz + k * step, oz)), oz + k * step);
      for (let i = 0; i < n; i++) for (let k = 0; k < n; k++) {
        const p = [at(i, k), at(i, k + 1), at(i + 1, k + 1), at(i + 1, k)], c = p.reduce((a, q) => a + q.y, 0) / 4 > HILL * 0.85 ? HILL_TOP : HILL_SIDE;
        const g = p.map(q => { const e = 0.5; return new THREE.Vector3(groundHeight(f, q.x - e, q.z) - groundHeight(f, q.x + e, q.z), 1, groundHeight(f, q.x, q.z - e) - groundHeight(f, q.x, q.z + e)).normalize(); });
        s.face(c, [p[0], p[1], p[2]], [g[0], g[1], g[2]]); s.face(c, [p[0], p[2], p[3]], [g[0], g[2], g[3]]);
      }
    } else if (kind === 'f') {
      for (const t of treesOf(f, x, z)) {
        const at = V(t.x, 0, t.z), leaf = t.dark ? LEAF : LEAF2, k = t.size;
        s.prism(TRUNK, 5, 0, 2.4 * k, 0.45, 0.4, at); s.prism(leaf, 7, 2 * k, 7 * k, 2.8 * k, 0.6 * k, at); s.prism(leaf, 7, 5.2 * k, 11 * k, 2.1 * k, 0, at);
      }
    }
  }
  const group = new THREE.Group();
  group.add(toon(flat, null, { outline: false }), toon(s));
  return group;
}
