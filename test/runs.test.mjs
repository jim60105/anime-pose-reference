import test from 'node:test';
import assert from 'node:assert/strict';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { root } from '../dist/pose.js';
import { listRuns, newRun, readRunImage, recordRun, studioDirectory } from '../dist/runs.js';

const fields = {
  source: 'cli',
  mode: 'preview',
  poseId: 'sample',
  poseFile: '/poses/sample.json',
  version: 'a'.repeat(64),
  model: '/models/sample.vrm',
  style: 'vrm',
  clamp: false,
  limitsFile: null,
  image: 'debug_sheet',
};
const png = Buffer.from('not really a png');
function isolate() {
  const dir = mkdtempSync(join(tmpdir(), 'runs-'));
  process.env.ANIME_POSE_STUDIO_DIR = dir;
  return join(dir, 'runs');
}
// Records with fixed, increasing timestamps so retention order is deterministic.
function record(index, mode) {
  const createdAt = new Date(Date.UTC(2026, 0, 1, 0, 0, index)).toISOString();
  const id = createdAt.replace(/[:.]/g, '-') + '-' + index.toString(16).padStart(8, '0');
  return { ...fields, id, createdAt, mode, image: mode === 'preview' ? 'debug_sheet' : 'color' };
}

test('studio directory follows a non-empty environment variable', () => {
  process.env.ANIME_POSE_STUDIO_DIR = '';
  assert.equal(studioDirectory(), join(root, 'out/.studio'));
  process.env.ANIME_POSE_STUDIO_DIR = '/srv/studio';
  assert.equal(studioDirectory(), '/srv/studio');
});

test('new runs get a fresh time-based id', () => {
  const run = newRun(fields);
  assert.match(run.id, /^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z-[0-9a-f]{8}$/);
  assert.equal(run.id.slice(0, 24), run.createdAt.replace(/[:.]/g, '-'));
  assert.deepEqual(
    { ...run, id: undefined, createdAt: undefined },
    { ...fields, id: undefined, createdAt: undefined },
  );
  const old = record(1, 'preview');
  const copy = newRun({ ...old, source: 'studio' });
  assert.notEqual(copy.id, old.id);
  assert.notEqual(copy.createdAt, old.createdAt);
});

test('records are written privately and read back', () => {
  const runs = isolate();
  const run = newRun(fields);
  recordRun(run, png);
  assert.deepEqual(listRuns(), [run]);
  assert.deepEqual(readRunImage(run.id), png);
  assert.deepEqual(readdirSync(runs), [run.id]);
  assert.equal(statSync(runs).mode & 0o777, 0o700);
  assert.equal(statSync(join(runs, run.id)).mode & 0o777, 0o700);
  for (const name of ['run.json', 'image.png'])
    assert.equal(statSync(join(runs, run.id, name)).mode & 0o777, 0o600);
  const blank = newRun({ ...fields, image: null });
  recordRun(blank, null);
  assert.equal(listRuns().length, 2);
  assert.ok(!existsSync(join(runs, blank.id, 'image.png')));
  assert.throws(() => readRunImage(blank.id), /ENOENT/);
});

test('retention keeps the newest 20 runs of each mode and lists newest first', () => {
  const runs = isolate();
  const all = [];
  for (let i = 0; i < 40; i++) {
    const run = record(i, i % 2 ? 'render' : 'preview');
    recordRun(run, png);
    all.push(run);
  }
  assert.equal(listRuns().length, 40);
  const extra = record(40, 'render');
  recordRun(extra, png);
  const listed = listRuns();
  assert.equal(listed.length, 40);
  // Index 1 is the oldest render; index 0, the oldest run overall, is a preview and stays.
  assert.ok(!existsSync(join(runs, all[1].id)));
  assert.equal(listed.filter((r) => r.mode === 'preview').length, 20);
  assert.deepEqual(
    listed.map((r) => r.id),
    [...all.filter((_, i) => i !== 1), extra].map((r) => r.id).reverse(),
  );
});

test('stale temporary directories are removed, fresh ones are kept', () => {
  const runs = isolate();
  mkdirSync(join(runs, '.tmp-old'), { recursive: true });
  mkdirSync(join(runs, '.tmp-new'));
  const past = new Date(Date.now() - 2 * 60 * 60 * 1000);
  utimesSync(join(runs, '.tmp-old'), past, past);
  recordRun(newRun(fields), png);
  assert.ok(!existsSync(join(runs, '.tmp-old')));
  assert.ok(existsSync(join(runs, '.tmp-new')));
});

test('damaged records are skipped', () => {
  const runs = isolate();
  const good = record(5, 'preview');
  recordRun(good, png);
  const damage = (run, text) => {
    mkdirSync(join(runs, run.id));
    writeFileSync(join(runs, run.id, 'run.json'), text);
  };
  damage(record(6, 'preview'), '{"id":');
  const partial = record(7, 'render');
  damage(partial, JSON.stringify({ ...partial, model: undefined }));
  damage(record(8, 'render'), JSON.stringify(record(9, 'render')));
  mkdirSync(join(runs, record(10, 'preview').id));
  mkdirSync(join(runs, 'not-a-run'));
  assert.deepEqual(listRuns(), [good]);
});

test('ids that escape the records directory are rejected', () => {
  const runs = isolate();
  for (const id of ['../x', '2026-01-01T00-00-00-000Z-00000000/../../x', ''])
    assert.throws(() => readRunImage(id), /ID/);
  assert.throws(() => recordRun({ ...newRun(fields), id: '../evil' }, png));
  assert.ok(!existsSync(runs));
});

test('a missing records directory lists nothing', () => {
  isolate();
  process.env.ANIME_POSE_STUDIO_DIR = join(process.env.ANIME_POSE_STUDIO_DIR, 'missing');
  assert.deepEqual(listRuns(), []);
});

test('image and image field must agree', () => {
  isolate();
  assert.throws(() => recordRun(newRun({ ...fields, image: 'color' }), null), /image/);
  assert.throws(() => recordRun(newRun({ ...fields, image: null }), png), /image/);
  assert.deepEqual(listRuns(), []);
});
