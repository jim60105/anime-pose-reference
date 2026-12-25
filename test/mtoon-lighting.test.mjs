import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { PNG } from 'pngjs';
import * as T from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { VRMLoaderPlugin } from '@pixiv/three-vrm';
import { root } from '../dist/pose.js';
import { selectLights, usesMToon } from '../dist/stage.js';
import { writeMToon, writeMToonVrm0 } from './mtoon-fixture.mjs';

const execute = promisify(execFile);
const cli = fileURLToPath(new URL('../dist/cli.js', import.meta.url));
const dummy = join(root, 'models/studio.vrm');

/** Creates a temporary directory removed after `t`, and the CLI environment that writes inside it. */
function workspace(t) {
  const dir = mkdtempSync(join(tmpdir(), 'mtoon-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const env = { ...process.env, TMPDIR: dir, ANIME_POSE_STUDIO_DIR: join(dir, 'studio') };
  delete env.ANIME_POSE_MODEL;
  const pose = join(dir, 'mtoon-light.json');
  writeFileSync(
    pose,
    JSON.stringify({
      schemaVersion: '1.0',
      id: 'mtoon-light',
      extends: 'standing-neutral',
      camera: { resolution: [300, 400] },
    }),
  );
  const run = (...args) => execute(process.execPath, [cli, ...args], { env, timeout: 60000 });
  return { dir, pose, run };
}

const decode = (file) => PNG.sync.read(readFileSync(file));

test('MToon detection covers mixed and VRM 0.x models', async (t) => {
  const { dir } = workspace(t);
  const mixed = join(dir, 'mixed.vrm');
  const vrm0 = join(dir, 'mtoon0.vrm');
  writeMToon(dummy, mixed, [0]);
  writeMToonVrm0(dummy, vrm0);
  const detect = async (file) => {
    const bytes = readFileSync(file);
    const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    const gltf = await new GLTFLoader().register((p) => new VRMLoaderPlugin(p)).parseAsync(buffer, '');
    const meshes = [];
    gltf.userData.vrm.scene.traverseVisible((node) => {
      if (node.isMesh) meshes.push(node);
    });
    assert.ok(meshes.length > 0, file);
    return usesMToon(meshes);
  };
  assert.equal(await detect(dummy), false);
  assert.equal(await detect(mixed), true);
  assert.equal(await detect(vrm0), true);
});

test('selectLights shows the toon light only for model materials', () => {
  const avatar = {
    standardLights: [new T.HemisphereLight(), new T.DirectionalLight()],
    toonLights: [new T.DirectionalLight()],
  };
  selectLights(avatar, 'model');
  assert.deepEqual(
    avatar.standardLights.map((l) => l.visible),
    [false, false],
  );
  assert.equal(avatar.toonLights[0].visible, true);
  selectLights(avatar, 'replacement');
  assert.deepEqual(
    avatar.standardLights.map((l) => l.visible),
    [true, true],
  );
  assert.equal(avatar.toonLights[0].visible, false);

  const plain = {
    standardLights: [new T.HemisphereLight(), new T.DirectionalLight()],
    toonLights: null,
  };
  for (const materials of ['model', 'replacement']) {
    selectLights(plain, materials);
    assert.deepEqual(
      plain.standardLights.map((l) => l.visible),
      [true, true],
      materials,
    );
  }
});

test('MToon colour renders are not blown out', { timeout: 180000 }, async (t) => {
  const { dir, pose, run } = workspace(t);
  const models = { vrm1: join(dir, 'mtoon.vrm'), vrm0: join(dir, 'mtoon0.vrm') };
  writeMToon(dummy, models.vrm1);
  writeMToonVrm0(dummy, models.vrm0);
  await Promise.all(
    Object.entries(models).map(([name, file]) =>
      run('render', pose, '--model', file, '--style', 'vrm', '-o', join(dir, name)),
    ),
  );
  for (const name of Object.keys(models)) {
    const mask = decode(join(dir, name, 'silhouette.png'));
    const color = decode(join(dir, name, 'color.png'));
    let count = 0;
    let white = 0;
    let red = 0;
    let blue = 0;
    for (let i = 0; i < mask.data.length; i += 4) {
      if (mask.data[i] !== 255) continue;
      const [r, g, b] = [color.data[i], color.data[i + 1], color.data[i + 2]];
      count++;
      red += r;
      blue += b;
      if (r >= 254 && g >= 254 && b >= 254) white++;
    }
    assert.ok(count > 0, `${name}: no foreground`);
    assert.ok(white < 0.01 * count, `${name}: ${white} of ${count} foreground pixels are white`);
    const meanRed = red / count;
    const meanBlue = blue / count;
    assert.ok(meanRed >= 200 && meanRed <= 250, `${name}: mean red ${meanRed}`);
    assert.ok(meanRed - meanBlue > 15, `${name}: mean red ${meanRed}, mean blue ${meanBlue}`);
  }
});

test('replacement passes keep the standard lights for MToon models', { timeout: 180000 }, async (t) => {
  const { dir, pose, run } = workspace(t);
  const toon = join(dir, 'mtoon.vrm');
  writeMToon(dummy, toon);
  const models = { dummy, toon };
  await Promise.all(
    Object.entries(models).flatMap(([name, file]) => [
      run('render', pose, '--model', file, '--style', 'mannequin', '-o', join(dir, name, 'render')),
      run('preview', pose, '--model', file, '-o', join(dir, name, 'preview')),
    ]),
  );
  const images = [
    ...['color', 'silhouette', 'depth', 'normal', 'part_id'].map((n) => join('render', n + '.png')),
    join('preview', 'debug_sheet.png'),
  ];
  for (const image of images) {
    const a = decode(join(dir, 'dummy', image));
    const b = decode(join(dir, 'toon', image));
    assert.ok(a.data.equals(b.data), image);
  }
});
