import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import {
  copyFileSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { PNG } from 'pngjs';
import { connectBackend } from '../dist/backend.js';
import { locatePose, readSource, root } from '../dist/pose.js';
import { newRun, recordRun } from '../dist/runs.js';
import { startStudio } from '../dist/studio/server.js';
import {
  classify,
  commit,
  emptyHistory,
  mapHistory,
  overlaps,
  redo,
  undo,
} from '../dist/studio/state.js';

const execute = promisify(execFile);
const cli = fileURLToPath(new URL('../dist/cli.js', import.meta.url));

// ---- Update classification ------------------------------------------------------------------

const current = (fields = {}) => ({
  runId: 'r1',
  poseId: 'pose',
  path: '/tmp/a.json',
  version: 'v1',
  sheet: null,
  model: 'studio.vrm',
  pose: { schemaVersion: '1.0', id: 'pose', bones: {} },
  presetBones: {},
  limits: { head: { x: [-10, 10] } },
  clamp: false,
  modelKey: 'm1',
  ...fields,
});

test('classify: each rule, in order', () => {
  const shown = current();
  // 1. Nothing shown yet: always apply, even with edits or without a pose.
  assert.equal(classify(null, false, shown), 'apply');
  assert.equal(classify(null, true, null), 'apply');
  // 2. No incoming pose: keep the edits, else follow.
  assert.equal(classify(shown, true, null), 'keep');
  assert.equal(classify(shown, false, null), 'apply');
  // 3. Same file, version, model, limits and clamp: refresh, with or without edits.
  const again = current({ runId: 'r2', sheet: { runId: 'r2', version: 'v1' } });
  assert.equal(classify(shown, true, again), 'refresh');
  assert.equal(classify(shown, false, again), 'refresh');
  // Limits are compared by content.
  assert.equal(classify(shown, true, current({ limits: { head: { x: [-10, 10] } } })), 'refresh');
  // 4. Anything else without edits: apply.
  for (const change of [
    { version: 'v2' },
    { modelKey: 'm2' },
    { modelKey: null },
    { limits: { head: { x: [-5, 5] } } },
    { clamp: true },
    { path: '/tmp/b.json' },
  ]) {
    assert.equal(classify(shown, false, current(change)), 'apply', JSON.stringify(change));
    // 5. With edits: another path is a switch, the same path a conflict.
    assert.equal(
      classify(shown, true, current(change)),
      change.path ? 'switch' : 'conflict',
      JSON.stringify(change),
    );
  }
  // A different path wins over any other difference.
  assert.equal(classify(shown, true, current({ path: '/tmp/b.json', version: 'v1' })), 'switch');
  assert.equal(classify(shown, true, current({ path: '/tmp/b.json', version: 'v9' })), 'switch');
});

// ---- Bones both sides changed ----------------------------------------------------------------

const basis = (pose, presetBones = {}) => ({
  pose: { schemaVersion: '1.0', id: 'pose', bones: {}, ...pose },
  presetBones,
});
const wrist = { relativeTo: 'hips', offset: [0.2, 0.1, 0.1], poleDirection: [1, 0, -1] };

test('overlaps: plain bones', () => {
  const before = basis({ bones: { head: [0, 5, 0], spine: [2, 0, 0] } });
  const after = basis({ bones: { head: [0, 9, 0], spine: [4, 0, 0], neck: [0, 0, 0] } });
  // Head is edited and changed; neck is edited but only went from omitted to an explicit zero;
  // spine changed but the user did not touch it.
  const edits = { head: [10, 0, 0], neck: [1, 0, 0], leftUpperArm: [0, 0, -60] };
  assert.deepEqual(overlaps(edits, before, after), ['head']);
  assert.deepEqual(overlaps({}, before, after), []);
  assert.deepEqual(overlaps(edits, before, before), []);
});

test('overlaps: hand preset changes count like explicit bones', () => {
  const fist = { leftIndexProximal: [0, 0, -80], leftIndexDistal: [0, 0, -60] };
  const open = { leftIndexProximal: [0, 0, -5], leftIndexDistal: [0, 0, -60] };
  const before = basis({ handPreset: { left: 'fist' } }, fist);
  const after = basis({ handPreset: { left: 'open' } }, open);
  const edits = { leftIndexProximal: [0, 0, -40], leftIndexDistal: [0, 0, -30] };
  assert.deepEqual(overlaps(edits, before, after), ['leftIndexProximal']);
  // An explicit bone in the pose takes precedence over the preset on both sides.
  const pinned = (preset, pose) => basis({ bones: { leftIndexProximal: [0, 0, -20] }, ...pose }, preset);
  assert.deepEqual(overlaps(edits, pinned(fist), pinned(open)), []);
});

test('overlaps: an IK target that appears or moves lists the edited limb bones', () => {
  const before = basis({});
  const added = basis({ ikTargets: { leftWrist: wrist } });
  const edits = { leftUpperArm: [0, 0, -60], leftHand: [0, 10, 0], head: [0, 5, 0] };
  assert.deepEqual(overlaps(edits, before, added), ['leftUpperArm']);
  // Only the upper two bones release a target; editing the hand alone keeps it.
  assert.deepEqual(overlaps({ leftHand: [0, 10, 0] }, before, added), []);
  // A target that stays the same is no change.
  assert.deepEqual(overlaps(edits, added, added), []);
  // A moved target counts too.
  const moved = basis({ ikTargets: { leftWrist: { ...wrist, offset: [0.25, 0.1, 0.1] } } });
  assert.deepEqual(overlaps({ leftLowerArm: [0, -30, 0] }, added, moved), ['leftLowerArm']);
  // A removed target releases nothing new.
  assert.deepEqual(overlaps(edits, added, before), []);
});

test('mapHistory maps every snapshot once and keeps the structure', () => {
  const a = { head: [1, 0, 0] };
  const b = { head: [2, 0, 0] };
  const steps = undo(commit(commit(emptyHistory, a), b));
  let calls = 0;
  const mapped = mapHistory(steps, (edits) => {
    calls++;
    return Object.fromEntries(Object.entries(edits).map(([k, v]) => [k, v.map((x) => x * 10)]));
  });
  assert.deepEqual(mapped, { edits: { head: [10, 0, 0] }, past: [{}], future: [{ head: [20, 0, 0] }] });
  assert.equal(calls, 3);
  // Redo still hands out the mapped snapshot objects.
  assert.equal(redo(mapped).edits, mapped.future[0]);
  assert.deepEqual(steps, { edits: a, past: [{}], future: [b] });
  // One snapshot object appearing twice maps to one object.
  const shared = { edits: a, past: [a], future: [] };
  const once = mapHistory(shared, (edits) => ({ ...edits }));
  assert.equal(once.edits, once.past[0]);
});

// ---- The page: save, re-shoot, conflicts and switches -----------------------------------------

function png(seed) {
  const image = new PNG({ width: 48, height: 32 });
  image.data.fill(seed);
  return PNG.sync.write(image);
}
const text = (fields) => JSON.stringify({ schemaVersion: '1.0', ...fields });
const base = { id: 'save-pose', extends: 'standing-neutral', bones: { rightUpperArm: [-10, 10, 20] } };
const fileBones = (file) => JSON.parse(readFileSync(file, 'utf8')).bones ?? {};

test('the page saves, re-shoots and resolves AI updates without losing edits', async (t) => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'studio-save-controls-')));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const watched = join(dir, 'watched');
  process.env.ANIME_POSE_STUDIO_DIR = watched;
  const model = join(dir, 'studio.vrm');
  copyFileSync(join(root, 'models/studio.vrm'), model);
  const limitsFile = join(dir, 'limits.json');
  writeFileSync(limitsFile, JSON.stringify({ rightUpperArm: { z: [-30, 30] } }));

  // The studio's re-shoot is faked: it can fail or wait, and every posed job is kept.
  const jobs = [];
  const control = { fail: false, gate: null };
  async function render(job) {
    jobs.push(job);
    await control.gate;
    if (control.fail) throw Error('瀏覽器無法啟動');
    return {
      info: {},
      output: { images: { debug_sheet: png(90).toString('base64') }, metadata: { ik: {} } },
    };
  }
  let studio = await startStudio({ host: '127.0.0.1', port: 0, render });
  t.after(() => studio.close());
  const backend = await connectBackend();
  t.after(() => backend.close());
  const context = await backend.browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error));
  const origin = () => new URL(studio.urls[0]).origin;

  let lastId = '';
  /** Records a preview like the CLI does, so the studio follows `file`. */
  async function record(file, options = {}) {
    const source = readSource(file);
    let run;
    do {
      await sleep(2);
      run = newRun({
        source: 'cli',
        mode: 'preview',
        poseId: source.pose.id,
        poseFile: source.path,
        version: source.version,
        model,
        style: 'vrm',
        clamp: false,
        limitsFile: null,
        image: 'debug_sheet',
        ...options,
      });
    } while (run.id.slice(0, 24) <= lastId.slice(0, 24));
    lastId = run.id;
    recordRun(run, png(180));
    return run;
  }
  async function state() {
    const cookie = (await context.cookies(origin())).map((c) => `${c.name}=${c.value}`).join('; ');
    const controller = new AbortController();
    const response = await fetch(origin() + '/events', {
      headers: { cookie },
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
    throw Error('no state');
  }

  const fileA = join(dir, 'a.json');
  const fileB = join(dir, 'b.json');
  const write = (file, fields) => {
    writeFileSync(file, text(fields));
    return readSource(file).version;
  };
  const canvas = page.getByTestId('viewport-canvas');
  const frames = () =>
    page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  /** Waits until the 3D view shows `version`. */
  const posed = (version, timeout = 20000) =>
    page.waitForFunction(
      (version) =>
        document.querySelector('#stage').dataset.poseVersion === version &&
        document.querySelector('[data-testid="viewport-message"]').hidden,
      version,
      { timeout },
    );
  const markers = async () => {
    await frames();
    const box = await canvas.boundingBox();
    const list = await page.evaluate(() =>
      [...document.querySelectorAll('#stage circle')].map((c) => ({
        name: c.dataset.joint,
        world: c.dataset.world.split(' ').map(Number),
        x: Number(c.getAttribute('cx')),
        y: Number(c.getAttribute('cy')),
      })),
    );
    return Object.fromEntries(list.map((m) => [m.name, { ...m, px: box.x + m.x, py: box.y + m.y }]));
  };
  const gap = (a, b) => Math.max(...a.world.map((v, i) => Math.abs(v - b.world[i])));
  const edits = () =>
    page.$$eval('[data-testid="edits"] li', (items) =>
      items
        .map((li) => li.dataset.bone ?? (li.dataset.target ? 'release:' + li.dataset.target : ''))
        .filter(Boolean),
    );
  const numbers = (line) =>
    line
      .split('：')
      .pop()
      .match(/-?\d+\.\d+/g)
      .map(Number);
  const editValue = async (bone) =>
    numbers(await page.locator(`[data-testid="edits"] li[data-bone="${bone}"]`).textContent());
  const angles = async () => numbers(await page.getByTestId('angles').textContent());
  const selected = () => page.getByTestId('joint-select').inputValue();
  const version = () => page.locator('#stage').getAttribute('data-pose-version');
  const notice = page.getByTestId('notice');
  const conflict = page.getByTestId('conflict');
  const switching = page.getByTestId('switch');
  const saveButton = page.getByTestId('save');
  const reshootTag = page.getByTestId('reshoot-tag');
  /** Waits for the notice of a finished request or choice and returns its kind and text. */
  async function result(kinds) {
    await page.waitForFunction(
      (kinds) => kinds.includes(document.querySelector('[data-testid="notice"]').dataset.kind),
      kinds,
      { timeout: 20000 },
    );
    return {
      kind: await notice.getAttribute('data-kind'),
      text: await page.locator('#notice-text').textContent(),
    };
  }

  /** A point on one ring of the rotation control, found in a screenshot; see studio-editing. */
  async function ring(color) {
    const box = await canvas.boundingBox();
    await page.mouse.move(box.x + 3, box.y + 3);
    await frames();
    const image = PNG.sync.read(await canvas.screenshot());
    const kinds = { red: [], green: [], blue: [] };
    for (let y = 0; y < image.height; y++)
      for (let x = 0; x < image.width; x++) {
        const i = (y * image.width + x) * 4;
        const [r, g, b] = image.data.subarray(i, i + 3);
        if (r > 200 && g < 80 && b < 80) kinds.red.push([x, y]);
        else if (g > 200 && r < 80 && b < 80) kinds.green.push([x, y]);
        else if (b > 200 && r < 80 && g < 80) kinds.blue.push([x, y]);
      }
    const others = Object.entries(kinds)
      .filter(([name]) => name !== color)
      .flatMap(([, list]) => list);
    let best = null;
    for (const [x, y] of kinds[color]) {
      let distance = Infinity;
      for (const [u, v] of others) distance = Math.min(distance, Math.hypot(x - u, y - v));
      if (!best || distance > best.distance) best = { x, y, distance };
    }
    assert.ok(best && best.distance > 24, `no clear ${color} ring pixel`);
    return { x: box.x + best.x, y: box.y + best.y };
  }
  /** Rotates the selected joint about `degrees` on the ring of `color` with the mouse. */
  async function rotate(color, axis, degrees) {
    const point = await ring(color);
    await page.mouse.move(point.x, point.y);
    await page.mouse.down();
    const start = (await angles())[axis];
    const probe = async (dx, dy) => {
      await page.mouse.move(point.x + dx, point.y + dy);
      await frames();
      return (await angles())[axis] - start;
    };
    const gx = (await probe(4, 0)) / 4,
      gy = (await probe(0, 4)) / 4;
    const norm = Math.hypot(gx, gy);
    assert.ok(norm > 0.1, `ring does not respond: ${gx}, ${gy}`);
    const end = {
      x: point.x + (gx / norm) * (degrees / norm),
      y: point.y + (gy / norm) * (degrees / norm),
    };
    await page.mouse.move(end.x, end.y, { steps: 6 });
    await page.mouse.up();
    await frames();
  }
  async function clickJoint(name) {
    const m = (await markers())[name];
    await page.mouse.click(m.px, m.py);
    await frames();
  }
  /** Selects the head and turns it, the edit every scenario starts from. */
  async function editHead(degrees = 25) {
    if ((await selected()) !== 'head') await clickJoint('head');
    assert.equal(await selected(), 'head');
    await rotate('red', 0, degrees);
    return editValue('head');
  }

  await page.goto(studio.urls[0]);
  let current = write(fileA, base);
  await record(fileA);
  await posed(current);

  await t.test('a saved edit matches a CLI preview of the same file', async () => {
    assert.equal(await saveButton.isDisabled(), true, 'nothing to save yet');
    assert.equal(await page.getByTestId('save-target').textContent(), fileA);
    const head = await editHead();
    await saveButton.click();
    const { kind, text } = await result(['saved']);
    assert.equal(kind, 'saved');
    assert.match(text, /已儲存/);
    assert.deepEqual(fileBones(fileA), { ...base.bones, head });
    current = readSource(fileA).version;
    await posed(current);
    assert.deepEqual(await edits(), []);
    assert.equal(await page.getByTestId('saved-path').isHidden(), true);
    // The re-shoot posed the saved file.
    assert.deepEqual(jobs.at(-1).pose.bones.head, head);

    const env = { ...process.env, ANIME_POSE_STUDIO_DIR: join(dir, 'reference-runs') };
    delete env.ANIME_POSE_MODEL;
    const out = join(dir, 'reference');
    await execute(process.execPath, [cli, 'preview', fileA, '--model', model, '-o', out], {
      env,
      timeout: 120000,
    });
    const report = JSON.parse(readFileSync(join(out, 'report.json'), 'utf8'));
    const shown = await markers();
    let compared = 0;
    for (const [name, joint] of Object.entries(report.joints))
      if (shown[name]) {
        assert.ok(gap(shown[name], { world: joint }) <= 0.001, name);
        compared++;
      }
    assert.ok(compared > 10);
  });

  await t.test('a re-shoot shows the unsaved edits and is marked stale after more edits', async () => {
    // A record picked from the history gives way to the new sheet.
    await page.locator('[data-testid="run"]:not([disabled])').last().click();
    assert.equal(await page.locator('#history-tag').isVisible(), true);
    const bytes = readFileSync(fileA);
    const head = await editHead();
    await page.getByTestId('reshoot').click();
    assert.equal((await result(['reshot'])).kind, 'reshot');
    assert.equal(await reshootTag.textContent(), '手動重拍，尚未儲存');
    assert.equal(await reshootTag.getAttribute('data-state'), 'fresh');
    assert.equal(await page.locator('#history-tag').isHidden(), true);
    assert.match(await page.locator('#shot-image').getAttribute('src'), /^blob:/);
    assert.deepEqual(jobs.at(-1).pose.bones.head, head);
    assert.ok(readFileSync(fileA).equals(bytes), 'a re-shoot never writes');
    assert.deepEqual(await edits(), ['head']);

    await rotate('red', 0, 15);
    assert.equal(await reshootTag.getAttribute('data-state'), 'stale');
    assert.equal(await reshootTag.textContent(), '手動重拍，已過期');
    // Undo returns to the very edits that were shot.
    await page.getByTestId('undo').click();
    assert.equal(await reshootTag.getAttribute('data-state'), 'fresh');
    await page.getByTestId('redo').click();
    assert.equal(await reshootTag.getAttribute('data-state'), 'stale');

    // Without edits the newest sheet shows again; redo brings the re-shoot back.
    await page.getByTestId('discard').click();
    assert.equal(await reshootTag.isHidden(), true);
    assert.doesNotMatch((await page.locator('#shot-image').getAttribute('src')) ?? '', /^blob:/);
    await editHead();
    assert.equal(await reshootTag.getAttribute('data-state'), 'stale');

    await saveButton.click();
    await result(['saved']);
    assert.equal(await reshootTag.isHidden(), true);
    assert.doesNotMatch((await page.locator('#shot-image').getAttribute('src')) ?? '', /^blob:/);
    current = readSource(fileA).version;
    await posed(current);
  });

  await t.test('editing waits while a save is in flight', async () => {
    const head = await editHead();
    const point = await ring('green');
    let open;
    control.gate = new Promise((resolve) => (open = resolve));
    await saveButton.click();
    await page.waitForFunction(
      () => document.querySelector('[data-testid="save"]').textContent === '儲存中…',
    );
    for (const id of ['undo', 'discard', 'joint-select', 'save', 'reshoot'])
      assert.equal(await page.getByTestId(id).isDisabled(), true, id);
    await page.keyboard.press('Control+z');
    // The rotation control is gone: a drag where a ring was only turns the camera.
    await page.mouse.move(point.x, point.y);
    await page.mouse.down();
    await page.mouse.move(point.x + 30, point.y + 30, { steps: 4 });
    await page.mouse.up();
    assert.deepEqual(await edits(), ['head']);
    assert.deepEqual(await editValue('head'), head);
    open();
    control.gate = null;
    await result(['saved']);
    assert.deepEqual(fileBones(fileA).head, head);
    assert.deepEqual(await edits(), []);
    assert.equal(await selected(), 'head', 'the joint stays selected after the save');
    current = readSource(fileA).version;
    await posed(current);
  });

  await t.test('an AI rewrite during a re-shoot waits for the reply', async () => {
    await editHead();
    let open;
    control.gate = new Promise((resolve) => (open = resolve));
    await page.getByTestId('reshoot').click();
    await page.waitForFunction(
      () => document.querySelector('[data-testid="reshoot"]').textContent === '重拍中…',
    );
    const old = current;
    current = write(fileA, { ...base, bones: { ...base.bones, spine: [3, 0, 0] } });
    await page.waitForFunction((id) => document.title.startsWith(id), 'save-pose');
    await sleep(1200);
    assert.equal(await conflict.isHidden(), true, 'no prompt while the request runs');
    assert.equal(await version(), old);
    open();
    control.gate = null;
    await result(['reshot']);
    await conflict.waitFor({ state: 'visible', timeout: 5000 });
    assert.equal(await version(), old);
    await page.getByTestId('conflict-load').click();
    await posed(current);
    assert.deepEqual(await edits(), []);
  });

  await t.test('a failed re-shoot is reported apart from a failed save', async () => {
    control.fail = true;
    let head = await editHead();
    await page.getByTestId('reshoot').click();
    let reply = await result(['reshoot-error']);
    assert.match(reply.text, /^重拍失敗：.*瀏覽器無法啟動/);
    assert.deepEqual(await edits(), ['head']);
    await saveButton.click();
    reply = await result(['preview-error']);
    assert.match(reply.text, /已儲存，但重拍失敗/);
    assert.deepEqual(fileBones(fileA).head, head);
    assert.deepEqual(await edits(), []);
    control.fail = false;
    current = readSource(fileA).version;
    await posed(current);
  });

  await t.test('a built-in pose saved twice creates one new file', async () => {
    const poses = join(realpathSync(watched), 'poses');
    const library = readSource(locatePose('wave-casual'));
    await record(library.path);
    await posed(library.version);
    await editHead();
    await saveButton.click();
    await result(['saved']);
    const created = join(poses, 'wave-casual-edit.json');
    assert.equal(await page.getByTestId('saved-path').textContent(), created);
    assert.equal(await page.getByTestId('save-target').textContent(), created);
    await page.locator('#copy-path').click();
    await page.waitForFunction(() => document.querySelector('#copy-path').textContent !== '複製路徑');
    const copied = await page.locator('#copy-path').textContent();
    if (copied !== '已複製') {
      assert.equal(copied, '已選取，請按 Ctrl+C 複製');
      assert.equal(await page.evaluate(() => getSelection().toString()), created);
    }
    await posed(readSource(created).version);
    const head = await editHead(-20);
    await saveButton.click();
    await result(['saved']);
    assert.equal(await page.getByTestId('saved-path').isHidden(), true, 'saved in place');
    assert.deepEqual(readdirSync(poses), ['wave-casual-edit.json']);
    assert.deepEqual(fileBones(created).head, head);
    assert.equal(readSource(locatePose('wave-casual')).version, library.version);
  });

  await t.test('an AI rewrite of the same file: keep, save, load and undo', async () => {
    current = write(fileA, base);
    await record(fileA);
    await posed(current);
    const head = await editHead();
    const old = current;
    current = write(fileA, { ...base, bones: { ...base.bones, head: [0, 30, 0], spine: [5, 0, 0] } });
    await conflict.waitFor({ state: 'visible', timeout: 5000 });
    assert.match(await conflict.textContent(), /AI 已改寫這份姿勢檔/);
    assert.equal(await version(), old);
    assert.equal(await saveButton.isDisabled(), true, 'a conflict is answered first');
    await page.getByTestId('conflict-keep').click();
    const kept = await result(['kept']);
    assert.match(kept.text, /雙方都改過頭部（head）/);
    assert.equal(await conflict.isHidden(), true);
    await posed(current);
    assert.deepEqual(await edits(), ['head']);
    assert.deepEqual(await editValue('head'), head);
    await saveButton.click();
    await result(['saved']);
    assert.deepEqual(fileBones(fileA), { ...base.bones, head, spine: [5, 0, 0] });

    // Load: the file content replaces the edits, and their re-shoot goes too.
    current = readSource(fileA).version;
    await posed(current);
    await editHead();
    assert.equal(await notice.isHidden(), true, 'a new edit drops the old save message');
    await page.getByTestId('reshoot').click();
    await result(['reshot']);
    current = write(fileA, { ...base, bones: { ...base.bones, spine: [6, 0, 0] } });
    await conflict.waitFor({ state: 'visible', timeout: 5000 });
    await page.getByTestId('conflict-load').click();
    await posed(current);
    assert.deepEqual(await edits(), []);
    assert.equal(await conflict.isHidden(), true);
    assert.equal(await reshootTag.isHidden(), true);
    assert.equal(await notice.isHidden(), true);

    // Undoing every edit applies the waiting update at once.
    await editHead();
    const before = current;
    current = write(fileA, { ...base, bones: { ...base.bones, spine: [7, 0, 0] } });
    await conflict.waitFor({ state: 'visible', timeout: 5000 });
    assert.equal(await version(), before);
    await page.getByTestId('undo').click();
    assert.equal(await conflict.isHidden(), true);
    assert.equal(await version(), current);
    assert.deepEqual(await edits(), []);
  });

  await t.test(
    'a save that only learns of the rewrite from its 409 offers the same choice',
    async () => {
      // The page gets one state and then no more events.
      const frozen = await state();
      let served = false;
      await page.route('**/events', (route) => {
        if (served) return route.abort();
        served = true;
        return route.fulfill({
          status: 200,
          headers: { 'content-type': 'text/event-stream' },
          body: `retry: 60000\n\nevent: state\ndata: ${JSON.stringify(frozen)}\n\n`,
        });
      });
      await page.reload();
      await posed(current);
      const head = await editHead();
      const old = current;
      current = write(fileA, { ...base, bones: { ...base.bones, spine: [8, 0, 0] } });
      await sleep(1200);
      assert.equal(await conflict.isHidden(), true, 'the page has not heard of the rewrite');
      await saveButton.click();
      await conflict.waitFor({ state: 'visible', timeout: 5000 });
      assert.match((await result(['save-error'])).text, /儲存失敗：姿勢檔已被修改/);
      assert.equal(await version(), old);
      assert.deepEqual(await edits(), ['head']);
      await page.getByTestId('conflict-keep').click();
      await posed(current);
      assert.equal(await conflict.isHidden(), true, 'keeping does not fall back to the stale state');
      await saveButton.click();
      await result(['saved']);
      assert.deepEqual(fileBones(fileA), { ...base.bones, head, spine: [8, 0, 0] });
      await page.unroute('**/events');
      await page.reload();
      current = readSource(fileA).version;
      await posed(current);
    },
  );

  await t.test('a lost reply to a save that was written keeps the edits and asks', async () => {
    await page.route('**/save', async (route) => {
      await route.fetch();
      await route.abort();
    });
    const head = await editHead();
    await saveButton.click();
    assert.match((await result(['save-error'])).text, /儲存結果不明/);
    assert.deepEqual(await edits(), ['head']);
    await page.unroute('**/save');
    // The page sees its own write as a rewrite, and keeping then saving changes nothing more.
    await conflict.waitFor({ state: 'visible', timeout: 5000 });
    await page.getByTestId('conflict-keep').click();
    await saveButton.click();
    await result(['saved']);
    assert.deepEqual(fileBones(fileA).head, head);
    current = readSource(fileA).version;
    await posed(current);
  });

  await t.test('kept edits follow new limits and clamping', async () => {
    current = write(fileA, base);
    await record(fileA);
    await posed(current);
    await page.getByTestId('joint-select').selectOption('rightUpperArm');
    await rotate('blue', 2, 90);
    const free = await editValue('rightUpperArm');
    assert.ok(Math.abs(free[2]) > 30, `${free}`);
    // A second step, so the arm also sits in an earlier snapshot of the history.
    await clickJoint('head');
    await rotate('red', 0, 10);
    await record(fileA, { clamp: true, limitsFile });
    await conflict.waitFor({ state: 'visible', timeout: 5000 });
    assert.match(await conflict.textContent(), /不同的模型、角度限制或截斷設定/);
    await page.getByTestId('conflict-keep').click();
    const kept = await result(['kept']);
    assert.match(kept.text, /截斷了下列調整/);
    assert.match(kept.text, /rightUpperArm/);
    const clamped = await editValue('rightUpperArm');
    assert.deepEqual(clamped, [free[0], free[1], Math.sign(free[2]) * 30]);
    // The joint shows the clamped value with a warning judged on the kept one.
    await page.getByTestId('joint-select').selectOption('rightUpperArm');
    assert.deepEqual(await angles(), clamped);
    assert.match(await page.getByTestId('warnings').textContent(), /已截斷/);
    // Undo reaches the earlier step, which was checked against the new limits as well.
    await page.getByTestId('undo').click();
    assert.deepEqual(await edits(), ['rightUpperArm']);
    assert.deepEqual(await editValue('rightUpperArm'), clamped);
    assert.deepEqual(await angles(), clamped);
    assert.match(await page.getByTestId('warnings').textContent(), /已截斷/);
    await page.getByTestId('redo').click();
    assert.deepEqual(await edits(), ['head', 'rightUpperArm']);
    await saveButton.click();
    await result(['saved']);
    assert.deepEqual(fileBones(fileA).rightUpperArm, clamped);
    current = readSource(fileA).version;
    await posed(current);
  });

  await t.test('another pose: saving writes the original file, switching drops the edits', async () => {
    const otherBytes = () => readFileSync(fileB);
    write(fileB, { ...base, id: 'other-pose' });
    const bBytes = otherBytes();
    const head = await editHead();
    await record(fileB);
    await switching.waitFor({ state: 'visible', timeout: 5000 });
    assert.match(await switching.textContent(), /other-pose/);
    assert.equal(await saveButton.isEnabled(), true, 'a switch does not block saving');
    await saveButton.click();
    await result(['saved']);
    assert.deepEqual(fileBones(fileA).head, head);
    assert.ok(otherBytes().equals(bBytes), 'the other pose is untouched');
    // The save recorded a newer run of A, which the page now follows without edits.
    await posed(readSource(fileA).version);
    assert.equal(await switching.isHidden(), true);
    await record(fileB);
    await posed(readSource(fileB).version);

    current = readSource(fileA).version;
    await record(fileA);
    await posed(current);
    await editHead();
    await record(fileB);
    await switching.waitFor({ state: 'visible', timeout: 5000 });
    await page.getByTestId('switch-confirm').click();
    await posed(readSource(fileB).version);
    assert.deepEqual(await edits(), []);
    assert.equal(await switching.isHidden(), true);
  });

  await t.test('a conflict found on saving outlasts a switch to another pose', async () => {
    current = readSource(fileA).version;
    await record(fileA);
    await posed(current);
    const bBytes = readFileSync(fileB);
    await editHead();
    current = write(fileA, { ...base, bones: { ...base.bones, spine: [9, 0, 0] } });
    await conflict.waitFor({ state: 'visible', timeout: 5000 });
    await record(fileB);
    // The newer switch replaces the conflict until a save learns of it again.
    await switching.waitFor({ state: 'visible', timeout: 5000 });
    assert.equal(await conflict.isHidden(), true);
    await saveButton.click();
    await conflict.waitFor({ state: 'visible', timeout: 5000 });
    assert.equal(await switching.isHidden(), true);
    // More edits keep the prompt up.
    await page.getByTestId('joint-select').selectOption('leftUpperArm');
    await rotate('green', 1, 20);
    assert.equal(await conflict.isVisible(), true);
    const head = await editValue('head');
    const arm = await editValue('leftUpperArm');
    await page.getByTestId('conflict-keep').click();
    await switching.waitFor({ state: 'visible', timeout: 5000 });
    await saveButton.click();
    await result(['saved']);
    const saved = fileBones(fileA);
    assert.deepEqual([saved.head, saved.leftUpperArm, saved.spine], [head, arm, [9, 0, 0]]);
    assert.ok(readFileSync(fileB).equals(bBytes), 'B is untouched');
    await posed(readSource(fileA).version);
    assert.equal(await switching.isHidden(), true);
  });

  await t.test('a newer version of the file replaces the one a 409 reported', async () => {
    current = readSource(fileA).version;
    await record(fileA);
    await posed(current);
    const head = await editHead();
    write(fileA, { ...base, bones: { ...base.bones, spine: [11, 0, 0] } });
    await record(fileB);
    await switching.waitFor({ state: 'visible', timeout: 5000 });
    await saveButton.click();
    await conflict.waitFor({ state: 'visible', timeout: 5000 });
    // The AI writes A once more and previews it; the prompt now offers that version.
    current = write(fileA, { ...base, bones: { ...base.bones, spine: [12, 0, 0] } });
    const run = await record(fileA);
    await page.locator(`[data-testid="run"][data-run="${run.id}"]`).waitFor({ timeout: 5000 });
    assert.equal(await conflict.isVisible(), true);
    await page.getByTestId('conflict-keep').click();
    await posed(current);
    assert.equal(await conflict.isHidden(), true, 'no second prompt for the older version');
    assert.equal(await switching.isHidden(), true);
    await saveButton.click();
    await result(['saved']);
    assert.deepEqual(fileBones(fileA), { ...base.bones, head, spine: [12, 0, 0] });
  });

  /** Restarts the studio on the same port and authorizes it in a new tab of the same browser. */
  async function restart(prune = () => {}) {
    await studio.close();
    prune();
    studio = await startStudio({ host: '127.0.0.1', port: studio.port, render });
  }
  async function authorize() {
    const tab = await context.newPage();
    await tab.goto(studio.urls[0]);
    await tab.close();
    await page.waitForFunction(
      () => document.querySelector('#connection').dataset.state === 'open',
      null,
      { timeout: 15000 },
    );
  }

  await t.test('a stopped or restarted server keeps the edits until the next save', async () => {
    current = readSource(fileA).version;
    await record(fileA);
    await posed(current);
    const head = await editHead();
    await studio.close();
    await saveButton.click();
    assert.match((await result(['save-error'])).text, /儲存結果不明/);
    assert.deepEqual(await edits(), ['head']);
    studio = await startStudio({ host: '127.0.0.1', port: studio.port, render });
    await saveButton.click();
    await page.waitForFunction(
      () => /重新授權/.test(document.querySelector('[data-testid="notice"]').textContent),
      null,
      { timeout: 10000 },
    );
    assert.deepEqual(await edits(), ['head']);
    await authorize();
    await saveButton.click();
    await result(['saved']);
    assert.deepEqual(fileBones(fileA).head, head);
  });

  await t.test('a pruned record answers 404 until the pose is previewed again', async () => {
    current = readSource(fileA).version;
    const run = await record(fileA);
    // The content is already shown; wait until the page has taken over the new record ID.
    await page.locator(`[data-testid="run"][data-run="${run.id}"]`).waitFor({ timeout: 5000 });
    await posed(current);
    const head = await editHead();
    await record(fileB);
    await switching.waitFor({ state: 'visible', timeout: 5000 });
    await restart(() => rmSync(join(watched, 'runs', run.id), { recursive: true }));
    await authorize();
    await saveButton.click();
    const reply = await result(['save-error']);
    assert.match(reply.text, /找不到這次出圖的紀錄/);
    assert.ok(reply.text.includes(fileA));
    assert.deepEqual(await edits(), ['head']);
    assert.equal(readSource(fileA).version, current);
    // A new record of the same content takes over its ID.
    await record(fileA);
    await switching.waitFor({ state: 'hidden', timeout: 5000 });
    await saveButton.click();
    await result(['saved']);
    assert.deepEqual(fileBones(fileA).head, head);
  });

  assert.deepEqual(pageErrors, []);
});
