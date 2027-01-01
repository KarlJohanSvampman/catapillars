// Reads orders with the player's own lists. No network and no AI. It finds the row of phrases that covers the words best,
// so it works with or without punctuation. When words are left over it asks, instead of guessing.
import { plain, toDigits } from './phrase-book.js'
import { describe, bearing, degrees } from './commands.js'
import { BattleReader } from './battle-reader.js'

/** The voice module adds this when it is not sure what was said. The crew then asks before doing anything. */
export const MUMBLE = 'mmm'
const BARRIER = '#'   // stands for a part that says not to do something
const FOR_WORD = 1000, FOR_PHRASE = 10, FOR_SLOT = 1, FOR_NAME = 6, FOR_PAUSE = 4
const WHICH_ROCK = 'Which rock: small, medium or large?'
export const PLEASE_POINT = 'Point with a stretched arm, commander, and say it again.'

const has = (pattern, text) => text.search(pattern) >= 0
const ask = (say, commands = []) => ({ asks: true, say, commands })

/**
 * memory is what "a little less" refers to: { axis: 'turn' | 'pitch' | null, direction: -1 | 0 | 1, step }.
 * A reading is { commands, say, asks, notKnown }. When it asks, commands holds what a plain "yes" would do.
 */
export class PhraseReader {
  #book; #slots = new Map(); #names; #joiner; #nothing; #careful; #question; #yes; #battle

  constructor(book) {
    this.#book = book
    const list = (...pairs) => pairs.flatMap(([meaning, value]) => book.entries(meaning).map(words => ({ words, value })))
    const worth = which => book.quantifiers.filter(which).map(q => ({ words: q.phrase.split(' '), value: q }))
    for (const [command, names] of book.names) this.#slots.set('=' + command, names.map(words => ({ words })))
    this.#slots.set('{side}', list(['left', -1], ['right', 1]))
    this.#slots.set('{way}', list(['down', -1], ['up', 1]))
    this.#slots.set('{size}', list(['small', 'small'], ['medium', 'medium'], ['large', 'large']))
    this.#slots.set('{there}', list(['there', null]))
    this.#slots.set('{amount}', worth(q => q.last === null && (q.turn ?? q.pitch) !== null))
    this.#slots.set('{change}', worth(q => q.last !== null || q.phrase.endsWith(' more')))
    this.#slots.set('{far}', worth(q => q.squares !== null))
    this.#names = new Set(book.entries('skip, names').filter(t => t.length === 1).map(t => t[0]))
    this.#joiner = book.anyOf('and then')
    this.#nothing = book.anyOf('do nothing')
    this.#careful = book.anyOf('ask before firing')
    this.#question = book.anyOf('question')
    this.#yes = book.anyOf('yes')
    this.#battle = new BattleReader(book)
  }

  /** True when the words are nothing but a yes. */
  isYes(text) {
    const s = plain(text)
    return has(this.#yes, s) && this.#book.tokens(s.replace(this.#yes, ' ')).length === 0
  }

  read(text, tower, pointing, memory, lastLoaded) {
    return this.#readBattle(text, tower, pointing, memory, lastLoaded) ?? this.#readPhrases(text, tower, pointing, memory, lastLoaded)
  }

  /** Battle orders, alone or with other orders before or after them. Null when there are none. */
  #readBattle(text, tower, ...rest) {
    const words = toDigits(plain(text)).split(' ').filter(Boolean), unsure = words.includes(MUMBLE), clear = words.filter(w => w !== MUMBLE)
    const answer = ({ commands, asks }) => asks ? ask(asks)
      // A misheard battle order costs nothing and can be given again. In the middle of a fight there is no time for questions.
      : unsure && !tower.boarding ? ask(`Did you say "${commands.map(describe).join(', then ')}"?`, commands) : { commands }
    const whole = this.#battle.read(clear, tower.boarding)
    if (whole) return answer(whole)
    if (has(this.#nothing, clear.join(' '))) {
      const order = this.#battle.read(clear.join(' ').replace(this.#nothing, ' ').split(' ').filter(Boolean), tower.boarding)
      return order ? { commands: [], say: 'Holding, commander.' } : null
    }
    for (let i = 1; i < clear.length - 1; i++) {
      if (!/^(,|and|then)$/.test(clear[i])) continue
      const left = clear.slice(0, i), right = clear.slice(i + 1)
      for (const [mine, other, first] of [[right, left, false], [left, right, true]]) {
        const battle = this.#battle.read(mine, tower.boarding)
        if (!battle || battle.asks) continue
        const phrases = this.#readPhrases(other.join(' '), tower, ...rest)
        if (phrases.asks || phrases.notKnown || !phrases.commands.length) continue
        return answer({ commands: first ? [...battle.commands, ...phrases.commands] : [...phrases.commands, ...battle.commands] })
      }
    }
    return null
  }

  #readPhrases(text, tower, pointing, memory, lastLoaded) {
    // "Right, load the big one" is not a direction
    const words = plain(text).replace(/^(all )?right ,/, ' ')
    if (this.#book.clean(words).search(this.#question) === 0) return { commands: [], say: status(tower) }

    const { tokens, held } = this.#tokens(words)
    const { row, unknown } = this.#cover(tokens)
    // With men on the other tower, "come back" can only mean them, and there is no time for questions
    if (tower.boarding && (tokens.includes('back') || row.some(f => ['FALL BACK', 'ASK to turn around first', 'TURN around'].includes(f.phrase.action)))) return { commands: [{ kind: 'fallBack', amount: 0 }] }
    const state = { memory: { ...memory }, lastLoaded, depth: tower.depth }
    let problem = null, understood = 0
    const steps = [], say = []
    for (const f of row) {
      understood += f.end - f.start
      const { commands = [], asks, onYes = [], says } = this.#carry(f, tower, pointing, state)
      if (asks) problem ??= ask(asks, onYes)
      if (says) say.push(says)
      for (const command of commands) steps.push({ command, start: f.start })
    }

    // "Fire the big rock at 20 degrees" aims first and fires last, also when nobody says "then"
    for (let i = 0; i + 1 < steps.length; i++)
      if (steps[i].command.kind === 'fire' && /^(aim|pitch|load)/.test(steps[i + 1].command.kind) && !tokens.slice(steps[i].start, steps[i + 1].start).includes(','))
        [steps[i], steps[i + 1]] = [steps[i + 1], steps[i]]
    const commands = steps.map(s => s.command)

    if (problem) return commands.length ? ask(problem.say) : problem
    const heard = unknown.filter(w => w !== MUMBLE)
    if (unknown.length && !heard.length && commands.length) return ask(`Did you say "${commands.map(describe).join(', then ')}"?`, commands)
    if (unknown.length) {
      const what = heard.join(' ')
      const reading = commands.length && unknown.length <= understood
        ? ask(`I heard "${commands.map(describe).join(', then ')}", but what is "${what}"? Shall we do it?`, commands)
        : ask('I did not catch that, commander.')
      return what ? { ...reading, notKnown: what } : reading
    }
    const doubtful = tokens.some((w, i) => has(this.#careful, w) && !row.some(f => i >= f.start && i < f.end))
    if (commands.some(c => c.kind === 'fire') && (held || doubtful)) return ask('Not sure whether to fire. Say "fire" on its own when you want it.')
    if (say.length) return { commands, say: say.join(' ') }
    if (commands.length) return { commands }
    return held ? { commands, say: 'Holding, commander.' } : ask('I did not catch that, commander.')
  }

  /** Cuts at pauses and "and then", and takes out the parts that say not to do something. */
  #tokens(text) {
    const tokens = []
    let held = false
    // "22 and a half" is one number, so numbers come before the joiners
    for (const clause of toDigits(text).replace(this.#joiner, ',').split(',')) {
      if (!clause.trim()) continue
      const words = this.#book.tokens(clause)
      if (has(this.#nothing, plain(clause)) && !this.#allowed(words)) { held = true; tokens.push(BARRIER); continue }
      if (tokens.length && tokens.at(-1) !== BARRIER && words.length) tokens.push(',')
      tokens.push(...words)
    }
    return { tokens, held }
  }

  /** A phrase in the lists may itself hold such a word, as "don't change the pitch" does. */
  #allowed(words) {
    return words.length > 0 && this.#book.phrases.some(p => p.tokens.some(w => has(this.#nothing, w)) && this.#match(words, 0, p).some(f => f.end === words.length))
  }

  // ---- Finding the phrases ----

  /** The cheapest way to cover all words. An unknown word costs far more than anything else. */
  #cover(words) {
    const n = words.length, cost = new Array(n + 1).fill(0), by = new Array(n + 1)
    const minor = w => this.#names.has(w) || has(this.#careful, w)
    for (let i = n - 1; i >= 0; i--) {
      const free = words[i] === BARRIER || words[i] === ','
      cost[i] = cost[i + 1] + (free ? 0 : minor(words[i]) ? FOR_NAME : FOR_WORD)
      if (free) continue
      for (const phrase of this.#book.phrases)
        for (const f of this.#match(words, i, phrase))
          if (f.cost + cost[f.end] < cost[i]) { cost[i] = f.cost + cost[f.end]; by[i] = f }
    }
    const row = [], unknown = []
    for (let i = 0; i < n;) {
      if (by[i]) { row.push(by[i]); i = by[i].end; continue }
      const w = words[i++]
      if (w !== BARRIER && w !== ',' && !minor(w)) unknown.push(w)
    }
    return { row, unknown }
  }

  #match(words, start, phrase) {
    let open = [{ phrase, start, end: start, cost: FOR_PHRASE, number: null, side: 0, way: 0, size: null, amount: null, change: null }]
    for (const token of phrase.tokens) {
      const next = []
      for (const f of open) {
        // Pauses and names such as "the catapult" may stand between the words of a phrase
        for (let at = f.end, extra = 0; ; at++) {
          this.#step(words, at, token, f, extra, next)
          if (at >= words.length || at === start) break
          if (words[at] === ',') extra += FOR_PAUSE
          else if (this.#names.has(words[at])) extra += FOR_NAME
          else break
        }
      }
      if (!next.length) return next
      open = next
    }
    return open
  }

  #step(words, at, token, f, extra, next) {
    if (at >= words.length) return
    const go = (length, cost, found) => next.push({ ...f, end: at + length, cost: f.cost + extra + cost, ...found })
    if (token[0] !== '{' && token[0] !== '=') { if (words[at] === token) go(1, 0); return }
    if (/^\{(number|amount|far)\}$/.test(token) && /^\d*\.?\d+$/.test(words[at])) {
      const number = Number(words[at]), unit = words[at + 1]
      go(1, FOR_SLOT, { number })
      if ((token === '{amount}' && unit === 'degrees') || (token === '{far}' && (unit === 'squares' || unit === 'levels'))) go(2, FOR_SLOT, { number })
    }
    const field = token === '{far}' ? 'amount' : token.slice(1, -1)
    for (const { words: entry, value } of this.#slots.get(token) ?? [])
      if (entry.every((w, i) => words[at + i] === w)) go(entry.length, FOR_SLOT, value === undefined ? {} : { [field]: value })
  }

  // ---- What the phrases mean ----

  #carry(f, tower, pointing, state) {
    const one = (kind, amount = 0) => ({ commands: [{ kind, amount }] })
    const action = f.phrase.action
    const { nothingSaid } = this.#book
    switch (action) {
      case 'MOVE': {
        const far = f.number ?? f.amount?.squares ?? 1
        if (far === Infinity) return one('forward')
        return far >= 1 && Number.isInteger(far) ? one('forward', far) : { asks: 'How many whole squares?' }
      }
      case 'MOVE as far as possible': return one('forward')
      case 'TURN': return one(f.side < 0 ? 'turnLeft' : 'turnRight')
      case 'TURN around': return one('turnAround')
      case 'BURROW':
      case 'UNBURROW': {
        const down = action === 'BURROW'
        let levels = f.number ?? f.amount?.squares ?? 1
        if (levels === Infinity) levels = Math.max(1, down ? tower.maxDepth - state.depth : state.depth)
        if (levels < 1 || !Number.isInteger(levels)) return { asks: 'How many whole levels?' }
        // One too many is passed on, so the helmsman says why it stops
        levels = Math.min(levels, tower.maxDepth + 1)
        state.depth += down ? levels : -levels
        return { commands: Array.from({ length: levels }, () => ({ kind: down ? 'burrow' : 'rise', amount: 0 })) }
      }
      case 'AIM': return aim(state, 'turn', f.side, f.number ?? f.amount?.turn ?? nothingSaid.turn)
      case 'AIM, change the pitch': return aim(state, 'pitch', f.way, f.number ?? f.amount?.pitch ?? nothingSaid.pitch)
      case 'AIM, change the last step': return this.#change(f, state)
      case 'AIM at a bearing': {
        const b = ((f.side < 0 ? -f.number : f.number) % 360 + 360) % 360
        state.memory = { axis: 'turn', direction: 0, step: 0 }
        return one('aimTo', b > 180 ? b - 360 : b)
      }
      case 'AIM straight ahead': state.memory = { axis: 'turn', direction: 0, step: 0 }; return one('aimTo', 0)
      case 'AIM straight behind': state.memory = { axis: 'turn', direction: 0, step: 0 }; return one('aimTo', 180)
      case 'AIM, set the pitch': state.memory = { axis: 'pitch', direction: 0, step: 0 }; return one('pitchTo', f.number)
      case 'AIM where I point':
      case 'AIM where I point, keep the pitch':
      case 'AIM where I point and FIRE': {
        if (!pointing) return { asks: PLEASE_POINT }
        state.memory = { axis: null, direction: 0, step: 0 }
        const commands = [{ kind: 'aimTo', amount: pointing.bearing }]
        if (!action.endsWith('keep the pitch')) commands.push({ kind: 'pitchTo', amount: pointing.pitch })
        if (action.endsWith('FIRE')) commands.push({ kind: 'fire', amount: 0 })
        return { commands }
      }
      case 'LOAD':
      case 'LOAD and FIRE': {
        state.lastLoaded = f.size
        const commands = [{ kind: 'load', amount: 0, size: f.size }]
        if (action !== 'LOAD') commands.push({ kind: 'fire', amount: 0 })
        return { commands }
      }
      case 'LOAD the same again': return state.lastLoaded ? { commands: [{ kind: 'load', amount: 0, size: state.lastLoaded }] } : { asks: WHICH_ROCK }
      case 'UNLOAD': return one('unload')
      case 'FIRE': return one('fire')
      case 'BOARD': return one('board')
      case 'FALL BACK': return one('fallBack')
      case 'LOWER PLATFORM': return one('lowerPlatform')
      case 'RAISE PLATFORM': return one('raisePlatform')
      case 'END TURN': return one('endTurn')
      case 'REPORT': return { says: status(tower) }
      case 'ASK which rock': return { asks: WHICH_ROCK }
      case 'ASK where to aim': return { asks: 'Aim where? Give a side and an amount, such as "10 degrees left".' }
      case 'ASK tower or catapult': return { asks: 'The tower or the catapult, commander, and which way?' }
      case 'ASK how much pitch': return { asks: 'Pitch to how many degrees?' }
      case 'ASK for a quarter turn': return { asks: 'The tower only turns by quarter turns. Left, right or around?' }
      case 'ASK which way for the tower': return { asks: 'Which way for the tower: ahead, left, right or around?' }
      case 'ASK to turn around first': return { asks: 'The tower only walks forward. Shall I turn her around?', onYes: [{ kind: 'turnAround', amount: 0 }] }
      default: throw new Error('No meaning for ' + action)
    }
  }

  /** "More", "too far", "a little less to the left", "3 degrees more". */
  #change(f, state) {
    const q = f.change, m = state.memory
    const aboutPitch = f.phrase.tokens.includes('pitch')
    const axis = f.side ? 'turn' : f.way || aboutPitch ? 'pitch' : m.axis
    const direction = f.side || f.way || (aboutPitch ? 1 : m.direction)
    if (!axis || !direction) return { asks: 'Less or more of what? Give a direction first.' }

    const remembered = m.axis === axis && m.direction === direction && m.step > 0
    const most = q[axis] ?? Infinity, times = q.last ?? 1
    let step
    if (f.number !== null) step = f.number * Math.sign(times)
    else if (q.last === null) step = most
    else {
      const from = remembered ? m.step : times > 0 ? this.#book.nothingSaid[axis] : this.#book.little[axis]
      step = Math.sign(times) * Math.min(Math.abs(times) * from, most)
    }
    return aim(state, axis, direction, step)
  }
}

/** Takes a step. A negative step goes back. */
function aim(state, axis, direction, step) {
  const amount = direction * step
  state.memory = { axis, direction: Math.sign(amount), step: Math.abs(amount) }
  return { commands: [{ kind: axis === 'turn' ? 'aimBy' : 'pitchBy', amount }] }
}

const status = t =>
  `${t.actionPoints} action points left. Catapult aimed ${bearing(t.bearing)}, pitch ${degrees(t.pitch)}, ` +
  (t.loaded ? `${t.loaded} rock loaded. ` : 'nothing loaded. ') +
  `Rocks left: ${t.small} small, ${t.medium} medium, ${t.large} large.` + (t.depth > 0 ? ` Burrowed to level ${t.depth}.` : '')
