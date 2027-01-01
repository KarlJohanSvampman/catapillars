// What a player can do, whichever screen or hand it comes from: buttons, typed words, speech or a pointing arm.
// Both the computer's page and the board in VR draw the same groups of buttons from here.
import { OrderDesk, phraseBookFromXlsx } from '../orders/index.js';
import { GROUPS } from '../core/formations.js';
import { gameRules as G, boardingRules as B, SIZES } from '../core/rules.js';

const STEPS = [1, 2, 5, 10, 20, 45, 90], KEPT = 'catapillars-orders';
const order = (label, kind, amount, extra = {}) => ({ label, command: { kind, amount, ...extra } });

/** Buttons for a status (see Duel.status), so that they can be drawn from plain data. */
export function buttons(s, step) {
  const p = s.points, deep = s.towers[s.player].depth, down = s.towers[s.player].down, on = (b, ok) => ({ ...b, off: !ok || !s.canOrder || s.boarding.on && !/Platform|fallBack|formation|group/.test(b.command.kind) });
  const { who, target } = s, used = Object.keys(GROUPS).filter((g, i) => i < 4 || s.battle.men.some(m => m.group === g));
  const form = (label, shape, style, side = 0) => on(order(label, 'formation', 0, { shape, style, group: who, target: style === 'attack' ? target : 0, side }), true);
  const regroup = ({ n, group, gone }) => on(order(`${group}${n}`, 'group', 0, { men: [n], group: used[(used.indexOf(group) + 1) % used.length] }), !gone);
  return {
    helm: [
      { title: deep ? 'Forward (rise first)' : 'Forward, squares', small: true, list: [1, 2, 3, 4, 5, 6].map(n => on(order(String(n), 'forward', n), !deep && n <= p)) },
      { title: 'Turn the tower', list: [on(order('Left', 'turnLeft'), !deep && p >= G.turnCost), on(order('Around', 'turnAround'), !deep && p >= 2 * G.turnCost), on(order('Right', 'turnRight'), !deep && p >= G.turnCost)] },
      { title: `Dig (level ${deep} of ${G.maxBurrowDepth})`, list: [on(order('Burrow', 'burrow'), deep < G.maxBurrowDepth && p >= G.burrowCost), on(order('Rise', 'rise'), deep > 0 && p >= G.unburrowCost)] },
      { title: 'Your platform', list: [on(order('Lower', 'lowerPlatform'), !down && p >= G.platformCost), on(order('Raise', 'raisePlatform'), down && p >= G.platformCost)] }
    ],
    catapult: [
      { title: 'Degrees for each press', small: true, list: [{ label: '−', do: 'less', off: step <= STEPS[0] }, { label: `${step}°`, off: false, shown: true }, { label: '+', do: 'more', off: step >= STEPS.at(-1) }] },
      { title: 'Aim', list: [on(order('Left', 'aimBy', -step), p > 0), on(order('Right', 'aimBy', step), p > 0), on(order('Lower', 'pitchBy', -step), p > 0), on(order('Higher', 'pitchBy', step), p > 0)] },
      { title: s.loaded ? `A ${s.loaded} rock is in the cup` : 'Load a rock', list: SIZES.map(z => on(order(`${z[0].toUpperCase()}${z.slice(1)} ${s.ammo[z]}`, 'load', 0, { size: z }), !s.loaded && s.ammo[z] > 0 && p > 0)) },
      { title: 'Throw', list: [on(order('Fire!', 'fire'), !!s.loaded && p > 0), on(order('Take it out', 'unload'), !!s.loaded && p > 0)] }
    ],
    boarding: [
      { title: s.boarding.on ? 'Our men are out!' : s.boarding.why || 'They are right next to us', list: [on(order(`Board (${B.cost} points)`, 'board'), !s.boarding.why && p >= B.cost), on(order('Fall back!', 'fallBack'), s.boarding.on && !s.boarding.back)] },
      { title: 'Our men. Press one to move him to the next group', small: true, list: s.battle.men.map(regroup) }
    ],
    battle: [
      { title: 'Battle orders are for', small: true, list: [null, ...used].map(g => ({ label: g ?? 'All', do: 'who', who: g, lit: who === g })) },
      { title: `Attacking: ${s.battle.attack}`, list: [form('Circle', 'circle', 'attack'), form('Star', 'star', 'attack'), form('Box', 'box', 'attack'), form('None', 'free', 'attack')] },
      { title: 'Attack one enemy, number', list: [{ label: '−', do: 'target', by: -1 }, { label: target ? String(target) : 'Highest', shown: true }, { label: '+', do: 'target', by: 1 }, form('All in', 'focus', 'attack'), form('◀ Flank', 'flank', 'attack', -1), form('Flank ▶', 'flank', 'attack', 1)] },
      // With the men out there, the way home matters more than the next defence
      s.boarding.on ? { title: 'Our men are out!', list: [on(order('Fall back!', 'fallBack'), !s.boarding.back)] } : { title: `Defending: ${s.battle.defend}`, list: [form('Circle', 'circle', 'defend'), form('Double', 'double', 'defend'), form('Star', 'star', 'defend'), form('Box', 'box', 'defend'), form('None', 'free', 'defend')] }
    ]
  };
}
const plain = t => t.replace(/ ?\bmmm\b/g, '').trim();

export class Control {
  constructor(book) { this.book = book; this.step = 10; this.who = null; this.target = 0; this.heard = ''; this.voiceState = ''; this.missed = []; this.voice = null; this.pointing = () => null; }
  /** Starts giving orders to this duel. */
  use(duel) {
    this.duel = duel; this.heard = ''; this.who = null; this.target = 0;
    duel.game.onPhase.push(() => { this.who = null; this.target = 0; });
    this.desks = duel.towers.map(t => new OrderDesk(t, this.book, { whereCommanderPoints: () => this.pointing() }));
  }
  press(b) {
    if (b.off || b.shown) return;
    this.heard = '';
    if (b.command) this.duel.carry(b.command);
    else if (b.do === 'less') this.step = STEPS.findLast(x => x < this.step) ?? this.step;
    else if (b.do === 'more') this.step = STEPS.find(x => x > this.step) ?? this.step;
    else if (b.do === 'who') this.who = b.who;
    else if (b.do === 'target') this.target = (this.target + b.by + 9) % 9;   // 0 is whoever has the highest number
    else if (b.do === 'end') this.duel.endTurn();
    else if (b.do === 'ready') this.duel.ready();
    else if (b.do === 'again') this.again();
  }
  /** Typed or spoken words. pointing is { bearing, pitch } or null. */
  give(text, pointing) {
    const d = this.duel;
    if (!plain(text)) return null;
    this.heard = plain(text);
    if (!d.canOrder) { d.say('Helmsman', 'Not now, commander.'); return null; }
    const desk = this.desks[d.game.current], r = desk.give(text, pointing);
    d.reply = r.lines.map(l => `${l.speaker}: ${l.said}`).join(' ') || `Crew: ${r.understood}.`;
    if (r.notKnown) this.missed = [...this.missed, { words: this.heard, notKnown: r.notKnown }].slice(-20);
    return r;
  }
  /** Turns the catapult to where the arm points, without words. */
  aimAt(p) {
    const r = this.duel.carry({ kind: 'aimTo', amount: p.bearing });
    if (r.done) this.duel.carry({ kind: 'pitchTo', amount: Math.min(75, Math.max(5, p.pitch)) });
  }
  talk(down, point) {
    const off = 'Speech is off. Turn on voice orders on the start page.';
    if (down && !this.voice?.ready) this.voiceState ||= off; else if (!down && this.voiceState === off) this.voiceState = '';
    if (down) { this.talkTurn = this.turnId; this.talkPoint = undefined; this.voice?.start(); }
    else { this.talkPoint = point === undefined ? this.pointing() : point; this.voice?.stop(); }
  }
  get turnId() { const g = this.duel.game; return `${g.turnNumber}.${g.current}.${g.phase}`; }
  /** Words arrive a moment after the button is let go. They are dropped if the turn has passed on. */
  spoken(text) { if (this.talkTurn === this.turnId) this.give(text, this.talkPoint); }

  useBook(book) { this.book = book; this.desks?.forEach(d => d.useBook(book)); this.voice?.useBook(book); }
  /** A list the player edited, as the bytes of an .xlsx file. It is remembered in this browser. */
  async loadList(bytes) {
    this.useBook(await phraseBookFromXlsx(bytes));
    try { localStorage.setItem(KEPT, btoa(String.fromCharCode(...new Uint8Array(bytes)))); } catch { /* only for next time */ }
  }
  async loadKeptList() {
    try { const kept = localStorage.getItem(KEPT); if (kept) this.useBook(await phraseBookFromXlsx(Uint8Array.from(atob(kept), c => c.charCodeAt(0)).buffer)); return !!kept; } catch { return false; }
  }
  forgetList(book) { try { localStorage.removeItem(KEPT); } catch { /* nothing kept */ } this.useBook(book); }

  get status() {
    const d = this.duel, c = d.current.catapult;
    return { ...d.status, loaded: c.loaded, step: this.step, who: this.who, target: this.target, heard: this.heard, voiceState: this.voiceState, missed: this.missed, problems: this.book.problems };
  }
}
