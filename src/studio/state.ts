// Edit history of the studio page and how incoming AI updates meet it. Bundled into the web page and
// tested in Node, so it must not import the DOM or Three.js, and only types from pose.ts.
import { chains, releasedTargets } from '../chains.js';
import type { Bone, Pose, Vec } from '../pose.js';
import type { Current } from './protocol.js';

/** Manual bone edits; each value holds the complete three-axis angles. */
export type Edits = Pose['bones'];
/** `past` is oldest first; `future` holds the next redo step first. */
export type History = { edits: Edits; past: Edits[]; future: Edits[] };

export const emptyHistory: History = Object.freeze({
  edits: Object.freeze({}),
  past: Object.freeze([]) as unknown as Edits[],
  future: Object.freeze([]) as unknown as Edits[],
});

/** Adds one step; a new step always clears the redo steps. */
export function commit(history: History, edits: Edits): History {
  return { edits, past: [...history.past, history.edits], future: [] };
}

export function undo(history: History): History {
  if (!history.past.length) return history;
  return {
    edits: history.past[history.past.length - 1],
    past: history.past.slice(0, -1),
    future: [history.edits, ...history.future],
  };
}

export function redo(history: History): History {
  if (!history.future.length) return history;
  return {
    edits: history.future[0],
    past: [...history.past, history.edits],
    future: history.future.slice(1),
  };
}

export const isDirty = (history: History) => Object.keys(history.edits).length > 0;

/**
 * Maps every snapshot of a history. A snapshot object that appears more than once maps to one new
 * object, so data keyed by snapshot can follow undo and redo.
 */
export function mapHistory(history: History, change: (edits: Edits) => Edits): History {
  const done = new Map<Edits, Edits>();
  const map = (edits: Edits) => {
    let result = done.get(edits);
    if (!result) done.set(edits, (result = change(edits)));
    return result;
  };
  return { edits: map(history.edits), past: history.past.map(map), future: history.future.map(map) };
}

/** What a newly received current pose means for the pose being edited. */
export type Incoming = 'apply' | 'refresh' | 'conflict' | 'switch' | 'keep';

/** Rules in order, the first match wins; see the add-studio-save-controls design. */
export function classify(shown: Current | null, dirty: boolean, incoming: Current | null): Incoming {
  if (!shown) return 'apply';
  if (!incoming) return dirty ? 'keep' : 'apply';
  if (
    shown.path === incoming.path &&
    shown.version === incoming.version &&
    shown.modelKey === incoming.modelKey &&
    JSON.stringify(shown.limits) === JSON.stringify(incoming.limits) &&
    shown.clamp === incoming.clamp
  )
    return 'refresh';
  if (!dirty) return 'apply';
  return shown.path !== incoming.path ? 'switch' : 'conflict';
}

export type Basis = Pick<Current, 'pose' | 'presetBones'>;

const sameVec = (a: Vec | undefined, b: Vec | undefined) =>
  (a ?? [0, 0, 0]).every((v, i) => v === (b ?? [0, 0, 0])[i]);

/**
 * Edited bones that the update changed as well: the effective angle (hand preset, then explicit
 * bone) differs, or the bone belongs to the upper two of an IK target that the edits release and
 * that is new or moved in the update.
 */
export function overlaps(edits: Edits, before: Basis, after: Basis): Bone[] {
  const a: Edits = { ...before.presetBones, ...before.pose.bones };
  const b: Edits = { ...after.presetBones, ...after.pose.bones };
  const found = new Set<Bone>();
  for (const bone of Object.keys(edits) as Bone[]) if (!sameVec(a[bone], b[bone])) found.add(bone);
  const old = before.pose.ikTargets ?? {};
  for (const key of releasedTargets(after.pose.ikTargets, edits)) {
    if (JSON.stringify(old[key]) === JSON.stringify(after.pose.ikTargets![key])) continue;
    for (const bone of chains[key].slice(0, 2)) if (edits[bone]) found.add(bone);
  }
  return (Object.keys(edits) as Bone[]).filter((bone) => found.has(bone));
}
