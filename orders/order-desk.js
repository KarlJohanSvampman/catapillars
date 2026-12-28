// The one place where a commander's words go in, typed or spoken. One desk per tower.
import { PhraseReader } from './phrase-reader.js'
import { describe } from './commands.js'

/**
 * tower.carry(command) applies the rules at once and returns { done, said, cost, speaker }. Any animation is queued.
 *   done is false when refused, and the rest of the sentence is then dropped, so a failed aim never leads to a shot.
 * tower.report() returns { actionPoints, depth, maxDepth, bearing, pitch, loaded, small, medium, large, turnId }.
 */
export class OrderDesk {
  #tower; #reader; #whereCommanderPoints
  #memory = { axis: null, direction: 0, step: 0 }
  #lastLoaded = null
  #question = null    // { turnId, words, onYes }
  /** Orders with words that aren't in the lists, so the player can see what to add. */
  missed = []

  constructor(tower, book, { whereCommanderPoints = () => null } = {}) {
    this.#tower = tower
    this.#reader = new PhraseReader(book)
    this.#whereCommanderPoints = whereCommanderPoints
  }

  /** Swaps in edited lists, also in the middle of a match. */
  useBook(book) { this.#reader = new PhraseReader(book) }

  /**
   * Returns { words, understood, said, cost, asks, notKnown, carried, lines: [{ speaker, said }] }.
   * pointing is where the arm pointed when the order was spoken, { bearing, pitch }. Left out, it is read now.
   */
  give(text, pointing = this.#whereCommanderPoints()) {
    const words = text.trim()
    const reading = this.#read(words, pointing)
    const { commands } = reading
    const plan = commands.map(describe).join(', then ')
    const reply = { words, understood: '', said: '', cost: 0, asks: !!reading.asks, notKnown: reading.notKnown ?? null, carried: [], lines: [] }
    if (reading.notKnown) this.missed.push({ words, notKnown: reading.notKnown })
    if (reading.say) reply.lines.push({ speaker: 'Crew', said: reading.say })

    if (reading.asks) {
      reply.understood = plan ? 'asks first: ' + plan : 'not clear, so the crew asks'
      this.#question = { turnId: this.#tower.report().turnId, words, onYes: commands }
    } else {
      reply.understood = plan || 'nothing to do'
      for (const command of commands) {
        const result = this.#tower.carry(command)
        if (result.said) reply.lines.push({ speaker: result.speaker ?? 'Crew', said: result.said })
        reply.cost += result.cost ?? 0
        if (!result.done) break
        reply.carried.push(command)
        this.#remember(command)
      }
    }
    reply.said = reply.lines.map(l => l.said).join(' ')
    return reply
  }

  #read(text, pointing) {
    const report = this.#tower.report()
    const question = this.#question?.turnId === report.turnId ? this.#question : null
    this.#question = null
    if (question?.onYes.length && this.#reader.isYes(text)) return { commands: question.onYes }

    const read = words => this.#reader.read(words, report, pointing, this.#memory, this.#lastLoaded)
    const alone = read(text)
    // An answer such as "left" or "the big one" completes the order that was asked about
    if (question && alone.asks) {
      const joined = read(question.words + ' ' + text)
      if (!joined.asks && joined.commands.length) return joined
    }
    return alone
  }

  /** So that "a little less" knows what it refers to. */
  #remember({ kind, amount, size }) {
    const step = axis => ({ axis, direction: Math.sign(amount), step: Math.abs(amount) })
    if (kind === 'aimBy') this.#memory = step('turn')
    else if (kind === 'pitchBy') this.#memory = step('pitch')
    else if (kind === 'aimTo') this.#memory = { axis: 'turn', direction: 0, step: 0 }
    else if (kind === 'pitchTo') this.#memory = { axis: 'pitch', direction: 0, step: 0 }
    else if (kind === 'load') this.#lastLoaded = size
  }
}
