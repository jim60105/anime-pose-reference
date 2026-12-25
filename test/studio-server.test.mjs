import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { get } from 'node:http';
import { connect, createServer } from 'node:net';
import { networkInterfaces, tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';
import { connectBackend } from '../dist/backend.js';
import { expand, loadLimits, readSource, root } from '../dist/pose.js';
import { newRun, recordRun } from '../dist/runs.js';
import { startStudio } from '../dist/studio/server.js';

const cli = fileURLToPath(new URL('../dist/cli.js', import.meta.url));
const camera = { position: [0, 1, 3], target: [0, 1, 0], focalLengthMm: 50, resolution: [64, 64] };

/** Each test gets its own record directory; the server reads the variable on every refresh. */
function isolate() {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'studio-server-')));
  process.env.ANIME_POSE_STUDIO_DIR = join(dir, 'studio');
  return dir;
}
function writePose(dir, name, fields) {
  const file = join(dir, name + '.json');
  writeFileSync(file, JSON.stringify({ schemaVersion: '1.0', id: name, ...fields }));
  return file;
}
function png(seed) {
  const image = new PNG({ width: 48, height: 32 });
  for (let i = 0; i < image.data.length; i += 4)
    image.data.set([seed * 40, 120, 200 - seed * 30, 255], i);
  return PNG.sync.write(image);
}
let seed = 0;
/** Records a run like the CLI does; waits a little so ids never share a millisecond. */
async function record(file, mode = 'preview', version, options = {}) {
  await sleep(5);
  let source;
  try {
    source = readSource(file);
  } catch {
    source = { path: file, pose: { id: 'broken' }, version: 'f'.repeat(64) };
  }
  const image = mode === 'preview' ? 'debug_sheet' : 'color';
  const run = newRun({
    source: 'cli',
    mode,
    poseId: source.pose.id,
    poseFile: source.path,
    version: version ?? source.version,
    model: '/models/sample.vrm',
    style: 'vrm',
    clamp: false,
    limitsFile: null,
    image,
    ...options,
  });
  const data = png(++seed % 5);
  recordRun(run, data);
  return { run, data };
}
function access(studio) {
  const url = new URL(studio.urls[0]);
  const token = url.searchParams.get('token');
  return { base: url.origin, token, cookie: `pose_studio_${studio.port}=${token}` };
}
async function deadline(promise, ms, what) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(Error('timed out: ' + what)), ms);
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/** Minimal SSE reader that keeps every received state. */
async function watch(url, cookie) {
  const controller = new AbortController();
  const response = await fetch(url, { headers: cookie ? { cookie } : {}, signal: controller.signal });
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type'), /^text\/event-stream/);
  const states = [];
  const listeners = new Set();
  (async () => {
    const decoder = new TextDecoder();
    let buffer = '';
    try {
      for await (const chunk of response.body) {
        buffer += decoder.decode(chunk, { stream: true });
        let end;
        while ((end = buffer.indexOf('\n\n')) >= 0) {
          const lines = buffer.slice(0, end).split('\n');
          buffer = buffer.slice(end + 2);
          if (!lines.includes('event: state')) continue;
          const data = lines.filter((line) => line.startsWith('data: ')).map((line) => line.slice(6));
          states.push(JSON.parse(data.join('\n')));
          for (const listener of listeners) listener();
        }
      }
    } catch {
      // Aborted or closed by the server.
    }
  })();
  return {
    states,
    latest: () => states.at(-1),
    until(predicate, ms = 2000) {
      return new Promise((resolve, reject) => {
        const check = () => {
          const state = states.at(-1);
          if (!state || !predicate(state)) return false;
          listeners.delete(check);
          clearTimeout(timer);
          resolve(state);
          return true;
        };
        const timer = setTimeout(() => {
          listeners.delete(check);
          reject(Error('state not reached in ' + ms + ' ms; last: ' + JSON.stringify(states.at(-1))));
        }, ms);
        if (!check()) listeners.add(check);
      });
    },
    close: () => controller.abort(),
  };
}

/** GET on a fresh socket, so a restarted server is never reached through a pooled dead connection. */
function status(url, headers = {}) {
  return new Promise((resolve, reject) =>
    get(url, { headers, agent: false }, (response) => {
      response.resume();
      resolve(response.statusCode);
    }).on('error', reject),
  );
}

/** Sends a raw request target that WHATWG URL parsing would reject. */
function raw(port, target) {
  return new Promise((resolve, reject) => {
    const socket = connect(port, '127.0.0.1', () =>
      socket.end(`GET ${target} HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n`),
    );
    let text = '';
    socket.on('data', (chunk) => (text += chunk));
    socket.on('end', () => resolve(text));
    socket.on('error', reject);
  });
}

test('access control, fixed routes and headers', async (t) => {
  const dir = isolate();
  let studio = await startStudio({ host: '127.0.0.1', port: 0 });
  t.after(() => studio.close());
  assert.equal(studio.host, '127.0.0.1');
  assert.ok(studio.port > 0);
  assert.match(
    studio.urls[0],
    new RegExp(`^http://127\\.0\\.0\\.1:${studio.port}/\\?token=[\\w-]{43}$`),
  );
  const { base, token, cookie } = access(studio);

  const page = await fetch(studio.urls[0]);
  assert.equal(page.status, 200);
  assert.match(page.headers.get('content-type'), /^text\/html/);
  assert.equal(
    page.headers.get('set-cookie'),
    `pose_studio_${studio.port}=${token}; HttpOnly; SameSite=Strict; Path=/`,
  );
  assert.match(await page.text(), /<main id="viewport">/);
  assert.equal(page.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(page.headers.get('referrer-policy'), 'no-referrer');
  assert.equal(page.headers.get('cache-control'), 'no-store');
  assert.match(page.headers.get('content-security-policy'), /script-src 'self'.*frame-ancestors 'none'/);
  for (const [path, type] of [
    ['/page.js', /^text\/javascript/],
    ['/studio.css', /^text\/css/],
  ]) {
    const asset = await fetch(base + path, { headers: { cookie } });
    assert.equal(asset.status, 200, path);
    assert.match(asset.headers.get('content-type'), type);
  }

  const pose = writePose(dir, 'secret-pose', { camera });
  const { run, data } = await record(pose);
  const wrong = { cookie: `pose_studio_${studio.port}=${'x'.repeat(43)}` };
  for (const path of ['/', '/events', '/runs/x/image', `/runs/${run.id}/image`])
    for (const [query, headers] of [
      ['', {}],
      ['?token=wrong', {}],
      ['', wrong],
    ]) {
      const response = await fetch(base + path + query, { headers });
      assert.equal(response.status, 401, path + query);
      assert.equal(response.headers.get('set-cookie'), null);
      const body = await response.text();
      assert.ok(!body.includes('secret-pose') && !body.includes(dir), body);
      assert.match(response.headers.get('content-type'), /^text\/plain/);
    }
  assert.equal((await fetch(base + '/', { method: 'POST' })).status, 401);

  const image = await fetch(`${base}/runs/${run.id}/image`, { headers: { cookie } });
  assert.equal(image.status, 200);
  assert.equal(image.headers.get('content-type'), 'image/png');
  assert.deepEqual(Buffer.from(await image.arrayBuffer()), data);
  for (const path of [
    '/runs/2026-01-01T00-00-00-000Z-00000000/image',
    '/runs/..%2F..%2Fpackage.json/image',
    '/runs/%E0%A4%A/image',
    '/package.json',
    '/dist/web/page.js',
  ])
    assert.equal((await fetch(base + path, { headers: { cookie } })).status, 404, path);
  const post = await fetch(base + '/', { method: 'POST', headers: { cookie } });
  assert.equal(post.status, 405);
  assert.equal(post.headers.get('allow'), 'GET');

  // Request targets that the WHATWG URL parser rejects must not take the server down.
  for (const target of ['//', 'http://[', '/?token=%'])
    assert.match(await raw(studio.port, target), /^HTTP\/1\.1 401/);
  assert.equal((await fetch(base + '/', { headers: { cookie } })).status, 200);

  // Closing with a live event stream still finishes.
  const events = await watch(base + '/events', cookie);
  await events.until((state) => state.runs.length === 1);
  await deadline(studio.close(), 3000, 'close with SSE client');

  // A restart on the same port issues a new token; the previous cookie no longer works.
  studio = await startStudio({ host: '127.0.0.1', port: studio.port });
  assert.equal(await status(base + '/', { cookie }), 401);
  assert.equal(await status(base + '/', { cookie: access(studio).cookie }), 200);
});

test('state follows the newest record, its pose file and its parents', async (t) => {
  const dir = isolate();
  const studio = await startStudio({ host: '127.0.0.1', port: 0 });
  t.after(() => studio.close());
  const { base, cookie } = access(studio);
  const events = await watch(base + '/events', cookie);
  t.after(() => events.close());

  const initial = await events.until(() => true);
  assert.equal(typeof initial.instance, 'string');
  assert.deepEqual(
    { ...initial, instance: undefined, revision: undefined },
    {
      instance: undefined,
      revision: undefined,
      runs: [],
      current: null,
      error: null,
    },
  );

  const a = writePose(dir, 'pose-a', { camera });
  const sheetA = (await record(a)).run;
  let state = await events.until((s) => s.current?.sheet?.runId === sheetA.id);
  assert.deepEqual(state.current, {
    runId: sheetA.id,
    poseId: 'pose-a',
    path: a,
    version: readSource(a).version,
    sheet: { runId: sheetA.id, version: sheetA.version },
    model: 'sample.vrm',
    pose: readSource(a).pose,
    presetBones: {},
    limits: loadLimits(),
    clamp: false,
    modelKey: null,
  });
  assert.deepEqual(state.runs, [
    {
      id: sheetA.id,
      createdAt: sheetA.createdAt,
      source: 'cli',
      mode: 'preview',
      poseId: 'pose-a',
      image: 'debug_sheet',
    },
  ]);

  // A render after the preview is listed, but the four-view sheet stays current.
  const colorA = (await record(a, 'render')).run;
  state = await events.until((s) => s.runs.length === 2);
  assert.equal(state.current.runId, colorA.id);
  assert.deepEqual(state.current.sheet, { runId: sheetA.id, version: sheetA.version });
  assert.deepEqual(
    state.runs.map((run) => [run.id, run.image]),
    [
      [colorA.id, 'color'],
      [sheetA.id, 'debug_sheet'],
    ],
  );

  // A pose with only a render has no sheet.
  const c = writePose(dir, 'pose-c', { camera });
  await record(c, 'render');
  state = await events.until((s) => s.current?.path === c);
  assert.equal(state.current.sheet, null);

  // Switching to a child pose, then editing its parent, changes the version and makes the sheet stale.
  const parent = writePose(dir, 'parent', { camera });
  const b = writePose(dir, 'pose-b', { extends: './parent.json' });
  const sheetB = (await record(b)).run;
  state = await events.until((s) => s.current?.path === b);
  assert.equal(state.current.poseId, 'pose-b');
  assert.equal(state.current.version, state.current.sheet.version);
  writeFileSync(
    parent,
    JSON.stringify({ schemaVersion: '1.0', id: 'parent', camera, hipsOffset: [0, 0.1, 0] }),
  );
  state = await events.until((s) => s.current.version !== sheetB.version);
  assert.equal(state.current.version, readSource(b).version);
  assert.equal(state.current.sheet.runId, sheetB.id);
  assert.equal(state.error, null);

  // Half-written JSON keeps the last valid pose and reports an error until the file is valid again.
  const valid = state.current;
  writeFileSync(b, '{"schemaVersion": "1.0", "id": ');
  state = await events.until((s) => s.error !== null);
  assert.match(state.error, /姿勢檔無法讀取/);
  assert.deepEqual(state.current, valid);
  writeFileSync(b, JSON.stringify({ schemaVersion: '1.0', id: 'pose-b', extends: './parent.json' }));
  state = await events.until((s) => s.error === null);
  assert.deepEqual(state.current, valid);

  // A new record for an invalid file has no valid pose to keep.
  const broken = join(dir, 'broken.json');
  writeFileSync(broken, '{"schemaVersion": "1.0"}');
  const brokenRun = (await record(broken)).run;
  state = await events.until((s) => s.runs[0]?.id === brokenRun.id);
  assert.equal(state.current, null);
  assert.match(state.error, /姿勢檔無法讀取/);

  const revisions = events.states.map((s) => s.revision);
  assert.ok(
    revisions.every((r, i) => i === 0 || r > revisions[i - 1]),
    String(revisions),
  );
  assert.ok(events.states.every((s) => s.instance === initial.instance));
});

test('model route, limits, clamp and hand presets for the 3D view', async (t) => {
  const dir = isolate();
  const studio = await startStudio({ host: '127.0.0.1', port: 0 });
  t.after(() => studio.close());
  const { base, token, cookie } = access(studio);
  const events = await watch(base + '/events', cookie);
  t.after(() => events.close());
  const models = join(dir, 'private-models');
  mkdirSync(models);
  const model = join(models, 'avatar.vrm');
  copyFileSync(join(root, 'models/studio.vrm'), model);
  const limitsFile = join(dir, 'limits.json');
  writeFileSync(limitsFile, JSON.stringify({ leftUpperArm: { z: [-30, 30] } }));
  const pose = writePose(dir, 'model-pose', {
    camera,
    handPreset: { right: 'fist' },
    bones: { rightIndexProximal: [0, 0, 5] },
  });
  const { run } = await record(pose, 'preview', undefined, { model, clamp: true, limitsFile });
  let state = await events.until((s) => s.current?.runId === run.id);
  const current = state.current;
  assert.equal(typeof current.modelKey, 'string');
  assert.match(current.modelKey, /^[0-9a-f]{16}$/);
  assert.equal(current.clamp, true);
  assert.deepEqual(current.limits, loadLimits(limitsFile));
  assert.deepEqual(current.limits.leftUpperArm, { z: [-30, 30] });
  assert.deepEqual(current.pose, readSource(pose).pose);
  // Presets exclude the explicit bones, which stay in pose.bones for the page to clamp first.
  const source = readSource(pose).pose;
  assert.deepEqual(current.presetBones, JSON.parse(JSON.stringify(expand({ ...source, bones: {} }))));
  assert.ok(current.presetBones.rightIndexDistal);
  assert.deepEqual(current.pose.bones.rightIndexProximal, [0, 0, 5]);
  assert.ok(!JSON.stringify(state).includes(models), 'state never names the model directory');

  // The model is served byte for byte, only with authorization and only for listed records.
  const url = `${base}/runs/${run.id}/model`;
  const response = await fetch(url, { headers: { cookie } });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'application/octet-stream');
  assert.equal(response.headers.get('content-disposition'), null);
  const bytes = Buffer.from(await response.arrayBuffer());
  assert.equal(Number(response.headers.get('content-length')), bytes.length);
  assert.ok(bytes.equals(readFileSync(model)));
  assert.equal((await fetch(url + '?k=' + current.modelKey, { headers: { cookie } })).status, 200);
  for (const headers of [{}, { cookie: `pose_studio_${studio.port}=${'x'.repeat(43)}` }]) {
    const denied = await fetch(url, { headers });
    assert.equal(denied.status, 401);
    assert.ok(!(await denied.text()).includes(models));
  }
  assert.equal((await fetch(url + '?token=wrong')).status, 401);
  assert.equal((await fetch(url + '?token=' + token)).status, 200);
  for (const path of [
    '/runs/2026-01-01T00-00-00-000Z-00000000/model',
    '/runs/..%2F..%2Fpackage.json/model',
    '/runs/%E0%A4%A/model',
  ])
    assert.equal((await fetch(base + path, { headers: { cookie } })).status, 404, path);

  // A removed model gives 404 and a null key, while pose edits keep updating the state.
  rmSync(model);
  state = await events.until((s) => s.current.modelKey === null);
  assert.equal(state.error, null);
  const missing = await fetch(url, { headers: { cookie } });
  assert.equal(missing.status, 404);
  assert.ok(!(await missing.text()).includes(models));
  writeFileSync(
    pose,
    JSON.stringify({ schemaVersion: '1.0', id: 'model-pose', camera, description: 'edited' }),
  );
  state = await events.until((s) => s.current.version !== current.version);
  assert.equal(state.current.version, readSource(pose).version);
  assert.equal(state.current.modelKey, null);
  assert.deepEqual(state.current.presetBones, {});
  assert.equal(state.error, null);
  assert.ok(!JSON.stringify(state).includes(models));

  // Restoring the model brings the key back; replacing it changes the key.
  copyFileSync(join(root, 'models/studio.vrm'), model);
  state = await events.until((s) => s.current.modelKey !== null);
  const restored = state.current.modelKey;
  writeFileSync(model, Buffer.concat([readFileSync(model), Buffer.alloc(4)]));
  state = await events.until((s) => s.current.modelKey !== null && s.current.modelKey !== restored);

  // A broken pose keeps the last valid pose, but its model key still follows the file.
  writeFileSync(pose, '{"schemaVersion": ');
  state = await events.until((s) => s.error !== null);
  assert.match(state.error, /姿勢檔無法讀取/);
  rmSync(model);
  state = await events.until((s) => s.current.modelKey === null);
  assert.equal(state.current.poseId, 'model-pose');
  writeFileSync(pose, JSON.stringify({ schemaVersion: '1.0', id: 'model-pose', camera }));
  await events.until((s) => s.error === null);

  // An unreadable limits file follows the same rule as an unreadable pose file.
  rmSync(limitsFile);
  state = await events.until((s) => s.error !== null);
  assert.match(state.error, /角度限制檔無法讀取/);
  assert.equal(state.current.poseId, 'model-pose');
  assert.deepEqual(state.current.limits, current.limits);
});

test('an unreadable record directory is reported without stopping the server', async (t) => {
  const dir = isolate();
  const studioDir = process.env.ANIME_POSE_STUDIO_DIR;
  mkdirSync(studioDir);
  writeFileSync(join(studioDir, 'runs'), 'not a directory');
  const studio = await startStudio({ host: '127.0.0.1', port: 0 });
  t.after(() => studio.close());
  const { base, cookie } = access(studio);
  const events = await watch(base + '/events', cookie);
  t.after(() => events.close());
  let state = await events.until((s) => s.error !== null);
  assert.match(state.error, /執行紀錄目錄無法讀取（ENOTDIR）/);
  assert.equal(state.current, null);

  rmSync(join(studioDir, 'runs'));
  const a = writePose(dir, 'pose-a', { camera });
  const sheet = (await record(a)).run;
  state = await events.until((s) => s.error === null && s.current?.runId === sheet.id);

  // Losing the directory keeps the last records and still follows edits to the pose file.
  renameSync(join(studioDir, 'runs'), join(studioDir, 'runs-away'));
  writeFileSync(join(studioDir, 'runs'), 'not a directory');
  state = await events.until((s) => s.error !== null);
  assert.equal(state.runs.length, 1);
  assert.equal(state.current.runId, sheet.id);
  writeFileSync(
    a,
    JSON.stringify({ schemaVersion: '1.0', id: 'pose-a', camera, description: 'edited' }),
  );
  state = await events.until((s) => s.current.version !== sheet.version);
  assert.match(state.error, /ENOTDIR/);
  rmSync(join(studioDir, 'runs'));
  renameSync(join(studioDir, 'runs-away'), join(studioDir, 'runs'));
  await events.until((s) => s.error === null);
});

/** Starts the CLI and resolves once stdout holds one complete JSON document or the process exits. */
function startCli(t, args, env = {}) {
  const child = spawn(process.execPath, [cli, 'studio', ...args], {
    env: { ...process.env, ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  t.after(() => {
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
  });
  let stdout = '';
  let stderr = '';
  const exit = new Promise((resolve) =>
    child.on('close', (code, signal) => resolve({ code, signal, stdout, stderr })),
  );
  const ready = new Promise((resolve) => {
    child.stdout.on('data', (chunk) => {
      stdout += chunk;
      try {
        resolve(JSON.parse(stdout));
      } catch {
        // Not complete yet.
      }
    });
    child.stderr.on('data', (chunk) => (stderr += chunk));
    exit.then(() => resolve(null));
  });
  return { child, exit, ready, stderr: () => stderr };
}

test('studio command prints its URLs and stops cleanly on signals', async (t) => {
  isolate();
  const local = startCli(t, ['--port', '0']);
  const info = await deadline(local.ready, 10000, 'studio startup');
  assert.deepEqual(Object.keys(info), ['host', 'port', 'urls']);
  assert.equal(info.host, '127.0.0.1');
  assert.deepEqual(info.urls, [info.urls[0]]);
  assert.match(info.urls[0], new RegExp(`^http://127\\.0\\.0\\.1:${info.port}/\\?token=`));
  assert.equal(local.stderr(), '');
  const page = await fetch(info.urls[0]);
  assert.equal(page.status, 200);
  const events = await watch(
    `http://127.0.0.1:${info.port}/events`,
    page.headers.get('set-cookie').split(';')[0],
  );
  await events.until(() => true);
  local.child.kill('SIGTERM');
  assert.deepEqual(
    await deadline(local.exit, 5000, 'SIGTERM exit').then(({ code, signal }) => ({ code, signal })),
    {
      code: 0,
      signal: null,
    },
  );

  const open = startCli(t, ['--host', '0.0.0.0', '--port', '0']);
  const wide = await deadline(open.ready, 10000, 'studio on 0.0.0.0');
  assert.equal(wide.host, '0.0.0.0');
  const localUrl = wide.urls.find((url) => url.startsWith(`http://127.0.0.1:${wide.port}/?token=`));
  assert.ok(localUrl, JSON.stringify(wide.urls));
  const external = Object.values(networkInterfaces())
    .flat()
    .filter((item) => item.family === 'IPv4' && !item.internal)
    .map((item) => item.address);
  const token = new URL(localUrl).searchParams.get('token');
  assert.deepEqual(
    wide.urls,
    [...new Set(['127.0.0.1', ...external])].map((h) => `http://${h}:${wide.port}/?token=${token}`),
  );
  const wideEvents = await watch(
    localUrl.replace(/\/\?token=.*/, '/events'),
    `pose_studio_${wide.port}=${new URL(localUrl).searchParams.get('token')}`,
  );
  await wideEvents.until(() => true);
  open.child.kill('SIGINT');
  const stopped = await deadline(open.exit, 5000, 'SIGINT exit');
  assert.equal(stopped.code, 0);
  assert.equal(stopped.signal, null);
  assert.match(stopped.stderr, /警告.*未加密/);
});

test('studio command defaults to port 4178 on 127.0.0.1', async () => {
  const { stdout } = await new Promise((resolve) => {
    const child = spawn(process.execPath, [cli, 'studio', '--help']);
    let stdout = '';
    child.stdout.on('data', (chunk) => (stdout += chunk));
    child.on('close', (code) => resolve({ code, stdout }));
  });
  assert.match(stdout, /--host <host>.*\(default: "127\.0\.0\.1"\)/);
  assert.match(stdout, /--port <port>.*\(default: "4178"\)/);
});

test('studio command rejects bad options and busy ports', async (t) => {
  isolate();
  const busy = createServer();
  await new Promise((resolve) => busy.listen(0, '127.0.0.1', resolve));
  t.after(() => busy.close());
  for (const [args, message] of [
    [['--port', '70000'], /--port/],
    [['--port', '-1'], /--port/],
    [['--port', '1.5'], /--port/],
    [['--host', ''], /--host/],
    [['--port', String(busy.address().port)], /EADDRINUSE/],
  ]) {
    const run = startCli(t, args);
    const { code, stdout, stderr } = await deadline(run.exit, 10000, args.join(' '));
    assert.notEqual(code, 0, args.join(' '));
    assert.equal(stdout, '', args.join(' '));
    assert.match(stderr, message);
  }
});

test('web page links to the license and the source code', async (t) => {
  const dir = isolate();
  const studio = await startStudio({ host: '127.0.0.1', port: 0 });
  t.after(() => studio.close());
  const backend = await connectBackend();
  t.after(() => backend.close());
  const context = await backend.browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  await page.goto(studio.urls[0]);
  await page.getByTestId('empty').waitFor({ state: 'visible' });

  // Neither depends on a run record.
  const repository = 'https://github.com/jim60105/anime-pose-reference';
  const footer = page.getByTestId('footer');
  assert.equal(
    (await footer.innerText()).trim(),
    'AGPL-3.0 Licensed / Copyright © 2026 Jim Chen Jim@ChenJ.im',
  );
  const license = footer.getByRole('link', { name: 'AGPL-3.0 Licensed' });
  assert.equal(await license.getAttribute('href'), `${repository}/blob/master/LICENSE`);
  const mail = footer.getByRole('link', { name: 'Jim@ChenJ.im' });
  assert.equal(await mail.getAttribute('href'), 'mailto:Jim@ChenJ.im');
  const corner = page.getByRole('link', { name: '在 GitHub 查看原始碼' });
  assert.equal(await corner.getAttribute('href'), repository);

  // Leaving the page would drop unsaved edits, so both open a new tab.
  await context.route('https://github.com/**', (route) => route.fulfill({ body: 'stub' }));
  const opened = async (action, url) => {
    const [popup] = await Promise.all([context.waitForEvent('page'), action()]);
    await popup.waitForURL(url);
    await popup.close();
    assert.ok(page.url().startsWith(new URL(studio.urls[0]).origin), page.url());
  };
  await opened(() => license.click(), `${repository}/blob/master/LICENSE`);
  await opened(() => corner.click(), repository);
  await opened(() => corner.press('Enter'), repository);

  await record(writePose(dir, 'pose-with-a-rather-long-name', { camera }));
  await page.getByTestId('pose-id').waitFor({ state: 'visible' });
  await page.waitForFunction(
    () => document.querySelector('[data-testid="sheet"] img').naturalWidth === 48,
  );
  const layout = () =>
    page.evaluate(() => {
      const box = (selector) => document.querySelector(selector).getBoundingClientRect().toJSON();
      const { scrollWidth, clientWidth, scrollHeight, clientHeight } = document.documentElement;
      return {
        footer: box('[data-testid="footer"]'),
        main: box('.layout'),
        corner: box('[data-testid="github-corner"]'),
        others: ['#details', '#connection', '.toolbar'].map((selector) => [selector, box(selector)]),
        page: { scrollWidth, clientWidth, scrollHeight, clientHeight },
      };
    });
  const clearCorner = ({ corner, others, page: size }) => {
    assert.equal(corner.top, 0);
    assert.equal(corner.right, size.clientWidth);
    for (const [selector, box] of others)
      assert.ok(box.right <= corner.left || box.top >= corner.bottom, selector);
  };

  const wide = await layout();
  clearCorner(wide);
  assert.ok(Math.abs(wide.footer.bottom - 900) < 1, `footer ends at ${wide.footer.bottom}`);
  assert.ok(wide.main.bottom <= wide.footer.top + 0.5);
  assert.ok(wide.page.scrollHeight <= wide.page.clientHeight, 'the wide page does not scroll');

  await page.setViewportSize({ width: 390, height: 800 });
  const narrow = await layout();
  clearCorner(narrow);
  assert.ok(narrow.main.bottom <= narrow.footer.top + 0.5);
  assert.ok(Math.abs(narrow.footer.bottom - narrow.page.scrollHeight) < 1);
  assert.ok(narrow.page.scrollWidth <= narrow.page.clientWidth, 'no horizontal scrolling');
});

test('web page follows the studio state in a browser', async (t) => {
  const dir = isolate();
  let studio = await startStudio({ host: '127.0.0.1', port: 0 });
  t.after(() => studio.close());
  const backend = await connectBackend();
  t.after(() => backend.close());
  // Tabs that must share the session cookie need an explicit context.
  const context = await backend.browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error));
  const text = (target, testid, value, timeout = 2000) =>
    target.waitForFunction(
      ([id, expected]) => document.querySelector(`[data-testid="${id}"]`)?.textContent === expected,
      [testid, value],
      { timeout },
    );
  const visible = (testid, timeout = 2000) =>
    page.getByTestId(testid).waitFor({ state: 'visible', timeout });
  const hidden = (testid, timeout = 2000) =>
    page.getByTestId(testid).waitFor({ state: 'hidden', timeout });
  const shownImage = () =>
    page.evaluate(() => {
      const image = document.querySelector('[data-testid="sheet"] img');
      return image.hidden ? null : decodeURIComponent(new URL(image.src).pathname);
    });
  const loaded = () =>
    page.waitForFunction(
      () => {
        const image = document.querySelector('[data-testid="sheet"] img');
        return !image.hidden && image.complete && image.naturalWidth === 48;
      },
      null,
      { timeout: 2000 },
    );

  await page.goto(studio.urls[0]);
  assert.ok(!page.url().includes('token'), page.url());
  await visible('empty');
  assert.equal(await page.getByTestId('pose-id').isVisible(), false);

  const a = writePose(dir, 'pose-a', { camera });
  const firstA = (await record(a)).run;
  await text(page, 'pose-id', 'pose-a');
  await hidden('empty');
  assert.equal(await page.getByTestId('pose-path').textContent(), a);
  await loaded();
  assert.equal(await shownImage(), `/runs/${firstA.id}/image`);
  assert.equal(await page.getByTestId('stale').isVisible(), false);

  // Editing the pose marks the sheet stale until a new preview is taken.
  writeFileSync(
    a,
    JSON.stringify({ schemaVersion: '1.0', id: 'pose-a', camera, hipsOffset: [0, 0.05, 0] }),
  );
  await visible('stale');
  const secondA = (await record(a)).run;
  await hidden('stale');
  assert.equal(await shownImage(), `/runs/${secondA.id}/image`);

  // Switching to another pose follows it.
  const b = writePose(dir, 'pose-b', { camera });
  const sheetB = (await record(b)).run;
  await text(page, 'pose-id', 'pose-b');
  assert.equal(await page.getByTestId('pose-path').textContent(), b);
  await loaded();
  assert.equal(await shownImage(), `/runs/${sheetB.id}/image`);

  // A broken file keeps the last pose with an error until it is fixed.
  writeFileSync(b, '{"schemaVersion": ');
  await visible('error');
  assert.equal(await page.getByTestId('pose-id').textContent(), 'pose-b');
  writeFileSync(b, JSON.stringify({ schemaVersion: '1.0', id: 'pose-b', camera }));
  await hidden('error');

  // Picking an older record shows it as history; returning resumes following.
  assert.equal(await page.getByTestId('run').count(), 3);
  await page.locator(`[data-testid="run"][data-run="${firstA.id}"]`).click();
  assert.equal(await shownImage(), `/runs/${firstA.id}/image`);
  assert.equal(await page.getByText('歷次紀錄', { exact: true }).first().isVisible(), true);
  assert.equal(await page.locator('#history-tag').isVisible(), true);
  // A new record while viewing history updates the pose but keeps the picked image.
  const sheetB2 = (await record(b)).run;
  await page.locator(`[data-testid="run"][data-run="${sheetB2.id}"]`).waitFor({ timeout: 2000 });
  assert.equal(await shownImage(), `/runs/${firstA.id}/image`);
  const latest = page.getByRole('button', { name: '返回最新' });
  await latest.click();
  assert.equal(await page.locator('#history-tag').isVisible(), false);
  assert.equal(await shownImage(), `/runs/${sheetB2.id}/image`);
  const sheetB3 = (await record(b)).run;
  await page.waitForFunction(
    (id) => document.querySelector('[data-testid="sheet"] img').src.includes(id),
    sheetB3.id,
    { timeout: 2000 },
  );

  // The zoom dialog opens from the keyboard, closes with Escape and restores focus.
  await page.getByTestId('sheet').focus();
  await page.keyboard.press('Enter');
  await page.locator('dialog#zoom[open]').waitFor({ timeout: 2000 });
  const zoomed = () =>
    page.evaluate(
      () =>
        document.querySelector('#zoom img').src ===
        document.querySelector('[data-testid="sheet"] img').src,
    );
  assert.equal(await zoomed(), true);
  await page.keyboard.press('Escape');
  await page.locator('dialog#zoom').waitFor({ state: 'hidden', timeout: 2000 });
  assert.equal(await page.evaluate(() => document.activeElement?.dataset.testid), 'sheet');
  await page.getByTestId('sheet').click();
  await page.locator('dialog#zoom[open]').waitFor({ timeout: 2000 });
  assert.equal(await zoomed(), true);
  await page.keyboard.press('Escape');
  await page.locator('dialog#zoom').waitFor({ state: 'hidden', timeout: 2000 });

  // A pose with only a render says there is no sheet, and its color image opens from the history.
  const d = writePose(dir, 'pose-d', { camera });
  const colorD = (await record(d, 'render')).run;
  await text(page, 'pose-id', 'pose-d');
  assert.equal(await page.locator('#shot-empty').textContent(), '尚無四視圖');
  assert.equal(await page.getByTestId('sheet').isDisabled(), true);
  await page.locator(`[data-testid="run"][data-run="${colorD.id}"]`).click();
  await loaded();
  assert.equal(await shownImage(), `/runs/${colorD.id}/image`);
  await latest.click();
  assert.equal(await page.locator('#shot-empty').isVisible(), true);
  assert.equal(
    await page.evaluate(() => document.activeElement?.dataset.run),
    colorD.id,
    'focus stays on the record that was shown',
  );

  // Restarting on the same port: the old tab asks for the new URL, then recovers once a new tab
  // authorizes, accepting the new instance even though its revision is smaller.
  const before = await watch(access(studio).base + '/events', access(studio).cookie);
  const oldRevision = (await before.until(() => true)).revision;
  before.close();
  const port = studio.port;
  await studio.close();
  const c = writePose(dir, 'pose-c', { camera });
  await record(c);
  studio = await startStudio({ host: '127.0.0.1', port });
  await page.locator('#connection[data-state="closed"]').waitFor({ timeout: 10000 });
  assert.match(await page.locator('#connection').textContent(), /新分頁開啟終端機顯示的新網址/);
  const second = await context.newPage();
  await second.goto(studio.urls[0]);
  await text(second, 'pose-id', 'pose-c');
  const after = await watch(access(studio).base + '/events', access(studio).cookie);
  const newRevision = (await after.until(() => true)).revision;
  after.close();
  assert.ok(newRevision < oldRevision, `${newRevision} < ${oldRevision}`);
  await text(page, 'pose-id', 'pose-c', 10000);
  await page.locator('#connection[data-state="open"]').waitFor({ timeout: 2000 });
  assert.deepEqual(pageErrors, []);
});
