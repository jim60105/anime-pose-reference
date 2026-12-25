import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { Vector3 } from 'three';

const run = promisify(execFile);
const generator = fileURLToPath(new URL('../dist/generate.js', import.meta.url));
const cli = fileURLToPath(new URL('../dist/cli.js', import.meta.url));

function workspace(t, prefix) {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

// Read the JSON chunk of a GLB container.
function gltfJson(glb) {
  assert.equal(glb.readUInt32LE(0), 0x46546c67);
  assert.equal(glb.readUInt32LE(16), 0x4e4f534a);
  return JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString('utf8'));
}

test('studio dummy rebuilds identically without reading other models', async (t) => {
  const builds = [];
  for (const withCharacter of [false, true]) {
    const cwd = workspace(t, 'studio-build-');
    mkdirSync(join(cwd, 'models'));
    mkdirSync(join(cwd, 'schemas'));
    if (withCharacter) {
      mkdirSync(join(cwd, 'characters'));
      writeFileSync(join(cwd, 'characters', 'other.vrm'), Buffer.from('glTF other model placeholder'));
    }
    await run(process.execPath, [generator], { cwd, timeout: 60000 });
    builds.push(readFileSync(join(cwd, 'models', 'studio.vrm')));
  }
  assert.ok(builds[0].equals(builds[1]));
  const gltf = gltfJson(builds[0]);
  assert.equal(gltf.extensions.VRMC_vrm.specVersion, '1.0');
  assert.ok(gltf.buffers.every((buffer) => buffer.uri === undefined));
  assert.equal(gltf.images, undefined);
  const bones = Object.keys(gltf.extensions.VRMC_vrm.humanoid.humanBones);
  for (const name of ['hips', 'spine', 'chest', 'upperChest', 'neck', 'head'])
    assert.ok(bones.includes(name), name);
  for (const side of ['left', 'right']) {
    for (const part of ['UpperArm', 'LowerArm', 'Hand', 'UpperLeg', 'LowerLeg', 'Foot'])
      assert.ok(bones.includes(side + part), side + part);
    for (const finger of ['Thumb', 'Index', 'Middle', 'Ring', 'Little'])
      assert.ok(bones.includes(side + finger + 'Distal'), side + finger + 'Distal');
  }
});

test('upperChest rotates the head and arms independently of the chest', async (t) => {
  const dir = workspace(t, 'sc-');
  const env = { ...process.env, TMPDIR: dir, ANIME_POSE_STUDIO_DIR: join(dir, 'studio') };
  delete env.ANIME_POSE_MODEL;
  async function report(name, bones) {
    const file = join(dir, name + '.json');
    const pose = { schemaVersion: '1.0', id: name, extends: 'standing-neutral' };
    writeFileSync(file, JSON.stringify({ ...pose, grounding: 'none', bones }));
    await run(process.execPath, [cli, 'preview', file, '-o', join(dir, name)], { env, timeout: 60000 });
    return JSON.parse(readFileSync(join(dir, name, 'report.json'), 'utf8'));
  }
  const rest = await report('rest', {});
  const bent = await report('bent', { upperChest: [20, 0, 0] });
  for (const data of [rest, bent]) assert.deepEqual(data.missingBones, []);
  const moved = (name) =>
    new Vector3(...rest.joints[name]).distanceTo(new Vector3(...bent.joints[name]));
  for (const name of ['head', 'leftHand', 'rightHand']) assert.ok(moved(name) > 0.01, name);
  for (const name of ['hips', 'chest', 'leftFoot', 'rightFoot']) assert.ok(moved(name) < 1e-6, name);
});

test('thumbs follow the VRM 1.0 T-pose', () => {
  const gltf = gltfJson(readFileSync(fileURLToPath(new URL('../models/studio.vrm', import.meta.url))));
  const { humanBones } = gltf.extensions.VRMC_vrm.humanoid;
  for (const [side, s] of [
    ['left', 1],
    ['right', -1],
  ])
    for (const part of ['Proximal', 'Distal']) {
      const name = side + 'Thumb' + part;
      const offset = new Vector3(...gltf.nodes[humanBones[name].node].translation);
      const degrees = (offset.angleTo(new Vector3(s, 0, 1)) * 180) / Math.PI;
      assert.ok(degrees < 1, `${name} is ${degrees} degrees off`);
    }
});
