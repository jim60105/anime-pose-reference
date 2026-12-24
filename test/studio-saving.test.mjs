import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import {
  chmodSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  readlinkSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';
import { connectBackend } from '../dist/backend.js';
import { applyEdits, releasedTargets } from '../dist/edits.js';
import { documentJson, expand, locatePose, parseSource, readSource, root } from '../dist/pose.js';
import { listRuns, newRun, recordRun } from '../dist/runs.js';
import { poseJob } from '../dist/job.js';
import { startStudio } from '../dist/studio/server.js';

const cli = fileURLToPath(new URL('../dist/cli.js', import.meta.url));
const camera = { position: [0, 1, 3], target: [0, 1, 0], focalLengthMm: 50, resolution: [64, 64] };
const target = (offset, poleDirection) => ({ relativeTo: 'hips', offset, poleDirection });
const wrists = {
  leftWrist: target([0.16, 0.06, 0.07], [1, 0, -0.4]),
  rightWrist: target([-0.16, 0.06, 0.07], [-1, 0, -0.4]),
};
const leftArm = { leftUpperArm: [10, 20, 65], leftLowerArm: [0, -40, 5] };
const libraryFile = (name) => locatePose(name);

function temp() {
  return realpathSync(mkdtempSync(join(tmpdir(), 'studio-saving-')));
}
function writeDoc(dir, name, doc) {
  const file = join(dir, name + '.json');
  writeFileSync(file, JSON.stringify(doc, null, 2));
  return file;
}
/** Freezes recursively so any mutation of an input throws in strict mode. */
function freeze(value) {
  if (value && typeof value === 'object') {
    for (const item of Object.values(value)) freeze(item);
    Object.freeze(value);
  }
  return value;
}

test('applyEdits keeps key order and values, and never changes its inputs', () => {
  const dir = temp();
  writeDoc(dir, 'parent', { schemaVersion: '1.0', id: 'parent', camera, bones: { spine: [5, 0, 0] } });
  const file = writeDoc(dir, 'child', {
    $schema: '../schemas/pose.v1.schema.json',
    schemaVersion: '1.0',
    id: 'child',
    description: 'keeps [brackets] and order',
    extends: 'parent.json',
    handPreset: { left: 'fist' },
    bones: { neck: [1, 2, 3] },
    camera: { resolution: [96, 128] },
    grounding: 'none',
  });
  const source = readSource(file);
  const before = structuredClone({ raw: source.raw, pose: source.pose });
  const edits = { head: [10, 20, 30] };
  freeze(source.raw);
  freeze(source.pose);
  freeze(edits);
  const result = applyEdits(source.raw, source.pose, edits);
  assert.deepEqual(Object.keys(result), Object.keys(source.raw));
  assert.deepEqual(result, { ...before.raw, bones: { neck: [1, 2, 3], head: [10, 20, 30] } });
  assert.deepEqual(Object.keys(result.bones), ['neck', 'head']);
  assert.deepEqual({ raw: source.raw, pose: source.pose }, before);
  // The result shares no nested object with the inputs.
  result.bones.neck[0] = 99;
  result.handPreset.left = 'open';
  assert.deepEqual(source.raw, before.raw);
});

test('a finger edited from a hand preset writes only that bone', () => {
  const dir = temp();
  const file = writeDoc(dir, 'point', {
    schemaVersion: '1.0',
    id: 'point',
    camera,
    handPreset: { left: 'point' },
  });
  const source = readSource(file);
  const result = applyEdits(source.raw, source.pose, { leftIndexIntermediate: [0, 0, -20] });
  assert.deepEqual(result.bones, { leftIndexIntermediate: [0, 0, -20] });
  assert.deepEqual(result.handPreset, { left: 'point' });
  assert.equal(result.ikTargets, undefined);
  const saved = parseSource(file, documentJson(result)).pose;
  const preset = expand(source.pose);
  const edited = expand(saved);
  assert.deepEqual(edited.leftIndexIntermediate, [0, 0, -20]);
  for (const name of ['leftIndexProximal', 'leftIndexDistal', 'leftThumbProximal', 'leftLittleDistal'])
    assert.deepEqual(edited[name], preset[name], name);
});

test('editing the upper two bones releases only that limb target', () => {
  const dir = temp();
  writeDoc(dir, 'parent', { schemaVersion: '1.0', id: 'parent', camera, ikTargets: wrists });
  const file = writeDoc(dir, 'child', { schemaVersion: '1.0', id: 'child', extends: 'parent.json' });
  const source = readSource(file);
  assert.deepEqual(releasedTargets(source.pose.ikTargets, leftArm), ['leftWrist']);
  assert.deepEqual(releasedTargets(source.pose.ikTargets, { leftLowerArm: [0, -10, 0] }), ['leftWrist']);
  assert.deepEqual(releasedTargets(undefined, leftArm), []);
  const result = applyEdits(source.raw, source.pose, leftArm);
  assert.deepEqual(result.ikTargets, { rightWrist: wrists.rightWrist });
  const saved = parseSource(file, documentJson(result)).pose;
  assert.deepEqual(Object.keys(saved.ikTargets), ['rightWrist']);
  assert.deepEqual(saved.bones.leftUpperArm, leftArm.leftUpperArm);

  // Only the end bone keeps the target.
  assert.deepEqual(releasedTargets(source.pose.ikTargets, { leftHand: [10, 0, 0] }), []);
  const hand = applyEdits(source.raw, source.pose, { leftHand: [10, 0, 0] });
  assert.ok(!('ikTargets' in hand));
  assert.deepEqual(Object.keys(parseSource(file, documentJson(hand)).pose.ikTargets), [
    'leftWrist',
    'rightWrist',
  ]);
});

test('releasing the last inherited target writes an empty object', () => {
  const dir = temp();
  writeDoc(dir, 'parent', {
    schemaVersion: '1.0',
    id: 'parent',
    camera,
    ikTargets: { leftWrist: wrists.leftWrist },
  });
  const file = writeDoc(dir, 'child', { schemaVersion: '1.0', id: 'child', extends: 'parent.json' });
  const source = readSource(file);
  const result = applyEdits(source.raw, source.pose, { leftUpperArm: [0, 0, 70] });
  assert.deepEqual(result.ikTargets, {});
  assert.deepEqual(parseSource(file, documentJson(result)).pose.ikTargets, {});
});

test('documentJson collapses numeric arrays only', () => {
  const value = {
    description: 'a [\n  1,\n  2\n] b',
    mixed: [1, 'x', 2],
    numbers: [1.5, -2e-7, 3, 1e21],
    nested: [
      [1, 2],
      [3, 4],
    ],
    empty: [],
  };
  const text = documentJson(value);
  assert.deepEqual(JSON.parse(text), value);
  assert.ok(text.endsWith('}\n'));
  assert.ok(text.includes(`"description": ${JSON.stringify(value.description)}`));
  assert.ok(text.includes('"numbers": [1.5, -2e-7, 3, 1e+21]'));
  assert.ok(text.includes('"mixed": [\n    1,\n    "x",\n    2\n  ]'));
  assert.ok(text.includes('"nested": [\n    [1, 2],\n    [3, 4]\n  ]'));
  assert.ok(text.includes('"empty": []'));
});

// ---- Server ----------------------------------------------------------------------------------

function png(seed) {
  const image = new PNG({ width: 8, height: 8 });
  for (let i = 0; i < image.data.length; i += 4) image.data.set([seed * 40, 100, 200, 255], i);
  return PNG.sync.write(image);
}
const sheet = png(3);

/** A studio whose renderer is faked; each call is kept so the posed job can be inspected. */
async function setup(t, options = {}) {
  const dir = temp();
  const studioDir = join(dir, 'studio');
  process.env.ANIME_POSE_STUDIO_DIR = studioDir;
  const jobs = [];
  const control = { fail: false };
  const render =
    options.render ??
    (async (job) => {
      jobs.push(job);
      if (control.fail) throw Error('瀏覽器無法啟動');
      return {
        info: {},
        output: { images: { debug_sheet: sheet.toString('base64') }, metadata: { ik: {} } },
      };
    });
  const studio = await startStudio({ host: '127.0.0.1', port: 0, render });
  t.after(() => studio.close());
  const url = new URL(studio.urls[0]);
  const token = url.searchParams.get('token');
  const base = url.origin;
  const cookie = `pose_studio_${studio.port}=${token}`;
  async function post(path, body, headers = {}) {
    const response = await fetch(base + path, {
      method: 'POST',
      headers: { cookie, origin: base, 'content-type': 'application/json', ...headers },
      body: typeof body === 'string' || body instanceof ReadableStream ? body : JSON.stringify(body),
      ...(body instanceof ReadableStream ? { duplex: 'half' } : {}),
    });
    const type = response.headers.get('content-type') ?? '';
    const data = type.startsWith('application/json')
      ? await response.json()
      : Buffer.from(await response.arrayBuffer());
    return { status: response.status, headers: response.headers, data };
  }
  return { dir, studioDir, studio, base, cookie, jobs, control, post };
}

/** Records a CLI run for a pose file; waits so ids never share a millisecond. */
async function record(file, fields = {}) {
  await sleep(5);
  const source = readSource(file);
  const run = newRun({
    source: 'cli',
    mode: 'preview',
    poseId: source.pose.id,
    poseFile: source.path,
    version: source.version,
    model: join(root, 'models/studio.vrm'),
    style: 'vrm',
    clamp: false,
    limitsFile: null,
    image: 'debug_sheet',
    ...fields,
  });
  recordRun(run, png(1));
  return { run, source };
}
const request = ({ run, source }, bones) => ({ runId: run.id, version: source.version, bones });
/** Reads the first state pushed on the event stream, which reflects a fresh refresh. */
async function streamState(s) {
  const controller = new AbortController();
  const response = await fetch(s.base + '/events', {
    headers: { cookie: s.cookie },
    signal: controller.signal,
  });
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    for await (const chunk of response.body) {
      buffer += decoder.decode(chunk, { stream: true });
      const match = /event: state\ndata: (.*)\n\n/.exec(buffer);
      if (match) return JSON.parse(match[1]);
    }
  } finally {
    controller.abort();
  }
  throw Error('no state received');
}

function snapshotDir(dir) {
  return Object.fromEntries(readdirSync(dir).map((name) => [name, readFileSync(join(dir, name))]));
}

test('write requests are rejected before anything is read, rendered or written', async (t) => {
  const s = await setup(t);
  const file = writeDoc(s.dir, 'arm', { schemaVersion: '1.0', id: 'arm', camera, ikTargets: wrists });
  const recorded = await record(file);
  const valid = request(recorded, { head: [1, 2, 3] });
  const bytes = readFileSync(file);
  const runs = listRuns().length;
  async function expectStatus(path, body, headers, status, what) {
    const response = await s.post(path, body, headers);
    assert.equal(response.status, status, what);
    if (status !== 401) {
      assert.match(response.headers.get('content-type'), /^application\/json/, what);
      assert.equal(typeof response.data.error, 'string', what);
    }
    assert.deepEqual(readFileSync(file), bytes, what);
    assert.equal(s.jobs.length, 0, what);
    assert.equal(listRuns().length, runs, what);
  }
  for (const path of ['/save', '/preview']) {
    await expectStatus(path, valid, { cookie: '' }, 401, 'no cookie');
    await expectStatus(path, valid, { cookie: s.cookie.slice(0, -2) + 'xx' }, 401, 'wrong cookie');
    await expectStatus(path, valid, { origin: '' }, 403, 'missing origin');
    await expectStatus(path, valid, { origin: 'http://evil.example' }, 403, 'foreign origin');
    await expectStatus(path, valid, { origin: s.base.replace('127.0.0.1', 'localhost') }, 403, 'host');
    await expectStatus(path, valid, { 'content-type': 'text/plain' }, 415, 'text/plain');
    await expectStatus(path, valid, { 'content-type': '' }, 415, 'no type');
    const big = JSON.stringify({ ...valid, padding: 'x'.repeat(70000) });
    await expectStatus(path, big, {}, 413, 'content-length');
    const stream = new ReadableStream({
      start(controller) {
        for (let i = 0; i < 9; i++) controller.enqueue(new TextEncoder().encode('x'.repeat(8192)));
        controller.close();
      },
    });
    await expectStatus(path, stream, {}, 413, 'chunked');
    for (const [body, what] of [
      ['{', 'malformed'],
      [{ ...valid, bones: { tail: [0, 0, 0] } }, 'unknown bone'],
      [{ ...valid, bones: { constructor: [0, 0, 0] } }, 'prototype name'],
      [`{"runId":"${valid.runId}","version":"${valid.version}","bones":{"__proto__":[1,2,3]}}`, 'proto'],
      [`{"runId":"${valid.runId}","version":"${valid.version}","bones":{"head":[1,2,1e999]}}`, 'inf'],
      [{ ...valid, bones: { head: [1, 2] } }, 'short vector'],
      [{ ...valid, bones: { head: [1, 2, '3'] } }, 'string angle'],
      [{ ...valid, bones: [] }, 'array bones'],
      [{ ...valid, extra: true }, 'unknown key'],
      [{ runId: valid.runId, bones: valid.bones }, 'no version'],
    ])
      await expectStatus(path, body, {}, 400, what);
    await expectStatus(path, { ...valid, runId: 'missing' }, {}, 404, 'unknown record');
  }
  await expectStatus('/save', { ...valid, bones: {} }, {}, 400, 'empty save');

  const get = await fetch(s.base + '/save', { headers: { cookie: s.cookie } });
  assert.equal(get.status, 405);
  assert.equal(get.headers.get('allow'), 'POST');
  const root = await fetch(s.base + '/', { method: 'POST', headers: { cookie: s.cookie } });
  assert.equal(root.status, 405);
  assert.equal(root.headers.get('allow'), 'GET');
});

test('saving a derived pose replaces only the edited bone', async (t) => {
  const s = await setup(t);
  const parent = writeDoc(s.dir, 'parent', {
    schemaVersion: '1.0',
    id: 'parent',
    camera,
    bones: { head: [0, 5, 0] },
  });
  const parentBytes = readFileSync(parent);
  const doc = {
    schemaVersion: '1.0',
    id: 'child',
    description: '[keep]',
    extends: 'parent.json',
    handPreset: { right: 'peace' },
    camera: { focalLengthMm: 35 },
    bones: { neck: [1, 2, 3] },
    hipsOffset: [0, 0.1, 0],
  };
  const file = writeDoc(s.dir, 'child', doc);
  chmodSync(file, 0o640);
  const recorded = await record(file);
  const reply = await s.post('/save', request(recorded, { head: [10, 20, 30] }));
  assert.equal(reply.status, 200);
  assert.equal(reply.data.path, file);
  assert.equal(reply.data.previewError, null);
  const saved = JSON.parse(readFileSync(file, 'utf8'));
  assert.deepEqual(Object.keys(saved), Object.keys(doc));
  assert.deepEqual(saved, { ...doc, bones: { neck: [1, 2, 3], head: [10, 20, 30] } });
  assert.match(readFileSync(file, 'utf8'), /"head": \[10, 20, 30\]/);
  assert.deepEqual(readFileSync(parent), parentBytes);
  assert.equal(statSync(file).mode & 0o777, 0o640);
  assert.deepEqual(
    readdirSync(s.dir).filter((name) => name.endsWith('.tmp')),
    [],
  );

  // The save is followed by a new studio record and the reply carries the new state.
  const latest = listRuns()[0];
  assert.equal(latest.source, 'studio');
  assert.equal(latest.mode, 'preview');
  assert.equal(latest.image, 'debug_sheet');
  assert.equal(latest.poseFile, file);
  assert.equal(latest.version, readSource(file).version);
  assert.equal(reply.data.state.current.runId, latest.id);
  assert.equal(reply.data.state.current.version, latest.version);
  assert.equal(reply.data.state.current.sheet.runId, latest.id);
  assert.equal(s.jobs.length, 1);
  assert.equal(s.jobs[0].mode, 'preview');
  assert.equal(s.jobs[0].model, join(root, 'models/studio.vrm'));
  assert.equal(s.jobs[0].normalX, 'right');
  assert.equal(s.jobs[0].normalY, 'up');
});

test('a changed pose file or parent answers 409 with the current pose', async (t) => {
  const s = await setup(t);
  const parent = writeDoc(s.dir, 'parent', { schemaVersion: '1.0', id: 'parent', camera });
  const file = writeDoc(s.dir, 'child', { schemaVersion: '1.0', id: 'child', extends: 'parent.json' });
  const recorded = await record(file);

  writeDoc(s.dir, 'child', { schemaVersion: '1.0', id: 'ai-rewrite', extends: 'parent.json' });
  const aiBytes = readFileSync(file);
  for (const path of ['/save', '/preview']) {
    const reply = await s.post(path, request(recorded, { head: [1, 2, 3] }));
    assert.equal(reply.status, 409, path);
    assert.equal(typeof reply.data.error, 'string');
    assert.equal(reply.data.current.poseId, 'ai-rewrite');
    assert.equal(reply.data.current.version, readSource(file).version);
    assert.equal(reply.data.current.runId, recorded.run.id);
    assert.equal(reply.data.current.path, file);
    assert.deepEqual(readFileSync(file), aiBytes);
  }

  // A parent change alone is a conflict as well.
  const fresh = { run: recorded.run, source: readSource(file) };
  writeDoc(s.dir, 'parent', { schemaVersion: '1.0', id: 'parent', camera, bones: { spine: [9, 0, 0] } });
  const reply = await s.post('/save', request(fresh, { head: [1, 2, 3] }));
  assert.equal(reply.status, 409);
  assert.deepEqual(reply.data.current.pose.bones.spine, [9, 0, 0]);
  assert.deepEqual(readFileSync(file), aiBytes);
  assert.equal(s.jobs.length, 0);
  assert.ok(listRuns().every((run) => run.source === 'cli'));
});

test('two saves from the same version: only the first one wins', async (t) => {
  const s = await setup(t);
  const file = writeDoc(s.dir, 'pose', { schemaVersion: '1.0', id: 'pose', camera });
  const recorded = await record(file);
  const replies = await Promise.all([
    s.post('/save', request(recorded, { head: [1, 0, 0] })),
    s.post('/save', request(recorded, { head: [2, 0, 0] })),
  ]);
  assert.deepEqual(replies.map((r) => r.status).sort(), [200, 409]);
  const winner = replies.find((r) => r.status === 200);
  const head = JSON.parse(readFileSync(file, 'utf8')).bones.head;
  assert.deepEqual(head, winner === replies[0] ? [1, 0, 0] : [2, 0, 0]);
  const loser = replies.find((r) => r.status === 409);
  assert.equal(loser.data.current.version, readSource(file).version);
});

test('symbolic links survive and pruned records can still be saved', async (t) => {
  const s = await setup(t);
  mkdirSync(join(s.dir, 'real'));
  mkdirSync(join(s.dir, 'links'));
  const real = writeDoc(join(s.dir, 'real'), 'pose', { schemaVersion: '1.0', id: 'pose', camera });
  const link = join(s.dir, 'links', 'pose.json');
  symlinkSync(real, link);
  // The CLI records the canonical path, as locatePose returns it.
  const recorded = await record(locatePose(link));
  assert.equal(recorded.run.poseFile, real);
  // Seen once by the server, then removed from disk as pruning would.
  assert.equal((await s.post('/preview', request(recorded, {}))).status, 200);
  rmSync(join(s.studioDir, 'runs', recorded.run.id), { recursive: true });
  assert.equal(listRuns().length, 0);

  const reply = await s.post('/save', request(recorded, { head: [4, 5, 6] }));
  assert.equal(reply.status, 200);
  assert.equal(reply.data.path, real);
  assert.ok(lstatSync(link).isSymbolicLink());
  assert.equal(readlinkSync(link), real);
  assert.deepEqual(JSON.parse(readFileSync(link, 'utf8')).bones.head, [4, 5, 6]);
});

test('built-in poses are saved as new files that extend them', async (t) => {
  const s = await setup(t);
  const library = realpathSync(join(root, 'poses'));
  const before = snapshotDir(library);
  const recorded = await record(libraryFile('wave-casual'));
  assert.equal(recorded.run.poseFile, join(library, 'wave-casual.json'));
  const first = await s.post('/save', request(recorded, { head: [5, 10, 0] }));
  const second = await s.post('/save', request(recorded, { neck: [3, 0, 0] }));
  assert.equal(first.status, 200);
  assert.equal(second.status, 200);
  const poses = join(realpathSync(s.studioDir), 'poses');
  assert.equal(first.data.path, join(poses, 'wave-casual-edit.json'));
  assert.equal(second.data.path, join(poses, 'wave-casual-edit-2.json'));
  for (const { data } of [first, second]) assert.ok(isAbsolute(data.path));
  assert.deepEqual(JSON.parse(readFileSync(first.data.path, 'utf8')), {
    schemaVersion: '1.0',
    id: 'wave-casual-edit',
    extends: 'wave-casual',
    bones: { head: [5, 10, 0] },
  });
  assert.deepEqual(JSON.parse(readFileSync(second.data.path, 'utf8')).bones, { neck: [3, 0, 0] });
  for (const file of [first.data.path, second.data.path]) {
    const { stdout } = await promisify(execFile)(process.execPath, [cli, 'validate', file]);
    assert.equal(JSON.parse(stdout).pose.id, 'wave-casual-edit');
  }
  assert.equal(first.data.state.current.path, first.data.path);
  assert.equal(second.data.state.current.path, second.data.path);
  assert.deepEqual(snapshotDir(library), before);
  assert.deepEqual(readdirSync(poses).sort(), ['wave-casual-edit-2.json', 'wave-casual-edit.json']);

  // Saving again from the new file writes that file in place instead of branching once more.
  const current = second.data.state.current;
  const third = await s.post('/save', {
    runId: current.runId,
    version: current.version,
    bones: { spine: [2, 0, 0] },
  });
  assert.equal(third.status, 200);
  assert.equal(third.data.path, second.data.path);
  assert.deepEqual(readdirSync(poses).length, 2);
  assert.deepEqual(snapshotDir(library), before);
});

test('preview uses the pose that saving would produce and changes nothing', async (t) => {
  const s = await setup(t);
  writeDoc(s.dir, 'parent', { schemaVersion: '1.0', id: 'parent', camera, ikTargets: wrists });
  const file = writeDoc(s.dir, 'child', { schemaVersion: '1.0', id: 'child', extends: 'parent.json' });
  const recorded = await record(file);
  const bytes = readFileSync(file);
  const runs = listRuns();

  const shot = await s.post('/preview', request(recorded, leftArm));
  assert.equal(shot.status, 200);
  assert.equal(shot.headers.get('content-type'), 'image/png');
  assert.deepEqual(shot.data, sheet);
  assert.deepEqual(readFileSync(file), bytes);
  assert.deepEqual(listRuns(), runs);
  const previewed = s.jobs[0].pose;
  assert.deepEqual(Object.keys(previewed.ikTargets), ['rightWrist']);
  assert.deepEqual(previewed.bones.leftUpperArm, leftArm.leftUpperArm);

  const saved = await s.post('/save', request(recorded, leftArm));
  assert.equal(saved.status, 200);
  assert.deepEqual(s.jobs[1], s.jobs[0]);
  assert.deepEqual(Object.keys(readSource(file).pose.ikTargets), ['rightWrist']);

  // Built-in poses preview the derived document, including its id drawn on the sheet.
  const builtin = await record(libraryFile('wave-casual'));
  assert.equal((await s.post('/preview', request(builtin, { head: [1, 0, 0] }))).status, 200);
  assert.equal(s.jobs[2].pose.id, 'wave-casual-edit');
  assert.ok(!readdirSync(s.studioDir).includes('poses'));
  assert.equal((await s.post('/save', request(builtin, { head: [1, 0, 0] }))).status, 200);
  assert.deepEqual(s.jobs[3], s.jobs[2]);
});

test('a failed re-shoot still saves and records a run without an image', async (t) => {
  const s = await setup(t);
  const file = writeDoc(s.dir, 'pose', { schemaVersion: '1.0', id: 'pose', camera });
  const recorded = await record(file);
  s.control.fail = true;
  const reply = await s.post('/save', request(recorded, { head: [7, 0, 0] }));
  assert.equal(reply.status, 200);
  assert.match(reply.data.previewError, /瀏覽器無法啟動/);
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')).bones.head, [7, 0, 0]);
  const latest = listRuns()[0];
  assert.equal(latest.source, 'studio');
  assert.equal(latest.image, null);
  assert.equal(reply.data.state.current.runId, latest.id);
  assert.equal(reply.data.state.current.version, readSource(file).version);

  const failed = await s.post('/preview', request({ run: latest, source: readSource(file) }, {}));
  assert.equal(failed.status, 500);
  assert.match(failed.data.error, /瀏覽器無法啟動/);
});

test('a missing limits file is reported without failing the save', async (t) => {
  const s = await setup(t);
  const file = writeDoc(s.dir, 'pose', { schemaVersion: '1.0', id: 'pose', camera });
  const limits = join(s.dir, 'limits.json');
  writeFileSync(limits, JSON.stringify({ head: { x: [-10, 10] } }));
  const recorded = await record(file, { limitsFile: limits });
  rmSync(limits);
  const reply = await s.post('/save', request(recorded, { head: [3, 0, 0] }));
  assert.equal(reply.status, 200);
  assert.match(reply.data.previewError, /重拍失敗/);
  assert.equal(s.jobs.length, 0);

  writeDoc(s.dir, 'pose', { schemaVersion: '1.0', id: 'ai', camera });
  const conflict = await s.post('/save', request(recorded, { head: [4, 0, 0] }));
  assert.equal(conflict.status, 409);
  assert.match(conflict.data.error, /角度限制檔/);
  assert.equal(conflict.data.current.poseId, 'ai');
  assert.ok(conflict.data.current.limits.head);
});

test('an unwritable record directory still follows the new built-in copy', async (t) => {
  const s = await setup(t);
  const recorded = await record(libraryFile('wave-casual'));
  const runsDir = join(s.studioDir, 'runs');
  chmodSync(runsDir, 0o500);
  t.after(() => chmodSync(runsDir, 0o700));
  const reply = await s.post('/save', request(recorded, { head: [2, 4, 0] }));
  assert.equal(reply.status, 200);
  assert.match(reply.data.previewError, /執行紀錄寫入失敗/);
  const created = join(realpathSync(s.studioDir), 'poses', 'wave-casual-edit.json');
  assert.equal(reply.data.path, created);
  assert.equal(reply.data.state.current.path, created);
  assert.equal(listRuns().length, 1);

  // The in-memory record keeps serving the model and accepts the next save in place.
  const current = reply.data.state.current;
  const model = await fetch(`${s.base}/runs/${current.runId}/model`, { headers: { cookie: s.cookie } });
  assert.equal(model.status, 200);
  await model.arrayBuffer();
  const again = await s.post('/save', {
    runId: current.runId,
    version: current.version,
    bones: { head: [3, 4, 0] },
  });
  assert.equal(again.status, 200);
  assert.equal(again.data.path, created);
  assert.deepEqual(JSON.parse(readFileSync(created, 'utf8')).bones.head, [3, 4, 0]);

  // A later CLI run still takes over from the in-memory record.
  chmodSync(runsDir, 0o700);
  const other = writeDoc(s.dir, 'other', { schemaVersion: '1.0', id: 'other', camera });
  await record(other);
  assert.equal((await streamState(s)).current.path, other);
});

test('CLI runs made during or after a save are followed', async (t) => {
  let release = () => {};
  let gate = Promise.resolve();
  const s = await setup(t, {
    render: async () => {
      await gate;
      return { info: {}, output: { images: { debug_sheet: sheet.toString('base64') }, metadata: {} } };
    },
  });
  const file = writeDoc(s.dir, 'pose', { schemaVersion: '1.0', id: 'pose', camera });
  const other = writeDoc(s.dir, 'other', { schemaVersion: '1.0', id: 'other', camera });
  const saved = await s.post('/save', request(await record(file), { head: [1, 0, 0] }));
  assert.equal(saved.data.state.current.path, file);
  await record(other);
  assert.equal((await streamState(s)).current.path, other);

  // A run recorded while the save is still re-shooting is newer than the save.
  gate = new Promise((resolve) => (release = resolve));
  const pending = s.post('/save', request(await record(file), { head: [2, 0, 0] }));
  await sleep(100);
  await record(other);
  release();
  const reply = await pending;
  assert.equal(reply.status, 200);
  assert.equal(reply.data.state.current.path, other);
  assert.equal(listRuns()[1].source, 'studio');
});

test('write failures and unreadable pose files leave the file intact', async (t) => {
  const s = await setup(t);
  const folder = join(s.dir, 'locked');
  mkdirSync(folder);
  const file = writeDoc(folder, 'pose', { schemaVersion: '1.0', id: 'pose', camera });
  const recorded = await record(file);
  const bytes = readFileSync(file);
  chmodSync(folder, 0o500);
  t.after(() => chmodSync(folder, 0o700));
  const denied = await s.post('/save', request(recorded, { head: [1, 0, 0] }));
  assert.equal(denied.status, 500);
  assert.match(denied.data.error, /寫入失敗/);
  assert.deepEqual(readFileSync(file), bytes);
  assert.deepEqual(readdirSync(folder), ['pose.json']);
  chmodSync(folder, 0o700);

  writeFileSync(file, '{ "schemaVersion": ');
  const broken = await s.post('/save', request(recorded, { head: [1, 0, 0] }));
  assert.equal(broken.status, 422);
  assert.match(broken.data.error, /姿勢檔無法讀取/);
  assert.equal(readFileSync(file, 'utf8'), '{ "schemaVersion": ');
  rmSync(file);
  const missing = await s.post('/preview', request(recorded, {}));
  assert.equal(missing.status, 422);
  assert.equal(s.jobs.length, 0);
});

test('closing the studio finishes the running save and drops queued ones', async (t) => {
  let release;
  const gate = new Promise((resolve) => (release = resolve));
  const s = await setup(t, {
    render: async () => {
      await gate;
      return { info: {}, output: { images: { debug_sheet: sheet.toString('base64') }, metadata: {} } };
    },
  });
  const first = writeDoc(s.dir, 'first', { schemaVersion: '1.0', id: 'first', camera });
  const second = writeDoc(s.dir, 'second', { schemaVersion: '1.0', id: 'second', camera });
  const running = s.post('/save', request(await record(first), { head: [7, 0, 0] })).catch(() => null);
  const queued = request(await record(second), { head: [8, 0, 0] });
  await sleep(100);
  const waiting = s.post('/save', queued).catch(() => null);
  await sleep(100);
  const closed = s.studio.close();
  await sleep(50);
  release();
  await closed;
  // The running save completed its record before close() resolved; the queued one never started.
  assert.deepEqual(JSON.parse(readFileSync(first, 'utf8')).bones.head, [7, 0, 0]);
  const studioRuns = listRuns().filter((run) => run.source === 'studio');
  assert.deepEqual(
    studioRuns.map((run) => run.poseFile),
    [first],
  );
  assert.equal(JSON.parse(readFileSync(second, 'utf8')).bones, undefined);
  await Promise.all([running, waiting]);
});

test('a saved arm angle replaces the released wrist target in a real render', async (t) => {
  const backend = await connectBackend();
  t.after(() => backend.close());
  const outputs = [];
  const render = async (job) => {
    const output = await backend.render(job);
    outputs.push(output);
    return { info: backend.info, output };
  };
  const s = await setup(t, { render });
  const neutral = libraryFile('standing-neutral');
  const doc = {
    schemaVersion: '1.0',
    id: 'ik-save',
    extends: neutral,
    camera: { resolution: [64, 64] },
  };
  const file = writeDoc(s.dir, 'ik-save', { ...doc, ikTargets: wrists });
  const recorded = await record(file);
  const solved = (await s.post('/preview', request(recorded, {}))).status;
  assert.equal(solved, 200);
  const reply = await s.post('/save', request(recorded, leftArm));
  assert.equal(reply.status, 200);
  assert.equal(reply.data.previewError, null);
  assert.deepEqual(Object.keys(readSource(file).pose.ikTargets), ['rightWrist']);
  const [before, after] = outputs.map((output) => output.metadata);
  assert.deepEqual(Object.keys(after.ik), ['rightWrist']);

  // Expected joints: the same angles written by hand, with only the right wrist target.
  const expected = writeDoc(s.dir, 'fk', {
    ...doc,
    ikTargets: { rightWrist: wrists.rightWrist },
    bones: leftArm,
  });
  const { pose } = readSource(expected);
  const record0 = listRuns()[0];
  const reference = await backend.render(
    poseJob(pose, {
      mode: 'preview',
      model: record0.model,
      style: 'vrm',
      normalX: 'right',
      normalY: 'up',
      limits: (await import('../dist/pose.js')).loadLimits(),
      clamp: false,
    }),
  );
  const distance = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));
  for (const name of ['leftUpperArm', 'leftLowerArm', 'leftHand'])
    assert.ok(distance(after.joints[name], reference.metadata.joints[name]) <= 0.001, name);
  // The solved arm differs, so the saved angles really took effect.
  assert.ok(distance(before.joints.leftHand, after.joints.leftHand) > 0.01);
  assert.equal(record0.source, 'studio');
  assert.equal(record0.image, 'debug_sheet');
});
