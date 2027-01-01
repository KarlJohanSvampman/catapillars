// node --test test/
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { OrderDesk, PhraseBook } from '../index.js'

const sheets = JSON.parse(await readFile(new URL('../orders.json', import.meta.url)))
const book = new PhraseBook(sheets)
const ARM = { bearing: -35, pitch: 28 }
const POINT = 'aim 35° to port, then set pitch to 28°'

function makeTower(extra = {}) {
  const t = { points: 100, turnId: 1, depth: 0, large: 2, shots: 0, bearing: 0, pitch: 45, loaded: null, ...extra }
  t.report = () => ({ actionPoints: t.points, depth: t.depth, maxDepth: 2, bearing: t.bearing, pitch: t.pitch, loaded: t.loaded, small: 6, medium: 4, large: t.large, turnId: t.turnId })
  t.carry = ({ kind, amount, size }) => {
    const no = said => ({ done: false, said, cost: 0 })
    if (kind === 'aimBy') t.bearing += amount
    if (kind === 'aimTo') t.bearing = amount
    if (kind === 'pitchBy') t.pitch += amount
    if (kind === 'pitchTo') t.pitch = amount
    if (kind === 'burrow') { if (t.depth === 2) return no('Too deep.'); t.depth++ }
    if (kind === 'rise' && t.depth) t.depth--
    if (kind === 'load') { if (size === 'large' && !t.large) return no('No large rocks left.'); t.loaded = size }
    if (kind === 'fire') { if (!t.loaded) return no('Nothing is loaded.'); t.loaded = null; t.shots++ }
    t.points--
    return { done: true, said: 'Aye.', cost: 1 }
  }
  return t
}

// Orders in sequence, separated by "|". The last one is compared. A trailing "*" means the commander is pointing.
// "?" means the crew must ask, "-" that nothing may happen.
function check(orders, expected, lists = book) {
  let pointing = null, reply
  const desk = new OrderDesk(makeTower(), lists, { whereCommanderPoints: () => pointing })
  for (const order of orders.split('|')) { pointing = order.endsWith('*') ? ARM : null; reply = desk.give(order.replace(/\*$/, '')) }
  const good = expected === '?' ? reply.asks : expected === '-' ? !reply.carried.length : reply.understood === expected
  assert.ok(good, `"${orders}" -> ${reply.understood} | ${reply.said}   WANTED ${expected}`)
}

const deep = 'burrow one level, then burrow one level', up2 = 'rise one level, then rise one level', far = 'forward as far as possible'
const wordings = [
  // The seven names and what the player connected to MOVE
  ['aim', '?'], ['fire', 'fire'], ['load', '?'], ['turn', '?'], ['burrow', 'burrow one level'], ['unburrow', 'rise one level'], ['move', 'forward 1 square'],
  ['go', 'forward 1 square'], ['forward', 'forward 1 square'], ['march', 'forward 1 square'], ['charge!', 'forward 1 square'],
  ['CHARGE three squares', 'forward 3 squares'], ['march forward 2', 'forward 2 squares'],
  // Walking
  ['Move forward!', 'forward 1 square'], ['go forward three squares', 'forward 3 squares'], ['advance two', 'forward 2 squares'], ['march on', 'forward 1 square'],
  ['take us forward a couple of squares', 'forward 2 squares'], ['full speed ahead', far], ['full steam ahead!', far], ['go as far as you can', far], ['go all the way', far],
  ['move a little', 'forward 1 square'], ['retreat', '?'], ['retreat|yes', 'turn the tower around'], ['move 1.5 squares', '?'],
  // Turning
  ['turn left', 'turn the tower left'], ['hard to port', 'turn the tower left'], ['steer to starboard', 'turn the tower right'], ['helm, left', 'turn the tower left'],
  ['rotate the tower 90 degrees to the right', 'turn the tower right'], ['turn around', 'turn the tower around'], ['about face', 'turn the tower around'],
  ['do a 180', 'turn the tower around'], ['spin us around', 'turn the tower around'], ['turn the tower 30 degrees left', '?'], ['helmsman, turn us to port please', 'turn the tower left'],
  // Digging
  ['dig in', 'burrow one level'], ['burrow two levels', deep], ['get us underground', 'burrow one level'], ['dig all the way down', deep], ['go down two levels', deep],
  ['come back up', 'rise one level'], ['get us out of the ground', 'rise one level'], ['burrow two levels|surface all the way', up2], ['bring her up', 'rise one level'],
  // Platform and turn
  ['lower my platform', 'lower the platform'], ['take cover', 'lower the platform'], ['raise the platform', 'raise the platform'], ['end turn', 'end the turn'],
  // Catapult
  ['a little to the left', 'aim 5° further left'], ['aim a little left', 'aim 5° further left'], ['aim a hair to starboard', 'aim 2° further right'], ['aim a lot more to the right', 'aim 20° further right'],
  ['aim left', 'aim 10° further left'], ['left 5 degrees', 'aim 5° further left'], ['aim 22 and a half degrees right', 'aim 22.5° further right'],
  ['a little to the left|a little less to the left', 'aim 2.5° further right'], ['aim 10 degrees left|a little less', 'aim 5° further right'], ['aim 10 degrees left|too far', 'aim 5° further right'],
  ['aim 10 degrees left|more', 'aim 10° further left'], ['aim 10 degrees left|a little more', 'aim 5° further left'], ['aim 10 degrees left|half that', 'aim 5° further left'], ['aim 8 degrees left|no, the other way', 'aim 16° further right'],
  ['aim 10 degrees left|3 degrees more', 'aim 3° further left'], ['a little less', '?'],
  ['swing the catapult 12 degrees to starboard', 'aim 12° further right'], ['turn 12 degrees left', 'aim 12° further left'], ['pitch 40 degrees', 'set pitch to 40°'],
  ['raise the pitch a little', 'raise pitch by 3°'], ['aim a bit higher', 'raise pitch by 3°'], ['aim lower', 'lower pitch by 5°'], ['raise it 5 degrees', 'raise pitch by 5°'], ['aim up 7 degrees', 'raise pitch by 7°'],
  ['load the big one', 'load a large rock'], ['load a big rock|let her rip', 'fire'], ['aim straight ahead', 'aim straight ahead'], ['load a rock|small', 'load a small rock'], ['load a medium rock|fire|reload', 'load a medium rock'],
  // Both crews in one breath
  ['move forward two squares, then turn left and load a big rock', 'forward 2 squares, then turn the tower left, then load a large rock'],
  ['turn around, aim 10 degrees left, pitch 30, load a small rock and fire', 'turn the tower around, then aim 10° further left, then set pitch to 30°, then load a small rock, then fire'],
  ['catapult, 10 degrees left, helm, forward', 'aim 10° further left, then forward 1 square'],
  // As speech arrives: no punctuation, numbers as words
  ['move forward two squares then turn left and load a big rock', 'forward 2 squares, then turn the tower left, then load a large rock'],
  ['turn around aim ten degrees left pitch thirty load a small rock and fire', 'turn the tower around, then aim 10° further left, then set pitch to 30°, then load a small rock, then fire'],
  ['load a small rock aim twenty five degrees right fire', 'load a small rock, then aim 25° further right, then fire'],
  ['move three squares burrow', 'forward 3 squares, then burrow one level'], ['forward turn left', 'forward 1 square, then turn the tower left'], ['about turn', 'turn the tower around'], ['bring us about', 'turn the tower around'],
  // Pointing
  ['aim over there*', POINT], ['point it that way*', POINT], ['over there*', POINT], ["aim where I'm pointing*", POINT], ['follow my arm*', POINT], ['aim over there', '?'],
  ['load a small rock and aim over there*', 'load a small rock, then ' + POINT], ['load a big rock|shoot over there*', POINT + ', then fire'], ['aim there and fire*', POINT + ', then fire'],
  ['throw a big rock over there*', 'load a large rock, then ' + POINT + ', then fire'], ['aim over there but keep the pitch*', 'aim 35° to port'], ['turn it that way, same pitch*', 'aim 35° to port'], ['move over there*', '?'],
  // Never
  ["don't move", '-'], ["don't fire", '-'], ['hold your fire', '-'], ['wait for my order to fire', '-'], ["don't aim over there*", '-'], ['load a big rock but don\'t fire', 'load a large rock'], ['load a big rock but dont fire', 'load a large rock'],
  ['prepare to fire', '-'], ['we are under fire', '-'], ['there is a fire over there*', '-'], ['move forward but don\'t turn left', 'forward 1 square'], ['banana', '?'], ["no, don't turn", '-'], ['stop', '-'],
  ['fire if they come closer', '-'], ['fire at the tower', 'fire'], ['is the enemy over there?*', '-'], ['how many rocks do we have?', '-'], ['should we turn left?', '-'], ['should we fire', '-'], ['', '-'], ['...', '-'],
  // Words that aren't in the lists are asked about, never guessed
  ['left', '?'], ['walk up to the hill', '?'], ['turn left quux', '?'], ['turn left quux|yes', 'turn the tower left'], ['load a big rock and fire quux', '?']
]
for (const [orders, expected] of wordings) test(`"${orders}"`, () => check(orders, expected))

test('the list has no mistakes', () => assert.deepEqual(book.problems, []))

const edited = change => { const s = structuredClone(sheets); change(s); return new PhraseBook(s) }

test('a new name works in every phrase of its command', () => {
  const b = edited(s => { const row = s.Commands.find(r => !r[0]); row[0] = 'TROT' })
  check('trot three squares', 'forward 3 squares', b)
  check('trot', 'forward 1 square', b)
  check('turn left then trot as far as you can', 'turn the tower left, then ' + far, b)
})
test('a new name of several words, in Swedish letters', () => {
  const b = edited(s => { s.Commands.push(['', 'sväng åt']) })
  check('sväng åt left', 'turn the tower left', b)
})
test('a new quantifier and a new phrase', () => {
  const b = edited(s => { s.Quantifiers.push(['a gnat', '1', '0.5', '', '']); s.Phrases.push(['FIRE', 'say hello to them']) })
  check('aim a gnat to the left', 'aim 1° further left', b)
  check('load a big rock|say hello to them', 'fire', b)
})
test('mistakes in the lists are named and the rest still works', () => {
  const b = edited(s => {
    s.Commands[0].push('JUMP'); s.Commands[1].push('hop')
    s.Commands.push(['', 'march']); s.Quantifiers.push(['a gnat', 'some', '', '', '']); s.Phrases.push(['FLY', 'fly'], ['MOVE', 'MOVE {fur}'], ['TURN', 'TURN about']); s.Words.push(['means the same as', 'boulder'], ['purple', 'x'])
  })
  assert.equal(b.problems.length, 8, b.problems.join('\n'))
  for (const part of ['JUMP', '"march"', 'Quantifiers, row', '"FLY"', '{fur}', 'TURN needs {side}', 'boulder = rock', '"purple"']) assert.ok(b.problems.some(p => p.includes(part)), part + '\n' + b.problems.join('\n'))
  check('move two squares', 'forward 2 squares', b)
})
test('an unsure hearing is asked about, and never fires', () => {
  check('turn left mmm', '?'); check('turn left mmm|yes', 'turn the tower left'); check('fire mmm', '?'); check('mmm', '?')
})
test('an order given again after a question counts once', () => { check('move there|move two', 'forward 2 squares'); check('turn|left', 'turn the tower left'); check('trot two|move two', 'forward 2 squares') })
test('empty lists ask instead of failing', () => { const b = new PhraseBook({}); assert.ok(b.problems.length); check('move', '?', b) })

test('a refused step stops the rest', () => {
  const t = makeTower({ large: 0 })
  new OrderDesk(t, book).give('load a big rock, aim 5 degrees left and fire')
  assert.equal(t.shots + Math.abs(t.bearing), 0)
})
test('yes works once, and not for the last turn', () => {
  const t = makeTower(), desk = new OrderDesk(t, book)
  desk.give('retreat'); assert.equal(desk.give('yes').carried.length, 1); assert.equal(desk.give('yes').carried.length, 0)
  desk.give('retreat'); t.turnId++; assert.equal(desk.give('yes').carried.length, 0)
})
test('words that are missing are kept for the player', () => {
  const desk = new OrderDesk(makeTower(), book)
  assert.equal(desk.give('turn left quux').notKnown, 'quux')
  assert.deepEqual(desk.missed, [{ words: 'turn left quux', notKnown: 'quux' }])
})
test('the arm can be given with the words', () => { const t = makeTower(); new OrderDesk(t, book).give('aim over there', ARM); assert.equal(t.bearing, -35) })

test('boarding and falling back', () => {
  for (const w of ['board', 'board the enemy tower', 'attack!', 'to arms', 'drop the plank']) check(w, 'board the enemy tower')
  check("don't board", '-')
  const back = 'call the boarding crew back', out = { report: () => ({ ...makeTower().report(), boarding: true }), carry: () => ({ done: true, said: '', cost: 0 }) }
  for (const w of ['fall back', 'retreat', 'withdraw', 'come back to the tower', 'get back here', 'everybody back', 'pull back now', 'run for it']) assert.equal(new OrderDesk(out, book).give(w).understood, back, w)
  // With nobody out there, the player's own rows keep their meaning
  check('fall back', '?'); check('come back', 'turn the tower around')
})
test('a column of the player\'s own takes over from the built-in names', () => {
  const own = structuredClone(sheets); own.Commands.forEach((r, i) => { while (r.length < 11) r.push(''); r.push(['BOARD', 'board', 'yo ho ho'][i] ?? '') })
  const b = new PhraseBook(own); assert.deepEqual(b.problems, [])
  check('yo ho ho', 'board the enemy tower', b); check('storm them', '?', b)
})

test('battle orders in any wording', () => {
  for (const [words, wanted] of [
    ['take a star formation', 'star'], ['defensive star', 'defensive star'], ['attack in a star', 'attacking star'], ['form a defensive box', 'defensive box'], ['surround them', 'wide circle'],
    ['a small circle inside a larger circle', 'double circle'], ['back to back', 'double circle'], ['break formation', 'no formation'],
    ['attack number 5', 'all attack number 5'], ['all on number three', 'all attack number 3'], ['bravo attack', 'Bravo: all attack the highest number'],
    ['alpha, flank number 3 from the left', 'Alpha: flank number 3 from the left'], ['flank from the right', 'flank the highest number from the right'],
    ['alpha and bravo take a wide circle, cesar flank number 2 from the right', 'Alpha: wide circle, then Bravo: wide circle, then Cesar: flank number 2 from the right'],
    ['put 1, 2 and 3 in alpha', '1, 2, 3 in Alpha'], ['number 4 joins delta', '4 in Delta'], ['alpha is 1 to 4', '1, 2, 3, 4 in Alpha'], ['put one and two in alpha and three and four in bravo', '1, 2 in Alpha, then 3, 4 in Bravo'],
    ['board them and take a wide circle', 'board the enemy tower, then wide circle'], ['turn left and take a star formation', 'turn the tower left, then star'],
    ['take formation|star', 'star'], ['flank number three|left', 'flank number 3 from the left'], ['alpha star mmm|yes', 'Alpha: star'],
    // These keep their old meaning
    ['attack', 'board the enemy tower'], ['move 3', 'forward 3 squares'], ['charge three squares', 'forward 3 squares'], ['take three steps', 'forward 3 squares'], ['left', '?'], ['go left', 'turn the tower left'],
    ['take formation', '?'], ['alpha', '?'], ['flank them', '?'], ["don't flank from the left", '-']
  ]) check(words, wanted)
})
test('in the middle of a fight, battle orders are not questioned', () => {
  const out = { report: () => ({ ...makeTower().report(), boarding: true }), carry: () => ({ done: true, said: '', cost: 0 }) }
  for (const [w, wanted] of [['attack', 'all attack the highest number'], ['star mmm', 'star'], ['back to back', 'double circle'], ['alpha go for two', 'Alpha: all attack number 2'], ['everybody back', 'call the boarding crew back'], ['alpha fall back', 'call the boarding crew back']])
    assert.equal(new OrderDesk(out, book).give(w).understood, wanted, w)
})
test('the player can rename a formation in the sheet', () => {
  const own = structuredClone(sheets); own.Commands.forEach((r, i) => { while (r.length < 11) r.push(''); r.push(['STAR', 'snowflake'][i] ?? '') })
  const b = new PhraseBook(own); assert.deepEqual(b.problems, [])
  check('alpha take a snowflake formation', 'Alpha: star', b)
})
