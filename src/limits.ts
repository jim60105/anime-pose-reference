import { MathUtils } from 'three';
import type { Bone, Limits, Pose } from './pose.js';

export function checkAngles(bones: Pose['bones'], limits: Limits, clamp: boolean) {
  const warnings = [];
  for (const [bone, angles] of Object.entries(bones)) {
    for (const [i, axis] of (['x', 'y', 'z'] as const).entries()) {
      const bounds = limits[bone as Bone]?.[axis];
      if (!bounds) continue;
      const value = angles[i],
        safe = MathUtils.clamp(value, ...bounds);
      if (value !== safe) {
        warnings.push({ bone, axis, value, bounds, clamped: clamp });
        if (clamp) angles[i] = safe;
      }
    }
  }
  return warnings;
}
