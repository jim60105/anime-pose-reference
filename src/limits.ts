import { MathUtils } from 'three';
import type { Bone, Limits, Pose, Vec } from './pose.js';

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

const axes = ['x', 'y', 'z'] as const;
// Map an angle into (-180, 180] without changing the rotation it describes.
const turn = (a: number) => a - 360 * Math.ceil((a - 180) / 360);

// Pick the XYZ angles of the same rotation that exceed the bounds least, so a solver's
// representation choice cannot trigger false warnings or clamp a reachable pose.
export function fitAngles(angles: Vec, bounds: Limits[Bone]): Vec {
  const [x, y, z] = angles;
  if (!bounds) return [x, y, z];
  const excess = (value: number, i: number) => {
    const range = bounds[axes[i]];
    return range ? Math.max(range[0] - value, value - range[1], 0) : 0;
  };
  // Per bounded axis take the full turn nearest the range; ties keep the earlier option.
  const wrap = (v: Vec, free: (a: number) => number) =>
    v.map((c, i) =>
      bounds[axes[i]]
        ? [c, c - 360, c + 360].reduce((best, a) => (excess(a, i) < excess(best, i) ? a : best))
        : free(c),
    ) as Vec;
  const total = (v: Vec) => v.reduce((sum, c, i) => sum + excess(c, i), 0);
  const first = wrap([x, y, z], (a) => a);
  // Rx(x) Ry(y) Rz(z) equals Rx(x + 180) Ry(180 - y) Rz(z + 180).
  const second = wrap([x + 180, 180 - y, z + 180], turn);
  const over = total(second);
  // Clamping only some axes of the alternative would keep its half turns on the free axes
  // and fold the limb, so a partially bounded bone switches only when that alternative is legal.
  const complete = axes.every((axis) => bounds[axis]);
  return over < total(first) && (complete || over === 0) ? second : first;
}
