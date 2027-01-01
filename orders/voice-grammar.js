import { battleSentences } from './battle-reader.js'
// Turns the player's lists into example sentences for the speech recogniser. It learns from them which words exist
// and which tend to follow each other, so it only listens for orders. Other word orders still work, a little less surely.
const UNITS = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ')
const TENS = ['', '', ...'twenty thirty forty fifty sixty seventy eighty ninety'.split(' ')]

const QUESTIONS = ['how many rocks are left', 'how many rocks do we have', 'how many points are left', 'how many points do we have left', 'how much is left',
  'what is loaded', 'what is left', 'what do we have left', 'should we fire', 'should we move', 'should we turn left', 'is it loaded', 'are we loaded']

export function inWords(n) {
  if (n < 20) return UNITS[n]
  if (n < 100) return TENS[Math.floor(n / 10)] + (n % 10 ? ' ' + UNITS[n % 10] : '')
  return UNITS[Math.floor(n / 100)] + ' hundred' + (n % 100 ? ' and ' + inWords(n % 100) : '')
}

const count = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => inWords(from + i))

export function voiceSentences(book) {
  const { names, quantifiers, phrases, synonyms } = book.spoken
  const the = list => list.flatMap(w => [w, 'the ' + w])
  const amounts = quantifiers.filter(q => q.last === null && (q.turn ?? q.pitch) !== null).map(q => q.phrase)
  const angles = [...count(1, 90), 'one hundred', 'one hundred and twenty', 'one hundred and eighty', 'a hundred', 'two and a half', 'seven point five']
  const values = {
    '{number}': angles,
    '{amount}': [...angles.map(a => a + ' degrees'), 'one degree', ...amounts, ...amounts],
    '{far}': [...count(1, 12), 'one square', 'one level', ...count(2, 12).map(n => n + ' squares'), 'two levels', ...quantifiers.filter(q => q.squares !== null).map(q => q.phrase)],
    '{change}': quantifiers.filter(q => q.last !== null || q.phrase.endsWith(' more')).map(q => q.phrase),
    '{side}': the([...book.words('left'), ...book.words('right')]),
    '{way}': [...book.words('up'), ...book.words('down')],
    '{size}': ['small', 'medium', 'large'].flatMap(k => book.words(k)).flatMap(w => ['a ' + w, 'the ' + w, w]),
    '{there}': [...book.words('there')]
  }
  for (const [command, list] of names) values['=' + command] = list
  const sentences = new Set()
  const add = s => sentences.add(s.toLowerCase().replace(/\u2019/g, "'").replace(/\b\d+\b/g, n => inWords(Number(n))).replace(/[^\p{L}' ]/gu, ' ').replace(/\s+/g, ' ').trim())

  for (const phrase of phrases) {
    const slots = phrase.map(t => values[t])
    // Enough variants that every value stands beside its neighbours once. The steps differ, so that values also mix.
    const most = Math.max(1, ...slots.map(v => v?.length ?? 1))
    for (let i = 0; i < most; i++) add(phrase.map((t, k) => slots[k] ? slots[k][(i + k * 7) % slots[k].length] : t).join(' '))
  }
  const all = [...names.values()].flat()
  for (const joiner of book.words('and then')) for (const name of all) add(joiner + ' ' + name)
  for (const kind of ['do nothing', 'ask before firing', 'question', 'yes', 'skip, names', 'skip']) for (const w of book.words(kind)) add(w)
  for (const w of book.words('do nothing')) for (const name of all) add(w + ' ' + name)
  for (const w of synonyms) add(w)
  for (const s of battleSentences(book)) add(s)
  for (const w of QUESTIONS) add(w)
  sentences.delete('')
  return [...sentences]
}
