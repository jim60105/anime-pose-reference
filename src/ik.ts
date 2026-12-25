import { Euler, MathUtils, Matrix4, Object3D, Quaternion, Vector3 } from 'three';
import { chains } from './chains.js';
import type { Bone, Pose, Vec } from './pose.js';

export { chains };
const eps = 1e-8;
export type ChainKey = keyof typeof chains;
type Key = ChainKey;
export type Axis = 'x' | 'y' | 'z';
const axisIndex = { x: 0, y: 1, z: 2 } as const;
const position = (node: Object3D) => node.getWorldPosition(new Vector3());
const rotation = (node: Object3D) => node.getWorldQuaternion(new Quaternion());
const magnitude = (v: Vector3) => Math.hypot(v.x, v.y, v.z);
function leastAligned({ x, y, z }: Vector3) {
  const min = Math.min(Math.abs(x), Math.abs(y), Math.abs(z));
  return min === Math.abs(x)
    ? new Vector3(1, 0, 0)
    : min === Math.abs(y)
      ? new Vector3(0, 1, 0)
      : new Vector3(0, 0, 1);
}

export function solveTwoBone(
  A: Vector3,
  B: Vector3,
  C: Vector3,
  target: Vector3,
  pole: Vector3,
  key: Key,
) {
  const upper = B.clone().sub(A);
  const a = upper.length(),
    b = C.distanceTo(B);
  if (a <= eps || b <= eps) throw Error(`${key}: ${chains[key][a <= eps ? 0 : 1]} 骨段過短`);
  const u = target.clone().sub(A);
  const d = magnitude(u);
  if (!Number.isFinite(d)) throw Error(`${key}: 目標距離超出數值範圍`);
  const r = MathUtils.clamp(d, Math.abs(a - b), a + b);
  if (d <= eps) {
    u.copy(C).sub(A);
    if (u.length() <= eps) u.copy(upper);
    u.normalize();
  } else u.divideScalar(d);
  const v = pole.clone().projectOnPlane(u);
  if (v.length() <= eps) v.copy(upper).projectOnPlane(u);
  if (v.length() <= eps) v.copy(leastAligned(u)).projectOnPlane(u);
  v.normalize();
  const x = r <= eps ? 0 : ((a - b) * (a + b) + r * r) / (2 * r);
  const middle = A.clone()
    .addScaledVector(u, x)
    .addScaledVector(v, Math.sqrt(Math.max(0, a * a - x * x)));
  return { middle, end: A.clone().addScaledVector(u, r), lengthsM: [a, b], reachable: d === r };
}

function swing(node: Object3D, child: Object3D, to: Vector3) {
  const origin = position(node);
  const from = position(child).sub(origin).normalize();
  const direction = to.clone().sub(origin).normalize();
  const axis = new Vector3().crossVectors(from, direction);
  const sine = axis.length(),
    cosine = from.dot(direction);
  if (sine <= Number.EPSILON) {
    if (cosine >= 0) return;
    axis.crossVectors(leastAligned(from), from);
  }
  const delta = new Quaternion().setFromAxisAngle(axis.normalize(), Math.atan2(sine, cosine));
  const world = delta.multiply(rotation(node));
  if (node.parent) world.premultiply(rotation(node.parent).invert());
  node.quaternion.copy(world.normalize());
  node.updateMatrixWorld(true);
}

// VRM 0.x uses the opposite rest-facing axis. This conversion is its own inverse.
function convert(q: Quaternion, legacy: boolean) {
  if (legacy) {
    q.x *= -1;
    q.z *= -1;
  }
  return q;
}
export function localRotation(angles: Vec, legacy: boolean) {
  const [x, y, z] = angles.map(MathUtils.degToRad);
  return convert(new Quaternion().setFromEuler(new Euler(x, y, z, 'XYZ')), legacy);
}
export function localAngles(q: Quaternion, legacy: boolean): Vec {
  // Avoid Three's early gimbal-lock branch: replay needs the Z rotation near ±90°.
  const m = new Matrix4().makeRotationFromQuaternion(convert(q.clone(), legacy)).elements;
  const c = Math.hypot(m[0], m[4]);
  const z = c > 1e-12 ? Math.atan2(-m[4], m[0]) : 0;
  // Undo the chosen Z before extracting X so cancellation cannot decouple the two angles.
  const cos = Math.cos(z),
    sin = Math.sin(z);
  const x = Math.atan2(m[6] * cos + m[2] * sin, m[5] * cos + m[1] * sin);
  return [x, Math.atan2(m[8], c), z].map(MathUtils.radToDeg) as Vec;
}

/**
 * Picks the XYZ angles of the same rotation nearest to `previous`, so small edits never jump to the
 * other representation or by a full turn. Rx(x) Ry(y) Rz(z) equals Rx(x + 180) Ry(180 - y) Rz(z + 180);
 * each axis of both options is moved by whole turns towards `previous`, then the smaller total
 * absolute difference wins and ties keep the first option.
 */
export function nearestAngles(angles: Vec, previous: Vec): Vec {
  const wrap = (a: number) => a - 360 * Math.round(a / 360);
  const near = (v: Vec): Vec => {
    const [x, y, z] = v.map((a, i) => previous[i] + wrap(a - previous[i]));
    // At Y = ±90 only x + sign(y)·z is determined (localAngles then reports z = 0), so the
    // change of that sum is split evenly to stay next to the previous x and z.
    if (Math.abs(Math.cos(MathUtils.degToRad(y))) >= 1e-6) return [x, y, z];
    const s = Math.sign(Math.sin(MathUtils.degToRad(y)));
    const d = wrap(x + s * z - (previous[0] + s * previous[2]));
    return [previous[0] + d / 2, y, previous[2] + (s * d) / 2];
  };
  const [x, y, z] = angles;
  const first = near([x, y, z]);
  const second = near([x + 180, 180 - y, z + 180]);
  const cost = (v: Vec) => v.reduce((sum, a, i) => sum + Math.abs(a - previous[i]), 0);
  return cost(second) < cost(first) ? second : first;
}

/**
 * Moves `target` into the reach of a two-bone limb rooted at `root` without changing its `axis`
 * coordinate: the distance within the plane normal to `axis` is limited so that the full distance
 * stays between |a - b| and a + b. A zero in-plane offset takes the first of the other two axes.
 */
export function clampToPlane(
  root: Vector3,
  [a, b]: [number, number],
  target: Vector3,
  axis: Axis,
): Vector3 {
  const i = axisIndex[axis];
  const k = target.getComponent(i) - root.getComponent(i);
  const planar = target.clone().sub(root).setComponent(i, 0);
  const min = Math.sqrt(Math.max(0, (a - b) ** 2 - k * k));
  const max = Math.sqrt(Math.max(0, (a + b) ** 2 - k * k));
  const length = planar.length();
  if (length <= eps) planar.set(0, 0, 0).setComponent(i === 0 ? 1 : 0, 1);
  else planar.divideScalar(length);
  return root
    .clone()
    .addScaledVector(planar, MathUtils.clamp(length, min, max))
    .setComponent(i, target.getComponent(i));
}

/**
 * Unit direction in which the middle joint bends: the part of `middle - root` perpendicular to
 * `end - root`. Null for a limb that is straight within 1 cm or whose end sits on its root.
 */
export function bendDirection(root: Vector3, middle: Vector3, end: Vector3): Vector3 | null {
  const line = end.clone().sub(root);
  if (line.length() <= eps) return null;
  const side = middle.clone().sub(root).projectOnPlane(line.normalize());
  return side.length() < 0.01 ? null : side.normalize();
}

/** The IK target relative to `reference` (the hips) that places the limb end at world `point`. */
export function targetFromWorld(
  reference: Object3D,
  point: Vector3,
  pole: Vector3,
  legacy: boolean,
): NonNullable<NonNullable<Pose['ikTargets']>[ChainKey]> {
  // Inverts the conversion in applyIK, including the VRM 0.x rest-facing flip.
  const q = rotation(reference);
  if (legacy) q.multiply(new Quaternion(0, 1, 0, 0));
  q.invert();
  return {
    relativeTo: 'hips',
    offset: point.clone().sub(position(reference)).applyQuaternion(q).toArray() as Vec,
    poleDirection: pole.clone().applyQuaternion(q).toArray() as Vec,
  };
}

type Measurement = { key: Key; target: Vector3; lengthsM: number[]; reachable: boolean };
export function applyIK(
  targets: NonNullable<Pose['ikTargets']>,
  lookup: (name: Bone) => Object3D | null,
  legacy: boolean,
) {
  const pending = [];
  for (const key of Object.keys(chains) as Key[]) {
    const t = targets[key];
    if (!t) continue;
    function requireNode(name: Bone) {
      const node = lookup(name);
      if (!node) throw Error(`${key}: 缺少 ${name}`);
      return node;
    }
    const reference = requireNode(t.relativeTo);
    const q = rotation(reference);
    if (legacy) q.multiply(new Quaternion(0, 1, 0, 0));
    // Bound the intermediate cross products in quaternion rotation.
    const size = Math.max(1, ...t.offset.map(Math.abs));
    const target = new Vector3(...t.offset)
      .divideScalar(size)
      .applyQuaternion(q)
      .multiplyScalar(size)
      .add(position(reference));
    const scale = Math.max(...t.poleDirection.map(Math.abs));
    const [x, y, z] = t.poleDirection;
    const pole = new Vector3(x / scale, y / scale, z / scale).normalize().applyQuaternion(q);
    const [upper, lower, tip] = chains[key].map(requireNode);
    const solution = solveTwoBone(position(upper), position(lower), position(tip), target, pole, key);
    pending.push({ key, target, upper, lower, tip, solution });
  }
  const bones: Pose['bones'] = {};
  const measurements: Measurement[] = [];
  for (const { key, target, upper, lower, tip, solution } of pending) {
    const { middle, end, lengthsM, reachable } = solution;
    swing(upper, lower, middle);
    swing(lower, tip, end);
    bones[chains[key][0]] = localAngles(upper.quaternion, legacy);
    bones[chains[key][1]] = localAngles(lower.quaternion, legacy);
    measurements.push({ key, target, lengthsM, reachable });
  }
  return { bones, measurements };
}

export function diagnostics(
  measurements: Measurement[],
  joints: Partial<Record<Bone, Vec>>,
  shift: number,
) {
  return Object.fromEntries(
    measurements.map(({ key, target, lengthsM, reachable }) => {
      const tip = chains[key][2];
      const actualM = joints[tip];
      if (!actualM) throw Error(`${key}: 缺少 ${tip}`);
      const targetM = [target.x, target.y + shift, target.z];
      const errorM = magnitude(new Vector3(...actualM).sub(new Vector3(...targetM)));
      if (!Number.isFinite(errorM)) throw Error(`${key}: 誤差超出數值範圍`);
      return [key, { lengthsM, reachable, targetM, actualM, errorM }];
    }),
  );
}
