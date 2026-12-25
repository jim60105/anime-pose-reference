import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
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
import { readSource, root } from '../dist/pose.js';
import { newRun, recordRun } from '../dist/runs.js';
import { startStudio } from '../dist/studio/server.js';
import { writeMToon } from './mtoon-fixture.mjs';
import { writeVrm0 } from './vrm0-fixture.mjs';

const execute = promisify(execFile);
const cli = fileURLToPath(new URL('../dist/cli.js', import.meta.url));
const limbs = ['Shoulder', 'UpperArm', 'LowerArm', 'Hand', 'UpperLeg', 'LowerLeg', 'Foot', 'Toes'];
const body = new Set([
  ...['hips', 'spine', 'chest', 'upperChest', 'neck', 'head'],
  ...['left', 'right'].flatMap((side) => limbs.map((limb) => side + limb)),
]);
const isFinger = (name) => /Thumb|Index|Middle|Ring|Little/.test(name);

const leftWrist = { relativeTo: 'chest', offset: [0.12, 0.05, 0.25], poleDirection: [1, -0.3, -0.5] };
const poses = {
  // Inheritance from a local parent, presets on both hands, IK and a hips offset.
  complex: {
    id: 'viewer-pose',
    extends: './viewer-parent.json',
    handPreset: { right: 'peace' },
    hipsOffset: [0.04, -0.03, 0.02],
    bones: {
      rightUpperArm: [-10, 10, 60],
      rightLowerArm: [0, 40, -20],
      rightIndexProximal: [0, 0, -10],
    },
    ikTargets: { leftWrist },
  },
  wave: {
    id: 'viewer-pose',
    extends: 'wave-casual',
    hipsOffset: [0.05, 0.1, -0.03],
    ikTargets: { leftWrist },
  },
  standing: { id: 'viewer-pose', extends: 'standing-neutral' },
};
const text = (fields) => JSON.stringify({ schemaVersion: '1.0', ...fields });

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

function compare(markers, report, label) {
  const expected = Object.keys(report.joints).filter((name) => body.has(name) || isFinger(name));
  assert.deepEqual(markers.map((m) => m.name).sort(), expected.sort(), label);
  for (const { name, world } of markers) {
    const error = Math.max(...world.map((v, i) => Math.abs(v - report.joints[name][i])));
    assert.ok(error <= 0.001, `${label} ${name}: ${error}`);
  }
}

test('3D view matches headless renders and follows the studio state', async (t) => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'studio-viewer-')));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  process.env.ANIME_POSE_STUDIO_DIR = join(dir, 'watched');
  const poseDir = join(dir, 'poses');
  const modelDir = join(dir, 'models');
  mkdirSync(poseDir);
  mkdirSync(modelDir);
  const v1 = join(modelDir, 'studio.vrm');
  const v0 = join(modelDir, 'studio0.vrm');
  copyFileSync(join(root, 'models/studio.vrm'), v1);
  writeVrm0(v1, v0);
  writeFileSync(
    join(poseDir, 'viewer-parent.json'),
    text({
      id: 'viewer-parent',
      extends: 'standing-neutral',
      handPreset: { left: 'fist' },
      bones: { spine: [4, 6, 0], head: [-6, 12, 0] },
    }),
  );

  // Reference reports come from the CLI with a record directory the studio does not watch.
  const env = { ...process.env, ANIME_POSE_STUDIO_DIR: join(dir, 'reference-runs') };
  delete env.ANIME_POSE_MODEL;
  // Cuts an explicit bone (rightUpperArm z = 60) and both IK bones of the left arm.
  const limitsFile = join(dir, 'limits.json');
  writeFileSync(
    limitsFile,
    JSON.stringify({
      rightUpperArm: { z: [-30, 30] },
      leftUpperArm: { z: [-30, 30] },
      leftLowerArm: { y: [-40, 5] },
    }),
  );
  async function preview(name, model, ...flags) {
    const file = join(poseDir, `reference-${name}.json`);
    writeFileSync(file, text(poses[name]));
    const out = join(dir, 'reference', name + '-' + (model === v0 ? 'v0' : 'v1') + flags.length);
    await execute(process.execPath, [cli, 'preview', file, '--model', model, '-o', out, ...flags], {
      env,
      timeout: 120000,
    });
    return JSON.parse(readFileSync(join(out, 'report.json'), 'utf8'));
  }
  const [complexV1, complexV0, wave, standing, clamped] = await Promise.all([
    preview('complex', v1),
    preview('complex', v0),
    preview('wave', v1),
    preview('standing', v1),
    preview('complex', v1, '--clamp', '--limits', limitsFile),
  ]);
  const cut = clamped.warnings.filter((w) => w.clamped).map((w) => w.bone);
  for (const bone of ['rightUpperArm', 'leftUpperArm', 'leftLowerArm'])
    assert.ok(cut.includes(bone), bone);
  assert.equal(complexV1.vrmVersion, '1');
  assert.equal(complexV0.vrmVersion, '0');
  assert.ok(complexV1.ik.leftWrist.errorM < 1e-4);
  for (const report of [complexV1, complexV0, wave, standing]) assert.deepEqual(report.missingBones, []);

  const studio = await startStudio({ host: '127.0.0.1', port: 0 });
  t.after(() => studio.close());
  const backend = await connectBackend();
  t.after(() => backend.close());
  const context = await backend.browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error));
  const { origin } = new URL(studio.urls[0]);

  /** Reads the state the server would push now. */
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
  const live = join(poseDir, 'live.json');
  const write = (name, fields = {}) => {
    writeFileSync(live, text({ ...poses[name], ...fields }));
    return readSource(live).version;
  };
  const stage = page.locator('#stage');
  const message = page.getByTestId('viewport-message');
  /** Waits until the 3D view shows `version` posed on the model with `key`. */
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
  const frames = () =>
    page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  const markers = async () => {
    await frames();
    return page.evaluate(() =>
      [...document.querySelectorAll('#stage circle')].map((c) => ({
        name: c.dataset.joint,
        world: c.dataset.world.split(' ').map(Number),
        raw: c.dataset.world,
        x: Number(c.getAttribute('cx')),
        y: Number(c.getAttribute('cy')),
        shown: c.getBoundingClientRect().width > 0,
      })),
    );
  };
  const shotReady = () =>
    page.waitForFunction(
      () => {
        const image = document.querySelector('[data-testid="sheet"] img');
        return !image.hidden && image.complete && image.naturalWidth === 48;
      },
      null,
      { timeout: 5000 },
    );

  await page.goto(studio.urls[0]);
  await page.waitForFunction(() =>
    document.querySelector('[data-testid="viewport-message"]').textContent.includes('等待首次出圖'),
  );

  await t.test('VRM 1.0 joints match report.json', async () => {
    const version = write('complex');
    await record(live, v1);
    const key = (await state()).current.modelKey;
    await posed(version, key);
    const shown = await markers();
    compare(shown, complexV1, 'VRM 1.0');
    assert.ok(shown.filter((m) => body.has(m.name)).every((m) => m.shown));
    assert.ok(
      shown.filter((m) => isFinger(m.name)).every((m) => !m.shown),
      'fingers start hidden',
    );
    // Every body marker lies on the canvas after framing.
    const box = await page.getByTestId('viewport-canvas').boundingBox();
    for (const m of shown.filter((m) => body.has(m.name)))
      assert.ok(m.x > 0 && m.y > 0 && m.x < box.width && m.y < box.height, m.name);
    await shotReady();
  });

  let framed;
  await t.test('finger toggle shows and hides finger joints only', async () => {
    framed = await markers();
    const toggle = page.getByTestId('fingers');
    await toggle.click();
    assert.equal(await toggle.getAttribute('aria-pressed'), 'true');
    let shown = await markers();
    assert.ok(shown.filter((m) => isFinger(m.name)).length >= 30);
    assert.ok(shown.every((m) => m.shown));
    await toggle.click();
    shown = await markers();
    assert.ok(shown.every((m) => m.shown === body.has(m.name)));
  });

  await t.test('moving the view keeps world positions and moves projections', async () => {
    const canvas = await page.getByTestId('viewport-canvas').boundingBox();
    const cx = canvas.x + canvas.width / 2,
      cy = canvas.y + canvas.height / 2;
    let before = await markers();
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    await page.mouse.move(cx + 160, cy + 30, { steps: 6 });
    await page.mouse.up();
    let after = await markers();
    for (const [i, m] of after.entries()) assert.equal(m.raw, before[i].raw, m.name);
    assert.ok(
      after.every((m, i) => m.x !== before[i].x || m.y !== before[i].y),
      'rotation moves every marker',
    );
    before = after;
    await page.mouse.move(cx, cy);
    await page.mouse.wheel(0, 400);
    await page.waitForTimeout(100);
    after = await markers();
    for (const [i, m] of after.entries()) assert.equal(m.raw, before[i].raw, m.name);
    assert.ok(after.filter((m, i) => m.x !== before[i].x || m.y !== before[i].y).length > 10, 'zoom');
    before = after;
    await page.mouse.move(cx, cy);
    await page.mouse.down({ button: 'right' });
    await page.mouse.move(cx - 120, cy + 50, { steps: 6 });
    await page.mouse.up({ button: 'right' });
    after = await markers();
    for (const [i, m] of after.entries()) assert.equal(m.raw, before[i].raw, m.name);
    assert.ok(
      after.every((m, i) => m.x !== before[i].x && m.y !== before[i].y),
      'pan moves every marker',
    );

    // With a fixed vertical field of view, offsets from the canvas center scale with its height.
    // Markers that kept the old camera aspect or canvas size would break this after a resize.
    const relative = (list, box) =>
      list.map((m) => [(m.x - box.width / 2) / box.height, (m.y - box.height / 2) / box.height]);
    before = relative(after, canvas);
    await page.setViewportSize({ width: 1000, height: 700 });
    await page.waitForTimeout(200);
    const resized = await page.getByTestId('viewport-canvas').boundingBox();
    assert.notEqual(resized.height, canvas.height);
    relative(await markers(), resized).forEach(([x, y], i) =>
      assert.ok(Math.abs(x - before[i][0]) < 1e-3 && Math.abs(y - before[i][1]) < 1e-3, after[i].name),
    );
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.waitForTimeout(200);
  });

  await t.test('waving and returning to standing leaves no residue and keeps the view', async () => {
    const standingVersion = write('standing');
    await posed(standingVersion);
    const first = await markers();
    compare(first, standing, 'standing');
    const waveVersion = write('wave');
    assert.notEqual(waveVersion, standingVersion);
    await posed(waveVersion);
    const waving = await markers();
    compare(waving, wave, 'wave');
    assert.ok(waving.some((m, i) => m.raw !== first[i].raw));
    write('standing');
    await posed(standingVersion);
    const again = await markers();
    compare(again, standing, 'standing again');
    // Same pose, same camera: every marker sits exactly where it was before the wave.
    assert.deepEqual(again, first);
  });

  await t.test('VRM 0.x joints match report.json and a new model is framed again', async () => {
    const version = write('complex');
    await record(live, v0);
    const key = (await state()).current.modelKey;
    await posed(version, key);
    const shown = await markers();
    compare(shown, complexV0, 'VRM 0.x');
    // The view was moved above; a new model resets it to the same framing as the first load.
    for (const [i, m] of shown.entries()) {
      assert.equal(m.name, framed[i].name);
      assert.ok(Math.abs(m.x - framed[i].x) < 0.5 && Math.abs(m.y - framed[i].y) < 0.5, m.name);
    }
  });

  await t.test('the 3D view applies the run limits and clamping like the CLI', async () => {
    const version = write('complex');
    await record(live, v1, { clamp: true, limitsFile });
    // The model, limits and clamp arrive in one state, so the new model key marks the clamped pose.
    await posed(version, (await state()).current.modelKey);
    const shown = await markers();
    compare(shown, clamped, 'clamped');
    const moved = shown.filter((m) => {
      const free = complexV1.joints[m.name];
      return Math.max(...m.world.map((v, i) => Math.abs(v - free[i]))) > 0.01;
    });
    assert.ok(moved.some((m) => m.name === 'rightHand') && moved.some((m) => m.name === 'leftHand'));
  });

  await t.test('a late response for an older model never replaces the newer one', async () => {
    const copies = Object.fromEntries(
      ['a', 'b', 'c'].map((name) => {
        mkdirSync(join(modelDir, name));
        const file = join(modelDir, name, 'avatar.vrm');
        copyFileSync(v1, file);
        return [name, file];
      }),
    );
    let holdId = '';
    let release;
    let requested;
    const seen = () => new Promise((resolve) => (requested = resolve));
    await page.route('**/runs/*/model*', async (route) => {
      if (holdId && route.request().url().includes(holdId)) {
        requested();
        await new Promise((resolve) => (release = resolve));
      }
      await route.continue();
    });
    const version = write('standing');

    // A is held while B loads and shows; A completes last.
    let waiting = seen();
    holdId = (await record(live, copies.a)).id;
    await waiting;
    const heldA = page.waitForResponse((r) => r.url().includes(holdId));
    await record(live, copies.b);
    const keyB = (await state()).current.modelKey;
    await posed(version, keyB);
    release();
    await (await heldA).finished();
    await page.waitForTimeout(1500);
    assert.equal(await stage.getAttribute('data-model-key'), keyB);
    compare(await markers(), standing, 'after stale A');

    // C is pending when the state returns to the installed model B; C must not install later.
    waiting = seen();
    holdId = (await record(live, copies.c)).id;
    await waiting;
    const heldC = page.waitForResponse((r) => r.url().includes(holdId));
    const backToB = await record(live, copies.b);
    assert.equal((await state()).current.modelKey, keyB);
    // The history list renders before the 3D view handles the same state.
    await page.locator(`[data-testid="run"][data-run="${backToB.id}"]`).waitFor({ timeout: 5000 });
    await frames();
    release();
    await (await heldC).finished();
    await page.waitForTimeout(1500);
    assert.equal(await stage.getAttribute('data-model-key'), keyB);
    assert.equal(await message.isHidden(), true);
    compare(await markers(), standing, 'after stale C');
    await page.unroute('**/runs/*/model*');
    await shotReady();
  });

  await t.test('an MToon model is lit without blowing out light colours', async () => {
    const toon = join(modelDir, 'toon.vrm');
    writeMToon(v1, toon);
    const version = write('standing');
    await record(live, toon);
    await posed(version, (await state()).current.modelKey);
    const style = await page.addStyleTag({ content: '.markers { display: none !important; }' });
    try {
      await frames();
      const shot = PNG.sync.read(await page.getByTestId('viewport-canvas').screenshot());
      // The fixture colour is warm (red well above blue); the background, grid and white are not.
      let model = 0;
      let white = 0;
      for (let i = 0; i < shot.data.length; i += 4) {
        const [r, g, b] = [shot.data[i], shot.data[i + 1], shot.data[i + 2]];
        if (r - b > 15) model++;
        if (r >= 254 && g >= 254 && b >= 254) white++;
      }
      assert.ok(model >= 0.01 * shot.width * shot.height, `model ${model}`);
      assert.ok(white < 0.01 * model, `white ${white} of ${model}`);
    } finally {
      await style.evaluate((node) => node.remove());
    }
  });

  await t.test('a removed model shows a message while pose details keep updating', async () => {
    mkdirSync(join(modelDir, 'gone'));
    const model = join(modelDir, 'gone', 'avatar.vrm');
    copyFileSync(v1, model);
    const version = write('standing');
    await record(live, model);
    await posed(version, (await state()).current.modelKey);
    rmSync(model);
    await page.waitForFunction(
      () => document.querySelector('[data-testid="viewport-message"]').textContent === '找不到模型檔',
      null,
      { timeout: 5000 },
    );
    assert.equal(await page.getByTestId('viewport-canvas').isHidden(), true);
    assert.ok(!(await message.textContent()).includes(modelDir));
    write('standing', { id: 'viewer-renamed' });
    await page.waitForFunction(
      () => document.querySelector('[data-testid="pose-id"]').textContent === 'viewer-renamed',
      null,
      { timeout: 5000 },
    );
    assert.equal(await message.textContent(), '找不到模型檔');
    await shotReady();
    await page.getByTestId('sheet').click();
    await page.locator('dialog#zoom[open]').waitFor({ timeout: 2000 });
    await page.keyboard.press('Escape');
  });

  await t.test('without WebGL2 only the 3D area reports the problem', async () => {
    const blind = await context.newPage();
    blind.on('pageerror', (error) => pageErrors.push(error));
    await blind.addInitScript(() => {
      const original = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (type, ...rest) {
        return /webgl/.test(type) ? null : original.call(this, type, ...rest);
      };
    });
    await blind.goto(origin + '/');
    await blind.waitForFunction(
      () => document.querySelector('[data-testid="pose-id"]').textContent === 'viewer-renamed',
      null,
      { timeout: 5000 },
    );
    assert.match(await blind.getByTestId('viewport-message').textContent(), /WebGL2/);
    await blind.waitForFunction(
      () => document.querySelector('[data-testid="sheet"] img').naturalWidth === 48,
      null,
      { timeout: 5000 },
    );
    assert.equal((await blind.getByTestId('run').count()) > 0, true);
    await blind.close();
  });

  assert.deepEqual(pageErrors, []);
});
