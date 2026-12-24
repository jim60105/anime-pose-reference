import test from 'node:test';
import assert from 'node:assert/strict';
import { Object3D, Vector3 } from 'three';
import { applyIK, diagnostics, localAngles, localRotation, solveTwoBone } from '../dist/ik.js';

const point = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);
const near = (a, b) => assert.ok(a.distanceTo(b) <= 0.0001, `${a.toArray()} vs ${b.toArray()}`);
function rig(a = 2, b = 2) {
  const chest = new Object3D(),
    leftUpperArm = new Object3D(),
    leftLowerArm = new Object3D(),
    leftHand = new Object3D();
  chest.add(leftUpperArm);
  leftUpperArm.add(leftLowerArm);
  leftLowerArm.add(leftHand);
  leftLowerArm.position.x = a;
  leftHand.position.x = b;
  return { chest, leftUpperArm, leftLowerArm, leftHand };
}
function solve(nodes, offset, poleDirection = [0, 1, 0], legacy = false) {
  const result = applyIK(
    { leftWrist: { relativeTo: 'chest', offset, poleDirection } },
    (name) => nodes[name],
    legacy,
  );
  for (const [name, angles] of Object.entries(result.bones)) {
    assert.ok(angles.every(Number.isFinite));
    nodes[name].quaternion.copy(localRotation(angles, legacy));
  }
  return result;
}
test('annulus, coincident target, parallel pole and antiparallel swing', () => {
  for (const [a, b, d, r] of [
    [1, 2, 0.3, 1],
    [2, 1, 0, 1],
    [2, 2, 0, 0],
    [2, 2, -4, -4],
    [2, 1, 8, 3],
    [2, 2, 2, 2],
  ]) {
    const nodes = rig(a, b);
    const result = solve(nodes, [d, 0, 0], [1, 0, 0]);
    assert.deepEqual(result, solve(rig(a, b), [d, 0, 0], [1, 0, 0]));
    assert.equal(result.measurements[0].reachable, d === r);
    const mid = nodes.leftLowerArm.getWorldPosition(point()),
      end = nodes.leftHand.getWorldPosition(point());
    near(end, point(r));
    assert.ok(Math.abs(mid.length() - a) < 1e-8 && Math.abs(mid.distanceTo(end) - b) < 1e-8);
    if (d === 2 || (d === 0 && a === b)) assert.ok(mid.y > 0);
  }
  const nodes = rig();
  const goal = point(-4, 0.0004).setLength(4);
  solve(nodes, goal.toArray());
  near(nodes.leftHand.getWorldPosition(point()), goal);
  const bent = solveTwoBone(point(), point(1, 0, 1), point(2), point(2), point(1), 'leftWrist');
  near(bent.middle, point(1, 0, 1));
});
test('missing reference, limb and collapsed segment identify the target', () => {
  for (const name of ['chest', 'leftUpperArm', 'leftLowerArm', 'leftHand']) {
    const nodes = rig();
    delete nodes[name];
    assert.throws(() => solve(nodes, [2, 0, 0]), new RegExp(`leftWrist.*${name}`));
  }
  assert.throws(() => solve(rig(0), [2, 0, 0]), /leftWrist.*leftUpperArm/);
  assert.throws(() => solve(rig(2, 1e-9), [2, 0, 0]), /leftWrist.*leftLowerArm/);
});
test('rotated chest, VRM 0.x rest axes and extreme poles', () => {
  for (const legacy of [false, true])
    for (const scale of [1e300, 1e-300]) {
      const nodes = rig();
      nodes.chest.rotation.y = Math.PI / 2 + (legacy ? Math.PI : 0);
      solve(nodes, [2, 0, 0], [0, scale, scale], legacy);
      near(nodes.leftHand.getWorldPosition(point()), point(0, 0, -2));
      near(nodes.leftLowerArm.getWorldPosition(point()), point(Math.sqrt(1.5), Math.sqrt(1.5), -1));
    }
});
test('XYZ retains nonzero roll near both singularities on two-meter links', () => {
  for (const legacy of [false, true])
    for (const y of [-90, -90 + 1e-10, -89.99, 89.99, 90 - 1e-10, 90]) {
      const nodes = rig();
      const q = localRotation([17, y, 64], legacy);
      nodes.leftUpperArm.quaternion.copy(q);
      const end = nodes.leftHand.getWorldPosition(point());
      nodes.leftUpperArm.quaternion.copy(localRotation(localAngles(q, legacy), legacy));
      near(nodes.leftHand.getWorldPosition(point()), end);
    }
});
test('diagnostics respect final constrained joints and retain finite large errors', () => {
  const { measurements } = solve(rig(), [2, 0, 0]);
  const actualM = [2, 4, 4];
  const { leftWrist } = diagnostics(measurements, { leftHand: actualM }, 1);
  assert.deepEqual(leftWrist, {
    actualM,
    targetM: [2, 1, 0],
    lengthsM: [2, 2],
    reachable: true,
    errorM: 5,
  });
  const far = solve(rig(), [1e200, 0, 0]);
  assert.equal(diagnostics(far.measurements, { leftHand: [4, 0, 0] }, 0).leftWrist.errorM, 1e200);
  const nodes = rig();
  nodes.chest.rotation.y = Math.PI;
  const rotated = solve(nodes, [1e308, 0, 0]);
  const report = diagnostics(rotated.measurements, { leftHand: [-4, 0, 0] }, 0).leftWrist;
  assert.equal(report.reachable, false);
  assert.ok(Math.abs(report.targetM[0] / 1e308 + 1) < 1e-14);
  assert.ok(Number.isFinite(report.errorM));
});
