import test from 'node:test';
import assert from 'node:assert/strict';
import { Object3D, Vector3 } from 'three';
import { editedAngles } from '../dist/edits.js';
import {
  applyIK,
  diagnostics,
  localAngles,
  localRotation,
  nearestAngles,
  solveTwoBone,
} from '../dist/ik.js';
import { fitAngles } from '../dist/limits.js';
import { loadLimits } from '../dist/pose.js';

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

test('equivalent angles fit joint limits without changing the rotation', () => {
  // mulberry32 keeps the sampled cases identical across runs.
  let seed = 0x5eed;
  const random = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const axes = ['x', 'y', 'z'];
  const excess = (angles, bounds) =>
    angles.reduce((sum, a, i) => {
      const range = bounds[axes[i]];
      return sum + (range ? Math.max(range[0] - a, a - range[1], 0) : 0);
    }, 0);
  const same = (a, b, legacy) =>
    assert.ok(
      Math.abs(localRotation(a, legacy).dot(localRotation(b, legacy))) >= 1 - 1e-12,
      `${a} vs ${b}`,
    );
  const limits = loadLimits();
  const narrow = { x: [-10, 10], y: [-30, 30], z: [-10, 10] };
  const sets = [
    ...['leftLowerArm', 'rightLowerArm', 'leftUpperLeg', 'leftLowerLeg', 'leftHand'].map(
      (b) => limits[b],
    ),
    { y: [-150, 5] },
    { x: [0, 120] },
    narrow,
  ];
  let fixed = 0;
  for (const legacy of [false, true])
    for (const bounds of sets)
      for (let n = 0; n < 1000; n++) {
        const inside = n % 2 === 0;
        const input = axes.map((axis) => {
          const [lo, hi] = (inside && bounds[axis]) || [-180, 180];
          return lo + random() * (hi - lo);
        });
        const solved = localAngles(localRotation(input, legacy), legacy);
        const fitted = fitAngles(solved, bounds);
        same(fitted, solved, legacy);
        const before = excess(solved, bounds),
          after = excess(fitted, bounds);
        assert.ok(after <= before + 1e-9);
        if (before === 0) assert.deepEqual(fitted, solved);
        if (after < before) fixed++;
        if (axes.every((axis) => bounds[axis])) {
          if (inside) assert.ok(after <= 1e-9, `${input} -> ${fitted}`);
        } else if (after > 0)
          // A partially bounded bone keeps the solved free axes unless the alternative is legal.
          axes.forEach((axis, i) => bounds[axis] || assert.equal(fitted[i], solved[i]));
        for (const [i, axis] of axes.entries())
          if (!bounds[axis]) assert.ok(fitted[i] > -180 && fitted[i] <= 180);
      }
  assert.ok(fixed > 0);
  const elbow = [0, -120, -4];
  for (const legacy of [false, true]) {
    const solved = localAngles(localRotation(elbow, legacy), legacy);
    assert.ok(excess(solved, limits.leftLowerArm) > 0);
    assert.deepEqual(fitAngles(solved, undefined), solved);
    for (const bounds of [limits.leftLowerArm, narrow]) {
      const fitted = fitAngles(solved, bounds);
      fitted.forEach((a, i) => assert.ok(Math.abs(a - elbow[i]) < 1e-9, `${fitted}`));
    }
    assert.ok(Math.abs(excess(fitAngles(solved, narrow), narrow) - 90) < 1e-9);
  }
  // Equal excess keeps the solved angles; a partial bound never folds a clamped knee.
  assert.deepEqual(fitAngles([90, 0, 90], { x: [0, 0] }), [90, 0, 90]);
  assert.deepEqual(fitAngles([160, 0, 0], { x: [0, 120] }), [160, 0, 0]);
  const legal = fitAngles([-160, 0, 0], { x: [0, 120] });
  same(legal, [-160, 0, 0], false);
  assert.equal(excess(legal, { x: [0, 120] }), 0);
});

test('edited angles stay on the branch nearest to the previous value', () => {
  let seed = 0xa11e;
  const random = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const uniform = (lo, hi) => lo + random() * (hi - lo);
  const same = (a, b, legacy) =>
    assert.ok(
      Math.abs(localRotation(a, legacy).dot(localRotation(b, legacy))) >= 1 - 1e-12,
      `${a} vs ${b}`,
    );
  const close = (a, b, tolerance, label) =>
    a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) <= tolerance, `${label}: ${a} vs ${b}`));
  const limits = loadLimits();
  let wide = 0;
  for (const legacy of [false, true])
    for (let n = 0; n < 10000; n++) {
      // Y avoids the singular band here; exact ±90 is covered below.
      let y = uniform(-179, 179);
      if (Math.abs(Math.abs(y) - 90) < 1) y += 2;
      // Every third sample sits next to ±180 on X or Z to cross the wrap-around.
      const edge = () => (random() < 0.5 ? -1 : 1) * uniform(178, 180);
      const input = [
        n % 3 === 0 ? edge() : uniform(-180, 180),
        y,
        n % 3 === 1 ? edge() : uniform(-180, 180),
      ];
      const solved = localAngles(localRotation(input, legacy), legacy);
      // Same rotation, and the original branch comes back even when |Y| > 90.
      const back = nearestAngles(solved, input);
      same(back, solved, legacy);
      close(back, input, 1e-6, 'recover');
      if (Math.abs(y) > 90) wide++;
      // A small step from `input` never jumps by a full turn or to the other branch.
      const step = input.map((a) => a + uniform(-2, 2));
      const moved = nearestAngles(localAngles(localRotation(step, legacy), legacy), input);
      close(moved, step, 1e-6, 'step');
    }
  assert.ok(wide > 5000);

  // At Y = ±90 only x ± z is defined; the split stays next to the previous X and Z.
  for (const legacy of [false, true])
    for (const previous of [
      [0, -90, -4],
      [12, 90, 30],
      [-170, 90, 175],
    ]) {
      const solved = localAngles(localRotation(previous, legacy), legacy);
      close(nearestAngles(solved, previous), previous, 1e-6, 'lock');
      const turned = [previous[0] + 3, previous[1], previous[2] - 1];
      const result = nearestAngles(localAngles(localRotation(turned, legacy), legacy), previous);
      same(result, turned, legacy);
      close(result, previous, 3, 'lock step');
      for (const clamp of [false, true]) {
        const edited = editedAngles('neck', solved, previous, limits, clamp);
        close(edited, previous, 1e-3, `lock edited ${clamp}`);
      }
    }

  // The elbow from the design keeps its angles; clamping has nothing to cut.
  const elbow = [0, -120, -4];
  for (const legacy of [false, true]) {
    const solved = localAngles(localRotation(elbow, legacy), legacy);
    assert.ok(Math.abs(solved[1] + 60) < 1e-6, `${solved}`);
    for (const clamp of [false, true])
      assert.deepEqual(editedAngles('leftLowerArm', solved, elbow, limits, clamp), elbow);
  }

  // Composition with fitAngles: starting from fitted IK angles, a small rotation keeps the fitted
  // branch, so no false warning appears and clamping does not jump.
  for (const legacy of [false, true]) {
    const solved = localAngles(localRotation(elbow, legacy), legacy);
    const fitted = fitAngles(solved, limits.leftLowerArm);
    assert.deepEqual(editedAngles('leftLowerArm', fitted, fitted, limits, true), elbow);
    const turned = localAngles(localRotation([1, -121.5, -3], legacy), legacy);
    const edited = editedAngles('leftLowerArm', turned, fitted, limits, true);
    close(edited, [1, -121.5, -3], 1e-3, 'fitted step');
    // Inside the limits, so clamping changed nothing.
    assert.deepEqual(editedAngles('leftLowerArm', turned, fitted, limits, false), edited);
  }

  // Clamping cuts the stored value; rounding keeps three decimals and never yields -0.
  assert.deepEqual(editedAngles('head', [0, 100, 0], [0, 80, 0], limits, true), [0, 85, 0]);
  assert.deepEqual(editedAngles('head', [0, 100, 0], [0, 80, 0], limits, false), [0, 100, 0]);
  assert.deepEqual(editedAngles('head', [-0.0001, 1.23456, 0], [0, 0, 0], limits, false), [0, 1.235, 0]);
  assert.ok(!Object.is(editedAngles('head', [-0.0001, 0, 0], [0, 0, 0], limits, false)[0], -0));
});
