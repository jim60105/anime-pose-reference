// IK chains and the targets that manual edits release. Free of runtime imports, so the studio's pure
// state module can use it without pulling in Three.js; only types come from pose.ts.
import type { Pose } from './pose.js';

/** Upper, middle and end bone that each IK target drives. */
export const chains = {
  leftWrist: ['leftUpperArm', 'leftLowerArm', 'leftHand'],
  rightWrist: ['rightUpperArm', 'rightLowerArm', 'rightHand'],
  leftAnkle: ['leftUpperLeg', 'leftLowerLeg', 'leftFoot'],
  rightAnkle: ['rightUpperLeg', 'rightLowerLeg', 'rightFoot'],
} as const;

export type TargetKey = keyof typeof chains;

/** IK targets that exist and whose upper or middle chain bone is edited; the end bone does not count. */
export function releasedTargets(targets: Pose['ikTargets'], bones: Pose['bones']): TargetKey[] {
  if (!targets) return [];
  return (Object.keys(chains) as TargetKey[]).filter(
    (key) => targets[key] && chains[key].slice(0, 2).some((name) => bones[name] !== undefined),
  );
}
