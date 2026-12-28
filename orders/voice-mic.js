// Runs on the browser's audio thread: passes the microphone on in pieces of a tenth of a second.
registerProcessor('voice-mic', class extends AudioWorkletProcessor {
  piece = new Float32Array(Math.round(sampleRate / 10))
  filled = 0
  process([input]) {
    const channel = input[0]
    if (channel) for (const v of channel) {
      this.piece[this.filled++] = v * 32767   // the recogniser wants 16-bit loudness
      if (this.filled === this.piece.length) { this.port.postMessage(this.piece); this.filled = 0 }
    }
    return true
  }
})
