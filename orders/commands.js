/**
 * Everything a commander can have done. However an order is worded, it ends up as one or more of these:
 *   { kind, amount, size }
 * Helmsman: forward (amount = squares, 0 = as far as the action points allow), turnLeft, turnRight, turnAround,
 *           burrow, rise (one level each), lowerPlatform, raisePlatform
 * Catapult: aimBy (degrees from the present aim, + is starboard), aimTo (degrees from the tower's front, + is starboard),
 *           pitchBy (degrees, + is up), pitchTo (degrees above the horizon), load (size 'small' | 'medium' | 'large'), unload, fire
 * Crew:     board (crank down the plank and fight on the enemy's deck), fallBack (everyone comes home)
 *           formation (shape 'circle' | 'double' | 'star' | 'box' | 'focus' | 'flank' | 'free', style 'attack' | 'defend' | null, group 'A' to 'F' | null,
 *           target = an enemy's number, 0 for the highest, side -1 left | 1 right), group (men = numbers, group)
 * Turn:     endTurn
 */
export const degrees = d => `${Number(Math.abs(d).toFixed(2))}\u00b0`

export function bearing(b) {
  if (Math.abs(b) < 0.005) return 'straight ahead'
  if (Math.abs(b) >= 179.995) return 'straight behind'
  return `${degrees(b)} to ${b < 0 ? 'port' : 'starboard'}`
}

/** Plain words, shown to the player as what was understood. */
const SHAPES = { circle: 'wide circle', double: 'double circle', star: 'star', box: 'box', free: 'no formation' }
const GROUPS = { A: 'Alpha', B: 'Bravo', C: 'Cesar', D: 'Delta', E: 'Echo', F: 'Foxtrot' }

function battle({ shape, style, group, target, side }) {
  const who = group ? GROUPS[group] + ': ' : '', whom = target ? `number ${target}` : 'the highest number'
  if (shape === 'focus') return `${who}all attack ${whom}`
  if (shape === 'flank') return `${who}flank ${whom} from the ${side < 0 ? 'left' : 'right'}`
  return who + (style === 'attack' ? 'attacking ' : style === 'defend' ? 'defensive ' : '') + SHAPES[shape]
}

export function describe(command) {
  const { kind, amount, size } = command
  switch (kind) {
    case 'forward': return amount === 0 ? 'forward as far as possible' : `forward ${amount} square${amount === 1 ? '' : 's'}`
    case 'turnLeft': return 'turn the tower left'
    case 'turnRight': return 'turn the tower right'
    case 'turnAround': return 'turn the tower around'
    case 'burrow': return 'burrow one level'
    case 'rise': return 'rise one level'
    case 'lowerPlatform': return 'lower the platform'
    case 'raisePlatform': return 'raise the platform'
    case 'aimBy': return `aim ${degrees(amount)} further ${amount < 0 ? 'left' : 'right'}`
    case 'aimTo': return 'aim ' + bearing(amount)
    case 'pitchBy': return `${amount < 0 ? 'lower' : 'raise'} pitch by ${degrees(amount)}`
    case 'pitchTo': return `set pitch to ${degrees(amount)}`
    case 'load': return `load a ${size} rock`
    case 'unload': return 'take the rock out'
    case 'fire': return 'fire'
    case 'board': return 'board the enemy tower'
    case 'fallBack': return 'call the boarding crew back'
    case 'formation': return battle(command)
    case 'group': return `${command.men.join(', ')} in ${GROUPS[command.group]}`
    case 'endTurn': return 'end the turn'
    default: throw new Error('Unknown command ' + kind)
  }
}
