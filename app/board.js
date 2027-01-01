// A drawn panel for VR: the same groups of buttons as the computer's page, on a canvas that a hand can point at.
import * as THREE from 'three';
import { clock } from './duel.js';
import { buttons } from './control.js';

const INK = '#221c24', PAPER = '#fff6dc', SUN = '#ffd23f', TEAM = ['#d8433b', '#2f6fc4'], FONT = '"Arial Rounded MT Bold", ui-rounded, system-ui, sans-serif';

export class Board {
  constructor(width, height, metres) {
    this.w = width; this.h = height; this.canvas = document.createElement('canvas'); this.canvas.width = width; this.canvas.height = height;
    this.c = this.canvas.getContext('2d'); this.texture = new THREE.CanvasTexture(this.canvas); this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.generateMipmaps = true; this.texture.minFilter = THREE.LinearMipmapLinearFilter; this.texture.anisotropy = 4;
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(metres, metres * height / width), new THREE.MeshBasicMaterial({ map: this.texture, transparent: true, side: THREE.DoubleSide }));
    this.mesh.renderOrder = 21; this.spots = []; this.hover = null; this.key = '';
  }
  /** Draws only when something changed, because sending a new picture to the headset costs time. */
  show(content) {
    const key = JSON.stringify([content, this.hover]);
    if (key === this.key) return;
    this.key = key; this.spots = [];
    const c = this.c; c.clearRect(0, 0, this.w, this.h);
    this.box(4, 4, this.w - 8, this.h - 8, PAPER, 30, 8);
    this.draw(content); this.texture.needsUpdate = true;
  }
  box(x, y, w, h, fill, r = 16, line = 5) { const c = this.c; c.beginPath(); c.roundRect(x, y, w, h, r); c.fillStyle = fill; c.fill(); if (line) { c.lineWidth = line; c.strokeStyle = INK; c.stroke(); } }
  /** Returns the height used. Text is wrapped, and cut after the given number of lines. */
  text(words, x, y, size, { color = INK, align = 'left', width = this.w - x * 2, lines = 1, bold = true } = {}) {
    const c = this.c; c.font = `${bold ? 800 : 500} ${size}px ${FONT}`; c.fillStyle = color; c.textAlign = align; c.textBaseline = 'top';
    const out = ['']; for (const w of String(words).split(' ')) { const t = out.at(-1) ? out.at(-1) + ' ' + w : w; if (c.measureText(t).width > width && out.at(-1)) out.push(w); else out[out.length - 1] = t; }
    if (out.length > lines) { out.length = lines; out[lines - 1] += '…'; }
    out.forEach((l, i) => c.fillText(l, x, y + i * size * 1.18));
    return out.length * size * 1.18;
  }
  button(b, x, y, w, h, size = 32) {
    const id = b.label + (b.do ?? '') + (b.by ?? '') + JSON.stringify(b.command ?? ''), hot = this.hover === id;
    if (b.shown) this.box(x, y, w, h, PAPER, 16, 0); else this.box(x, y, w, h, b.off ? '#e4dcc6' : b.lit ? '#9ad66e' : hot ? '#fff' : b.fill ?? SUN, 16, hot ? 9 : 5);
    let s = size; this.c.font = `800 ${s}px ${FONT}`; while (this.c.measureText(b.label).width > w - 16 && s > 16) this.c.font = `800 ${--s}px ${FONT}`;
    this.text(b.label, x + w / 2, y + h / 2 - s * 0.5, s, { align: 'center', width: 9999, color: b.off ? '#8d8472' : INK });
    if (!b.off && !b.shown) this.spots.push({ id, b, x, y, w, h });
  }
  /** The button at a point of the panel, from 0 to 1 with y upward as three.js gives it. */
  at(uv) { const x = uv.x * this.w, y = (1 - uv.y) * this.h; return this.spots.find(s => x >= s.x && x <= s.x + s.w && y >= s.y && y <= s.y + s.h) ?? null; }
}

/** Orders, on the left hand. */
export class OrderBoard extends Board {
  constructor() { super(768, 1024, 0.27); this.page = 'helm'; }
  draw({ s, page, byHand, talking }) {
    const c = this.c, w = this.w, m = 28;
    this.box(4, 4, w - 8, 92, TEAM[s.player], 30, 8);
    this.text(`Player ${s.player + 1}`, m, 32, 40, { color: '#fff' }); this.text(`${s.points} points`, w / 2, 32, 40, { color: '#fff', align: 'center', width: 260 });
    this.text(clock(s.seconds), w - m, 32, 40, { color: s.seconds <= 15 ? SUN : '#fff', align: 'right', width: 200 });
    const pages = ['helm', 'catapult', 'boarding', 'battle'], tab = (w - m * 2 - 12 * 3) / 4;
    pages.forEach((p, i) => this.button({ label: p[0].toUpperCase() + p.slice(1), do: 'page', page: p, fill: page === p ? '#9ad66e' : PAPER }, m + i * (tab + 12), 112, tab, 72, 34));
    let y = 200;
    for (const g of buttons(s, s.step)[page]) {
      y += Math.max(34, this.text(g.title, m, y, 26, { lines: page === 'battle' ? 1 : 3 }) + 3);
      const n = g.list.length, gap = 12, bw = (w - m * 2 - gap * (n - 1)) / n;
      g.list.forEach((b, i) => this.button(b, m + i * (bw + gap), y, bw, 78)); y += 92;
    }
    if (page === 'boarding') {
      const crew = (c, who) => `${who} crew: ${c.up} of ${c.all}${c.held ? `, ${c.held} captured` : ''}`;
      this.text(crew(s.crew[s.player], 'Our'), m, y + 20, 30); this.text(crew(s.crew[1 - s.player], 'Their'), m, y + 62, 30);
      this.text('Order them to fall back before the time runs out. Whoever is still over there is captured.', m, y + 120, 26, { bold: false, lines: 3 });
    }
    y = 712;
    this.text(s.catapult, m, y, 25, { bold: false, lines: 1 }); y += 34;
    const own = s.towers[s.player], enemy = s.towers[1 - s.player];
    this.text(`Our floors ${own.integrity.join(', ')} %   Theirs ${enemy.integrity.join(', ')} %`, m, y, 25, { bold: false }); y += 40;
    const talk = s.voiceState || (s.heard ? `“${s.heard}”` : ''); if (talk) this.text(talk, m, y, 27, { color: '#2f6fc4' }); y += 36;
    this.text(s.reply, m, y, 27, { lines: 3 });
    const end = { label: 'End turn', do: 'end', off: !s.canOrder };
    if (!byHand) this.button(end, m, 932, w - m * 2, 66, 34);
    // Without controllers there is no thumbstick to turn the view, and speaking gets a button besides the fist
    else [{ label: '◀ Look', do: 'look', turn: -45, fill: PAPER }, { label: talking ? 'Done' : 'Speak', do: 'talk', off: !s.canOrder, fill: talking ? '#9ad66e' : PAPER }, end, { label: 'Look ▶', do: 'look', turn: 45, fill: PAPER }]
      .forEach((b, i) => this.button(b, m + i * 181, 932, 169, 66, 32));
  }
}

/** The large panel in front of the player: before each turn and at the end. */
export class BigPanel extends Board {
  constructor() { super(1024, 640, 1.5); }
  draw({ s, code, canWatch, byHand, speech }) {
    const w = this.w, mid = { align: 'center', width: w - 100 };
    const over = s.phase === 'over', p = over ? s.winner : s.player;
    this.box(4, 4, w - 8, 130, TEAM[p], 30, 8);
    this.text(over ? `Player ${p + 1} wins!` : `Player ${p + 1}'s turn`, w / 2, 36, 66, { ...mid, color: '#fff' });
    if (over) this.text(s.reason, w / 2, 190, 42, { ...mid, lines: 2 });
    else {
      const how = byHand ? 'Look straight ahead, then point here and pinch.' : 'Sit or stand as you want to play, look straight ahead, then point here and pull the trigger.';
      this.text(s.canStart ? how : 'Wait until everything has come to rest.', w / 2, byHand ? 155 : 170, 38, { ...mid, lines: 3 });
      if (byHand) this.text(`${speech ? 'Speak: hold your left hand closed.' : 'Speech is off. Turn on voice orders on the start page to speak.'} Aim: stretch out your right arm and close the hand. Buttons: touch them, or point and pinch. Go to a platform: pinch at its yellow marker. Spyglass: close a hand around it at your belt, lift it to your eye, open the hand to put it back. Pinch with the palm away from your face, or the headset's own menu opens.`, w / 2, 212, 26, { ...mid, lines: 7, bold: false });
      else this.text('Hold A or X to speak an order. Squeeze the grip to aim where that arm points. Point at a yellow marker to go there. The spyglass hangs on your belt: squeeze the grip to take it, and hold it to your eye.', w / 2, 306, 27, { ...mid, lines: 4, bold: false });
    }
    this.button(over ? { label: 'Play again', do: 'again' } : { label: 'Ready', do: 'ready', off: !s.canStart }, w / 2 - 190, 440, 380, 100, 52);
    if (canWatch && code) this.text(`To watch on a computer, open the same page and enter ${code}`, w / 2, 570, 28, { ...mid, bold: false });
  }
}
