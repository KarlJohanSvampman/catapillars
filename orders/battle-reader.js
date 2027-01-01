// Reads battle orders: formations, groups and numbered enemies, such as "alpha, flank number 3 from the left".
// They mix so freely that whole phrases would take hundreds of rows, so here only the words count and their sequence hardly matters.
// It answers null for anything that is not wholly a battle order, and the phrase reader then takes over.

// Every one of these may get a column of that name on the Commands sheet, which then replaces the names here.
export const BATTLE = {
  'WIDE CIRCLE': ['wide circle', 'big circle', 'large circle', 'outer circle', 'circle', 'circles', 'encircle', 'surround', 'ring', 'perimeter', 'along the walls', 'man the walls', 'to the walls'],
  'DOUBLE CIRCLE': ['double circle', 'small circle', 'inner circle', 'tight circle', 'circle inside a circle', 'small circle inside a larger circle', 'small circle in a large circle', 'two circles', 'back to back', 'backs together', 'hedgehog'],
  'STAR': ['star', 'one on one', 'one to one', 'one each', 'man to man', 'spread out'],
  'BOX': ['box', 'square formation', 'split up', 'split in half', 'split in two', 'two halves', 'two at a time'],
  'ALL ON ONE': ['all on one', 'arrows', 'arrow', 'spear', 'spearhead', 'focus', 'concentrate', 'gang up', 'same target', 'single target', 'one target'],
  'FLANK': ['flank', 'flanking', 'outflank', 'bent arrow', 'go around'],
  'NO FORMATION': ['no formation', 'break formation', 'free for all', 'every man for himself', 'fight freely', 'fight at will', 'break up'],
  'ALPHA': ['alpha', 'alfa'], 'BRAVO': ['bravo'], 'CESAR': ['cesar', 'caesar', 'charlie'], 'DELTA': ['delta'], 'ECHO': ['echo'], 'FOXTROT': ['foxtrot']
}
const SHAPES = { 'WIDE CIRCLE': 'circle', 'DOUBLE CIRCLE': 'double', 'STAR': 'star', 'BOX': 'box', 'ALL ON ONE': 'focus', 'FLANK': 'flank', 'NO FORMATION': 'free' }
const GROUP_OF = { ALPHA: 'A', BRAVO: 'B', CESAR: 'C', DELTA: 'D', ECHO: 'E', FOXTROT: 'F' }
const STRIKE = ['attack', 'get', 'take', 'take out', 'take down', 'kill', 'hit', 'strike', 'charge', 'go for', 'engage', 'fight', 'target']   // with a number after them
const PUT = ['put', 'assign', 'join', 'joins', 'move', 'add', 'send', 'transfer', 'make', 'is', 'are', 'in', 'into', 'to', 'form']
const STYLES = { attack: ['offensive', 'offensively', 'offense', 'offence', 'attacking', 'attack', 'aggressive'], defend: ['defensive', 'defensively', 'defense', 'defence', 'defend', 'defending', 'protect', 'guard'] }
const EVERYONE = ['everyone', 'everybody', 'all', 'all of you', 'all groups', 'all men', 'whole crew']
const NUMBER = ['number', 'numbers', 'enemy number', 'target number']
const FILLERS = ['formation', 'formations', 'form', 'up', 'take', 'make', 'get', 'go', 'into', 'in', 'on', 'at', 'from', 'from the', 'with', 'to', 'for', 'and', 'then', 'group', 'squad', 'team', 'men', 'man', 'soldiers', 'crew', 'crewman',
  'crewmen', 'enemy', 'enemies', 'them', 'their', 'him', 'that', 'this', 'side', 'position', 'positions', 'position', 'use', 'assume', 'switch', 'change', 'commander', 'us', 'fight', 'is', 'be', 'by', 'around', 'hand', 'now', 'number', 'target', 'number', 'tactic', 'as', 'we', 'are', 'i', 'will', 'let\'s', 'a', 'an', 'the', 'of']

const split = list => list.map(w => w.split(' ')).sort((a, b) => b.length - a.length)

export class BattleReader {
  #vocabulary = []; #sides; #nothing
  constructor(book) {
    const add = (kind, value, words) => { for (const w of split(words)) this.#vocabulary.push({ kind, value, words: w }) }
    for (const command in BATTLE) {
      const names = (book.names.get(command) ?? []).map(n => n.join(' ')).concat(book.spoken.names.get(command) ?? [])
      add(SHAPES[command] ? 'shape' : 'group', SHAPES[command] ?? GROUP_OF[command], [...new Set(names.map(n => n.toLowerCase()))])
    }
    add('side', -1, book.words('left').map(w => w.toLowerCase())); add('side', 1, book.words('right').map(w => w.toLowerCase()))
    for (const s in STYLES) add('style', s, STYLES[s])
    add('strike', null, STRIKE); add('everyone', null, EVERYONE); add('number', null, NUMBER); add('put', null, PUT); add('filler', null, FILLERS)
    for (const w of book.words('skip')) add('filler', null, [w.toLowerCase()])
    // The longest entry wins, and among equals the one that says more
    const rank = ['shape', 'group', 'side', 'style', 'strike', 'everyone', 'number', 'put', 'filler']
    this.#vocabulary.sort((a, b) => b.words.length - a.words.length || rank.indexOf(a.kind) - rank.indexOf(b.kind))
  }

  /** words: plain words with numbers as digits, "," for a pause. Returns { commands, asks, say } or null. */
  read(words, boarding = false) {
    const parts = []
    for (let i = 0; i < words.length;) {
      if (words[i] === ',') { parts.push({ kind: 'pause' }); i++; continue }
      if (/^\d+$/.test(words[i])) { parts.push({ kind: 'digit', value: Number(words[i]) }); i++; continue }
      const all = this.#vocabulary.filter(v => v.words.every((w, k) => words[i + k] === w))
      if (!all.length) return null
      const length = all[0].words.length
      parts.push({ ...all[0], text: all[0].words.join(' '), also: all.filter(v => v.words.length === length).map(v => v.kind) }); i += length
    }
    const has = kind => parts.some(p => kind === 'guarding' ? p.value === 'defend' : p.kind === kind)
    const formation = words.includes('formation') || words.includes('formations')
    if (!has('shape') && !has('group') && !formation && !has('guarding') && !(has('digit') && (has('number') || boarding && has('strike') || parts.some(p => p.text === 'attack'))) && !(boarding && parts.some(p => p.text === 'attack'))) return null
    return this.#regroup(parts) ?? this.#formations(parts, boarding)
  }

  /** "Put 1, 2 and 3 in alpha", "4 joins bravo", "alpha is 1 to 4". */
  #regroup(parts) {
    const said = parts.filter(p => p.kind !== 'pause')
    if (parts.some(p => p.kind === 'shape' || p.kind === 'side' || p.kind === 'style') || !said.some(p => p.kind === 'digit') || !said.some(p => p.kind === 'group')) return null
    const first = said.find(p => p.kind === 'group'), before = said.slice(0, said.indexOf(first)), digits = said.filter(p => p.kind === 'digit'), put = said.some(p => p.kind === 'put' || p.also?.includes('put'))
    // "Alpha, take 3" is an attack, and "3 to alpha" is not
    const attack = said.some(p => p.kind === 'strike') && !before.some(p => p.kind === 'digit')
    if (attack || !put && !before.some(p => p.kind === 'digit') && said.some(p => p.kind === 'number')) return null
    const commands = []
    const lead = before.some(p => p.kind === 'digit')   // the men come before their group, or after it
    let men = [], group = null, range = false
    const flush = () => { if (men.length && group) { commands.push({ kind: 'group', men: [...new Set(men)], group }); men = []; group = null } }
    for (const p of said) {
      if (p.kind === 'digit') { if (lead && group) flush(); if (range && men.length) for (let n = men.at(-1) + 1; n < p.value; n++) men.push(n); men.push(p.value) }
      if (p.kind === 'group') { if (!lead || group) flush(); group = p.value }
      range = p.text === 'to' && men.length > 0 && !(lead && group)
    }
    flush()
    return digits.length && commands.length ? { commands } : null
  }

  #formations(parts, boarding) {
    const commands = []
    let now, asks = null
    const fresh = () => { now = { groups: [], shape: null, style: null, target: null, side: 0, strike: false } }
    const flush = () => {
      const n = now; fresh()
      if (!n.shape && !n.strike && n.target === null && !n.style && !n.formation) { now.groups = n.groups; return }
      // "Attack" beside a formation says how, and alone it says whom
      let shape = n.shape
      if (!shape && (n.strike || n.target !== null || n.style === 'attack')) shape = n.side ? 'flank' : 'focus'
      if (shape === 'circle' && n.target !== null && !n.style) n.style = 'attack'
      if (!shape || n.formation && !n.shape) { asks ??= 'Which formation: wide circle, double circle, star, box, all on one or flank?'; return }
      if (shape === 'flank' && !n.side) asks ??= 'From the left or from the right?'
      for (const group of n.groups.length ? n.groups : [null]) commands.push({ kind: 'formation', amount: 0, shape, style: shape === 'focus' || shape === 'flank' ? 'attack' : n.style, group, target: n.target ?? 0, side: shape === 'flank' ? n.side : 0 })
    }
    fresh()
    for (const p of parts) {
      const full = now.shape || now.strike || now.target !== null
      if (p.kind === 'group') { if (full) flush(); now.groups.push(p.value) }
      else if (p.kind === 'everyone') { if (full && now.groups.length) flush() }
      else if (p.kind === 'shape') {
        // "Attack in a star" is one order, and "star, then box" are two
        if (now.shape && now.shape !== p.value) { const two = ['circle', 'double'].includes(now.shape) && p.value === 'circle'; if (two) continue; flush() }
        now.shape = p.value
      } else if (p.kind === 'style') now.style ??= p.value
      else if (p.kind === 'side') now.side = p.value
      else if (p.kind === 'digit') now.target ??= p.value
      else if (p.kind === 'strike' && p.text !== 'take' && p.text !== 'get' && p.text !== 'fight') now.strike = true
      if (p.text === 'formation' || p.text === 'formations') now.formation = true
    }
    if (now.groups.length && !now.formation && !now.shape && !now.strike && now.target === null && !now.style && !commands.length) return { commands: [], asks: 'What shall they do, commander?' }
    flush()
    return commands.length || asks ? { commands: asks ? [] : commands, asks } : null
  }
}

/** Sentences for the speech recogniser. It only needs to meet each word beside its usual neighbours, so names and numbers take turns. */
export function battleSentences(book) {
  const names = c => book.spoken.names.get(c) ?? [], groups = Object.keys(GROUP_OF).flatMap(names), shapes = Object.keys(SHAPES).flatMap(names), digits = [1, 2, 3, 4, 5, 6, 7, 8]
  const sides = ['left', 'right'].flatMap(s => book.words(s).slice(0, 4)), out = []
  const before = ['take', 'take a', 'form a', 'offensive', 'defensive', 'attack in a', 'defend in a', 'everyone', ...groups]
  for (const s of shapes) out.push(s, `${s} formation`)
  before.forEach((b, i) => { for (let k = i % 3; k < shapes.length; k += 3) out.push(`${b} ${shapes[k]}`) })
  for (const g of groups) {
    out.push(`${g} attack`, `${g} take a formation`, `${g} form a`, `${g} flank`, `group ${g}`, `${g} and`)
    for (const d of digits) out.push(`${g} attack number ${d}`, `put ${d} in ${g}`, `number ${d} joins ${g}`, `${d} and ${d % 8 + 1} in ${g}`, `${g} is ${d}`)
  }
  for (const d of digits) {
    out.push(`all on number ${d}`, `target number ${d}`, `take out number ${d}`, `go for ${d}`)
    for (const s of sides) out.push(`flank number ${d} from the ${s}`)
  }
  for (const s of sides) out.push(`flank from the ${s}`, `flank ${s}`)
  return [...out, 'take formation', 'defensive formation', 'offensive formation', 'attack formation']
}
