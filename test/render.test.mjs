import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { promisify } from 'node:util';
import { PNG } from 'pngjs';
const run = promisify(execFile);
const dir = mkdtempSync(join(tmpdir(), 'studio-'));
const env = { ...process.env, TMPDIR: dir };
delete env.ANIME_POSE_MODEL;
const cli = 'dist/cli.js';
const file = (...p) => join(dir, ...p);
const img = (folder, name) => PNG.sync.read(readFileSync(file(folder, name + '.png')));
const meta = (folder, name) => JSON.parse(readFileSync(file(folder, name + '.json')));
const call = async (...args) =>
  JSON.parse((await run(process.execPath, [cli, ...args], { env, timeout: 60000 })).stdout);
test('Chromium worker, projected geometry and data channels', { timeout: 120000 }, async (t) => {
  const worker = spawn(process.execPath, [cli, 'worker', '--idle', '60'], {
    env,
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  t.after(async () => {
    if (worker.exitCode === null) {
      const exit = once(worker, 'exit');
      worker.kill();
      await exit;
    }
  });
  await Promise.race([
    once(worker.stdout, 'data'),
    once(worker, 'exit').then(() => {
      throw Error('worker failed to start');
    }),
  ]);
  const info = await call('doctor');
  assert.equal(info.pid, worker.pid);
  assert.ok(info.renderer);
  const path = file('pose.json');
  function pose(id, more = {}) {
    writeFileSync(
      path,
      JSON.stringify({
        schemaVersion: '1.0',
        id: 'smoke',
        extends: id,
        camera: { resolution: [300, 400] },
        ...more,
      }),
    );
  }
  pose('wave-casual');
  const first = await call('render', path, '--out', file('first'));
  assert.equal(first.info.pid, worker.pid);
  const a = meta('first', 'keypoints');
  assert.ok(!a.framing.clipped);
  assert.equal(a.people[0].pose_keypoints_2d.length, 54);
  for (const hand of ['left', 'right'])
    assert.equal(a.people[0]['hand_' + hand + '_keypoints_2d'].length, 63);
  assert.ok(a.joints.rightHand[1] > a.joints.rightLowerArm[1]);
  assert.equal(a.vrmVersion, '1');
  const [mask, depth, normal, parts, color, openpose] = [
    'silhouette',
    'depth',
    'normal',
    'part_id',
    'color',
    'openpose',
  ].map((n) => {
    const p = img('first', n);
    assert.equal(p.width, 300);
    assert.equal(p.height, 400);
    return p.data;
  });
  let count = 0,
    bright = 0,
    dark = 255,
    skeleton = 0;
  const palette = new Set(Object.values(a.palette));
  for (let i = 0; i < mask.length; i += 4) {
    const v = mask[i];
    assert.ok(v === 0 || v === 255);
    assert.ok(mask[i + 1] === v && mask[i + 2] === v && mask[i + 3] === 255);
    if (openpose.readUIntBE(i, 3)) skeleton++;
    if (!v) {
      assert.equal(depth.readUIntBE(i, 3) | normal.readUIntBE(i, 3) | parts.readUIntBE(i, 3), 0);
      continue;
    }
    count++;
    assert.ok(depth[i] >= 38 && depth[i] === depth[i + 1] && depth[i] === depth[i + 2]);
    bright = Math.max(bright, depth[i]);
    dark = Math.min(dark, depth[i]);
    assert.ok(palette.has(parts.toString('hex', i, i + 3)));
    const norm = Math.hypot(normal[i] - 127.5, normal[i + 1] - 127.5, normal[i + 2] - 127.5);
    assert.ok(Math.abs(norm - 127.5) < 1);
  }
  assert.ok(bright >= 252 && bright - dark > 70 && count > 6000 && skeleton > 300);
  pose('seated', { bones: { leftLowerLeg: [150, 0, 0] }, camera: { focalLengthMm: 200 } });
  const result = await call('preview', path, '--clamp', '--out', file('sheet'));
  assert.equal(result.info.pid, worker.pid);
  assert.deepEqual(readdirSync(file('sheet')).sort(), ['debug_sheet.png', 'report.json']);
  const report = meta('sheet', 'report');
  assert.ok(report.framing.clipped);
  assert.ok(Math.abs(report.boundsM.min[1]) < 0.0001);
  assert.ok(report.warnings[0].clamped);
  assert.ok(report.joints.rightHand[1] < a.joints.rightHand[1]);
  assert.equal(img('sheet', 'debug_sheet').width, 1120);
  pose('wave-casual');
  await call('render', path, '--style', 'mannequin', '--normal-y', 'down', '--out', file('again'));
  assert.deepEqual(img('again', 'depth').data, depth);
  assert.deepEqual(img('again', 'silhouette').data, mask);
  assert.ok(!img('again', 'color').data.equals(color));
  const comparison = await run(process.execPath, [
    'scripts/compare-normal.mjs',
    file('first'),
    file('again', 'normal.png'),
  ]);
  assert.deepEqual(
    JSON.parse(comparison.stdout).map((a) => a.suggestion),
    ['keep', 'flip', 'keep'],
  );
  const flipped = img('again', 'normal').data;
  for (let i = 0; i < normal.length; i += 4)
    if (mask[i]) assert.ok(Math.abs(normal[i + 1] + flipped[i + 1] - 255) <= 1);
});
