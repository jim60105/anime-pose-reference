import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classify,
  commit,
  emptyHistory,
  mapHistory,
  overlaps,
  redo,
  undo,
} from '../dist/studio/state.js';

// ---- Update classification ------------------------------------------------------------------

const current = (fields = {}) => ({
  runId: 'r1',
  poseId: 'pose',
  path: '/tmp/a.json',
  version: 'v1',
  sheet: null,
  model: 'studio.vrm',
  pose: { schemaVersion: '1.0', id: 'pose', bones: {} },
  presetBones: {},
  limits: { head: { x: [-10, 10] } },
  clamp: false,
  modelKey: 'm1',
  ...fields,
});

test('classify: each rule, in order', () => {
  const shown = current();
  // 1. Nothing shown yet: always apply, even with edits or without a pose.
  assert.equal(classify(null, false, shown), 'apply');
  assert.equal(classify(null, true, null), 'apply');
  // 2. No incoming pose: keep the edits, else follow.
  assert.equal(classify(shown, true, null), 'keep');
  assert.equal(classify(shown, false, null), 'apply');
  // 3. Same file, version, model, limits and clamp: refresh, with or without edits.
  const again = current({ runId: 'r2', sheet: { runId: 'r2', version: 'v1' } });
  assert.equal(classify(shown, true, again), 'refresh');
  assert.equal(classify(shown, false, again), 'refresh');
  // Limits are compared by content.
  assert.equal(classify(shown, true, current({ limits: { head: { x: [-10, 10] } } })), 'refresh');
  // 4. Anything else without edits: apply.
  for (const change of [
    { version: 'v2' },
    { modelKey: 'm2' },
    { modelKey: null },
    { limits: { head: { x: [-5, 5] } } },
    { clamp: true },
    { path: '/tmp/b.json' },
  ]) {
    assert.equal(classify(shown, false, current(change)), 'apply', JSON.stringify(change));
    // 5. With edits: another path is a switch, the same path a conflict.
    assert.equal(
      classify(shown, true, current(change)),
      change.path ? 'switch' : 'conflict',
      JSON.stringify(change),
    );
  }
  // A different path wins over any other difference.
  assert.equal(classify(shown, true, current({ path: '/tmp/b.json', version: 'v1' })), 'switch');
  assert.equal(classify(shown, true, current({ path: '/tmp/b.json', version: 'v9' })), 'switch');
});

// ---- Bones both sides changed ----------------------------------------------------------------

const basis = (pose, presetBones = {}) => ({
  pose: { schemaVersion: '1.0', id: 'pose', bones: {}, ...pose },
  presetBones,
});
const wrist = { relativeTo: 'hips', offset: [0.2, 0.1, 0.1], poleDirection: [1, 0, -1] };

test('overlaps: plain bones', () => {
  const before = basis({ bones: { head: [0, 5, 0], spine: [2, 0, 0] } });
  const after = basis({ bones: { head: [0, 9, 0], spine: [4, 0, 0], neck: [0, 0, 0] } });
  // Head is edited and changed; neck is edited but only went from omitted to an explicit zero;
  // spine changed but the user did not touch it.
  const edits = { head: [10, 0, 0], neck: [1, 0, 0], leftUpperArm: [0, 0, -60] };
  assert.deepEqual(overlaps(edits, before, after), ['head']);
  assert.deepEqual(overlaps({}, before, after), []);
  assert.deepEqual(overlaps(edits, before, before), []);
});

test('overlaps: hand preset changes count like explicit bones', () => {
  const fist = { leftIndexProximal: [0, 0, -80], leftIndexDistal: [0, 0, -60] };
  const open = { leftIndexProximal: [0, 0, -5], leftIndexDistal: [0, 0, -60] };
  const before = basis({ handPreset: { left: 'fist' } }, fist);
  const after = basis({ handPreset: { left: 'open' } }, open);
  const edits = { leftIndexProximal: [0, 0, -40], leftIndexDistal: [0, 0, -30] };
  assert.deepEqual(overlaps(edits, before, after), ['leftIndexProximal']);
  // An explicit bone in the pose takes precedence over the preset on both sides.
  const pinned = (preset, pose) => basis({ bones: { leftIndexProximal: [0, 0, -20] }, ...pose }, preset);
  assert.deepEqual(overlaps(edits, pinned(fist), pinned(open)), []);
});

test('overlaps: an IK target that appears or moves lists the edited limb bones', () => {
  const before = basis({});
  const added = basis({ ikTargets: { leftWrist: wrist } });
  const edits = { leftUpperArm: [0, 0, -60], leftHand: [0, 10, 0], head: [0, 5, 0] };
  assert.deepEqual(overlaps(edits, before, added), ['leftUpperArm']);
  // Only the upper two bones release a target; editing the hand alone keeps it.
  assert.deepEqual(overlaps({ leftHand: [0, 10, 0] }, before, added), []);
  // A target that stays the same is no change.
  assert.deepEqual(overlaps(edits, added, added), []);
  // A moved target counts too.
  const moved = basis({ ikTargets: { leftWrist: { ...wrist, offset: [0.25, 0.1, 0.1] } } });
  assert.deepEqual(overlaps({ leftLowerArm: [0, -30, 0] }, added, moved), ['leftLowerArm']);
  // A removed target releases nothing new.
  assert.deepEqual(overlaps(edits, added, before), []);
});

test('mapHistory maps every snapshot once and keeps the structure', () => {
  const a = { head: [1, 0, 0] };
  const b = { head: [2, 0, 0] };
  const steps = undo(commit(commit(emptyHistory, a), b));
  let calls = 0;
  const mapped = mapHistory(steps, (edits) => {
    calls++;
    return Object.fromEntries(Object.entries(edits).map(([k, v]) => [k, v.map((x) => x * 10)]));
  });
  assert.deepEqual(mapped, { edits: { head: [10, 0, 0] }, past: [{}], future: [{ head: [20, 0, 0] }] });
  assert.equal(calls, 3);
  // Redo still hands out the mapped snapshot objects.
  assert.equal(redo(mapped).edits, mapped.future[0]);
  assert.deepEqual(steps, { edits: a, past: [{}], future: [b] });
  // One snapshot object appearing twice maps to one object.
  const shared = { edits: a, past: [a], future: [] };
  const once = mapHistory(shared, (edits) => ({ ...edits }));
  assert.equal(once.edits, once.past[0]);
});
