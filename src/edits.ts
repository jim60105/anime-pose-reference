// Applies manual bone edits to a pose document. Bundled into the web page as well, so it may only
// import types from pose.ts, which depends on node:fs.
import { chains } from './ik.js';
import type { Pose } from './pose.js';

export type TargetKey = keyof typeof chains;

/** IK targets that exist and whose upper or middle chain bone is edited; the end bone does not count. */
export function releasedTargets(targets: Pose['ikTargets'], bones: Pose['bones']): TargetKey[] {
  if (!targets) return [];
  return (Object.keys(chains) as TargetKey[]).filter(
    (key) => targets[key] && chains[key].slice(0, 2).some((name) => bones[name] !== undefined),
  );
}

/**
 * Returns a copy of `raw` with `bones` merged in. Every other key keeps its value and position.
 * `pose` must be the resolved pose of the same source. When a target is released, `ikTargets` is
 * written as the resolved targets minus the released ones, because a child's `ikTargets` replaces
 * the inherited set as a whole.
 */
export function applyEdits(
  raw: Record<string, unknown>,
  pose: Pose,
  bones: Pose['bones'],
): Record<string, unknown> {
  const result: Record<string, unknown> = {
    ...raw,
    bones: { ...(raw.bones as Pose['bones'] | undefined), ...bones },
  };
  const released: string[] = releasedTargets(pose.ikTargets, bones);
  if (released.length)
    result.ikTargets = Object.fromEntries(
      Object.entries(pose.ikTargets ?? {}).filter(([key, value]) => value && !released.includes(key)),
    );
  // Cloned so callers can change the result without touching the inputs.
  return structuredClone(result);
}
