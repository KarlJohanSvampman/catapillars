// Offline speech-to-text while a button is held. Nothing that is said leaves the device.
// The recogniser is Vosk, compiled for the browser, and runs in a worker so the game keeps drawing.
import { MUMBLE } from './phrase-reader.js'
import { voiceSentences } from './voice-grammar.js'

const here = name => new URL(name, import.meta.url).href
const MODEL = 'voice-model-en.tar.gz'
const RATE = 16000
const BEFORE = 3    // tenths of a second kept from before the press, for those who start speaking early
const AFTER = 250   // milliseconds still heard after the release

/**
 * book: the PhraseBook, so that it listens for the player's own words.
 * onText(text): what was said, for OrderDesk.give(). onState(text): a short line to show, or '' when there is nothing to show.
 * prepare() asks for the microphone and loads the speech model. Call it from a click, before entering VR. It resolves to true when
 * speech works and to false when it doesn't, and never throws. start() and stop() do nothing until then.
 */
export function createVoice({ book, onText, onState = () => {} }) {
  let worker = null, preparing = null, ready = false, holding = false, listening = false
  let before = [], words = []
  const waiting = []   // the worker answers every message in sequence, except the one that sets a key

  const send = message => worker.postMessage({ recognizerId: 'orders', ...message })
  const answer = () => new Promise((resolve, reject) => waiting.push({ resolve, reject }))
  const sendPiece = piece => { waiting.push(null); send({ action: 'audioChunk', data: piece, sampleRate: RATE }) }

  function onMessage({ data }) {
    if (data?.event === 'result' && data.result.result) words.push(...data.result.result)
    const next = waiting.shift()
    if (data?.event === 'error') next ? next.reject(new Error(data.error)) : console.warn('Speech:', data.error)
    else next?.resolve()
  }

  function onPiece(piece) {
    if (listening) return sendPiece(piece)
    before.push(piece)
    if (before.length > BEFORE) before.shift()
  }

  async function load() {
    try {
      onState('Asking for the microphone')
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } })
      const audio = new AudioContext({ sampleRate: RATE })
      await audio.audioWorklet.addModule(here('voice-mic.js'))
      const mic = new AudioWorkletNode(audio, 'voice-mic', { numberOfOutputs: 0 })
      mic.port.onmessage = e => onPiece(e.data)
      audio.createMediaStreamSource(stream).connect(mic)
      await audio.resume()

      const kept = await isKept()
      const model = kept ? here(MODEL) : URL.createObjectURL(await download(here(MODEL)))
      onState('Getting ready to listen')
      worker = new Worker(here('voice-worker.js'), { type: 'module' })
      worker.onmessage = onMessage
      worker.onerror = e => waiting.splice(0).forEach(w => w?.reject(new Error(e.message)))
      worker.postMessage({ action: 'load', modelUrl: model, modelName: MODEL, wasmUrl: here('voice.wasm') })
      await answer()
      if (!kept) URL.revokeObjectURL(model)
      try { localStorage.setItem('voice-model', MODEL) } catch { /* it is only loaded again */ }
      await learn(book)
      ready = true
      onState('')
      return true
    } catch (e) {
      console.warn('Speech is off:', e)
      onState(e.name === 'NotAllowedError' ? 'Speech is off: the microphone was not allowed' : 'Speech is off: it could not be loaded')
      worker?.terminate()
      preparing = null   // a new click may try again
      return false
    }
  }

  /** Fetched here and not in the worker, to show how far it is. The worker then keeps it on the device for next time. */
  async function download(url) {
    const response = await fetch(url)
    if (!response.ok) throw new Error(`${url}: ${response.status}`)
    const size = Number(response.headers.get('content-length')), pieces = []
    let got = 0
    for (const reader = response.body.getReader(); ;) {
      const { done, value } = await reader.read()
      if (done) return new Blob(pieces)
      pieces.push(value)
      got += value.length
      onState(size ? `Loading speech ${Math.min(100, Math.round(100 * got / size))}%` : `Loading speech ${Math.round(got / 1e6)} MB`)
    }
  }

  async function isKept() {
    try { return localStorage.getItem('voice-model') === MODEL && (await indexedDB.databases()).some(d => d.name === '/vosk') } catch { return false }
  }

  async function learn(book) {
    send({ action: 'create', sampleRate: RATE, grammar: JSON.stringify(voiceSentences(book)) })
    await answer()
    worker.postMessage({ action: 'set', key: 'words', recognizerId: 'orders', value: true })
  }

  return {
    get ready() { return ready },
    prepare: () => (preparing ??= load()),

    /** Listens for the words of edited lists from now on. */
    async useBook(edited) {
      book = edited
      if (!ready) return
      ready = false
      send({ action: 'remove' })
      await answer()
      await learn(book)
      words = []
      ready = true
    },

    start() {
      holding = true
      if (!ready || listening) return
      listening = true
      words = []
      before.forEach(sendPiece)
      before = []
      onState('Listening')
    },

    async stop() {
      if (!holding) return
      holding = false
      if (!listening) return
      await new Promise(r => setTimeout(r, AFTER))
      if (holding) return   // pressed again at once: still the same order
      if (!listening) return
      listening = false
      send({ action: 'retrieveFinalResult' })
      try { await answer() } catch (e) { console.warn('Speech:', e) }
      const said = words
      words = []
      onState('')
      const text = toText(said)
      if (text) onText(text)
    }
  }
}

/** Words with how sure the recogniser is of each, to an order. */
export function toText(words) {
  if (!words.length) return ''
  let text = words.map(w => w.word).join(' ').replace(/\[unk\]/g, MUMBLE)
  // The recogniser doesn't know the word "unburrow", and nobody starts an order with "and"
  text = text.replace(/^(and|un|on|the) (burrow|borrow)\b/, 'unburrow')
  const sure = words.reduce((sum, w) => sum + w.conf, 0) / words.length
  const least = Math.min(...words.filter(w => !/^(a|an|the|and|then|of|to)$/.test(w.word)).map(w => w.conf))
  return sure < 0.7 || least < 0.6 ? text + ' ' + MUMBLE : text
}
