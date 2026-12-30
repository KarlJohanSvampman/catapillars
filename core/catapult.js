import { catapultRules, SIZES } from './rules.js';
import { DEG, smooth } from './vec.js';

export const deg = d => +Math.abs(d).toFixed(2) + '°';
export const bearingWords = b => Math.abs(b) < 0.005 ? 'straight ahead' : Math.abs(b) > 179.995 ? 'straight behind' : `${deg(b)} to ${b < 0 ? 'port' : 'starboard'}`;
const same = (a, b) => Math.abs(a - b) < 0.005;
const wrap = d => { d %= 360; return d > 180 ? d - 360 : d <= -180 ? d + 360 : d; };

/** One throw: everything needed to fly the boulder. */
export class Shot {
  constructor(size, bearing, pitch, rules = catapultRules) {
    this.size = size; this.bearing = bearing; this.pitch = pitch;
    this.radius = rules.radius[size];
    this.mass = 4 / 3 * Math.PI * this.radius ** 3 * rules.stoneDensity;
    const power = 1 + (rules.fullPower[size] - 1) * smooth((pitch - rules.minPitch) / (rules.fullPowerPitch - rules.minPitch));
    this.speed = Math.sqrt(2 * rules.throwEnergy * power / (rules.armMass + this.mass));
    this.gravity = rules.gravity;
    this.vAlong = this.speed * Math.cos(pitch * DEG); this.vUp = this.speed * Math.sin(pitch * DEG);
  }
  /** Distance along the ground and height above the release point, t seconds after release. */
  along(t) { return this.vAlong * t; }
  up(t) { return this.vUp * t - this.gravity * t * t / 2; }
  range(drop) { return this.vAlong * (this.vUp + Math.sqrt(this.vUp ** 2 + 2 * this.gravity * drop)) / this.gravity; }
}

/** The catapult: keeps aim, rock and ammo, and charges action points. points is { left(), spend(n) }. */
export class Catapult {
  constructor(points, rules = catapultRules) {
    this.points = points; this.rules = rules;
    this.bearing = 0; this.pitch = rules.startPitch; this.loaded = null;
    this.ammo = { ...rules.rocks };
  }
  remember() {
    const { bearing, pitch, loaded } = this, ammo = { ...this.ammo };
    return () => { Object.assign(this, { bearing, pitch, loaded }); this.ammo = ammo; };
  }
  /** kind: aimBy, aimTo, pitchBy, pitchTo (amount in degrees), load (size), unload, fire. */
  give(kind, amount = 0, size = 'small') {
    const step = { kind, size, cost: 0, done: true, said: '', shot: null };
    const refuse = said => { step.said = said; step.done = false; };
    const pay = cost => {
      if (this.points.left() < cost) { refuse('Not enough action points.'); return false; }
      this.points.spend(cost); step.cost = cost;
      return true;
    };
    const r = this.rules, name = s => s[0].toUpperCase() + s.slice(1);
    switch (kind) {
      case 'aimBy': case 'aimTo': {
        const b = wrap(kind === 'aimBy' ? this.bearing + amount : amount);
        if (same(b, this.bearing)) step.said = 'Already aimed there.';
        else if (pay(r.turnCost)) { this.bearing = b; step.said = `Aiming ${bearingWords(b)}.`; }
        break;
      }
      case 'pitchBy': case 'pitchTo': {
        const wanted = kind === 'pitchBy' ? this.pitch + amount : amount;
        const p = Math.max(r.minPitch, Math.min(r.maxPitch, wanted));
        const limit = same(p, wanted) ? '' : ' That is as far as it goes.';
        if (same(p, this.pitch)) step.said = `Pitch is already ${deg(p)}.` + limit;
        else if (pay(r.pitchCost)) { this.pitch = p; step.said = `Pitch ${deg(p)}.` + limit; }
        break;
      }
      case 'load':
        if (!SIZES.includes(size)) refuse('Small, medium or large?');
        else if (this.loaded === size) step.said = `A ${size} rock is already in the cup.`;
        else if (this.ammo[size] === 0) refuse(`No ${size} rocks left.`);
        else if (pay(r.loadCost)) {
          if (this.loaded) this.ammo[this.loaded]++;
          this.ammo[size]--; this.loaded = size;
          step.said = `${name(size)} rock loaded, ${this.ammo[size]} left.`;
        }
        break;
      case 'unload':
        if (!this.loaded) step.said = 'The cup is already empty.';
        else if (pay(r.loadCost)) { this.ammo[this.loaded]++; this.loaded = null; step.said = 'Rock taken out.'; }
        break;
      case 'fire':
        if (!this.loaded) refuse('Nothing is loaded. Small, medium or large?');
        else if (pay(r.fireCost)) {
          step.shot = new Shot(this.loaded, this.bearing, this.pitch, r);
          this.loaded = null; step.said = 'Rock away!';
        }
        break;
      default: refuse("I don't know that order.");
    }
    step.bearing = this.bearing; step.pitch = this.pitch; step.loaded = this.loaded;
    return step;
  }
}
