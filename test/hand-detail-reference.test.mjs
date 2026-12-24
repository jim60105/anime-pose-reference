import test from 'node:test';
import assert from 'node:assert/strict';
import { handRect } from '../dist/reference.js';
import { checkHandDetails } from '../dist/backend.js';

function crop(points, w = 2048, h = 2048) {
  const joints = new Map(
    Object.entries(points).map(([name, [x, y, estimated = false]]) => [name, { x, y, estimated }]),
  );
  return handRect({ joints }, 'left', w, h);
}

test('hand bounds include estimated extrema, floor fractional pixels and clip all four edges', () => {
  const points = {
    leftHand: [2, 11.9],
    leftThumbMetacarpal: [2, 9.5],
    leftIndexTip: [20.5, 28.75, true],
    rightHand: [40, 40],
    leftLowerArm: [0, 0],
  };
  assert.deepEqual(crop(points), { side: 'left', x: 0, y: 1, width: 29, height: 36, scale: 4 });
  points.leftHand = [15.9, 1];
  points.leftThumbMetacarpal = [16, 1];
  assert.deepEqual(crop(points, 24, 32), {
    side: 'left',
    x: 7,
    y: 0,
    width: 17,
    height: 32,
    scale: 4,
  });
});

test('a hand requires its own wrist and a distinct measured finger root', () => {
  assert.equal(crop({ leftIndexProximal: [12, 10] }), 'missing-wrist');
  for (const fingers of [
    { leftIndexTip: [12, 10, true] },
    { leftIndexProximal: [12, 10, true] },
    { leftThumbProximal: [12, 10], rightIndexProximal: [12, 10] },
    { leftLittleProximal: [10, 10], leftLittleDistal: [14, 10] },
  ])
    assert.equal(crop({ leftHand: [10, 10], ...fingers }), 'insufficient-fingers');
});

test('the 1024 pixel limit applies to each axis after clipping', () => {
  const points = { leftHand: [0, 0], leftRingProximal: [1016, 1] };
  assert.equal(crop(points), 'too-large');
  assert.equal(crop(points, 1024).width, 1024);
  points.leftRingProximal = [1, 1016];
  assert.equal(crop(points), 'too-large');
  assert.equal(crop(points, 2048, 1024).height, 1024);
});

test('incomplete or contradictory hand results fail before publication', () => {
  const output = {
    images: { 'hand-left': 'png' },
    svgs: { 'hand-left': 'svg' },
    skippedHands: { right: 'missing-wrist' },
  };
  for (const change of [
    { skippedHands: undefined },
    { skippedHands: {} },
    { skippedHands: { right: 'encoding-error' } },
    { images: { 'hand-left': '' } },
    { svgs: {} },
    { images: { ...output.images, 'hand-right': 'png' } },
    { svgs: { ...output.svgs, 'hand-right': 'svg' } },
  ])
    assert.throws(() => checkHandDetails({ ...output, ...change }), /--hand-detail/);
});
