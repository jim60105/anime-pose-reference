import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { copyFileSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { PNG } from 'pngjs';
import { connectBackend } from '../dist/backend.js';
import { readSource, root } from '../dist/pose.js';
import { newRun, recordRun } from '../dist/runs.js';
import { startStudio } from '../dist/studio/server.js';
import { writeVrm0 } from './vrm0-fixture.mjs';
import { commit, emptyHistory, isDirty, redo, undo } from '../dist/studio/state.js';

const execute = promisify(execFile);
const cli = fileURLToPath(new URL('../dist/cli.js', import.meta.url));

test('edit history: undo, redo and new steps', () => {
  const head = { head: [0, 20, 0] };
  const arm = { ...head, leftUpperArm: [0, 0, 40] };
  assert.equal(isDirty(emptyHistory), false);
  // Undo and redo on an empty history return the same state.
  assert.equal(undo(emptyHistory), emptyHistory);
  assert.equal(redo(emptyHistory), emptyHistory);

  const one = commit(emptyHistory, head);
  const two = commit(one, arm);
  assert.deepEqual(two, { edits: arm, past: [{}, head], future: [] });
  assert.equal(isDirty(two), true);

  const back = undo(two);
  assert.deepEqual(back, { edits: head, past: [{}], future: [arm] });
  const empty = undo(back);
  assert.deepEqual(empty, { edits: {}, past: [], future: [head, arm] });
  assert.equal(isDirty(empty), false);
  assert.equal(undo(empty), empty);

  const again = redo(redo(empty));
  assert.deepEqual(again, two);
  // Redo returns the very same snapshots, so callers can key data by them.
  assert.equal(again.edits, arm);
  assert.equal(redo(again), again);

  // A new step clears the redo steps.
  const other = { leftLowerArm: [0, -30, 0] };
  const branched = commit(back, other);
  assert.deepEqual(branched, { edits: other, past: [{}, head], future: [] });

  // Nothing was mutated along the way.
  assert.deepEqual(emptyHistory, { edits: {}, past: [], future: [] });
  assert.deepEqual(two, { edits: arm, past: [{}, head], future: [] });
  assert.deepEqual(head, { head: [0, 20, 0] });
});

const limbs = ['Shoulder', 'UpperArm', 'LowerArm', 'Hand', 'UpperLeg', 'LowerLeg', 'Foot', 'Toes'];
const body = new Set([
  ...['hips', 'spine', 'chest', 'upperChest', 'neck', 'head'],
  ...['left', 'right'].flatMap((side) => limbs.map((limb) => side + limb)),
]);
const isFinger = (name) => /Thumb|Index|Middle|Ring|Little/.test(name);
/** Joints that move with `bone`: the bone's descendants among the markers. */
const below = {
  leftUpperArm: (name) => /^left(LowerArm|Hand|Thumb|Index|Middle|Ring|Little)/.test(name),
  rightUpperArm: (name) => /^right(LowerArm|Hand|Thumb|Index|Middle|Ring|Little)/.test(name),
  head: () => false,
};
const text = (fields) => JSON.stringify({ schemaVersion: '1.0', ...fields });
const base = { id: 'edit-pose', extends: 'standing-neutral', bones: { rightUpperArm: [-10, 10, 20] } };
// The left wrist target sits close to the chest, so the elbow bends past 90 degrees.
const bent = {
  id: 'edit-pose',
  extends: 'standing-neutral',
  ikTargets: {
    leftWrist: { relativeTo: 'chest', offset: [0.16, 0.02, 0.12], poleDirection: [1, -1, -0.2] },
  },
};
// Both hands meet in front of the chest; the right hand is 2 cm nearer the camera.
const hands = {
  id: 'edit-pose',
  extends: 'standing-neutral',
  ikTargets: {
    leftWrist: { relativeTo: 'chest', offset: [0, -0.12, 0.3], poleDirection: [1, -1, 0] },
    rightWrist: { relativeTo: 'chest', offset: [0, -0.12, 0.32], poleDirection: [-1, -1, 0] },
  },
};

function png() {
  const image = new PNG({ width: 48, height: 32 });
  image.data.fill(180);
  return PNG.sync.write(image);
}
let lastId = '';
/** Records a preview like the CLI does, so the studio follows `file` with `model`. */
async function record(file, model, options = {}) {
  const source = readSource(file);
  let run;
  do {
    await sleep(2);
    run = newRun({
      source: 'cli',
      mode: 'preview',
      poseId: source.pose.id,
      poseFile: file,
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
  recordRun(run, png());
  return run;
}

test('joints rotate in the 3D view without touching the pose file', async (t) => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'studio-editing-')));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  process.env.ANIME_POSE_STUDIO_DIR = join(dir, 'watched');
  const v1 = join(dir, 'studio.vrm');
  const v0 = join(dir, 'studio0.vrm');
  copyFileSync(join(root, 'models/studio.vrm'), v1);
  writeVrm0(v1, v0);
  const limitsFile = join(dir, 'limits.json');
  writeFileSync(limitsFile, JSON.stringify({ rightUpperArm: { z: [-30, 30] } }));
  const elbowLimits = join(dir, 'elbow-limits.json');
  // All three axes bounded, so neither representation of the solved elbow fits and it is clamped.
  writeFileSync(
    elbowLimits,
    JSON.stringify({ leftLowerArm: { x: [-95, 95], y: [-100, 5], z: [-150, 150] } }),
  );

  // CLI reports for the clamped drag, one per side the drag may end on.
  const env = { ...process.env, ANIME_POSE_STUDIO_DIR: join(dir, 'reference-runs') };
  delete env.ANIME_POSE_MODEL;
  async function preview(name, bones, model, ...flags) {
    const file = join(dir, `reference-${name}.json`);
    writeFileSync(file, text({ ...base, id: name, bones }));
    const out = join(dir, 'reference', name);
    await execute(process.execPath, [cli, 'preview', file, '--model', model, '-o', out, ...flags], {
      env,
      timeout: 120000,
    });
    return JSON.parse(readFileSync(join(out, 'report.json'), 'utf8'));
  }
  const clampFlags = ['--clamp', '--limits', limitsFile];
  const clampedReports = Promise.all(
    [30, -30].map((z) => preview(`clamp${z}`, { rightUpperArm: [-10, 10, z] }, v1, ...clampFlags)),
  );
  clampedReports.catch(() => {});

  const studio = await startStudio({ host: '127.0.0.1', port: 0 });
  t.after(() => studio.close());
  const backend = await connectBackend();
  t.after(() => backend.close());
  const context = await backend.browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error));
  const { origin } = new URL(studio.urls[0]);

  async function state() {
    const cookie = (await context.cookies(origin)).map((c) => `${c.name}=${c.value}`).join('; ');
    const controller = new AbortController();
    const response = await fetch(origin + '/events', { headers: { cookie }, signal: controller.signal });
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const match = /event: state\ndata: (.*)\n\n/.exec(buffer);
        if (match) return JSON.parse(match[1]);
      }
    } finally {
      controller.abort();
    }
    throw Error('no state');
  }
  const live = join(dir, 'live.json');
  const write = (fields) => {
    writeFileSync(live, text(fields));
    return readSource(live).version;
  };
  const stage = page.locator('#stage');
  const canvas = page.getByTestId('viewport-canvas');
  // Helpers take the page as `on`, so the touch test can use its own page.
  const frames = (on = page) =>
    on.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  /** Waits until the 3D view shows `version`, on the model with `key` when given. */
  const posed = (version, key, timeout = 20000) =>
    page.waitForFunction(
      ([version, key]) => {
        const host = document.querySelector('#stage');
        return (
          host.dataset.poseVersion === version &&
          (!key || host.dataset.modelKey === key) &&
          document.querySelector('[data-testid="viewport-message"]').hidden
        );
      },
      [version, key],
      { timeout },
    );
  const markers = async (on = page) => {
    await frames(on);
    const box = await on.getByTestId('viewport-canvas').boundingBox();
    const list = await on.evaluate(() =>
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
  /** Asserts that markers kept their world positions, except the ones `moving` selects. */
  function unchanged(before, after, moving = () => false, tolerance = 1e-6) {
    for (const name of Object.keys(before))
      if (!moving(name)) assert.ok(gap(before[name], after[name]) <= tolerance, `${name} moved`);
  }
  const edits = (on = page) =>
    on.$$eval('[data-testid="edits"] li', (items) =>
      items
        .map((li) => li.dataset.bone ?? (li.dataset.target ? 'release:' + li.dataset.target : ''))
        .filter(Boolean),
    );
  const editValue = async (bone) =>
    (await page.locator(`[data-testid="edits"] li[data-bone="${bone}"]`).textContent())
      .split('：')
      .pop()
      .match(/-?\d+\.\d+/g)
      .map(Number);
  const angles = async () =>
    (await page.getByTestId('angles').textContent())
      .split('：')
      .pop()
      .match(/-?\d+\.\d+/g)
      .map(Number);
  const selected = (on = page) => on.getByTestId('joint-select').inputValue();
  const version = () => stage.getAttribute('data-pose-version');

  /**
   * Finds a point on a ring of the rotation control in a screenshot: the pixel of `color` farthest
   * from the other rings, so the press can only hit that ring.
   */
  async function ring(color, on = page) {
    const view = on.getByTestId('viewport-canvas');
    const box = await view.boundingBox();
    // Hovered rings turn yellow; move off the control first.
    await on.mouse.move(box.x + 3, box.y + 3);
    await frames(on);
    const image = PNG.sync.read(await view.screenshot());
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
  /**
   * Presses `point` on a ring and measures how the given axis responds to small moves. A ring
   * turns by the pointer offset projected on one screen direction, so two probes give that
   * direction. Leaves the button pressed at the start point and returns the move for `degrees`.
   */
  async function grab(point, axis) {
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
    await page.mouse.move(point.x, point.y);
    await frames();
    const norm = Math.hypot(gx, gy);
    assert.ok(norm > 0.1, `ring does not respond: ${gx}, ${gy}`);
    return (degrees) => ({
      x: point.x + (gx / norm) * (degrees / norm),
      y: point.y + (gy / norm) * (degrees / norm),
    });
  }
  /** Rotates the selected joint by about `degrees` on the ring of `color`, then releases. */
  async function rotate(color, axis, degrees) {
    const to = await grab(await ring(color), axis);
    const end = to(degrees);
    await page.mouse.move(end.x, end.y, { steps: 6 });
    await page.mouse.up();
    await frames();
  }
  async function clickJoint(name) {
    const m = (await markers())[name];
    await page.mouse.click(m.px, m.py);
    await frames();
  }

  await page.goto(studio.urls[0]);
  let current = write(base);
  const baseBytes = readFileSync(live);
  await record(live, v1);
  await posed(current, (await state()).current.modelKey);

  await t.test('rotating the head edits only the head', async () => {
    const before = await markers();
    await clickJoint('head');
    assert.equal(await selected(), 'head');
    const start = await angles();
    await rotate('red', 0, 25);
    assert.deepEqual(await edits(), ['head']);
    const after = await angles();
    assert.ok(Math.abs(after[0] - start[0]) > 10, `${start} -> ${after}`);
    assert.deepEqual(await editValue('head'), after);
    unchanged(before, await markers());
    assert.ok(readFileSync(live).equals(baseBytes), 'pose file unchanged');
    assert.equal(await version(), current);
  });

  await t.test('undo and redo step through whole drags', async () => {
    const headOnly = await markers();
    await clickJoint('leftUpperArm');
    assert.equal(await selected(), 'leftUpperArm');
    await rotate('green', 1, 30);
    assert.deepEqual(await edits(), ['head', 'leftUpperArm']);
    const both = await markers();
    unchanged(headOnly, both, below.leftUpperArm);
    assert.ok(gap(headOnly.leftHand, both.leftHand) > 0.05, 'children follow the arm');
    const head = await editValue('head');
    await page.getByTestId('undo').click();
    assert.deepEqual(await edits(), ['head']);
    assert.deepEqual(await editValue('head'), head);
    unchanged(headOnly, await markers());
    await page.getByTestId('redo').click();
    assert.deepEqual(await edits(), ['head', 'leftUpperArm']);
    unchanged(both, await markers());
    // Keyboard shortcuts do the same.
    await page.keyboard.press('Control+z');
    assert.deepEqual(await edits(), ['head']);
    await page.keyboard.press('Control+Shift+Z');
    assert.deepEqual(await edits(), ['head', 'leftUpperArm']);
    assert.ok(readFileSync(live).equals(baseBytes), 'pose file unchanged');
  });

  await t.test('leaving with unsaved edits asks first; discard restores the file pose', async () => {
    const leave = () =>
      page.evaluate(() => {
        const event = new Event('beforeunload', { cancelable: true });
        dispatchEvent(event);
        return event.defaultPrevented;
      });
    assert.equal(await leave(), true);
    await page.getByTestId('discard').click();
    assert.deepEqual(await edits(), []);
    assert.equal(await page.getByTestId('undo').isDisabled(), true);
    assert.equal(await leave(), false);
    // Back on the pose from the file: rotate the head once more and compare with a fresh load.
    const restored = await markers();
    await page.reload();
    await posed(current);
    unchanged(restored, await markers());
  });

  await t.test('a click on the control without moving adds nothing', async () => {
    await clickJoint('head');
    const point = await ring('blue');
    await page.mouse.move(point.x, point.y);
    await page.mouse.down();
    await frames();
    await page.mouse.up();
    await frames();
    assert.deepEqual(await edits(), []);
    assert.equal(await selected(), 'head');
    // An empty spot drops the selection.
    const box = await canvas.boundingBox();
    await page.mouse.click(box.x + 20, box.y + box.height - 20);
    assert.equal(await selected(), '');
  });

  await t.test('overlapping markers keep the selection, else pick the nearer joint', async () => {
    current = write(hands);
    await posed(current);
    const shown = await markers();
    const [l, r] = [shown.leftHand, shown.rightHand];
    const spot = { x: (l.px + r.px) / 2, y: (l.py + r.py) / 2 };
    assert.ok(Math.hypot(l.px - r.px, l.py - r.py) < 8, 'hands overlap on screen');
    for (const m of Object.values(shown))
      if (body.has(m.name) && !m.name.endsWith('Hand'))
        assert.ok(Math.hypot(m.px - spot.x, m.py - spot.y) > 14, `${m.name} is near the hands`);
    await page.mouse.click(spot.x, spot.y);
    assert.equal(await selected(), 'rightHand');
    await page.mouse.click(spot.x, spot.y);
    assert.equal(await selected(), 'rightHand');
    await page.getByTestId('joint-select').selectOption('leftHand');
    await page.mouse.click(spot.x, spot.y);
    assert.equal(await selected(), 'leftHand');
    const box = await canvas.boundingBox();
    await page.mouse.click(box.x + 20, box.y + box.height - 20);
    await page.mouse.click(spot.x, spot.y);
    assert.equal(await selected(), 'rightHand');
  });

  await t.test('an IK limb starts from its solved angles and releases its target', async () => {
    current = write(bent);
    await posed(current);
    await clickJoint('leftUpperArm');
    assert.equal(await selected(), 'leftUpperArm');
    // Only a click: nothing is added and the target stays.
    const point = await ring('green');
    await page.mouse.move(point.x, point.y);
    await page.mouse.down();
    await page.mouse.up();
    assert.deepEqual(await edits(), []);

    const before = await markers();
    const to = await grab(await ring('green'), 1);
    // Back on the press point the drag angle is exactly zero: nothing may have jumped.
    unchanged(before, await markers(), () => false, 0.001);
    const end = to(20);
    await page.mouse.move(end.x, end.y, { steps: 4 });
    unchanged(before, await markers(), below.leftUpperArm);
    await page.mouse.up();
    assert.deepEqual(await edits(), ['leftUpperArm', 'leftLowerArm', 'release:leftWrist']);
    const elbow = await editValue('leftLowerArm');
    assert.ok(elbow[1] < -90, `elbow bends past 90 degrees: ${elbow}`);
    await page.getByTestId('discard').click();
  });

  await t.test('a bent elbow keeps its branch; limits warn without --clamp', async () => {
    current = write({ ...base, bones: { ...base.bones, leftLowerArm: [0, -120, -4], head: [0, 0, 0] } });
    await posed(current);
    await clickJoint('leftLowerArm');
    assert.deepEqual(await angles(), [0, -120, -4]);
    await rotate('green', 1, 10);
    const elbow = await editValue('leftLowerArm');
    // The other representation of this rotation has Y near -60.
    assert.ok(Math.abs(elbow[1] + 120) < 20, `${elbow}`);
    assert.equal(await page.getByTestId('warnings').isHidden(), true);

    await clickJoint('head');
    await rotate('green', 1, 100);
    const head = await angles();
    assert.ok(Math.abs(head[1]) > 85, `${head}`);
    assert.deepEqual(await editValue('head'), head);
    const warning = await page.getByTestId('warnings').textContent();
    assert.match(warning, /head/);
    assert.match(warning, /Y 軸/);
    assert.doesNotMatch(warning, /已截斷/);
    await page.getByTestId('discard').click();
  });

  await t.test('with --clamp the angles, the edits and the view use clamped values', async () => {
    current = write(base);
    await record(live, v1, { clamp: true, limitsFile });
    await page.waitForFunction(
      () => document.querySelectorAll('[data-testid="run"]').length === 2,
      null,
      { timeout: 5000 },
    );
    await posed(current);
    await clickJoint('rightUpperArm');
    assert.deepEqual(await angles(), [-10, 10, 20]);
    await rotate('blue', 2, 90);
    const value = await angles();
    assert.equal(Math.abs(value[2]), 30, `${value}`);
    assert.deepEqual(value.slice(0, 2), [-10, 10]);
    assert.deepEqual(await editValue('rightUpperArm'), value);
    const warning = await page.getByTestId('warnings').textContent();
    assert.match(warning, /rightUpperArm/);
    assert.match(warning, /Z 軸/);
    assert.match(warning, /-30\.000° 至 30\.000°/);
    const report = (await clampedReports)[value[2] > 0 ? 0 : 1];
    const shown = await markers();
    for (const [name, joint] of Object.entries(report.joints))
      if (shown[name]) assert.ok(gap(shown[name], { world: joint }) <= 0.001, name);
    // Undo and redo keep the warning with the edit it belongs to.
    await page.getByTestId('undo').click();
    assert.equal(await page.getByTestId('warnings').isHidden(), true);
    await page.getByTestId('redo').click();
    assert.match(await page.getByTestId('warnings').textContent(), /rightUpperArm/);
    await page.getByTestId('discard').click();
  });

  await t.test(
    'with --clamp an IK limb starts from the clamped view and keeps the warning',
    async () => {
      current = write(bent);
      const run = await record(live, v1, { clamp: true, limitsFile: elbowLimits });
      await page.locator(`[data-testid="run"][data-run="${run.id}"]`).waitFor({ timeout: 5000 });
      await posed(current);
      await clickJoint('leftUpperArm');
      const before = await markers();
      const to = await grab(await ring('green'), 1);
      unchanged(before, await markers(), () => false, 0.001);
      const end = to(15);
      await page.mouse.move(end.x, end.y, { steps: 4 });
      await page.mouse.up();
      assert.deepEqual(await edits(), ['leftUpperArm', 'leftLowerArm', 'release:leftWrist']);
      // The solved elbow bends past the -100 limit, so the edit holds the clamped value.
      assert.equal((await editValue('leftLowerArm'))[1], -100);
      await page.getByTestId('joint-select').selectOption('leftLowerArm');
      const warning = await page.getByTestId('warnings').textContent();
      assert.match(warning, /leftLowerArm/);
      assert.match(warning, /已截斷/);
      await page.getByTestId('discard').click();
    },
  );

  // The page title follows every state, even during a drag, which holds the text above the view.
  const poseId = (id) =>
    page.waitForFunction((id) => document.title.startsWith(id + ' ·'), id, { timeout: 5000 });
  // With unsaved edits, a rewrite of the same file raises the conflict prompt, another pose the
  // switch prompt.
  const conflict = page.getByTestId('conflict');
  const switching = page.getByTestId('switch');

  await t.test('without edits an AI update applies at once', async () => {
    current = write(base);
    await record(live, v1);
    await posed(current);
    current = write({ ...base, bones: { rightUpperArm: [-10, 10, 40] } });
    await posed(current, null, 5000);
    assert.equal(await conflict.isHidden(), true);
  });

  await t.test('an AI rewrite during edits waits until the edits are undone', async () => {
    await clickJoint('head');
    await rotate('red', 0, 20);
    const old = current;
    current = write({ ...base, bones: { rightUpperArm: [-10, 10, 30] } });
    await conflict.waitFor({ state: 'visible', timeout: 5000 });
    assert.equal(await version(), old);
    assert.deepEqual(await edits(), ['head']);
    // The update already arrived: undo shows it right away, without waiting for another one.
    await page.getByTestId('undo').click();
    assert.equal(await version(), current);
    assert.equal(await conflict.isHidden(), true);
    assert.deepEqual(await edits(), []);
  });

  await t.test('a new preview of the same content keeps the redo step', async () => {
    await rotate('red', 0, 20);
    const head = await editValue('head');
    await page.getByTestId('undo').click();
    const run = await record(live, v1);
    await page.locator(`[data-testid="run"][data-run="${run.id}"]`).waitFor({ timeout: 5000 });
    assert.equal(await page.getByTestId('redo').isEnabled(), true);
    await page.getByTestId('redo').click();
    assert.deepEqual(await edits(), ['head']);
    assert.deepEqual(await editValue('head'), head);
    await page.getByTestId('discard').click();
  });

  await t.test('updates that arrive during a drag wait for the release', async () => {
    assert.equal(await selected(), 'head');
    const stale = page.getByTestId('stale');
    const run = await record(live, v1);
    await page.locator(`[data-testid="run"][data-run="${run.id}"]`).waitFor({ timeout: 5000 });
    assert.equal(await stale.isHidden(), true);
    // Held without moving: released without an edit, so the update applies on release.
    let point = await ring('red');
    const box = await canvas.boundingBox();
    await page.mouse.move(point.x, point.y);
    await page.mouse.down();
    let old = current;
    current = write({ ...base, id: 'edit-renamed' });
    await poseId('edit-renamed');
    await page.waitForTimeout(300);
    assert.equal(await version(), old);
    // Text and notices above the view wait too, so the canvas does not move under the pointer.
    assert.equal(await stale.isHidden(), true);
    assert.equal(await page.getByTestId('pose-id').textContent(), 'edit-pose');
    assert.deepEqual(await canvas.boundingBox(), box);
    await page.mouse.up();
    assert.equal(await version(), current);
    assert.equal(await stale.isVisible(), true);
    assert.equal(await page.getByTestId('pose-id').textContent(), 'edit-renamed');

    // Moved: the drag becomes an edit, so the update waits behind it.
    const to = await grab(await ring('red'), 0);
    const end = to(20);
    await page.mouse.move(end.x, end.y, { steps: 4 });
    old = current;
    current = write(base);
    await poseId('edit-pose');
    await page.waitForTimeout(300);
    assert.equal(await version(), old);
    assert.equal(await conflict.isHidden(), true);
    await page.mouse.up();
    assert.equal(await conflict.isVisible(), true);
    assert.equal(await version(), old);
    assert.deepEqual(await edits(), ['head']);
    await page.getByTestId('discard').click();
    assert.equal(await version(), current);
    assert.equal(await conflict.isHidden(), true);
  });

  await t.test('a switch to another pose waits behind edits; discard follows it', async () => {
    await clickJoint('head');
    await rotate('red', 0, 20);
    const old = current;
    const other = join(dir, 'other.json');
    writeFileSync(other, text({ ...base, id: 'other-pose' }));
    await record(other, v1);
    await poseId('other-pose');
    await switching.waitFor({ state: 'visible', timeout: 5000 });
    assert.equal(await version(), old);
    assert.deepEqual(await edits(), ['head']);
    await page.getByTestId('discard').click();
    current = readSource(other).version;
    assert.equal(await version(), current);
    assert.equal(await selected(), '');
    assert.equal(await switching.isHidden(), true);
  });

  await t.test('touch: a second finger or a cancel never breaks a ring drag', async () => {
    const touchContext = await backend.browser.newContext({
      viewport: { width: 1280, height: 900 },
      hasTouch: true,
    });
    t.after(() => touchContext.close());
    const tab = await touchContext.newPage();
    tab.on('pageerror', (error) => pageErrors.push(error));
    const cdp = await touchContext.newCDPSession(tab);
    const touch = (type, points) =>
      cdp.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: points.map(([x, y, id]) => ({ x, y, id })),
      });
    // Touch moves are aligned to animation frames; wait for them before reading.
    const tabAngles = async () =>
      (await frames(tab), await tab.getByTestId('angles').textContent())
        .split('：')
        .pop()
        .match(/-?\d+\.\d+/g)
        .map(Number);
    await tab.goto(studio.urls[0]);
    await tab.waitForFunction(
      (version) =>
        document.querySelector('#stage').dataset.poseVersion === version &&
        document.querySelector('[data-testid="viewport-message"]').hidden,
      current,
      { timeout: 20000 },
    );
    let shown = await markers(tab);
    const startBox = await tab.getByTestId('viewport-canvas').boundingBox();
    await touch('touchStart', [[shown.head.px, shown.head.py, 1]]);
    await touch('touchEnd', []);
    await frames(tab);
    assert.equal(await selected(tab), 'head');
    const start = await tabAngles();
    const p = await ring('red', tab);
    const at = (i) => [p.x + 3 * i, p.y + 5 * i, 1];
    await touch('touchStart', [at(0)]);
    for (let i = 1; i <= 5; i++) await touch('touchMove', [at(i)]);
    const first = await tabAngles();
    assert.notDeepEqual(first, start);
    // A second finger lands on an empty spot and lifts while the first keeps dragging.
    const box = await tab.getByTestId('viewport-canvas').boundingBox();
    // CDP presses and releases the points that differ from the previous event, one by one.
    await touch('touchStart', [at(5), [box.x + 40, box.y + box.height - 40, 2]]);
    await touch('touchMove', [at(5)]);
    for (let i = 6; i <= 10; i++) await touch('touchMove', [at(i)]);
    const second = await tabAngles();
    assert.notDeepEqual(second, first, 'the drag continues after the second finger lifts');
    await touch('touchEnd', []);
    await frames(tab);
    assert.deepEqual(await edits(tab), ['head']);
    assert.deepEqual(await tabAngles(), second);
    // The canvas and the camera stayed put during the drag.
    assert.deepEqual(await tab.getByTestId('viewport-canvas').boundingBox(), startBox);
    const after = await markers(tab);
    assert.ok(
      Math.abs(after.hips.px - shown.hips.px) < 0.5 && Math.abs(after.hips.py - shown.hips.py) < 0.5,
    );

    // A cancelled touch drops that drag only and leaves the page ready for more.
    const q = await ring('red', tab);
    await touch('touchStart', [[q.x, q.y, 3]]);
    for (let i = 1; i <= 5; i++) await touch('touchMove', [[q.x + 3 * i, q.y + 5 * i, 3]]);
    assert.notDeepEqual(await tabAngles(), second);
    await touch('touchCancel', []);
    await frames(tab);
    assert.deepEqual(await tabAngles(), second);
    assert.deepEqual(await edits(tab), ['head']);
    assert.equal(await tab.getByTestId('undo').isEnabled(), true);
    await tab.getByTestId('discard').click();
    await touchContext.close();
  });

  await t.test('VRM 0.x: the joint list selects, and the view matches the CLI', async () => {
    current = write(base);
    await record(live, v0);
    await posed(current, (await state()).current.modelKey);
    // A new model drops the selection.
    assert.equal(await selected(), '');
    const before = await markers();
    await page.getByTestId('joint-select').selectOption('rightUpperArm');
    assert.deepEqual(await angles(), [-10, 10, 20]);
    await rotate('blue', 2, 25);
    assert.deepEqual(await edits(), ['rightUpperArm']);
    const value = await editValue('rightUpperArm');
    assert.deepEqual(value.slice(0, 2), [-10, 10]);
    assert.ok(Math.abs(value[2] - 20) > 10, `${value}`);
    const after = await markers();
    unchanged(before, after, below.rightUpperArm);
    assert.ok(gap(before.rightHand, after.rightHand) > 0.05);
    const report = await preview('vrm0', { rightUpperArm: value }, v0);
    for (const [name, joint] of Object.entries(report.joints))
      if (after[name]) assert.ok(gap(after[name], { world: joint }) <= 0.001, name);
    assert.ok(readFileSync(live).equals(baseBytes), 'pose file unchanged');
  });

  await t.test('closing the page with unsaved edits opens the leave dialog', async () => {
    assert.deepEqual(await edits(), ['rightUpperArm']);
    const dialog = new Promise((resolve) =>
      page.once('dialog', async (shown) => {
        resolve(shown.type());
        await shown.dismiss();
      }),
    );
    await page.close({ runBeforeUnload: true });
    assert.equal(await Promise.race([dialog, sleep(5000).then(() => 'none')]), 'beforeunload');
    assert.equal(page.isClosed(), false);
  });

  assert.deepEqual(pageErrors, []);
});
