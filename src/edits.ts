// Applies manual bone edits to a pose document. Bundled into the web page as well, so it may only
// import types from pose.ts, which depends on node:fs.
import { releasedTargets, type TargetKey } from './chains.js';
import { nearestAngles } from './ik.js';
import { checkAngles } from './limits.js';
import type { Bone, Limits, Pose, Vec } from './pose.js';

export { releasedTargets, type TargetKey };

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

/**
 * The angles to store for a manual edit of `bone`: the representation nearest to `previous`, rounded
 * to three decimals, then checked against the limits and clamped when `clamp` is set. Every edited
 * angle goes through here, in this order, so the 3D view and the saved file always agree.
 */
export function editedAngles(
  bone: Bone,
  angles: Vec,
  previous: Vec,
  limits: Limits,
  clamp: boolean,
): Vec {
  // `|| 0` turns -0 into 0.
  const rounded = nearestAngles(angles, previous).map((a) => Math.round(a * 1000) / 1000 || 0) as Vec;
  const bones: Pose['bones'] = { [bone]: rounded };
  checkAngles(bones, limits, clamp);
  return bones[bone]!;
}

/** Degrees by which the edited, unclamped form of `angles` exceeds the limits, over all axes. */
function excess(bone: Bone, angles: Vec, previous: Vec, limits: Limits) {
  return checkAngles(
    { [bone]: editedAngles(bone, angles, previous, limits, false) },
    limits,
    false,
  ).reduce((sum, { value, bounds: [lo, hi] }) => sum + Math.max(lo - value, value - hi), 0);
}

/**
 * Branch reference for an IK-solved angle that a drag stores. `solved` is already fitted to the
 * limits; a twist far from the press angles can make the form nearest `previous` exceed them more,
 * which would warn falsely or, clamped, fold the limb. Then the fitted form is kept.
 */
export function solvedReference(bone: Bone, solved: Vec, previous: Vec, limits: Limits): Vec {
  return excess(bone, solved, solved, limits) < excess(bone, solved, previous, limits)
    ? solved
    : previous;
}
