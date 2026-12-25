import test from 'node:test';
import assert from 'node:assert/strict';
import { Object3D, Quaternion, Vector3 } from 'three';
import { editedAngles, solvedReference } from '../dist/edits.js';
import {
  applyIK,
  bendDirection,
  clampToPlane,
  diagnostics,
  localAngles,
  localRotation,
  nearestAngles,
  solveTwoBone,
  targetFromWorld,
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

test('plane-locked targets keep the third coordinate through applyIK', () => {
  let seed = 0xd2a6;
  const random = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const uniform = (lo, hi) => lo + random() * (hi - lo);
  const axes = ['x', 'y', 'z'];
  const world = (node) => node.getWorldPosition(new Vector3());
  const kinds = ['reach', 'far', 'near', 'zero', 'straight', 'hips'];
  const seen = new Set();
  let worst = 0;
  for (const legacy of [false, true])
    for (let n = 0; n < 6000; n++) {
      const kind = kinds[n % kinds.length];
      const axis = axes[Math.floor(n / kinds.length) % 3];
      const i = axes.indexOf(axis);
      // VRM 0.x models rest facing -Z; three-vrm turns their scene around Y.
      const scene = new Object3D();
      if (legacy) scene.rotation.y = Math.PI;
      const s = legacy ? -1 : 1;
      const add = (parent, x, y, z) => {
        const node = new Object3D();
        node.position.set(x * s, y, z * s);
        parent.add(node);
        return node;
      };
      const [a, b] = [uniform(0.2, 0.35), uniform(0.2, 0.35)];
      const hips = add(scene, uniform(-0.3, 0.3), uniform(0.6, 1.1), uniform(-0.3, 0.3));
      const upper = add(hips, 0.18, 0.4, 0.02);
      const lower = add(upper, a, 0, 0);
      const hand = add(lower, b, 0, 0);
      const spin = kind === 'hips' ? 170 : 20;
      hips.quaternion.copy(
        localRotation([uniform(-spin, spin), uniform(-spin, spin), uniform(-spin, spin)], legacy),
      );
      upper.quaternion.copy(
        localRotation([uniform(-90, 90), uniform(-90, 90), uniform(-90, 90)], legacy),
      );
      if (kind !== 'straight')
        lower.quaternion.copy(
          localRotation([uniform(-30, 30), uniform(-140, -5), uniform(-30, 30)], legacy),
        );
      scene.updateMatrixWorld(true);
      const root = world(upper);
      const start = world(hand);
      // The drag plane goes through the end; only the two in-plane coordinates move.
      const inPlane = () => {
        const v = new Vector3(uniform(-1, 1), uniform(-1, 1), uniform(-1, 1)).setComponent(i, 0);
        return v.lengthSq() > 1e-6 ? v.normalize() : new Vector3(1, 1, 1).setComponent(i, 0).normalize();
      };
      let desired;
      if (kind === 'far') desired = start.clone().addScaledVector(inPlane(), uniform(2, 5));
      else if (kind === 'near' || kind === 'zero')
        // Right next to the root within the plane, inside the |a - b| hole or exactly on its axis.
        desired = root
          .clone()
          .addScaledVector(inPlane(), kind === 'zero' ? 0 : uniform(0, 0.02))
          .setComponent(i, start.getComponent(i));
      else desired = start.clone().addScaledVector(inPlane(), uniform(0, 0.3));
      const target = clampToPlane(root, [a, b], desired, axis);
      assert.equal(target.getComponent(i), start.getComponent(i));
      const reach = target.distanceTo(root);
      assert.ok(reach >= Math.abs(a - b) - 1e-9 && reach <= a + b + 1e-9, `${kind} ${reach}`);
      // Too far stops at full extension, too near at the inner edge of the reachable shell.
      if (kind === 'far') assert.ok(Math.abs(reach - (a + b)) < 1e-9);
      if (kind === 'zero') {
        const k = Math.abs(start.getComponent(i) - root.getComponent(i));
        assert.ok(Math.abs(reach - Math.max(Math.abs(a - b), k)) < 1e-9, `${reach}`);
      }
      const bend = bendDirection(root, world(lower), start);
      if (kind === 'straight') assert.equal(bend, null);
      const pole = bend ?? new Vector3(uniform(-1, 1), uniform(-1, 1), 1);
      const nodes = { hips, leftUpperArm: upper, leftLowerArm: lower, leftHand: hand };
      const { bones } = applyIK(
        { leftWrist: targetFromWorld(hips, target, pole, legacy) },
        (name) => nodes[name],
        legacy,
      );
      for (const [name, angles] of Object.entries(bones))
        nodes[name].quaternion.copy(localRotation(angles, legacy));
      scene.updateMatrixWorld(true);
      const end = world(hand);
      const lock = Math.abs(end.getComponent(i) - start.getComponent(i));
      const error = end.distanceTo(target);
      worst = Math.max(worst, lock, error);
      assert.ok(lock < 1e-9 && error < 1e-9, `${kind} ${axis} ${legacy}: ${lock} ${error}`);
      seen.add(kind);
    }
  assert.equal(seen.size, kinds.length);
  assert.ok(worst < 1e-9);
});

test('bend direction of a limb and the IK target of a world point', () => {
  const unit = (v) => assert.ok(Math.abs(v.length() - 1) < 1e-12);
  // Straight within 1 cm, or an end on its root, has no bend direction.
  assert.equal(bendDirection(point(), point(0.3), point(0.6)), null);
  assert.equal(bendDirection(point(), point(0.3, 0.009), point(0.6)), null);
  assert.equal(bendDirection(point(), point(0.3, 0.2), point()), null);
  const bend = bendDirection(point(), point(0.3, 0, -0.1), point(0.5));
  unit(bend);
  near(bend, point(0, 0, -1));
  const tilted = bendDirection(point(1, 1, 1), point(1.2, 1.3, 1), point(1, 1.5, 1));
  unit(tilted);
  near(tilted, point(1, 0, 0));
  // targetFromWorld inverts the hips rotation, with the VRM 0.x flip, so applyIK lands on the point.
  for (const legacy of [false, true]) {
    const scene = new Object3D();
    const hips = new Object3D();
    scene.add(hips);
    hips.position.set(0.1, 0.9, -0.2);
    hips.rotation.set(0.3, 1.1, -0.4);
    scene.updateMatrixWorld(true);
    const goal = point(0.4, 1.2, 0.3);
    const pole = point(0, 0, -1);
    const t = targetFromWorld(hips, goal, pole, legacy);
    assert.equal(t.relativeTo, 'hips');
    const q = hips.getWorldQuaternion(new Quaternion());
    if (legacy) q.multiply(new Quaternion(0, 1, 0, 0));
    near(new Vector3(...t.offset).applyQuaternion(q).add(hips.getWorldPosition(point())), goal);
    near(new Vector3(...t.poleDirection).applyQuaternion(q), pole);
  }
});

test('a dragged limb keeps the fitted angles when the nearest form exceeds the limits more', () => {
  const limits = loadLimits();
  const same = (a, b) =>
    assert.ok(
      Math.abs(localRotation(a, false).dot(localRotation(b, false))) >= 1 - 1e-12,
      `${a} vs ${b}`,
    );
  // Legal fitted elbow; next to the press angles the other form breaks the X limit.
  const fitted = [-80, -120, 100];
  const press = [0, -10, -4];
  same(fitted, [100, -60, -80]);
  assert.deepEqual(editedAngles('leftLowerArm', fitted, press, limits, false), [100, -60, -80]);
  assert.deepEqual(solvedReference('leftLowerArm', fitted, press, limits), fitted);
  assert.deepEqual(editedAngles('leftLowerArm', fitted, fitted, limits, true), fitted);
  // Both forms exceed narrow limits; the fitted one exceeds them less and wins.
  const narrow = { leftLowerArm: { x: [-10, 10], y: [-30, 30], z: [-10, 10] } };
  const solved = [20, 40, 20];
  const near = [-160, 140, -160];
  assert.deepEqual(solvedReference('leftLowerArm', solved, near, narrow), solved);
  // Without a difference the press angles stay the reference, so small drags keep their branch.
  assert.deepEqual(solvedReference('leftLowerArm', [1, -121, -3], [0, -120, -4], limits), [0, -120, -4]);
  assert.deepEqual(solvedReference('head', [0, 10, 0], [0, 0, 0], limits), [0, 0, 0]);
});
