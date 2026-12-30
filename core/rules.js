// Every number that balances the game, in one place. Most are first guesses, meant to be tuned by playing.
export const gameRules = {
  actionPointsPerTurn: 6,
  turnSeconds: 90,
  moveCost: 1,            // per square
  turnCost: 1,            // 90 degrees; turning around costs twice this
  burrowCost: 2,          // per level
  unburrowCost: 2,
  platformCost: 1,        // lowering or raising a standing spot; teleporting is free
  maxBurrowDepth: 2,
  repairPercentPerLevel: 5   // from the written goal: 5% per turn times depth
};

export const catapultRules = {
  turnCost: 1, pitchCost: 1, loadCost: 1, fireCost: 1,
  rocks: { small: 6, medium: 4, large: 2 },
  // Pitch is the angle above the horizon at which the boulder leaves the cup.
  minPitch: 5, maxPitch: 75, startPitch: 45,
  // The arm gives every throw the same energy, so heavier boulders leave slower.
  throwEnergy: 380000,    // joules, at the lowest pitch
  // Decided by Karl-Johan: the farthest throws go three times as far as at first. The crew winds harder the higher the pitch,
  // up to this many times the energy at fullPowerPitch and above, so that flat throws can still hit a tower close by.
  fullPower: { small: 3.33, medium: 3.42, large: 3.62 }, fullPowerPitch: 45,
  armMass: 500,           // kg
  stoneDensity: 2600,     // kg per cubic metre
  radius: { small: 0.20, medium: 0.30, large: 0.40 },
  gravity: 9.81,
  // How the full crew works. Loading and winding were tuned: a full crew fits two shots in a turn,
  // and a lone survivor can't move, aim, load and fire in one.
  turnSpeed: 8, pitchSpeed: 4, leastSeconds: 3,   // degrees per second
  loadSeconds: 25, windSeconds: 4, swingSeconds: 0.18
};

export const duelRules = {
  deadlyWithin: 1,        // metres from a commander in the open, plus the boulder's radius
  dug: { small: 1, medium: 1 },     // rocks from each turn that ends burrowed
  dugDeep: { large: 2 }             // only at level 2
};

export const boardingRules = {
  cost: 2,                // action points; falling back is free
  // Decided by Karl-Johan: 66% of swings fail, 70% of those are evaded and the rest blocked, half the blocks strike back and always hit.
  failShare: 0.66, evadeShare: 0.7, parryShare: 0.5,
  hits: [2, 3],           // each man can take one of these, by chance
  helpWithin: 7,          // metres from which one man comes to help
  // Guesses
  healPerTurn: 1,         // hits a wounded man gets back when his own turn starts
  crankSeconds: 7, fallSeconds: 1.6, freeSeconds: 2.5, restSeconds: 0.9, reach: 1.15
};

export const damageRules = {
  collapseAtPercent: 50,
  small: 5, medium: 11, large: 20,  // percent of one floor, square hit at full speed
  grazeShare: 0.3, metalShare: 0.6, fullDamageSpeed: 28,
  crush: { small: 0.4, medium: 0.62, large: 0.9 }   // metres, the crushed spot
};

export const walkTimes = { square: 3, quarterTurn: 2, level: 3 };   // seconds

export const SIZES = ['small', 'medium', 'large'];
