// Telling a fist from other hands, without a headset.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { isFist } from '../view/hand.js';

/** Fingertips this many times as far from the wrist as their knuckles, from the index finger to the little one. */
const hand = (...far) => name => new THREE.Vector3(0, 0, name === 'wrist' ? 0 : name.endsWith('-tip') ? 0.09 * far[['index', 'middle', 'ring', 'pinky'].indexOf(name.split('-')[0])] : 0.09);
test('only a closed hand is a fist', () => {
  assert.ok(isFist(hand(0.71, 0.68, 0.75, 0.81))); assert.ok(isFist(hand(1.07, 1.01, 1.05, 1.1)), 'around the spyglass');
  assert.ok(!isFist(hand(1.84, 1.98, 1.98, 1.83)), 'relaxed'); assert.ok(!isFist(hand(1.39, 0.9, 0.9, 0.9)), 'pinching'); assert.ok(!isFist(hand(1.84, 0.89, 0.76, 0.74)), 'pointing');
});
test('a fist holds until two fingers have opened', () => {
  assert.ok(isFist(hand(1.8, 0.8, 0.8, 0.8), true)); assert.ok(isFist(hand(1.2, 1.2, 1.2, 1.2), true)); assert.ok(!isFist(hand(1.8, 1.8, 0.8, 0.8), true));
});
