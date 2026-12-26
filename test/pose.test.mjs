import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, realpathSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import {
  loadPose,
  schema,
  check,
  list,
  mirror,
  expand,
  locatePose,
  parseSource,
  readSource,
} from '../dist/pose.js';
const dir = mkdtempSync(join(tmpdir(), 'poses-'));
const save = (name, params) => {
  const path = join(dir, name + '.json');
  writeFileSync(
    path,
    JSON.stringify({ schemaVersion: '1.0', id: name, extends: 'standing-neutral', ...params }),
  );
  return path;
};
test('IK targets replace as a group and reflect in body space', () => {
  const t = { relativeTo: 'hips', offset: [5, 0, 0], poleDirection: [1, 2, -3] };
  const wrists = { leftWrist: t, rightWrist: t };
  save('parent', { ikTargets: wrists, bones: { head: [1, 2, 3] } });
  const child = (ikTargets) => loadPose(save('ik-child', { extends: 'parent.json', ikTargets }));
  assert.deepEqual(child().ikTargets, wrists);
  assert.deepEqual(child({}).ikTargets, {});
  assert.deepEqual(child({ leftAnkle: t }).ikTargets, { leftAnkle: t });
  const p = child({ leftWrist: t, rightAnkle: t });
  assert.deepEqual(p.bones.head, [1, 2, 3]);
  const flipped = { ...t, offset: [-5, 0, 0], poleDirection: [-1, 2, -3] };
  assert.deepEqual(mirror(p).ikTargets, { rightWrist: flipped, leftAnkle: flipped });
  assert.deepEqual(mirror(mirror(p)).ikTargets, p.ikTargets);
  assert.deepEqual(mirror(p).camera, p.camera);
  assert.throws(() => child({ head: t }), /ikTargets/);
  for (const patch of [
    { extra: 1 },
    { relativeTo: 'head' },
    { offset: [1, 2] },
    { poleDirection: [0, 0, 0] },
    { offset: undefined },
  ])
    assert.throws(() => child({ leftWrist: { ...t, ...patch } }), /ikTargets/);
});
test('library, generated schema and versions', () => {
  const poses = list();
  assert.deepEqual(
    poses
      .map(({ id }) => id)
      .filter((id) => !id.startsWith('vroid-'))
      .sort(),
    ['hands-on-hips', 'look-back', 'seated', 'standing-neutral', 'wave-casual'],
  );
  for (const { id } of poses) {
    const pose = loadPose(id);
    if (!id.startsWith('vroid-')) assert.deepEqual(check(pose).warnings, [], id);
    else {
      const raw = readSource(locatePose(id)).raw;
      assert.equal(raw.extends, undefined, id);
      assert.deepEqual(
        Object.keys(raw.camera).sort(),
        ['focalLengthMm', 'position', 'resolution', 'rollDeg', 'target'],
        id,
      );
    }
  }
  assert.deepEqual(JSON.parse(readFileSync('schemas/pose.v1.schema.json')), schema());
  assert.match(schema().$schema, /2020-12/);
});
test('relative inheritance, presets, override and limits', () => {
  save('base', { camera: { focalLengthMm: 64 }, bones: { leftLowerLeg: [160, 0, 0] } });
  const p = loadPose(
    save('child', {
      extends: 'base.json',
      handPreset: { right: 'fist' },
      bones: { rightIndexDistal: [1, 2, 3] },
    }),
  );
  assert.equal(p.camera.focalLengthMm, 64);
  assert.deepEqual(p.camera.resolution, [768, 1024]);
  assert.deepEqual(expand(p).rightIndexDistal, [1, 2, 3]);
  assert.deepEqual(
    expand(p).rightRingDistal,
    expand({ handPreset: { right: 'fist' }, bones: {} }).rightRingDistal,
  );
  assert.deepEqual(check(p).warnings, [
    { bone: 'leftLowerLeg', axis: 'x', value: 160, bounds: [0, 155], clamped: false },
  ]);
  assert.equal(check(p, true).pose.bones.leftLowerLeg[0], 155);
  assert.equal(p.bones.leftLowerLeg[0], 160);
  const custom = join(dir, 'limits.json');
  writeFileSync(custom, '{"leftLowerLeg":{"x":[0,100]}}');
  assert.equal(check(p, true, custom).pose.bones.leftLowerLeg[0], 100);
});
test('default limits for knee flexion, shin twist and elbow flexion', () => {
  const warn = (bones) =>
    check({ bones }).warnings.map(({ bone, axis, bounds }) => [bone, axis, bounds]);
  assert.deepEqual(warn({ leftLowerLeg: [90, 30, 0], rightLowerLeg: [90, -30, 0] }), []);
  assert.deepEqual(warn({ leftLowerLeg: [90, 35, 0] }), [['leftLowerLeg', 'y', [-30, 30]]]);
  assert.equal(check({ bones: { leftLowerLeg: [90, 35, 0] } }, true).pose.bones.leftLowerLeg[1], 30);
  assert.deepEqual(warn({ leftLowerLeg: [90, 0, 15] }), [['leftLowerLeg', 'z', [-10, 10]]]);
  assert.deepEqual(warn({ leftLowerArm: [0, -165, 0], rightLowerArm: [0, 165, 0] }), []);
  assert.deepEqual(warn({ leftLowerArm: [0, -170, 0] }), [['leftLowerArm', 'y', [-165, 5]]]);
  assert.deepEqual(warn({ rightLowerArm: [0, 170, 0] }), [['rightLowerArm', 'y', [-5, 165]]]);
});
test('hand presets are mirror images', () => {
  for (const style of ['relaxed', 'open', 'fist', 'peace', 'point']) {
    const left = expand({ handPreset: { left: style }, bones: {} });
    const right = expand({ handPreset: { right: style }, bones: {} });
    assert.equal(Object.keys(left).length, 15, style);
    assert.equal(Object.keys(right).length, 15, style);
    for (const [name, [x, y, z]] of Object.entries(left)) {
      const mirrored = right[name.replace(/^left/, 'right')];
      assert.deepEqual(mirrored, [x, -y || 0, -z || 0], style + ' ' + name);
      for (const v of [x, y, z, ...mirrored]) assert.ok(!Object.is(v, -0), style + ' ' + name);
    }
  }
});
test('reject malformed input and cycles', () => {
  for (const spec of [
    { camera: { resolution: [0, 24] } },
    { camera: { position: [0, 0, 0], target: [0, 0, 0] } },
    { bones: { leftElbow: [0, 0, 0] } },
    { bones: { hips: [1, 2] } },
    { eulerOrder: 'YXZ' },
    { handPreset: { right: 'bad' } },
    { schemaVersion: '2.0' },
    { oops: 1 },
    { extends: undefined },
  ]) {
    assert.throws(() => loadPose(save('bad', spec)));
  }
  save('a', { extends: 'b.json' });
  assert.throws(() => loadPose(save('b', { extends: 'a.json' })), /循環/);
});
test('mirroring swaps hands and roundtrips even beyond 90 degrees', () => {
  const p = loadPose('wave-casual');
  p.hipsOffset = [1, 2, 3];
  p.bones.hips = [10, 136, 0];
  const flip = mirror(p);
  assert.match(flip.description, /左右鏡像/);
  assert.deepEqual(flip.hipsOffset, [-1, 2, 3]);
  assert.deepEqual(flip.bones.leftUpperArm, [-8, -18, -34]);
  assert.equal(flip.handPreset.left, 'open');
  assert.equal(JSON.stringify(mirror(flip).bones), JSON.stringify(p.bones));
});
test('pose sources keep the real path, raw key order and an inheritance-aware version', () => {
  const folder = mkdtempSync(join(tmpdir(), 'source-'));
  const write = (name, doc) => writeFileSync(join(folder, name), JSON.stringify(doc));
  const parent = (head) =>
    write('src-parent.json', {
      schemaVersion: '1.0',
      id: 'src-parent',
      extends: 'standing-neutral',
      bones: { head },
    });
  parent([1, 2, 3]);
  const child = {
    bones: { neck: [4, 5, 6] },
    id: 'src-child',
    schemaVersion: '1.0',
    extends: 'src-parent.json',
  };
  write('src-child.json', child);
  symlinkSync(join(folder, 'src-child.json'), join(folder, 'src-link.json'));
  const first = readSource(locatePose('src-link.json', folder));
  assert.equal(first.path, realpathSync(join(folder, 'src-child.json')));
  assert.deepEqual(Object.keys(first.raw), ['bones', 'id', 'schemaVersion', 'extends']);
  assert.deepEqual(first.raw, child);
  assert.deepEqual(first.pose, loadPose(join(folder, 'src-child.json')));
  assert.deepEqual(first.pose.bones.head, [1, 2, 3]);
  assert.match(first.version, /^[0-9a-f]{64}$/);
  assert.equal(readSource(first.path).version, first.version);
  parent([1, 2, 4]);
  const second = readSource(first.path);
  assert.notEqual(second.version, first.version);
  assert.deepEqual(second.pose.bones.head, [1, 2, 4]);
  assert.equal(readSource(first.path).version, second.version);
  write('src-child.json', { ...child, bones: { neck: [4, 5, 7] } });
  assert.notEqual(readSource(first.path).version, second.version);
  const unsaved = parseSource(join(folder, 'unsaved.json'), JSON.stringify({ ...child, id: 'unsaved' }));
  assert.equal(unsaved.path, join(folder, 'unsaved.json'));
  assert.equal(unsaved.pose.id, 'unsaved');
  assert.deepEqual(unsaved.pose.bones.head, [1, 2, 4]);
});
