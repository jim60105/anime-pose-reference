import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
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
test('render rejects invalid or missing normal X before creating output', async () => {
  for (const value of [['up'], []]) {
    const out = file('invalid-' + (value[0] ?? 'missing'));
    await assert.rejects(
      run(process.execPath, [cli, 'render', 'wave-casual', '--out', out, '--normal-x', ...value], { env }),
      (error) => Number.isInteger(error.code) && error.code !== 0 && /--normal-x/.test(error.stderr),
    );
    assert.ok(!existsSync(out));
  }
});

function sameImage(a, b, name) {
  const first = img(a, name);
  const second = img(b, name);
  assert.equal(second.width, first.width);
  assert.equal(second.height, first.height);
  assert.deepEqual(second.data, first.data);
}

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
  let rising = 0, falling = 0, risingRed = 0, fallingRed = 0;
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
    const x = (i / 4) % 300;
    if (x > 0 && x < 299 && mask[i - 4] && mask[i + 4]) {
      const before = depth[i] - depth[i - 4];
      const after = depth[i + 4] - depth[i];
      // Near is bright: a surface receding to the right should have more red.
      if (before * after > 0 && Math.abs(before + after) <= 10) {
        if (before > 0) {
          rising++;
          risingRed += normal[i];
        } else {
          falling++;
          fallingRed += normal[i];
        }
      }
    }
    assert.ok(depth[i] >= 38 && depth[i] === depth[i + 1] && depth[i] === depth[i + 2]);
    bright = Math.max(bright, depth[i]);
    dark = Math.min(dark, depth[i]);
    assert.ok(palette.has(parts.toString('hex', i, i + 3)));
    const norm = Math.hypot(normal[i] - 127.5, normal[i + 1] - 127.5, normal[i + 2] - 127.5);
    assert.ok(Math.abs(norm - 127.5) < 1);
  }
  assert.ok(bright >= 252 && bright - dark > 70 && count > 6000 && skeleton > 300);
  assert.ok(count < mask.length / 4);
  assert.ok(rising && falling && fallingRed / falling > risingRed / rising);
  async function renderNormal(folder, ...options) {
    const result = await call('render', path, '--out', file(folder), ...options);
    assert.equal(result.info.pid, worker.pid);
    const image = img(folder, 'normal');
    assert.equal(image.width, 300);
    assert.equal(image.height, 400);
    return image.data;
  }
  const both = await renderNormal('both', '--normal-x', 'left', '--normal-y', 'down');
  const left = await renderNormal('left', '--normal-x', 'left');
  const down = await renderNormal('down', '--normal-y', 'down');
  assert.deepEqual(await renderNormal('explicit', '--normal-x', 'right', '--normal-y', 'up'), normal);
  for (const [rightDir, leftDir] of [['first', 'left'], ['down', 'both']]) {
    for (const name of ['color', 'silhouette', 'depth', 'part_id', 'openpose'])
      sameImage(rightDir, leftDir, name);
    assert.deepEqual(meta(rightDir, 'keypoints'), meta(leftDir, 'keypoints'));
  }
  for (let i = 0; i < mask.length; i += 4) {
    if (!mask[i]) {
      assert.equal(left.readUInt32BE(i), normal.readUInt32BE(i));
      assert.equal(down.readUInt32BE(i), normal.readUInt32BE(i));
      assert.equal(both.readUInt32BE(i), normal.readUInt32BE(i));
      continue;
    }
    assert.ok(Math.abs(left[i] + normal[i] - 255) <= 1);
    assert.equal(left.readUIntBE(i + 1, 3), normal.readUIntBE(i + 1, 3));
    assert.equal(down[i], normal[i]);
    assert.ok(Math.abs(both[i] + down[i] - 255) <= 1);
    assert.equal(both.readUIntBE(i + 1, 3), down.readUIntBE(i + 1, 3));
    assert.ok(Math.abs(both[i + 1] + normal[i + 1] - 255) <= 1);
    assert.equal(both.readUInt16BE(i + 2), normal.readUInt16BE(i + 2));
  }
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
  const preview = await call('preview', path, '--clamp', '--normal-x', 'left', '--out', file('sheet-left'));
  assert.equal(preview.info.pid, worker.pid);
  sameImage('sheet', 'sheet-left', 'debug_sheet');
  assert.deepEqual(meta('sheet-left', 'report'), report);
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
