// Puts it together: the page, the match, the headset and a watching computer.
import * as THREE from 'three';
import { Duel, clock } from './duel.js';
import { Control, buttons } from './control.js';
import { Spectator, CAMERAS } from './spectator.js';
import { Commander } from './commander.js';
import { Host, Watcher } from './link.js';
import { eye, hidden } from '../view/mesh.js';
import { Spyglass } from '../view/spyglass.js';
import { loadPhraseBook, createVoice } from '../orders/index.js';

const $ = id => document.getElementById(id), set = (id, t) => { const e = $(id); if (e.textContent !== t) e.textContent = t; };
const canvas = $('view');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.xr.enabled = true; renderer.setClearColor(0x8fd0ee);
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(50, 1, 0.1, 2600);
scene.matrixWorldAutoUpdate = true;

const book = await loadPhraseBook(new URL('../orders/orders.json', import.meta.url).href);
const control = new Control(book);
control.voice = createVoice({ book, onText: t => control.spoken(t), onState: t => { control.voiceState = t; set('menustate', t); } });
await control.loadKeptList();

let duel, status, mode = 'start', host = null, watcher = null, watchState = '';
const commander = new Commander(renderer, camera, control); scene.add(commander.rig);
function fresh() {
  if (duel) { scene.remove(duel.scene); duel.scene.traverse(o => { o.geometry?.dispose(); o.material?.dispose?.(); }); duel.actors.places.texture.dispose(); duel.rubble.places.texture.dispose(); }
  duel = new Duel(); duel.update(0); scene.add(duel.scene); control.use(duel); if (commander) commander.gone = null;
}
fresh(); control.again = fresh;
const spectator = new Spectator(duel.game.field, canvas);
const glass = new Spyglass(); scene.add(glass.root);   // for the computer. The headset has its own, on the commander's belt

// ---------- the start page ----------
function go(to) { mode = to; document.body.className = to; $('extra').open = false; }
Commander.supported().then(yes => { $('vr').disabled = !yes; set('vrnote', yes ? 'Works with controllers or bare hands. To speak your orders, turn on voice orders first.' : 'This browser has no headset. Open this page in the browser on your Quest to play in VR.'); });
$('vr').onclick = async () => {
  try {
    await commander.enter();
    // Asking for the microphone would interrupt VR, so speech only starts by itself where it was allowed before
    navigator.permissions?.query({ name: 'microphone' }).then(p => p.state === 'granted' && !control.voice.ready && turnOnVoice()).catch(() => {});
    if (mode !== 'here') go('here');
    host ??= typeof Peer === 'undefined' ? null : new Host(bytes => loadList(bytes));
  } catch (e) { console.warn(e); set('menustate', `VR didn't start: ${e.message}`); }
};
commander.onEnd = () => { resize(); spectator.choose(spectator.camera); go('start'); };
$('here').onclick = () => { go('here'); spectator.choose(1); };
$('watch').onsubmit = e => {
  e.preventDefault(); if ($('code').value.trim().length !== 4) { set('menustate', 'The code has four letters.'); return; }
  watcher?.close(); fresh();
  watcher = new Watcher($('code').value, [duel.actors.places.data, duel.rubble.places.data], { onState: t => { watchState = t; set('menustate', t); if (!t && mode === 'start') { go('watch'); spectator.choose(0); } } });
};
$('leave').onclick = () => { if (watcher) { watcher.close(); watcher = null; } fresh(); go('start'); set('menustate', ''); };
async function turnOnVoice() { $('voice').disabled = true; const ok = await control.voice.prepare(); $('voice').disabled = ok; $('talk').hidden = !ok; if (ok) { set('voice', 'Voice orders are on'); } }
$('voice').onclick = turnOnVoice;
async function loadList(bytes) {
  try { await control.loadList(bytes); set('menustate', `Your order list is in use.${control.book.problems.length ? ' Some rows have a problem: ' + control.book.problems.join(' ') : ''}`); return true; }
  catch (e) { console.warn(e); set('menustate', "That file couldn't be read as an order list."); return false; }
}
for (const id of ['list', 'list2']) $(id).onchange = async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  const bytes = await f.arrayBuffer(), ok = await loadList(bytes);
  if (ok) watcher?.sendList(bytes); if (id === 'list2') set('problems', ok ? (control.book.problems.join('\n') || 'Your list is in use.') : "That file couldn't be read as an order list.");
};

// ---------- playing on the screen ----------
CAMERAS.forEach((name, i) => { const b = document.createElement('button'); b.textContent = `${i + 1} ${name}`; b.onclick = () => { spectator.choose(i); b.blur(); }; $('cameras').append(b); });
const look = document.createElement('button'); look.textContent = 'Z Spyglass'; $('cameras').append(look);
function useGlass(on) { if (on && spectator.camera !== 0) spectator.choose(0); spectator.glass = on; }
look.onclick = () => { useGlass(!spectator.glass); look.blur(); };
$('form').onsubmit = e => { e.preventDefault(); control.give($('words').value, null); $('words').value = ''; };
$('end').onclick = () => control.press({ do: 'end' });
$('go').onclick = () => { if (status.phase === 'over') { fresh(); spectator.choose(1); } else control.press({ do: 'ready' }); };
const talk = $('talk'), held = on => { talk.setAttribute('aria-pressed', on); control.talk(on); };
talk.onpointerdown = e => { talk.setPointerCapture(e.pointerId); held(true); }; talk.onpointerup = talk.onpointercancel = () => held(false);
const typing = e => /INPUT|TEXTAREA/.test(e.target.tagName);
addEventListener('keydown', e => {
  if (mode === 'start' || typing(e) || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key >= '1' && e.key <= '6') spectator.choose(+e.key - 1);
  if (mode !== 'here' || e.repeat) return;
  const k = e.key.toLowerCase();
  if (k === 'enter' && e.target === document.body) { if (!$('cover').hidden) $('go').click(); else $('words').focus(); e.preventDefault(); }
  if (k === 'v') held(true);
  if (k === 'z') useGlass(!spectator.glass);
  const kind = { w: 'forward', a: 'turnLeft', d: 'turnRight', q: 'burrow', e: 'rise' }[k];
  if (k === 'b') control.press({ command: { kind: duel.boarding ? 'fallBack' : 'board', amount: 0 } });
  if (kind) control.press({ command: { kind, amount: 1 } });
  if (k === 'tab') { duel.teleport((duel.current.spot + 1) % 4); e.preventDefault(); }
});
addEventListener('keyup', e => { if (mode === 'here' && !typing(e) && e.key.toLowerCase() === 'v') held(false); });

let drawn = '', panel = 'tower', wasOut = false;   // the computer shows either the orders for the tower or those for a fight
function drawOrders(s) {
  if (s.boarding.on !== wasOut) { wasOut = s.boarding.on; panel = wasOut ? 'battle' : 'tower'; }
  const key = JSON.stringify([panel, s.points, s.canOrder, s.player, s.towers[s.player].depth, s.towers[s.player].down, s.loaded, s.ammo, s.step, s.boarding, s.battle, s.who, s.target]);
  if (key === drawn) return; drawn = key;
  const g = buttons(s, s.step), focus = document.activeElement?.dataset?.id;
  const pick = { title: 'Orders for', list: [['The tower', 'tower'], ['Boarding and battle', 'battle']].map(([label, to]) => ({ label, lit: panel === to, to })) };
  $('groups').replaceChildren(...[pick, ...panel === 'tower' ? [...g.helm, ...g.catapult] : [...g.boarding, ...g.battle.filter(x => x.title !== g.boarding[0].title)]].map(({ title, list }) => {
    const box = document.createElement('div'), row = document.createElement('div'); box.className = 'group'; box.append(title, row);
    row.append(...list.map(b => {
      const e = document.createElement(b.shown ? 'span' : 'button'); e.textContent = b.label;
      if (!b.shown) { e.type = 'button'; e.disabled = !!b.off; if (b.lit !== undefined) e.setAttribute('aria-pressed', b.lit); e.dataset.id = title + b.label; e.onclick = () => { if (b.to) panel = b.to; else control.press(b); }; } return e;
    }));
    return box;
  }));
  if (focus) $('groups').querySelector(`[data-id="${CSS.escape(focus)}"]`)?.focus();
}
function showPage(s) {
  set('who', `Player ${s.player + 1}`); set('points', `${s.points} points`); set('clock', clock(s.seconds)); $('clock').classList.toggle('short', s.seconds <= 15);
  set('reply', mode === 'watch' && watchState ? watchState : s.reply);
  s.towers.forEach((t, i) => {
    const e = $('p' + i), crew = s.crew[i], men = `Crew ${crew.up} of ${crew.all}${crew.held ? `, ${crew.held} captured` : ''}`, key = t.integrity.join() + men; e.classList.toggle('now', s.player === i && s.phase !== 'over');
    if (e.dataset.key !== key) { e.dataset.key = key; e.innerHTML = `Player ${i + 1}` + [2, 1, 0].map(f => `<div class="floor">Floor ${f + 1}<div class="bar" title="${t.integrity[f]} %"><i style="width:${t.integrity[f]}%"></i></div></div>`).join('') + `<div class="floor">${men}</div>`; }
  });
  [...$('cameras').children].forEach((b, i) => b.setAttribute('aria-pressed', b === look ? !!spectator.glass : i === spectator.camera));
  look.hidden = mode !== 'here'; look.disabled = s.phase !== 'playing';
  set('catapult', s.catapult); set('heard', s.voiceState || (s.heard ? `“${s.heard}”` : '')); $('end').disabled = !s.canOrder;
  set('missedtitle', s.missed.length ? 'Words that are not in the list:' : 'Words the crew did not know will show up here.');
  const m = s.missed.map(x => `${x.notKnown} (in “${x.words}”)`).join('\n');
  if ($('missed').dataset.key !== m) { $('missed').dataset.key = m; $('missed').replaceChildren(...m.split('\n').filter(Boolean).map(t => { const li = document.createElement('li'); li.textContent = t; return li; })); }
  if (mode === 'here') drawOrders(s);
  $('orders').hidden = s.phase === 'over';
  const over = s.showResult; $('cover').hidden = !(over || mode === 'here' && s.phase === 'ready' && s.canStart); $('go').hidden = mode === 'watch';
  if (!$('cover').hidden) { set('covertitle', over ? `Player ${s.winner + 1} wins!` : `Player ${s.player + 1}, your turn`); set('covertext', over ? s.reason : '6 action points and 90 seconds. Drag to look around, scroll to zoom.'); set('go', over ? 'Play again' : 'Ready'); }
}

// ---------- every frame ----------
function resize() { if (renderer.xr.isPresenting) return; renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); }
addEventListener('resize', resize); resize();
let last = 0, turned = 0; const at = new THREE.Vector3();
function frame(now) {
  const real = (now - last) / 1000, dt = Math.min(Math.max(real, 0), 0.1); last = now;
  if (watcher) { watcher.update(dt); duel.actors.places.changed(); duel.rubble.places.changed(); status = watcher.status ?? control.status; }
  else { if (mode === 'here' || renderer.xr.isPresenting) duel.update(dt); status = control.status; }
  if (renderer.xr.isPresenting) {
    if (host) commander.code = host.code;
    commander.update(dt, status);
    host?.send(dt, [duel.actors.places.data, duel.rubble.places.data], () => ({ ...status, head: commander.head }));
  } else {
    if (mode === 'start') { turned += dt * 3; spectator.camera !== 3 && spectator.choose(3); spectator.turned = turned; spectator.tilt = 30; spectator.distance = 230; }
    spectator.place(camera, status, dt, status.head);
    hidden.value = spectator.camera === 0 && status.phase !== 'over' ? duel.towers[status.standing].nodes.commander.part : -1;   // not the inside of one's own head
    if (mode !== 'here' || status.phase !== 'playing') spectator.glass = false;
    const on = glass.root.visible = !!spectator.glass, near = on ? 0.03 : 0.1;
    if (camera.near !== near) { camera.near = near; camera.updateProjectionMatrix(); }
    // In front of the eye, between the bars at the top and the orders below
    if (on) { glass.root.quaternion.copy(camera.quaternion); glass.root.position.set(0, 0.012, -0.09).applyQuaternion(camera.quaternion).add(camera.position); }
    glass.aim(dt, on);
    if (mode !== 'start') showPage(status);
  }
  (renderer.xr.isPresenting ? commander.glass : glass).render(renderer, duel.scene);
  camera.updateMatrixWorld(); at.setFromMatrixPosition(camera.matrixWorld); eye.value.set(at.x, at.y, -at.z);
  renderer.render(scene, camera);
}
renderer.setAnimationLoop(frame);
// For tests, and for looking under the hood in the browser's console
globalThis.game = { get duel() { return duel; }, get status() { return status; }, get host() { return host; }, control, commander, spectator, glass, renderer, frame };
