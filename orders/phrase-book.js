// The player's own lists of commands, quantifiers and words, from the spreadsheet.
// A mistake in the lists is reported in problems, and only that line is left out.
import { readSpreadsheet } from './spreadsheet.js'
import { BATTLE } from './battle-reader.js'

const COMMANDS = ['MOVE', 'TURN', 'AIM', 'LOAD', 'FIRE', 'BURROW', 'UNBURROW', 'LOWER PLATFORM', 'RAISE PLATFORM', 'UNLOAD', 'END TURN']

// Orders that are newer than the player's spreadsheet. They work from here until the sheet has a column of that name, which then takes over.
const NEWER = {
  'BOARD': {
    names: ['board', 'attack', 'storm', 'invade', 'raid', 'capture'],
    phrases: ['BOARD', 'BOARD enemy', 'BOARD them', 'BOARD their tower', 'BOARD their ship', 'BOARD enemy ship', 'BOARD now', 'boarding party', 'start boarding', 'drop plank', 'lower plank', 'crank plank', 'drop bridge', 'lower bridge', 'to arms', 'swords out', 'draw swords', 'draw your swords']
  },
  'FALL BACK': {
    names: ['fall back', 'fallback', 'retreat', 'withdraw', 'return', 'disengage', 'come home', 'get home', 'run for it'],
    phrases: ['FALL BACK', 'FALL BACK to tower', 'FALL BACK to ship', 'sound retreat', 'back to tower']
  },
  // Formations and groups have names but no phrases, because battle-reader.js reads them in any sequence
  ...Object.fromEntries(Object.entries(BATTLE).map(([command, names]) => [command, { names, phrases: [] }]))
}

const ACTIONS = [
  'MOVE', 'MOVE as far as possible', 'TURN', 'TURN around', 'BURROW', 'UNBURROW', 'AIM', 'AIM at a bearing', 'AIM straight ahead', 'AIM straight behind',
  'AIM where I point', 'AIM where I point, keep the pitch', 'AIM, change the pitch', 'AIM, set the pitch', 'AIM, change the last step',
  'LOAD', 'LOAD the same again', 'UNLOAD', 'FIRE', 'LOAD and FIRE', 'AIM where I point and FIRE', 'LOWER PLATFORM', 'RAISE PLATFORM', 'END TURN', 'REPORT', 'BOARD', 'FALL BACK',
  'ASK which rock', 'ASK where to aim', 'ASK tower or catapult', 'ASK how much pitch', 'ASK for a quarter turn', 'ASK to turn around first', 'ASK which way for the tower'
]
const SLOTS = ['{number}', '{amount}', '{far}', '{change}', '{side}', '{way}', '{size}', '{there}']
const NEEDS = {
  'TURN': '{side}', 'AIM': '{side}', 'AIM at a bearing': '{number}', 'AIM, set the pitch': '{number}', 'AIM, change the pitch': '{way}',
  'AIM, change the last step': '{change}', 'LOAD': '{size}', 'LOAD and FIRE': '{size}'
}
const KINDS_OF_WORDS = ['left', 'right', 'up', 'down', 'small', 'medium', 'large', 'there', 'skip', 'skip, names', 'and then', 'do nothing', 'ask before firing', 'yes', 'question']

const LETTER = "[\\p{L}\\p{N}_']"
const escape = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const whole = pattern => new RegExp(`(?<!${LETTER})(?:${pattern})(?!${LETTER})`, 'gu')
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i])

/** Reads the lists from an .xlsx file or from the .json made from it. */
export async function loadPhraseBook(url) {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`The order lists at ${url} could not be loaded (${response.status}).`)
  return /\.xlsx($|\?)/i.test(url) ? phraseBookFromXlsx(await response.arrayBuffer()) : new PhraseBook(await response.json())
}

/** For a file the player picks or drops: phraseBookFromXlsx(await file.arrayBuffer()) */
export const phraseBookFromXlsx = async buffer => new PhraseBook(await readSpreadsheet(buffer))

export class PhraseBook {
  problems = []
  spoken = { names: new Map(), quantifiers: [], phrases: [], synonyms: [] }   // the same as written, for the voice
  phrases = []            // { action, tokens }, where a token is a word, "{slot}" or "=MOVE" for any name of a command
  names = new Map()       // command to its names, each a list of words
  quantifiers = []        // { phrase, turn, pitch, squares, last }, null where nothing is said. squares is Infinity for "as far as possible"
  #words = new Map()
  #same = []
  #skip = null

  /** sheets: { Commands: rows, Quantifiers: rows, Phrases: rows, Words: rows } */
  constructor(sheets) {
    const find = name => Object.entries(sheets).find(([n]) => n.trim().toLowerCase() === name.toLowerCase())?.[1]
    const rows = name => {
      const found = find(name)
      if (found?.length) return found.map(r => r.map(c => String(c ?? '').trim()))
      this.problems.push(`The sheet "${name}" is missing or empty.`)
      return []
    }
    this.#readWords(rows('Words'))
    this.#readNames(rows('Commands'))
    this.#readQuantifiers(rows('Quantifiers'))
    const newer = Object.entries(NEWER)
    for (const [command, { names }] of newer) if (!this.names.has(command)) {
      const taken = new Set([...this.names.values()].flat().map(n => n.join(' ')))
      const free = names.filter(n => !taken.has(this.tokens(n).join(' ')))
      this.names.set(command, free.map(n => this.tokens(n)))
      this.spoken.names.set(command, free)
    }
    const phrases = rows('Phrases')
    this.#readPhrases(phrases)
    for (const [command, more] of newer)
      if (!phrases.some(r => r[0].toUpperCase() === command)) this.#readPhrases([[], ...more.phrases.map(p => [command, p])], true)
    const none = this.quantifiers.find(q => q.phrase === 'nothing said')
    this.quantifiers = this.quantifiers.filter(q => q !== none)
    this.nothingSaid = { turn: none?.turn ?? 10, pitch: none?.pitch ?? 5 }
    const little = this.quantifiers.find(q => q.phrase === 'little')
    this.little = { turn: little?.turn ?? 5, pitch: little?.pitch ?? 3 }
  }

  #readWords(rows) {
    const pairs = []
    rows.forEach(([kind = '', word = ''], r) => {
      if (r === 0 || (!kind && !word)) return
      const meaning = kind.toLowerCase()
      if (!kind || !word) return this.problems.push(`Words, row ${r + 1}: both columns are needed.`)
      if (meaning === 'number' || meaning === 'means the same as') {
        const sides = word.split('=').map(plain)
        if (sides.length !== 2 || !sides[0] || !sides[1]) return this.problems.push(`Words, row ${r + 1}: write it with one =, such as boulder = rock.`)
        pairs.push(sides)
        this.spoken.synonyms.push(sides[0])
      } else {
        if (!KINDS_OF_WORDS.includes(meaning)) return this.problems.push(`Words, row ${r + 1}: "${kind}" is not a meaning the game knows.`)
        if (!this.#words.has(meaning)) this.#words.set(meaning, [])
        this.#words.get(meaning).push(word)
      }
    })
    pairs.sort((a, b) => b[0].length - a[0].length)
    this.#same = pairs.map(([from, to]) => [whole(escape(from)), to])
    this.#skip = this.anyOf('skip')
    if (rows.length) for (const k of KINDS_OF_WORDS) if (!this.#words.has(k)) this.problems.push(`The Words sheet has no word for "${k}".`)
  }

  #readNames(rows) {
    if (!rows.length) return
    rows[0].forEach((head, c) => {
      const command = head.toUpperCase().replace(/\s+/g, ' ')
      if (!command) return
      if (!COMMANDS.includes(command) && !NEWER[command]) return this.problems.push(`Commands: the game has no command ${command}. The top row must hold ${COMMANDS.join(', ')}.`)
      const names = []
      // The command's own name always works, also when it is not in the list
      for (const name of [command, ...rows.slice(1).map(r => r[c] ?? '')]) {
        if (!name) continue
        const tokens = this.tokens(name)
        if (!tokens.length) this.problems.push(`Commands, ${command}: "${name}" has only words that are skipped.`)
        else if (!names.some(n => same(n, tokens))) names.push(tokens)
      }
      this.names.set(command, names)
      this.spoken.names.set(command, [command, ...rows.slice(1).map(r => r[c] ?? '')].map(plain).filter(Boolean))
    })
    for (const command of COMMANDS) if (!this.names.has(command)) this.problems.push(`Commands: the column ${command} is missing.`)
    const seen = new Map()
    for (const [command, names] of this.names)
      for (const name of names.map(n => n.join(' '))) {
        if (seen.has(name)) this.problems.push(`"${name}" stands under both ${seen.get(name)} and ${command}. Keep it under one of them.`)
        else seen.set(name, command)
      }
  }

  #readQuantifiers(rows) {
    rows.forEach((row, r) => {
      if (r === 0 || row.every(c => !c)) return
      let good = true
      const number = i => {
        const t = (row[i] ?? '').toLowerCase()
        if (!t) return null
        if (i === 3 && t === 'all') return Infinity
        const n = Number(t.replace(',', '.'))
        if (Number.isFinite(n) && (i === 4 ? n !== 0 : n > 0)) return n
        good = false
        return null
      }
      const q = { phrase: this.tokens(row[0] ?? '').join(' '), turn: number(1), pitch: number(2), squares: number(3), last: number(4) }
      if (!good || !q.phrase || (q.turn ?? q.pitch ?? q.squares ?? q.last) === null)
        this.problems.push(`Quantifiers, row ${r + 1}: needs a phrase, and numbers above 0 beside it ("all" is fine for squares).`)
      else {
        this.quantifiers.push(q)
        if (q.phrase !== 'nothing said') this.spoken.quantifiers.push({ ...q, phrase: plain(row[0]) })
      }
    })
  }

  /** builtIn phrases give way when the player's own list already says something else. */
  #readPhrases(rows, builtIn = false) {
    // Longest first, so that UNBURROW isn't read as BURROW
    const commands = [...this.names.keys()].sort((a, b) => b.length - a.length)
    const pattern = new RegExp(`(?<![\\w])(${commands.map(escape).join('|') || '(?!)'})(?![\\w])`, 'g')
    const seen = builtIn ? new Map(this.phrases.map(p => [p.tokens.join(' '), p])) : new Map()
    rows.forEach(([kind = '', phrase = ''], r) => {
      if (r === 0 || (!kind && !phrase)) return
      const problem = text => this.problems.push(`Phrases, row ${r + 1}: ${text}`)
      const action = ACTIONS.find(a => a.toLowerCase() === kind.toLowerCase())
      if (!action) return problem(`"${kind}" is not something the game can do. Pick one from the list.`)
      const tokens = [], spoken = []
      for (const [part] of phrase.replace(pattern, m => ` {=${m}} `).matchAll(/\{[^}]*\}|[^{]+/g)) {
        const slot = part.startsWith('{=') ? part.slice(1, -1) : part.startsWith('{') ? part.toLowerCase().replace(/\s/g, '') : null
        tokens.push(...(slot ? [slot] : this.tokens(part)))
        spoken.push(...(slot ? [slot] : plain(part).split(' ')))
      }
      const wrong = tokens.find(t => t.startsWith('{') && !SLOTS.includes(t))
      if (wrong) return problem(`${wrong} is not known. Use one of ${SLOTS.join(' ')}.`)
      if (!tokens.length) return problem('the phrase is empty or has only words that are skipped.')
      if (NEEDS[action] && !tokens.includes(NEEDS[action])) return problem(`${action} needs ${NEEDS[action]} in the phrase.`)
      const key = tokens.join(' '), before = seen.get(key)
      if (before && builtIn) return
      if (before && before.action !== action) return problem(`without the skipped words it is the same as row ${before.row}, which does "${before.action}".`)
      seen.set(key, { action, row: r + 1 })
      this.phrases.push({ action, tokens })
      this.spoken.phrases.push(spoken.filter(Boolean))
    })
  }

  // ---- Words ----

  words(meaning) { return this.#words.get(meaning) ?? [] }

  /** The words of a kind as they look after cleaning, each a list of words. */
  entries(meaning) { return this.words(meaning).map(w => this.tokens(w)).filter(t => t.length) }

  /** Finds any word of a kind in plain text. Never matches when there are none. */
  anyOf(meaning) {
    const list = this.words(meaning).map(plain).filter(Boolean).sort((a, b) => b.length - a.length).map(escape)
    return whole(list.length ? list.join('|') : '(?!)')
  }

  /** The words that count, without the ones to skip and without pauses. */
  tokens(text) { return this.clean(text).split(' ').filter(t => t && t !== ',') }

  /** Plain text with numbers as digits, synonyms replaced and skipped words gone. */
  clean(text) {
    let s = toDigits(plain(text))
    for (const [from, to] of this.#same) s = s.replace(from, to)
    if (this.#skip) s = s.replace(this.#skip, ' ')
    return s.replace(/\s+/g, ' ').trim()
  }
}

/** Lower case, and only letters, digits, apostrophes and "," for any pause. */
export function plain(text) {
  return text.toLowerCase().replace(/\u2019/g, "'").replace(/\u00b0/g, ' degrees ').replace(/-/g, ' ')
    .replace(/(\d),(\d)/g, '$1.$2').replace(/(\d)(st|nd|rd|th)\b/g, '$1').replace(/(\d)(\p{L})/gu, '$1 $2')
    .replace(/\.(?!\d)|[;:!?,\u2026]/g, ' , ').replace(/[^\p{L}\p{N}'.,]/gu, ' ').replace(/\s+/g, ' ').trim()
}

const UNITS = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ')
const TENS = ['', '', ...'twenty thirty forty fifty sixty seventy eighty ninety'.split(' ')]
export const NUMBER_WORDS = [...UNITS, ...TENS.slice(2), 'hundred', 'point', 'half']

/** Writes spelled-out numbers as digits: "twenty two and a half" is 22.5. */
export function toDigits(text) {
  const out = []
  let now = null
  const flush = () => { if (now !== null) out.push(String(now)); now = null }
  for (const w of text.replace(/\bhundred and\b/g, 'hundred').replace(/\ba hundred\b/g, 'one hundred').split(' ')) {
    if (!w) continue
    const unit = UNITS.indexOf(w), ten = TENS.indexOf(w)
    if (ten > 1) {
      if (now >= 100 && now % 100 === 0) now += ten * 10
      else { flush(); now = ten * 10 }
    } else if (unit >= 0) {
      if (now >= 20 && (now % 100 === 0 || (now % 10 === 0 && unit > 0 && unit < 10))) now += unit
      else { flush(); now = unit }
    } else if (w === 'hundred') now = now > 0 && now < 10 ? now * 100 : 100
    else { flush(); out.push(w) }
  }
  flush()
  return out.join(' ').replace(/\b(\d+) and (?:a|1) half\b/g, '$1.5').replace(/\b(\d+) point (\d+)\b/g, '$1.$2')
}
