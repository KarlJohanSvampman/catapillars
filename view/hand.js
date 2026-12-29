// A bare hand seen by the headset: a steel glove drawn over its joints, and whether it is closed.
// Joints are in room space, by the names WebXR gives them.
import * as THREE from 'three';

const FINGERS = ['index-finger', 'middle-finger', 'ring-finger', 'pinky-finger'], PARTS = ['phalanx-proximal', 'phalanx-intermediate', 'phalanx-distal', 'tip'];
const BONES = [...FINGERS.flatMap(f => [0, 1, 2].map(i => [`${f}-${PARTS[i]}`, `${f}-${PARTS[i + 1]}`])),
  ['thumb-metacarpal', 'thumb-phalanx-proximal'], ['thumb-phalanx-proximal', 'thumb-phalanx-distal'], ['thumb-phalanx-distal', 'thumb-tip']];
const KNUCKLE = f => `${f}-phalanx-proximal`, STEEL = new THREE.Color(0xb9c2c9), GLOW = new THREE.Color(0xffd23f);
// How far a fingertip is from the wrist, compared with its knuckle. A stretched finger is near 1.9, a pinching one near 1.3.
const SHUT = 1.12, OPEN = 1.3;

/** at(name) gives a joint's place. A hand is a fist when all four fingers are folded, and stops being one when two have opened. */
export function isFist(at, was = false) {
  const wrist = at('wrist'), far = FINGERS.map(f => at(`${f}-tip`).distanceTo(wrist) / at(KNUCKLE(f)).distanceTo(wrist));
  return was ? far.filter(x => x > OPEN).length < 2 : far.every(x => x < SHUT);
}

const a = new THREE.Vector3(), b = new THREE.Vector3(), x = new THREE.Vector3(), y = new THREE.Vector3(), z = new THREE.Vector3(), m = new THREE.Matrix4(), size = new THREE.Vector3();

export class HandView {
  constructor() {
    const box = new THREE.BoxGeometry(1, 1, 1), n = BONES.length + 1;
    this.glove = new THREE.InstancedMesh(box, new THREE.MeshBasicMaterial({ color: STEEL }), n);
    this.line = new THREE.InstancedMesh(box, new THREE.MeshBasicMaterial({ color: 0x221c24, side: THREE.BackSide }), n);
    this.root = new THREE.Group(); this.root.add(this.glove, this.line); this.root.visible = false;
    for (const o of this.root.children) o.frustumCulled = false;
  }
  /** One box from a to b. across: roughly the way its width goes. */
  put(i, from, to, across, wide, thick) {
    z.subVectors(to, from); const long = z.length() || 0.001; z.divideScalar(long);
    y.crossVectors(z, across).normalize(); x.crossVectors(y, z);
    [[this.glove, 0], [this.line, 0.006]].forEach(([mesh, more]) => {
      m.makeBasis(x, y, z).scale(size.set(wide + more, thick + more, long + more)).setPosition((from.x + to.x) / 2, (from.y + to.y) / 2, (from.z + to.z) / 2);
      mesh.setMatrixAt(i, m);
    });
  }
  /** glow from 0 to 1: bare hands can't feel a buzz, so they light up instead. */
  show(at, glow) {
    const across = new THREE.Vector3().subVectors(at(KNUCKLE('pinky-finger')), at(KNUCKLE('index-finger'))), width = across.length();
    BONES.forEach(([from, to], i) => this.put(i, at(from), at(to), across, 0.019, 0.019));
    const palm = a.addVectors(at(KNUCKLE('index-finger')), at(KNUCKLE('pinky-finger'))).multiplyScalar(0.5);
    this.put(BONES.length, at('wrist'), b.copy(palm), across, width + 0.02, 0.028);
    this.glove.instanceMatrix.needsUpdate = this.line.instanceMatrix.needsUpdate = true;
    this.glove.material.color.lerpColors(STEEL, GLOW, Math.min(1, glow));
  }
}
