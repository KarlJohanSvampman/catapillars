import { gameRules } from './rules.js';

export const CELL = 20;   // metres
export const FLOORS = 3;
// 0 north (+Z), 1 east (+X), 2 south, 3 west
const STEP = [[0, 1], [1, 0], [0, -1], [-1, 0]];
export const stepCell = (c, h) => ({ x: c.x + STEP[h][0], z: c.z + STEP[h][1] });
export const sameCell = (a, b) => a.x === b.x && a.z === b.z;

// '.' open, 'h' hill, 'f' forest, '1' and '2' where the towers start. The first line is the north edge.
// Both players get the same field: it looks the same when turned half way round.
export const DEFAULT_MAP = `
f . . . . . . . . . . h h . . . . . . h h h . .
h f . f . . . . . . . . h h h h . . . . . h h .
. . f f . . . . . . . . . h . . . . . . . . . .
. . f . . . . . . . h h . . . h h h . . h . . .
. . . . f f . . . h h . . . . . . . . . h . . .
. . . . h h . . . . . . . . 2 . . . . . h . . .
. . . . . h . . . . . . . . . . . . . . . . . .
. f f f . h . . f f . h . . . f f f . . . . . .
f . . . . h h . . . . h . . . . . f . . . f . .
f f f . . h h . . . . . . f f . . . . . . . . .
. f f f f h h . . . . . . h f . . . . . . . . .
. . . . h h . . . . h h h h f . . . h h h . . .
. . . h h h . . . f h h h h . . . . h h . . . .
. . . . . . . . . f h . . . . . . h h f f f f .
. . . . . . . . . f f . . . . . . h h . . f f f
. . f . . . f . . . . . h . . . . h h . . . . f
. . . . . . f f f . . . h . f f . . h . f f f .
. . . . . . . . . . . . . . . . . . h . . . . .
. . . h . . . . . 1 . . . . . . . . h h . . . .
. . . h . . . . . . . . . h h . . . f f . . . .
. . . h . . h h h . . . h h . . . . . . . f . .
. . . . . . . . . . h . . . . . . . . . f f . .
. h h . . . . . h h h h . . . . . . . . f . f h
. . h h h . . . . . . h h . . . . . . . . . . f`;

export class Field {
  constructor(map = DEFAULT_MAP) {
    const rows = map.split('\n').map(r => r.replace(/ /g, '').trim()).filter(r => r);
    this.depth = rows.length; this.width = rows[0].length;
    this.startCells = []; this.startHeadings = [0, 2];
    this.ground = rows.map((r, i) => {
      if (r.length !== this.width) throw new Error(`Map line ${i + 1} is not ${this.width} squares wide.`);
      return [...r].map((letter, x) => {
        if (letter === '1' || letter === '2') { this.startCells[+letter - 1] = { x, z: this.depth - 1 - i }; return '.'; }
        if (!'.hf'.includes(letter)) throw new Error(`Unknown map letter '${letter}'.`);
        return letter;
      });
    }).reverse();
  }
  contains(c) { return c.x >= 0 && c.z >= 0 && c.x < this.width && c.z < this.depth; }
  at(c) { return this.contains(c) ? this.ground[c.z][c.x] : '.'; }
  isHill(x, z) { return this.at({ x, z }) === 'h'; }
  /** World position of the middle of a square. The field is centred on the origin. */
  worldX(x) { return (x - (this.width - 1) / 2) * CELL; }
  worldZ(z) { return (z - (this.depth - 1) / 2) * CELL; }
  cellAt(wx, wz) { return { x: Math.floor(wx / CELL + this.width / 2), z: Math.floor(wz / CELL + this.depth / 2) }; }
}

/** The whole turn game: two towers, whose turn it is, action points and the clock. phase: 'ready', 'playing' or 'over'. */
export class Game {
  constructor(rules = gameRules, field = new Field()) {
    this.rules = rules; this.field = field;
    this.phase = 'ready'; this.current = 0; this.turnNumber = 1; this.winner = -1; this.endReason = '';
    this.towers = [0, 1].map(i => ({ cell: { ...field.startCells[i] }, heading: field.startHeadings[i], depth: 0, integrity: [100, 100, 100], destroyed: false }));
    this.onPhase = [];          // called after every change of phase
    this.repairTower = null;    // (player, depth) mends a dug-in tower at the end of its turn
    this.resetTurn();
  }
  resetTurn() { this.actionPoints = this.rules.actionPointsPerTurn; this.secondsLeft = this.rules.turnSeconds; }
  to(phase) { this.phase = phase; for (const f of this.onPhase) f(); }
  ready() { if (this.phase === 'ready') this.to('playing'); }

  endTurn() {
    if (this.phase !== 'playing') return;
    const t = this.towers[this.current];
    if (t.depth > 0) this.repairTower?.(this.current, t.depth);
    this.current = 1 - this.current;
    if (this.current === 0) this.turnNumber++;
    this.resetTurn();
    this.to('ready');
  }
  trySpend(points) {
    if (this.phase !== 'playing' || points < 0 || points > this.actionPoints) return false;
    this.actionPoints -= points;
    return true;
  }
  /** Remembers where a tower stands, so that an order nobody got round to can be undone. */
  remember(player) {
    const t = this.towers[player], { cell, heading, depth } = t;
    return () => { t.cell = cell; t.heading = heading; t.depth = depth; };
  }
  destroyTower(player) {
    if (this.phase === 'over') return;
    this.towers[player].destroyed = true;
    this.lose(player, `Player ${player + 1}'s tower has fallen.`);
  }
  killCommander(player) { this.lose(player, `Player ${player + 1}'s commander was hit.`); }
  lose(player, reason) {
    if (this.phase === 'over') return;
    this.winner = 1 - player; this.endReason = reason;
    this.to('over');
  }
  get squaresAffordable() { return Math.floor(this.actionPoints / this.rules.moveCost); }

  /** kind: forward (squares, 0 = as far as possible), turnLeft, turnRight, turnAround, burrow, rise. */
  give(kind, squares = 0) {
    const refuse = said => ({ accepted: false, said, kind, player: this.current, squaresMoved: 0, cost: 0, affordable: 1 });
    if (this.phase !== 'playing') return refuse('Not your turn yet.');
    const t = this.towers[this.current], r = this.rules;
    const short = cost => this.actionPoints < cost ? refuse(`That takes ${cost} action point${cost === 1 ? '' : 's'} and we have ${this.actionPoints}.`) : null;
    const accept = (said, cost, squaresMoved = 0) => {
      const affordable = Math.max(1, this.squaresAffordable);
      this.actionPoints -= cost;
      return { accepted: true, said, kind, player: this.current, squaresMoved, cost, affordable };
    };
    const turn = (quarters, cost, said) => {
      if (t.depth > 0) return refuse("We can't turn while burrowed.");
      const no = short(cost); if (no) return no;
      t.heading = (t.heading + quarters) % 4;
      return accept(said, cost);
    };
    switch (kind) {
      case 'forward': {
        if (t.depth > 0) return refuse("We can't walk while burrowed.");
        if (squares < 0) return refuse('How many squares?');
        const no = short(r.moveCost); if (no) return no;
        const wanted = squares === 0 ? this.squaresAffordable : Math.min(squares, this.squaresAffordable);
        let moved = 0, blocked = null;
        while (moved < wanted) {
          const next = stepCell(t.cell, t.heading);
          blocked = this.whatBlocks(next);
          if (blocked) break;
          t.cell = next; moved++;
        }
        if (moved === 0) return refuse(`${blocked} in the way.`);
        let said = moved === 1 ? 'Moving 1 square.' : `Moving ${moved} squares.`;
        if (blocked) said += ` Then ${blocked[0].toLowerCase()}${blocked.slice(1)} in the way.`;
        else if (moved < squares) said += " That's all our action points.";
        return accept(said, moved * r.moveCost, moved);
      }
      case 'turnLeft': return turn(3, r.turnCost, 'Turning left.');
      case 'turnRight': return turn(1, r.turnCost, 'Turning right.');
      case 'turnAround': return turn(2, r.turnCost * 2, 'Turning around.');
      case 'burrow': {
        if (t.depth >= r.maxBurrowDepth) return refuse("We can't dig any deeper.");
        const no = short(r.burrowCost); if (no) return no;
        t.depth++;
        return accept(`Digging down to level ${t.depth}.`, r.burrowCost);
      }
      case 'rise': {
        if (t.depth === 0) return refuse("We're already standing.");
        const no = short(r.unburrowCost); if (no) return no;
        t.depth--;
        return accept(t.depth === 0 ? 'Climbing out.' : `Rising to level ${t.depth}.`, r.unburrowCost);
      }
    }
    return refuse("I don't know that order.");
  }
  /** Which sides face each other when the towers stand on neighbouring squares, 0 front, 1 right, 2 back, 3 left. Otherwise { why }. */
  boardingSides(player) {
    const own = this.towers[player], enemy = this.towers[1 - player], h = [0, 1, 2, 3].find(k => sameCell(stepCell(own.cell, k), enemy.cell));
    if (h === undefined) return { why: 'We can only board from the square right next to them, not diagonally.' };
    if (own.depth !== enemy.depth) return { why: `The plank only reaches a deck as high as ours. ${own.depth < enemy.depth ? 'They are dug in deeper' : 'We are dug in deeper'}.` };
    return { side: (h - own.heading + 4) % 4, theirSide: (h + 2 - enemy.heading + 4) % 4 };
  }
  /** Null when the square is free. */
  whatBlocks(c) {
    if (!this.field.contains(c)) return 'The edge of the field is';
    const g = this.field.at(c);
    if (g === 'h') return 'A hill is';
    if (g === 'f') return 'A forest is';
    return this.towers.some(t => sameCell(t.cell, c)) ? 'The other tower is' : null;
  }
}
