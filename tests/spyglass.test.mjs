// Holding the spyglass to an eye, without a headset.
import test from 'node:test';
import assert from 'node:assert/strict';
import { GLASS, slide, looksInto } from '../view/spyglass.js';

const eyes = (x, y, z) => [{ x, y, z }, { x: x + 0.064, y, z }];
test('the glass stays in front of an eye that comes too close', () => {
  assert.equal(slide(eyes(0, 0, 0.2)), 0);
  for (const z of [0.05, 0, -0.1, -0.3]) assert.ok(Math.abs(slide(eyes(0, 0, z)) + z - GLASS.relief) < 1e-9, 'the glass ends at the wrong distance');
  assert.equal(slide(eyes(0.2, 0, 0)), 0, 'a tube beside the head is left alone');
});
test('the picture is drawn only for an eye that can see it', () => {
  assert.ok(looksInto(eyes(0, 0, GLASS.relief))); assert.ok(looksInto(eyes(-0.064, 0, 0.3)));
  assert.ok(!looksInto(eyes(0, 0, -0.6)), 'seen from the far end'); assert.ok(!looksInto(eyes(0, 0.5, 0.1)), 'hanging on the belt');
});
