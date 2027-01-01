// Battle orders: which men belong to which group, and which formation each group takes when boarding and when boarded.
// This file only remembers and explains the orders. core/boarding.js has the men carry them out.

/** Group letters. The names are the ones spoken, and the letters stand over the men's heads. */
export const GROUPS = { A: 'Alpha', B: 'Bravo', C: 'Cesar', D: 'Delta', E: 'Echo', F: 'Foxtrot' };
/**
 * attack: a tactic for men on the other tower. defend: how they stand and share the enemies when their own tower is boarded.
 * Decided by Karl-Johan: circle, star and box have both, double is a defence, and focus and flank are attacks.
 */
export const FORMATIONS = {
  circle: { name: 'wide circle', attack: 'surround them and close in from outside', defend: 'stand along the walls' },
  double: { name: 'double circle', defend: 'back to back around the catapult' },
  star: { name: 'star', attack: 'spread out, one man for each enemy', defend: 'spread out, one man for each enemy' },
  box: { name: 'box', attack: 'two halves, two targets at a time', defend: 'two halves, one on each side of the deck' },
  focus: { name: 'all on one', attack: 'everyone goes for' },
  flank: { name: 'flank', attack: 'go round and take' },
  free: { name: 'no formation', attack: 'every man for himself', defend: 'every man for himself' }
};
const SIDES = ['attack', 'defend'], capital = s => s[0].toUpperCase() + s.slice(1);
export const START_GROUPS = ['A', 'A', 'B', 'B', 'C', 'C', 'D', 'D'];

export class BattlePlan {
  /** figures: the crew's figures, each with a number and a group. */
  constructor(figures) { this.figures = figures; this.attack = {}; this.defend = {}; }
  /** The order a man follows on this occasion, or null. Men who got the same order share the same object, and work as one squad. */
  of(figure, side) { return this[side][figure.group] ?? null; }

  /**
   * { kind: 'formation', shape, style: 'attack' | 'defend' | null, group: 'A'... or null for everyone, target: a number or 0 for the highest, side: -1 left, 1 right }
   * { kind: 'group', men: [numbers], group }
   * boarding is true while the men are out. Returns { done, said, ask }.
   */
  give(order, boarding = false) {
    return order.kind === 'group' ? this.regroup(order) : this.form(order, boarding);
  }
  regroup({ men = [], group }) {
    if (!GROUPS[group]) return { done: false, said: 'Which group, commander?' };
    const who = this.figures.filter(f => men.includes(f.number) && f.state !== 'dead'), missing = men.filter(n => !who.some(f => f.number === n));
    if (!who.length) return { done: false, said: `We have no man with ${men.length > 1 ? 'those numbers' : 'that number'}.` };
    for (const f of who) f.group = group;
    const list = who.map(f => f.number), words = list.length > 1 ? `${list.slice(0, -1).join(', ')} and ${list.at(-1)}` : list[0];
    return { done: true, said: `${words} ${list.length > 1 ? 'are' : 'is'} in ${GROUPS[group]}.${missing.length ? ` We have no ${missing.join(' or ')}.` : ''}` };
  }
  form({ shape, style = null, group = null, target = 0, side = 0 }, boarding) {
    const f = FORMATIONS[shape];
    if (!f) return { done: false, said: 'Which formation, commander?' };
    if (group && !this.figures.some(m => m.group === group && m.state !== 'dead')) return { done: false, said: `There is nobody in ${GROUPS[group] ?? 'that group'}.` };
    if (shape === 'flank' && !side) return { done: false, said: 'Flank them from the left or from the right?' };
    // Men who are out there fight the way they are told now. Before that, an order without a style holds for both occasions.
    const both = SIDES.filter(s => f[s]);
    let on = style && f[style] ? [style] : boarding && f.attack ? ['attack'] : both;
    // Back to back is a defence, but men who are surrounded on the other tower may need it as well
    if (shape === 'double' && boarding && style !== 'defend') on = ['attack'];
    const order = { shape, target, side };
    for (const s of on) for (const g of group ? [group] : Object.keys(GROUPS)) this[s][g] = order;
    const who = group ? GROUPS[group] + ', ' : '', what = f[on[0]] ?? f.defend;
    if (shape === 'focus' || shape === 'flank') {
      const whom = target ? `number ${target}` : 'the highest number', from = side ? ` from the ${side < 0 ? 'left' : 'right'}` : '';
      return { done: true, said: capital(`${who}${what} ${whom}${from}!`) };
    }
    const when = on.length > 1 ? 'when we board and when we are boarded' : on[0] === 'defend' ? 'when we are boarded' : boarding ? '' : 'when we board';
    return { done: true, said: group ? `${who}${f.name}${when ? ' ' + when : ''}.` : capital(`${f.name}: ${what}${when ? ', ' + when : ''}.`) };
  }
  /** For the screens: the formation of everyone, or of each group where they differ. */
  words(side) {
    const used = Object.keys(GROUPS).filter(g => this.figures.some(f => f.group === g)), name = g => {
      const o = this[side][g]; if (!o || o.shape === 'free') return 'none';
      return FORMATIONS[o.shape].name + (o.side ? o.side < 0 ? ' left' : ' right' : '') + (o.target ? ` ${o.target}` : '');
    };
    const names = used.map(name);
    return names.every(n => n === names[0]) ? names[0] ?? 'none' : used.map((g, i) => `${g} ${names[i]}`).join(', ');
  }
}
