import test from 'node:test';
import assert from 'node:assert/strict';
import { commit, emptyHistory, isDirty, redo, undo } from '../dist/studio/state.js';

test('edit history: undo, redo and new steps', () => {
  const head = { head: [0, 20, 0] };
  const arm = { ...head, leftUpperArm: [0, 0, 40] };
  assert.equal(isDirty(emptyHistory), false);
  // Undo and redo on an empty history return the same state.
  assert.equal(undo(emptyHistory), emptyHistory);
  assert.equal(redo(emptyHistory), emptyHistory);

  const one = commit(emptyHistory, head);
  const two = commit(one, arm);
  assert.deepEqual(two, { edits: arm, past: [{}, head], future: [] });
  assert.equal(isDirty(two), true);

  const back = undo(two);
  assert.deepEqual(back, { edits: head, past: [{}], future: [arm] });
  const empty = undo(back);
  assert.deepEqual(empty, { edits: {}, past: [], future: [head, arm] });
  assert.equal(isDirty(empty), false);
  assert.equal(undo(empty), empty);

  const again = redo(redo(empty));
  assert.deepEqual(again, two);
  // Redo returns the very same snapshots, so callers can key data by them.
  assert.equal(again.edits, arm);
  assert.equal(redo(again), again);

  // A new step clears the redo steps.
  const other = { leftLowerArm: [0, -30, 0] };
  const branched = commit(back, other);
  assert.deepEqual(branched, { edits: other, past: [{}, head], future: [] });

  // Nothing was mutated along the way.
  assert.deepEqual(emptyHistory, { edits: {}, past: [], future: [] });
  assert.deepEqual(two, { edits: arm, past: [{}, head], future: [] });
  assert.deepEqual(head, { head: [0, 20, 0] });
});
