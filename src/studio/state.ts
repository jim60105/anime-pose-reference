// Edit history of the studio page. Bundled into the web page and tested in Node, so it must not import
// the DOM or Three.js, and only types from pose.ts.
import type { Pose } from '../pose.js';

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
