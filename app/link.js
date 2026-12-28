// Lets a computer watch a match that is played in a headset. The two browsers talk directly to each other (WebRTC);
// a public meeting point (PeerJS) only helps them find each other by a four-letter code.
const PREFIX = 'catapillars-', LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ', RATE = 15, PER_CHUNK = 250, FULL = 400000;
export const newCode = () => Array.from(crypto.getRandomValues(new Uint8Array(4)), v => LETTERS[v % LETTERS.length]).join('');
/** For trying it out with a meeting point of your own: ?meet=localhost:9000 */
const options = () => { const m = new URLSearchParams(location.search).get('meet'); if (!m) return {}; const [host, port] = m.split(':'); return { host, port: +port, path: '/', secure: false, config: { iceServers: [] } }; };

/** In the headset. */
export class Host {
  constructor(onList) { this.watchers = new Set(); this.wait = 0; this.onList = onList; this.code = ''; this.open(3); }
  open(tries) {
    const code = newCode(), peer = this.peer = new Peer(PREFIX + code, options());
    peer.on('open', () => { this.code = code; });
    peer.on('error', e => { if (e.type === 'unavailable-id' && tries > 0) { peer.destroy(); this.open(tries - 1); } else console.warn('Watching:', e.type); });
    peer.on('disconnected', () => setTimeout(() => { if (!peer.destroyed) peer.reconnect(); }, 5000));
    peer.on('connection', c => {
      const w = { c, sent: [], got: [] };
      c.on('open', () => this.watchers.add(w));
      c.on('close', () => this.watchers.delete(w)); c.on('error', () => this.watchers.delete(w));
      c.on('data', d => { if (d instanceof ArrayBuffer && d.byteLength < 14000000) this.onList?.(d); });
    });
  }
  /** Sends what has changed. places: the arrays that say where every part is. status is a function, so it costs nothing when nobody watches. */
  send(dt, places, status) {
    this.wait -= dt;
    if (this.wait > 0 || !this.watchers.size) return;
    this.wait = 1 / RATE;
    const words = JSON.stringify(status());
    for (const w of this.watchers) {
      if (w.c.dataChannel?.readyState !== 'open') { if (w.c.dataChannel?.readyState === 'closed') this.watchers.delete(w); continue; }
      if (w.c.dataChannel.bufferedAmount > FULL) continue;   // a slow connection skips a few pictures
      places.forEach((data, which) => {
        const parts = Math.floor(data.length / 12), sent = w.sent[which] ??= new Float32Array(data.length).fill(NaN), changed = [];
        for (let i = 0; i < parts; i++) for (let k = i * 12; k < i * 12 + 12; k++) if (!(Math.abs(data[k] - sent[k]) < 0.0005)) { changed.push(i); break; }
        for (let s = 0; s < changed.length; s += PER_CHUNK) {
          const list = changed.slice(s, s + PER_CHUNK), buffer = new ArrayBuffer(4 + list.length * 52), head = new Uint32Array(buffer, 0, 1 + list.length), body = new Float32Array(buffer, 4 + list.length * 4);
          head[0] = which; list.forEach((i, n) => { head[n + 1] = i; const row = data.subarray(i * 12, i * 12 + 12); body.set(row, n * 12); sent.set(row, i * 12); });
          w.c.send(buffer);
        }
      });
      if (words !== w.words) { w.c.send(words); w.words = words; }
    }
  }
}

/** On the computer. Fills the same arrays, gliding between the pictures that arrive. */
export class Watcher {
  constructor(code, places, { onState }) {
    this.places = places; this.goal = places.map(p => p.slice()); this.status = null;
    const peer = this.peer = new Peer(options());
    onState('Looking for the headset');
    const late = setTimeout(() => { if (!this.status) onState('No answer yet. Check the code, and that the headset is still in the game.'); }, 12000);
    peer.on('open', () => {
      const c = this.c = peer.connect(PREFIX + code.trim().toUpperCase(), { reliable: true, serialization: 'raw' });
      c.on('data', d => {
        if (typeof d === 'string') { if (!this.status) { clearTimeout(late); onState(''); } this.status = JSON.parse(d); return; }
        const which = new Uint32Array(d, 0, 1)[0], n = (d.byteLength - 4) / 52, ids = new Uint32Array(d, 4, n), rows = new Float32Array(d, 4 + n * 4);
        for (let k = 0; k < n; k++) this.goal[which].set(rows.subarray(k * 12, k * 12 + 12), ids[k] * 12);
      });
      c.on('close', () => { this.lost = true; onState('The headset has left the game.'); });
    });
    peer.on('error', e => { clearTimeout(late); onState(e.type === 'peer-unavailable' ? 'No headset uses that code right now.' : `Could not connect (${e.type}).`); });
  }
  update(dt) {
    const k = 1 - Math.exp(-dt * 18);
    this.places.forEach((now, w) => {
      const goal = this.goal[w];
      for (let o = 0; o + 11 < now.length; o += 12) {
        const jump = Math.abs(goal[o + 3] - now[o + 3]) + Math.abs(goal[o + 11] - now[o + 11]) > 12 || (now[o] === 0 && now[o + 1] === 0 && now[o + 2] === 0) || (goal[o] === 0 && goal[o + 1] === 0 && goal[o + 2] === 0);
        for (let i = o; i < o + 12; i++) now[i] = jump ? goal[i] : now[i] + (goal[i] - now[i]) * k;
      }
    });
  }
  sendList(bytes) { this.c?.send(bytes); }
  close() { this.peer.destroy(); }
}
