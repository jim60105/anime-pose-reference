// The seated pose data below (bone rotations and joint positions of 075_Suwari02) comes from the VRoid Pose
// Collection by initialK, https://brand-new-tokyo.booth.pm/items/4662062, whose author allows free use.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { Quaternion, Vector3 } from 'three';
import { localRotation } from '../dist/ik.js';
import { check, expand, loadPose } from '../dist/pose.js';
import { convertVroid, defaultId, vroidBones, vroidGoodThumb } from '../dist/vroid.js';

const root = resolve(import.meta.dirname, '..');
const cli = join(root, 'dist/cli.js');
const camera = loadPose('standing-neutral').camera;
const seatedBones = {
  Hips: { x: 0.0634515658, y: 0.0148863187, z: 0.09759665, w: 0.993089736 },
  Spine: { x: 0.153046966, y: -0.121077709, z: -0.07298252, w: 0.9780544 },
  Chest: { x: 0.005720198, y: -0.108861908, z: -0.09019615, w: 0.98994 },
  UpperChest: { x: -0.03882429, y: -0.0576262325, z: -0.0765636, w: 0.9946406 },
  Head: { x: -0.164192617, y: 0.103859395, z: 0.0148350354, w: 0.980833352 },
  Neck: { x: -0.102278583, y: 0.089652136, z: -0.0326656029, w: 0.9901689 },
  LeftShoulder: { x: 0.1755198, y: 0.1165612, z: 0.0471009836, w: 0.976415753 },
  LeftUpperArm: { x: -0.110497266, y: 0.594782233, z: 0.5033496, w: 0.6169795 },
  LeftLowerArm: { x: -0.05280397, y: -3.33785965e-6, z: 5.45382454e-6, w: 0.9986049 },
  LeftHand: { x: 0.127903536, y: -0.291096777, z: -0.4551682, w: 0.8317002 },
  RightShoulder: { x: 0.157348469, y: 0.140125558, z: -0.0909239352, w: 0.97331357 },
  RightUpperArm: { x: -0.5122275, y: 0.08264173, z: 0.0956541151, w: 0.8494961 },
  RightLowerArm: { x: -0.3417719, y: -0.8001152, z: 0.343761057, w: 0.353321254 },
  RightHand: { x: -0.652787864, y: -0.00360497786, z: 0.18192178, w: 0.735363543 },
  LeftUpperLeg: { x: -0.47584796, y: 0.10349986, z: 0.379905254, w: 0.7864659 },
  LeftLowerLeg: { x: 0.950951457, y: -0.0297871083, z: 0.22964783, w: 0.2050999 },
  LeftFoot: { x: 0.0910076, y: 0.002075499, z: 0.0435091332, w: 0.9948972 },
  LeftToes: { x: 0.00217238, y: 0.0, z: 0.0, w: 0.9999977 },
  RightUpperLeg: { x: -0.457351118, y: 0.09583636, z: 0.3562765, w: 0.809143 },
  RightLowerLeg: { x: 0.9604533, y: -0.05630499, z: 0.137473151, w: 0.2355005 },
  RightFoot: { x: -0.0386036634, y: 0.005456349, z: 0.02221148, w: -0.9989928 },
  RightToes: { x: 0.00217238, y: 0.0, z: 0.0, w: 0.9999977 },
};
// [HumanBodyBones value, position], as listed by VRoidCustomData.Types and Positions.
const seatedJoints = {
  LeftUpperArm: [13, [-0.06269714, 0.349506617, 0.1282792]],
  LeftLowerArm: [15, [-0.0794185251, 0.14125073, 0.1849787]],
  LeftHand: [17, [-0.0956677347, -0.0611201525, 0.240075767]],
  RightUpperArm: [14, [0.108826376, 0.280076981, 0.152338445]],
  RightLowerArm: [16, [0.31810075, 0.233332872, 0.123708837]],
  RightHand: [18, [0.255278051, 0.4296825, 0.1656443]],
  LeftUpperLeg: [1, [-0.06680739, -0.0531473756, -0.00241686031]],
  LeftLowerLeg: [3, [0.189259365, -0.119837344, 0.2062115]],
  LeftFoot: [5, [-0.00119660981, -0.1126979, -0.1414982]],
  RightUpperLeg: [2, [0.0819674, -0.0234482288, -0.00502386549]],
  RightLowerLeg: [4, [0.3320307, -0.115053475, 0.20144473]],
  RightFoot: [6, [0.167073563, -0.09334171, -0.158501416]],
};

/** Smallest valid document: a T-pose with relaxed hands. `bones` overrides single bones. */
function fixture({ bones, ...patch } = {}) {
  const rest = () => ({ x: 0, y: 0, z: 0, w: 1 });
  return {
    Version: 1,
    LeftHandAnimationName: 'L_Natural',
    LeftHandAnimationWeight: 1,
    RightHandAnimationName: 'R_Natural',
    RightHandAnimationWeight: 1,
    BoneDefinition: { ...Object.fromEntries(vroidBones.map((b) => [b, rest()])), ...bones },
    ...patch,
  };
}
const convert = (patch) => convertVroid(fixture(patch), { id: 'pose', description: '', camera });
const hand = (side, name, weight) => ({
  [`${side}HandAnimationName`]: name,
  [`${side}HandAnimationWeight`]: weight,
});
const fingers = (pose, side) =>
  Object.fromEntries(
    Object.entries(pose.bones).filter(([bone]) =>
      new RegExp(`^${side}(Thumb|Index|Middle|Ring|Little)`).test(bone),
    ),
  );
const preset = (side, name) => expand({ handPreset: { [side]: name }, bones: {} });
const mirrored = ([x, y, z]) => [x, -y || 0, -z || 0];
const scaled = (bones, weight) =>
  Object.fromEntries(
    Object.entries(bones).map(([bone, angles]) => [
      bone,
      angles.map((a) => Math.round(a * weight * 1000) / 1000 || 0),
    ]),
  );

test('known Unity rotations become VRM angles in the form that fits the limits', () => {
  const { bones } = convert({
    bones: {
      LeftUpperArm: { x: 0, y: 0, z: 0.5, w: 0.8660254 },
      RightUpperArm: { x: 0, y: 0, z: -0.5, w: 0.8660254 },
      Head: { x: 0, y: 0.258819, z: 0, w: 0.9659258 },
      LeftLowerArm: { x: 0, y: 0.8660254, z: 0, w: 0.5 },
      // The length is irrelevant, even where squaring the components overflows.
      Neck: { x: 1e200, y: 0, z: 0, w: 1e200 },
    },
  });
  assert.deepEqual(bones.leftUpperArm, [0, 0, -60]);
  assert.deepEqual(bones.rightUpperArm, [0, 0, 60]);
  assert.deepEqual(bones.head, [0, -30, 0]);
  // Plain XYZ angles of this bend would be about [180, -60, 180], outside the elbow limits.
  assert.deepEqual(bones.leftLowerArm, [0, -120, 0]);
  assert.deepEqual(bones.neck, [90, 0, 0]);
});

test('limb directions match the joint positions stored with a real pose', () => {
  const joints = Object.values(seatedJoints);
  const { bones } = convert({
    bones: seatedBones,
    VRoidCustomData: {
      Types: joints.map(([type]) => type),
      Positions: joints.map(([, [x, y, z]]) => ({ x, y, z })),
    },
  });
  const spine = ['hips', 'spine', 'chest', 'upperChest'];
  const down = [0, -1, 0];
  for (const [side, outward] of [
    ['left', [1, 0, 0]],
    ['right', [-1, 0, 0]],
  ]) {
    const upperArm = [...spine, side + 'Shoulder', side + 'UpperArm'];
    const upperLeg = ['hips', side + 'UpperLeg'];
    for (const [chain, rest, from, to] of [
      [upperArm, outward, 'UpperArm', 'LowerArm'],
      [[...upperArm, side + 'LowerArm'], outward, 'LowerArm', 'Hand'],
      [upperLeg, down, 'UpperLeg', 'LowerLeg'],
      [[...upperLeg, side + 'LowerLeg'], down, 'LowerLeg', 'Foot'],
    ]) {
      const turn = new Quaternion();
      for (const bone of chain) turn.multiply(localRotation(bones[bone], false));
      const actual = new Vector3(...rest).applyQuaternion(turn);
      const prefix = side === 'left' ? 'Left' : 'Right';
      const position = (joint) => new Vector3(...seatedJoints[prefix + joint][1]);
      const expected = position(to).sub(position(from));
      expected.x *= -1;
      const error = (actual.angleTo(expected) * 180) / Math.PI;
      assert.ok(error < 2, `${side}${from} is off by ${error} degrees`);
    }
  }
});

test('a full weight maps each gesture to a preset on its own side', () => {
  for (const [left, right, expected] of [
    ['L_V', 'R_Natural', { left: 'peace', right: 'relaxed' }],
    ['L_Grip', 'R_Index', { left: 'fist', right: 'point' }],
    ['L_Natural', 'R_Open', { left: 'relaxed', right: 'open' }],
  ]) {
    const pose = convert({ ...hand('Left', left, 1), ...hand('Right', right, 1) });
    assert.deepEqual(pose.handPreset, expected);
    assert.deepEqual({ ...fingers(pose, 'left'), ...fingers(pose, 'right') }, {});
  }
});

test('a partial weight scales explicit finger bones and zero writes nothing', () => {
  const half = convert(hand('Left', 'L_Natural', 0.5));
  assert.deepEqual(half.handPreset, { right: 'relaxed' });
  assert.deepEqual(fingers(half, 'left'), scaled(preset('left', 'relaxed'), 0.5));
  assert.deepEqual(fingers(half, 'right'), {});

  const none = convert({ ...hand('Left', 'L_V', 0), ...hand('Right', 'R_Good', 0) });
  assert.equal('handPreset' in none, false);
  assert.deepEqual({ ...fingers(none, 'left'), ...fingers(none, 'right') }, {});
});

test('a thumbs-up is a fist with its own thumb', () => {
  const thumb = (side) =>
    Object.fromEntries(
      Object.entries(vroidGoodThumb).map(([joint, angles]) => [
        side + joint,
        side === 'left' ? [...angles] : mirrored(angles),
      ]),
    );
  const full = convert({ ...hand('Left', 'L_Good', 1), ...hand('Right', 'R_Good', 1) });
  assert.deepEqual(full.handPreset, { left: 'fist', right: 'fist' });
  for (const side of ['left', 'right']) {
    // Strict comparison also rejects -0 left over from mirroring.
    assert.deepEqual(fingers(full, side), thumb(side));
    assert.notDeepEqual(
      full.bones[side + 'ThumbMetacarpal'],
      preset(side, 'fist')[side + 'ThumbMetacarpal'],
    );
  }

  const half = convert(hand('Right', 'R_Good', 0.5));
  assert.deepEqual(half.handPreset, { left: 'relaxed' });
  assert.deepEqual(
    fingers(half, 'right'),
    scaled({ ...preset('right', 'fist'), ...thumb('right') }, 0.5),
  );
});

test('invalid input is rejected with the field name', () => {
  const missing = fixture();
  delete missing.BoneDefinition.LeftLowerLeg;
  const zero = { x: 0, y: 0, z: 0, w: 0 };
  for (const [input, field] of [
    [missing, /LeftLowerLeg/],
    [fixture({ Version: 2 }), /Version/],
    [fixture({ RightHandAnimationName: 'R_Wave' }), /RightHandAnimationName/],
    [fixture({ RightHandAnimationName: 'L_Open' }), /RightHandAnimationName/],
    [fixture({ LeftHandAnimationWeight: 1.5 }), /LeftHandAnimationWeight/],
    [fixture({ bones: { Spine: zero } }), /Spine/],
    [fixture({ bones: { Spine: { ...zero, x: 1.7e308, y: 1.7e308 } } }), /Spine/],
  ])
    assert.throws(() => convertVroid(input, { id: 'pose', description: '', camera }), field);
});

test('the document is standalone and keeps a fixed key order', () => {
  const options = { id: 'pose', description: 'text', camera, schema: 'pose.v1.schema.json' };
  const pose = convertVroid(fixture(), options);
  assert.deepEqual(Object.keys(pose), [
    '$schema',
    'schemaVersion',
    'id',
    'description',
    'eulerOrder',
    'grounding',
    'hipsOffset',
    'handPreset',
    'bones',
    'camera',
  ]);
  assert.equal(pose.grounding, 'auto');
  assert.deepEqual(pose.hipsOffset, [0, 0, 0]);
  assert.deepEqual(pose.camera, camera);
  assert.deepEqual(check(pose).warnings, []);
});

test('the default ID comes from the file name', () => {
  assert.equal(defaultId('/a/003-2_Tachi11.vroidpose'), '003-2-tachi11');
  assert.equal(defaultId('_My Pose!.VROIDPOSE'), 'my-pose');
  assert.throws(() => defaultId('座り.vroidpose'), /--id/);
});

test('import command', async (t) => {
  // The child reports real paths, so the expected relative path needs them too.
  const tmp = realpathSync(mkdtempSync(join(tmpdir(), 'vroid-')));
  t.after(() => rmSync(tmp, { recursive: true, force: true }));
  const run = (...args) => spawnSync(process.execPath, [cli, ...args], { cwd: tmp, encoding: 'utf8' });
  const save = (name, content) =>
    writeFileSync(join(tmp, name), typeof content === 'string' ? content : JSON.stringify(content));
  save('seated-02.vroidpose', fixture());
  mkdirSync(join(tmp, 'out'));

  await t.test('writes a standalone pose that validates', () => {
    const result = run('import', 'seated-02.vroidpose', '-o', 'made/seated.json');
    assert.equal(result.status, 0, result.stderr);
    const file = join(tmp, 'made/seated.json');
    assert.deepEqual(JSON.parse(result.stdout), { id: 'seated-02', file, warnings: [] });
    const pose = JSON.parse(readFileSync(file, 'utf8'));
    assert.equal(pose.id, 'seated-02');
    assert.equal('extends' in pose, false);
    assert.equal(Object.keys(pose.bones).length, vroidBones.length);
    assert.equal(pose.$schema, relative(join(tmp, 'made'), join(root, 'schemas/pose.v1.schema.json')));
    assert.deepEqual(pose.camera, camera);
    assert.equal(run('validate', file).status, 0);
  });

  await t.test('prints the pose alone when no output file is given', () => {
    const before = readdirSync(tmp, { recursive: true }).sort();
    const result = run('import', 'seated-02.vroidpose', '--id', 'my-pose');
    assert.equal(result.status, 0, result.stderr);
    const pose = JSON.parse(result.stdout);
    assert.equal(pose.id, 'my-pose');
    assert.equal('$schema' in pose, false);
    assert.deepEqual(readdirSync(tmp, { recursive: true }).sort(), before);
  });

  await t.test('never overwrites an existing file', () => {
    save('out/kept.json', 'original');
    assert.notEqual(run('import', 'seated-02.vroidpose', '-o', 'out/kept.json').status, 0);
    assert.equal(readFileSync(join(tmp, 'out/kept.json'), 'utf8'), 'original');
  });

  await t.test('accepts a byte order mark', () => {
    save('bom.vroidpose', '\uFEFF' + JSON.stringify(fixture()));
    assert.equal(run('import', 'bom.vroidpose').status, 0);
  });

  const missing = fixture();
  delete missing.BoneDefinition.LeftLowerLeg;
  const infinite = JSON.stringify(fixture()).replace('"Hips":{"x":0', '"Hips":{"x":1e999');
  assert.match(infinite, /1e999/);
  for (const [name, content, message] of [
    ['missing', missing, /LeftLowerLeg/],
    ['text', 'not JSON', /./],
    ['infinite', infinite, /Hips/],
  ])
    await t.test(`leaves no file behind for ${name} input`, () => {
      save(`${name}.vroidpose`, content);
      const result = run('import', `${name}.vroidpose`, '-o', `out/${name}.json`);
      assert.notEqual(result.status, 0);
      assert.match(result.stderr, message);
      assert.equal(result.stdout, '');
      assert.equal(existsSync(join(tmp, 'out', `${name}.json`)), false);
    });
});
