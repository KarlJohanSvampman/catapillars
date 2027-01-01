import { duelRules } from './rules.js';

/** The catapult spends from the same points as the helm, and only during its own player's turn. */
export const sharedPoints = (game, player) => ({
  left: () => game.phase === 'playing' && game.current === player ? game.actionPoints : 0,
  spend: n => { if (!game.trySpend(n)) throw new Error('Spent points that were not there.'); }
});

export function dig(catapult, depth, rules = duelRules) {
  for (const s in rules.dug) catapult.ammo[s] += rules.dug[s];
  if (depth >= 2) for (const s in rules.dugDeep) catapult.ammo[s] += rules.dugDeep[s];
}

/**
 * The one entry point for understood orders to a tower, whoever understood them: speech, typing, buttons or an AI.
 * carry({kind, amount, size}) (for battle orders see core/formations.js) applies the rules at once and returns {done, said, cost, speaker}. Any animation is queued.
 * The scene replaces helm, shoot, platform and the others with versions that also play the order.
 */
export class TowerCommands {
  constructor(game, player, catapult) {
    this.game = game; this.player = player; this.catapult = catapult;
    this.canOrder = () => game.phase === 'playing' && game.current === player;
    this.helm = (kind, squares) => game.give(kind, squares);
    this.shoot = (kind, amount, size) => catapult.give(kind, amount, size);
    this.platform = () => ({ done: false, said: 'There is no platform.' });
    this.platformLowered = () => false;
    this.endTurn = () => game.endTurn();
    this.board = this.fallBack = () => ({ done: false, said: 'There is no crew for that.' });
    this.battle = () => ({ done: false, said: 'There is no crew for that.' });
    this.boarding = () => false;
    /** Why nobody can take the helm or work the catapult right now, or null. */
    this.refusal = () => null;
  }
  carry(command) {
    const { kind, amount = 0, size } = command;
    const answer = (speaker, done, said, cost = 0) => ({ done, said, cost, speaker });
    if (!this.canOrder()) return answer('Helmsman', false, 'Not now, commander.');
    switch (kind) {
      case 'forward': case 'turnLeft': case 'turnRight': case 'turnAround': case 'burrow': case 'rise': {
        const no = this.refusal(); if (no) return answer('Helmsman', false, no);
        const r = this.helm(kind, amount > 0 ? Math.max(1, Math.round(amount)) : amount);
        return answer('Helmsman', r.accepted, r.said, r.cost);
      }
      case 'aimBy': case 'aimTo': case 'pitchBy': case 'pitchTo': case 'load': case 'unload': case 'fire': {
        const no = this.refusal(); if (no) return answer('Crew', false, no);
        const s = this.shoot(kind, amount, size);
        return answer('Crew', s.done, s.said, s.cost);
      }
      case 'lowerPlatform': case 'raisePlatform': {
        const before = this.game.actionPoints, r = this.platform(kind === 'lowerPlatform');
        return answer('Helmsman', r.done, r.said, before - this.game.actionPoints);
      }
      case 'board': case 'fallBack': {
        const before = this.game.actionPoints, r = this[kind]();
        return answer('Crew', r.done, r.said, before - this.game.actionPoints);
      }
      // Battle orders are free. Karl-Johan: the clock is the only limit
      case 'formation': case 'group': { const r = this.battle(command); return answer('Crew', r.done, r.said); }
      case 'endTurn': { const no = this.endTurn(); return no ? answer('Crew', false, no) : answer('Helmsman', true, 'Ending the turn.'); }
    }
    return answer('Helmsman', false, "I don't know that order.");
  }
  report() {
    const g = this.game, r = g.rules, c = this.catapult;
    return {
      actionPoints: this.canOrder() ? g.actionPoints : 0,
      moveCost: r.moveCost, turnCost: r.turnCost, burrowCost: r.burrowCost, riseCost: r.unburrowCost, platformCost: r.platformCost,
      aimCost: c.rules.turnCost, pitchCost: c.rules.pitchCost, loadCost: c.rules.loadCost, fireCost: c.rules.fireCost,
      depth: g.towers[this.player].depth, maxDepth: r.maxBurrowDepth,
      bearing: c.bearing, pitch: c.pitch, loaded: c.loaded, ...c.ammo,
      platformLowered: this.platformLowered(), boarding: this.boarding(),
      turnId: g.phase === 'over' ? -1 : g.turnNumber * 2 + g.current
    };
  }
}
