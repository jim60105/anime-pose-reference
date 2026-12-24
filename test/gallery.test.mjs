import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../scripts/gallery.mjs', import.meta.url));
const model = fileURLToPath(new URL('../models/studio.vrm', import.meta.url));

function workspace(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'gallery-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  return cwd;
}

function rejected(cwd, args, reason) {
  const env = { ...process.env, ANIME_POSE_CHROMIUM: join(cwd, 'missing-browser') };
  delete env.ANIME_POSE_MODEL;
  const result = spawnSync(process.execPath, [script, ...args], { cwd, env, encoding: 'utf8' });
  assert.ifError(result.error);
  assert.ok(result.status > 0);
  assert.match(result.stderr, reason);
  assert.equal(existsSync(join(cwd, 'previews')), false);
}

test('gallery preserves existing destinations', (t) => {
  const cwd = workspace(t);
  const dir = join(cwd, 'existing');
  mkdirSync(dir);
  const sentinel = join(dir, 'wave-casual.json');
  writeFileSync(sentinel, 'keep');
  rejected(cwd, [model, dir], /EEXIST/);
  assert.equal(readFileSync(sentinel, 'utf8'), 'keep');
});

test('gallery requires a model for a destination', (t) => {
  const cwd = workspace(t);
  rejected(cwd, ['', 'new'], /須指定模型/);
  assert.equal(existsSync(join(cwd, 'new')), false);
});

test('gallery rejects an empty destination instead of using the default', (t) => {
  const cwd = workspace(t);
  rejected(cwd, [model, ''], /不得為空/);
  assert.equal(existsSync(join(cwd, 'out')), false);
});
