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

const execute = promisify(execFile);
const cli = fileURLToPath(new URL('../dist/cli.js', import.meta.url));
const text = (fields) => JSON.stringify({ schemaVersion: '1.0', ...fields });

// Both arms bent forward and out, so every view shows the wrists apart from the elbows and shoulders;
// in the side view the two wrists overlap.
const arms = {
  leftUpperArm: [0, -35, -45],
  leftLowerArm: [0, -70, 0],
  rightUpperArm: [0, 35, 45],
  rightLowerArm: [0, 70, 0],
};
const base = { id: 'drag-pose', extends: 'standing-neutral', grounding: 'none', bones: arms };
const straight = {
  ...base,
  bones: {
    ...arms,
    leftUpperArm: [0, 0, -79],
    leftLowerArm: [0, 0, 0],
    leftUpperLeg: [0, 0, 0],
    leftLowerLeg: [0, 0, 0],
    // Pointing straight forward, along the default bend direction of an elbow.
    rightUpperArm: [0, 90, 0],
    rightLowerArm: [0, 0, 0],
  },
};
const targets = {
  ...base,
  ikTargets: {
    leftWrist: { relativeTo: 'chest', offset: [0.16, 0.02, 0.12], poleDirection: [1, -1, -0.2] },
    rightWrist: { relativeTo: 'chest', offset: [-0.2, -0.1, 0.25], poleDirection: [-1, -1, -0.2] },
  },
};
// Bent knees on automatic grounding, so the feet can still move down.
const crouch = {
  ...base,
  id: 'crouch-pose',
  grounding: 'auto',
  bones: {
    ...arms,
    leftUpperLeg: [-30, 0, 0],
    leftLowerLeg: [50, 0, 0],
    rightUpperLeg: [-20, 0, 0],
    rightLowerLeg: [30, 0, 0],
  },
};

function png(seed) {
  const image = new PNG({ width: 48, height: 32 });
  image.data.fill(seed);
  return PNG.sync.write(image);
}

test('wrists and ankles drag in 3D and in three 2D views', async (t) => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'studio-dragging-')));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  process.env.ANIME_POSE_STUDIO_DIR = join(dir, 'watched');
  const v1 = join(dir, 'studio.vrm');
  const v0 = join(dir, 'studio0.vrm');
  copyFileSync(join(root, 'models/studio.vrm'), v1);
  writeVrm0(v1, v0);
  const elbowLimits = join(dir, 'elbow-limits.json');
  writeFileSync(
    elbowLimits,
    JSON.stringify({ leftLowerArm: { x: [-95, 95], y: [-100, 5], z: [-150, 150] } }),
  );

  // Saving re-shoots through this fake, so no browser is launched for it.
  async function render() {
    return {
      info: {},
      output: { images: { debug_sheet: png(90).toString('base64') }, metadata: { ik: {} } },
    };
  }
  const studio = await startStudio({ host: '127.0.0.1', port: 0, render });
  t.after(() => studio.close());
  const backend = await connectBackend();
  t.after(() => backend.close());
  const context = await backend.browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error));
  const { origin } = new URL(studio.urls[0]);

  const env = { ...process.env, ANIME_POSE_STUDIO_DIR: join(dir, 'reference-runs') };
  delete env.ANIME_POSE_MODEL;
  /** Runs the CLI preview of `file` and returns its report. */
  async function preview(file, model, ...flags) {
    const out = join(dir, 'reference', String(Math.random()).slice(2));
    await execute(process.execPath, [cli, 'preview', file, '--model', model, '-o', out, ...flags], {
      env,
      timeout: 120000,
    });
    return JSON.parse(readFileSync(join(out, 'report.json'), 'utf8'));
  }

  let lastId = '';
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
    recordRun(run, png(180));
    await page.locator(`[data-testid="run"][data-run="${run.id}"]`).waitFor({ timeout: 10000 });
    return run;
  }
  async function state() {
    const cookie = (await context.cookies(origin)).map((c) => `${c.name}=${c.value}`).join('; ');
    const controller = new AbortController();
    const response = await fetch(origin + '/events', { headers: { cookie }, signal: controller.signal });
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
  const live = join(dir, 'live.json');
  const write = (fields) => {
    writeFileSync(live, text(fields));
    return readSource(live).version;
  };
  const stage = page.locator('#stage');
  const canvas = page.getByTestId('viewport-canvas');
  const frames = (on = page) =>
    on.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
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
        // Finger markers sit in a group that is hidden as a whole.
        shown: c.style.display !== 'none' && c.parentElement.style.display !== 'none',
      })),
    );
    return Object.fromEntries(list.map((m) => [m.name, { ...m, px: box.x + m.x, py: box.y + m.y }]));
  };
  const gap = (a, b) => Math.max(...a.world.map((v, i) => Math.abs(v - b.world[i])));
  const delta = (a, b) => b.world.map((v, i) => v - a.world[i]);
  const distance = (a, b) => Math.hypot(...delta(a, b));
  const angleAt = (a, middle, b) => {
    const u = delta(middle, a),
      v = delta(middle, b);
    const cos = u.reduce((s, x, i) => s + x * v[i], 0) / (Math.hypot(...u) * Math.hypot(...v));
    return (Math.acos(Math.min(1, Math.max(-1, cos))) * 180) / Math.PI;
  };
  function unchanged(before, after, moving = () => false, tolerance = 1e-6) {
    for (const name of Object.keys(before))
      if (!moving(name)) assert.ok(gap(before[name], after[name]) <= tolerance, `${name} moved`);
  }
  const screenGap = (a, b) => Math.hypot(a.px - b.px, a.py - b.py);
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
  const control = () => stage.locator('.stage').getAttribute('data-control');
  const pressed = (id) => page.getByTestId(id).getAttribute('aria-pressed');
  async function view(name) {
    await page.getByTestId('view-' + name).click();
    await frames();
  }
  async function useTool(name) {
    await page.getByTestId('tool-' + name).click();
    await frames();
  }
  async function clickJoint(name) {
    const m = (await markers())[name];
    await page.mouse.click(m.px, m.py);
    await frames();
  }
  /** Presses at `from`, moves to `to` in steps and releases unless `hold`. */
  async function drag(from, to, { steps = 6, hold = false } = {}) {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps });
    await frames();
    if (!hold) {
      await page.mouse.up();
      await frames();
    }
  }
  const at = (m, dx = 0, dy = 0) => ({ x: m.px + dx, y: m.py + dy });
  /** Releases a button a failed subtest may have left pressed, and drops leftover edits. */
  async function reset() {
    await page.mouse.up();
    await frames();
    if (await page.getByTestId('discard').isEnabled()) await page.getByTestId('discard').click();
  }
  /** An empty spot of the canvas, far from the character; the canvas bottom may be off screen. */
  async function emptySpot() {
    const box = await canvas.boundingBox();
    return { x: box.x + 30, y: box.y + 30 };
  }

  // In-plane coordinates of each 2D view as they appear on screen: right, then up.
  const plane = {
    front: (w) => [w[0], w[1]],
    side: (w) => [w[2], w[1]],
    top: (w) => [w[0], -w[2]],
  };
  const fixedAxis = { front: 2, side: 0, top: 1 };
  /**
   * Fits screen = offset + scale * (right, -up) to the shown markers of a 2D view; a small residual
   * proves the orthographic view along the axis and a positive scale its orientation.
   */
  function mapping(name, shown) {
    const list = Object.values(shown).filter((m) => m.shown);
    const pairs = list.map((m) => [plane[name](m.world), [m.px, m.py]]);
    const [h0, v0] = [0, 1].map((i) => pairs.reduce((s, [w]) => s + w[i], 0) / pairs.length);
    const [x0, y0] = [0, 1].map((i) => pairs.reduce((s, [, p]) => s + p[i], 0) / pairs.length);
    let num = 0,
      den = 0;
    for (const [[h, v], [x, y]] of pairs) {
      num += (h - h0) * (x - x0) - (v - v0) * (y - y0);
      den += (h - h0) ** 2 + (v - v0) ** 2;
    }
    const scale = num / den;
    const toScreen = (world) => {
      const [h, v] = plane[name](world);
      return { x: x0 + scale * (h - h0), y: y0 - scale * (v - v0) };
    };
    const residual = Math.max(
      ...list.map((m) => {
        const p = toScreen(m.world);
        return Math.hypot(p.x - m.px, p.y - m.py);
      }),
    );
    return { scale, residual, toScreen };
  }

  /**
   * A point on a control handle of `color` in a screenshot: the pixel farthest from the other colours,
   * optionally only within `radius` px of `near`.
   */
  async function handle(color, { near, radius = Infinity, on = page } = {}) {
    const view = on.getByTestId('viewport-canvas');
    const box = await view.boundingBox();
    // Hovered handles turn yellow; move off the control first.
    await on.mouse.move(box.x + 3, box.y + 3);
    await frames(on);
    const image = PNG.sync.read(await view.screenshot());
    const kinds = { red: [], green: [], blue: [] };
    for (let y = 0; y < image.height; y++)
      for (let x = 0; x < image.width; x++) {
        if (near && Math.hypot(box.x + x - near.x, box.y + y - near.y) > radius) continue;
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
      let d = Infinity;
      for (const [u, v] of others) d = Math.min(d, Math.hypot(x - u, y - v));
      if (!best || d > best.distance) best = { x, y, distance: d };
    }
    return { best: best && { x: box.x + best.x, y: box.y + best.y }, kinds, box };
  }
  async function ring(color) {
    const { best } = await handle(color);
    assert.ok(best, `no ${color} ring`);
    return best;
  }
  /** Rotates the selected joint on the ring of `color`; returns the angle of `axis` after each step. */
  async function turn(color, axis, steps = 5) {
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
    const values = [];
    for (let i = 1; i <= steps; i++) {
      // About four degrees per step along the direction that turns the ring.
      await page.mouse.move(
        point.x + ((gx / norm) * 4 * i) / norm,
        point.y + ((gy / norm) * 4 * i) / norm,
      );
      await frames();
      values.push((await angles())[axis]);
    }
    await page.mouse.up();
    await frames();
    return values;
  }

  await page.goto(studio.urls[0]);
  let current = write(base);
  await record(live, v1);
  await posed(current, (await state()).current.modelKey);
  // Canvas pixels; unlike page pixels they ignore the scroll position.
  const onCanvas = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  // The framing of a freshly loaded model, to recognize it again after a model change.
  const framed = await markers();
  let frontScale = 0;
  assert.equal(await pressed('view-3d'), 'true');
  assert.equal(await pressed('tool-move'), 'true');

  await t.test('switching views keeps the pose, the edits and the 3D camera', async () => {
    // An orbited 3D camera, so a re-framed one would show.
    const corner = await emptySpot();
    await drag(corner, { x: corner.x + 90, y: corner.y + 20 });
    const orbited = await markers();
    assert.ok(onCanvas(orbited.head, framed.head) > 10, 'orbited');
    await clickJoint('head');
    assert.equal(await control(), 'rotate x y z');
    const values = await turn('red', 0, 4);
    assert.ok(Math.abs(values.at(-1) - values[0]) > 5, `${values}`);
    assert.deepEqual(await edits(), ['head']);
    const shown = await markers();
    for (const name of ['front', 'side', 'top']) {
      await view(name);
      assert.equal(await pressed('view-' + name), 'true');
      assert.equal(await pressed('view-3d'), 'false');
      const now = await markers();
      unchanged(shown, now);
      const { scale, residual } = mapping(name, now);
      assert.ok(scale > 50 && residual < 1, `${name}: ${scale} ${residual}`);
      if (name === 'front') frontScale = scale;
      assert.deepEqual(await edits(), ['head']);
    }
    await view('front');
    const front = await markers();
    // Seen from +Z: the character's left (+X) is on the right, the head above the hips.
    assert.ok(front.leftHand.px > front.rightHand.px && front.head.py < front.hips.py);
    // A drag on empty space pans: every marker shifts alike, so the view did not rotate.
    await drag(await emptySpot(), { x: (await emptySpot()).x + 60, y: (await emptySpot()).y - 40 });
    const panned = await markers();
    const shifts = Object.keys(front)
      .filter((name) => front[name].shown)
      .map((name) => [panned[name].px - front[name].px, panned[name].py - front[name].py]);
    assert.ok(Math.hypot(...shifts[0]) > 20, `${shifts[0]}`);
    for (const [dx, dy] of shifts)
      assert.ok(Math.abs(dx - shifts[0][0]) < 0.5 && Math.abs(dy - shifts[0][1]) < 0.5);
    unchanged(front, panned);
    assert.deepEqual(await edits(), ['head']);
    // Zoomed as well; both survive a visit to another view.
    await page.mouse.move(front.hips.px, front.hips.py);
    await page.mouse.wheel(0, 200);
    await sleep(100);
    const zoomed = await markers();
    assert.ok(mapping('front', zoomed).scale < frontScale * 0.95, 'zoomed out');
    await view('3d');
    const back = await markers();
    for (const name of Object.keys(shown))
      assert.ok(screenGap(back[name], shown[name]) < 0.5, `${name} moved on screen`);
    await view('front');
    const again = await markers();
    for (const name of Object.keys(zoomed))
      assert.ok(screenGap(again[name], zoomed[name]) < 0.5, `${name} lost the front pan or zoom`);
    await view('3d');
    await page.getByTestId('discard').click();
    // Orbit back, so later subtests see the framed camera.
    await drag({ x: corner.x + 90, y: corner.y + 20 }, corner);
    const restored = await markers();
    assert.ok(onCanvas(restored.head, framed.head) < 0.5, 'orbited back');
  });

  await t.test('2D views move the wrist in their own plane only, also beyond reach', async () => {
    await reset();
    for (const name of ['front', 'side', 'top']) {
      await view(name);
      // Overlapping markers keep the selection, so start from none.
      const spot = await emptySpot();
      await page.mouse.click(spot.x, spot.y);
      assert.equal(await selected(), '');
      const before = await markers();
      // In the side view the wrists overlap; the right one is nearer to the camera.
      const hand = name === 'side' ? 'rightHand' : 'leftHand';
      const [upper, lower] =
        name === 'side' ? ['rightUpperArm', 'rightLowerArm'] : ['leftUpperArm', 'leftLowerArm'];
      if (name === 'side') assert.ok(screenGap(before.leftHand, before.rightHand) < 4);
      const a = distance(before[upper], before[lower]),
        b = distance(before[lower], before[hand]);
      const k = fixedAxis[name];
      const check = (now, label) => {
        assert.ok(Math.abs(now[hand].world[k] - before[hand].world[k]) <= 0.001, `${name} ${label}`);
        assert.ok(Math.abs(distance(now[upper], now[lower]) - a) < 1e-4, `${name} ${label} upper`);
        assert.ok(Math.abs(distance(now[lower], now[hand]) - b) < 1e-4, `${name} ${label} lower`);
      };
      // Within reach the wrist follows the pointer.
      const to = at(before[hand], 25, -30);
      await drag(at(before[hand]), to, { hold: true });
      let now = await markers();
      assert.equal(await selected(), hand);
      check(now, 'reach');
      const moved = delta(before[hand], now[hand]);
      for (const i of [0, 1, 2]) if (i !== k) assert.ok(Math.abs(moved[i]) > 0.01, `${name} axis ${i}`);
      assert.ok(screenGap(now[hand], { px: to.x, py: to.y }) < 2, `${name} follows`);
      // Far out of reach it stops on the plane at full stretch, and follows again on the way back.
      const far = at(before[hand], 500, -400);
      await page.mouse.move(far.x, far.y, { steps: 4 });
      now = await markers();
      check(now, 'far');
      assert.ok(Math.abs(angleAt(now[upper], now[lower], now[hand]) - 180) < 1, `${name} stretched`);
      // The nearest reachable spot: on the screen line from the shoulder towards the pointer.
      const heading = (from, x, y) => Math.atan2(y - from.py, x - from.px);
      const off = heading(now[upper], now[hand].px, now[hand].py) - heading(now[upper], far.x, far.y);
      assert.ok(Math.abs(Math.atan2(Math.sin(off), Math.cos(off))) < 0.02, `${name} heading ${off}`);
      const back = at(before[hand], -15, 20);
      await page.mouse.move(back.x, back.y, { steps: 4 });
      now = await markers();
      check(now, 'back');
      assert.ok(screenGap(now[hand], { px: back.x, py: back.y }) < 2, `${name} follows again`);
      await page.mouse.up();
      await frames();
      assert.deepEqual(await edits(), [upper, lower]);
      check(await markers(), 'released');
      // Every other joint stays, and one undo restores the whole drag.
      const side = hand.slice(0, -4); // left or right
      unchanged(before, await markers(), (n) =>
        new RegExp(`^${side}(LowerArm|Hand|Thumb|Index|Middle|Ring|Little)`).test(n),
      );
      await page.getByTestId('undo').click();
      assert.deepEqual(await edits(), []);
      unchanged(before, await markers());
    }
  });

  await t.test('3D drags follow the pointer on a camera-facing plane; the camera stays', async () => {
    await reset();
    await view('3d');
    // Orbit to an oblique angle first.
    const spot = await emptySpot();
    await drag(spot, { x: spot.x + 140, y: spot.y - 40 });
    const before = await markers();
    const to = at(before.leftHand, 30, -25);
    await drag(at(before.leftHand), to, { hold: true });
    let now = await markers();
    assert.ok(screenGap(now.hips, before.hips) < 0.5, 'camera moved during the drag');
    assert.ok(screenGap(now.leftHand, { px: to.x, py: to.y }) < 2, 'wrist follows');
    const moved = delta(before.leftHand, now.leftHand);
    assert.ok(
      moved.every((v) => Math.abs(v) > 0.002),
      `${moved}`,
    );
    await page.mouse.up();
    now = await markers();
    assert.ok(screenGap(now.hips, before.hips) < 0.5, 'camera moved on release');
    assert.deepEqual(await edits(), ['leftUpperArm', 'leftLowerArm']);
    await page.getByTestId('undo').click();
    unchanged(before, await markers());
    // A press that stays within the click slop adds nothing.
    await drag(at(before.leftHand), at(before.leftHand, 2, 1));
    assert.deepEqual(await edits(), []);
    assert.equal(await selected(), 'leftHand');
  });

  await t.test('a straight elbow bends backwards and a straight knee forwards', async () => {
    await reset();
    current = write(straight);
    await posed(current);
    await view('front');
    let before = await markers();
    const toward = (m, n, f) => ({ x: m.px + (n.px - m.px) * f, y: m.py + (n.py - m.py) * f });
    await drag(at(before.leftHand), toward(before.leftHand, before.leftUpperArm, 0.4));
    let now = await markers();
    const middle = (a, b, i) => (a.world[i] + b.world[i]) / 2;
    assert.ok(
      now.leftLowerArm.world[2] < middle(now.leftUpperArm, now.leftHand, 2) - 0.02,
      'elbow back',
    );
    await drag(at(before.leftFoot), toward(before.leftFoot, before.leftUpperLeg, 0.4));
    now = await markers();
    assert.ok(
      now.leftLowerLeg.world[2] > middle(now.leftUpperLeg, now.leftFoot, 2) + 0.02,
      'knee front',
    );
    assert.deepEqual(await edits(), ['leftUpperArm', 'leftLowerArm', 'leftUpperLeg', 'leftLowerLeg']);
    await page.getByTestId('discard').click();
    // An arm pointing forward cannot bend backwards along itself; its elbow drops instead.
    await view('side');
    before = await markers();
    assert.ok(before.rightHand.world[2] - before.rightUpperArm.world[2] > 0.4, 'arm points forward');
    await drag(at(before.rightHand), toward(before.rightHand, before.rightUpperArm, 0.4));
    now = await markers();
    assert.ok(
      now.rightLowerArm.world[1] < middle(now.rightUpperArm, now.rightHand, 1) - 0.02,
      'elbow down',
    );
    await page.getByTestId('discard').click();
  });

  await t.test('an IK wrist starts where it is and releases only its own target', async () => {
    await reset();
    current = write(targets);
    await posed(current);
    await view('3d');
    const before = await markers();
    // Away and back to the press point: the solve runs, but nothing may jump.
    const start = at(before.leftHand);
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(start.x + 8, start.y, { steps: 2 });
    await page.mouse.move(start.x, start.y, { steps: 2 });
    await frames();
    unchanged(before, await markers(), () => false, 0.001);
    await page.mouse.move(start.x - 30, start.y + 20, { steps: 4 });
    await page.mouse.up();
    await frames();
    assert.deepEqual(await edits(), ['leftUpperArm', 'leftLowerArm', 'release:leftWrist']);
    unchanged(before, await markers(), (n) =>
      /^left(LowerArm|Hand|Thumb|Index|Middle|Ring|Little)/.test(n),
    );
    await page.getByTestId('discard').click();
  });

  /**
   * Drags the left wrist in a 2D view until the elbow bends by `degrees`. The view is the one whose
   * fixed axis is nearest to the shoulder's, so the bend fits in its plane.
   */
  async function bendElbow(degrees) {
    let shown = await markers();
    const [S, H] = [shown.leftUpperArm, shown.leftHand].map((m) => m.world);
    const k = [0, 1, 2].reduce((best, i) =>
      Math.abs(H[i] - S[i]) < Math.abs(H[best] - S[best]) ? i : best,
    );
    const name = { 0: 'side', 1: 'top', 2: 'front' }[k];
    await view(name);
    const before = await markers();
    const { toScreen } = mapping(name, before);
    const a = distance(before.leftUpperArm, before.leftLowerArm),
      b = distance(before.leftLowerArm, before.leftHand);
    const reach = Math.sqrt(a * a + b * b - 2 * a * b * Math.cos(((180 - degrees) * Math.PI) / 180));
    const flat = Math.sqrt(reach * reach - (H[k] - S[k]) ** 2);
    const along = H.map((v, i) => (i === k ? 0 : v - S[i]));
    const n = Math.hypot(...along);
    const goal = S.map((v, i) => (i === k ? H[k] : v + (along[i] / n) * flat));
    assert.ok(goal.every(Number.isFinite), `${goal}`);
    await drag(at(before.leftHand), toScreen(goal), { steps: 8 });
    return { before, goal, a, b };
  }

  await t.test('with --clamp a 120 degree elbow raises no false warning', async () => {
    await reset();
    current = write(base);
    await record(live, v1, { clamp: true });
    await posed(current);
    await clickJoint('leftHand');
    const { goal, a, b } = await bendElbow(120);
    const now = await markers();
    assert.ok(Math.abs(angleAt(now.leftUpperArm, now.leftLowerArm, now.leftHand) - 60) < 1.5);
    assert.ok(Math.abs(distance(now.leftUpperArm, now.leftLowerArm) - a) < 1e-4);
    assert.ok(Math.abs(distance(now.leftLowerArm, now.leftHand) - b) < 1e-4);
    assert.ok(gap(now.leftHand, { world: goal }) < 0.003, 'the wrist reached the pointer');
    assert.deepEqual(await edits(), ['leftUpperArm', 'leftLowerArm']);
    assert.equal(await page.getByTestId('warnings').isHidden(), true);
    await page.getByTestId('discard').click();
  });

  await t.test('a clamped elbow warns, and the saved pose renders like the view', async () => {
    await reset();
    await record(live, v1, { clamp: true, limitsFile: elbowLimits });
    await posed(current);
    await bendElbow(120);
    assert.equal(await selected(), 'leftHand');
    assert.deepEqual(await edits(), ['leftUpperArm', 'leftLowerArm']);
    assert.ok((await editValue('leftLowerArm'))[1] >= -100);
    const warning = await page.getByTestId('warnings').textContent();
    assert.match(warning, /leftLowerArm/);
    assert.match(warning, /已截斷/);
    const shown = await markers();
    await page.getByTestId('save').click();
    await page.locator('[data-testid="notice"][data-kind="saved"]').waitFor({ timeout: 20000 });
    const report = await preview(live, v1, '--clamp', '--limits', elbowLimits);
    for (const [name, joint] of Object.entries(report.joints))
      if (shown[name]) assert.ok(gap(shown[name], { world: joint }) <= 0.001, name);
    current = readSource(live).version;
  });

  await t.test('the height stays during a drag and grounding runs on release', async () => {
    await reset();
    current = write(crouch);
    await record(live, v1);
    await posed(current);
    await view('front');
    const before = await markers();
    // The less bent leg reaches lower.
    const foot = before.leftFoot.world[1] < before.rightFoot.world[1] ? 'leftFoot' : 'rightFoot';
    assert.equal(foot, 'rightFoot');
    await drag(at(before[foot]), at(before[foot], 0, 40), { hold: true });
    const held = await markers();
    assert.ok(held[foot].world[1] < before[foot].world[1] - 0.02, 'the foot went down');
    unchanged({ hips: before.hips }, { hips: held.hips });
    await page.mouse.up();
    await frames();
    const after = await markers();
    // Grounding shifts the whole body along Y only.
    const shift = after.hips.world[1] - held.hips.world[1];
    assert.ok(shift > 0.01, `${shift}`);
    for (const name of Object.keys(held)) {
      const d = delta(held[name], after[name]);
      // data-world holds six decimals.
      assert.ok(Math.abs(d[0]) < 2e-6 && Math.abs(d[2]) < 2e-6 && Math.abs(d[1] - shift) < 3e-6, name);
    }
    // Saved and rendered by the CLI, the joints match the view.
    await page.getByTestId('save').click();
    await page.locator('[data-testid="notice"][data-kind="saved"]').waitFor({ timeout: 20000 });
    const report = await preview(live, v1);
    for (const [name, joint] of Object.entries(report.joints))
      if (after[name]) assert.ok(gap(after[name], { world: joint }) <= 0.001, name);
    current = readSource(live).version;
  });

  /**
   * Drags the selected wrist on the arrow of `color` in small steps until it has moved 1 cm, so the
   * target stays within reach however foreshortened the arrow is; only coordinate `axis` may change.
   */
  async function arrowDrag(color, axis) {
    const before = await markers();
    const hand = at(before.leftHand);
    const { kinds, box } = await handle(color, { near: hand, radius: 160 });
    // Points of the arrow away from every marker, so the press cannot start a marker drag.
    const points = kinds[color]
      .map(([x, y]) => ({ x: box.x + x, y: box.y + y }))
      .filter((p) =>
        Object.values(before).every((m) => !m.shown || Math.hypot(m.px - p.x, m.py - p.y) > 20),
      );
    assert.ok(points.length > 10, `${color} arrow visible`);
    const from = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);
    const tip = points.reduce((f, p) => (from(p, hand) > from(f, hand) ? p : f));
    const middle = { x: (hand.x + tip.x) / 2, y: (hand.y + tip.y) / 2 };
    const grip = points.reduce((f, p) => (from(p, middle) < from(f, middle) ? p : f));
    const n = from(tip, hand);
    const others = [0, 1, 2].filter((i) => i !== axis);
    await page.mouse.move(grip.x, grip.y);
    await page.mouse.down();
    let moved = [0, 0, 0];
    for (let i = 1; i <= 20 && Math.abs(moved[axis]) < 0.01; i++) {
      await page.mouse.move(
        grip.x + ((tip.x - hand.x) / n) * 2 * i,
        grip.y + ((tip.y - hand.y) / n) * 2 * i,
      );
      moved = delta(before.leftHand, (await markers()).leftHand);
      assert.ok(
        others.every((k) => Math.abs(moved[k]) <= 0.001),
        `${color}: ${moved}`,
      );
    }
    await page.mouse.up();
    await frames();
    moved = delta(before.leftHand, (await markers()).leftHand);
    assert.ok(Math.abs(moved[axis]) >= 0.01, `${color}: ${moved}`);
    assert.ok(
      others.every((k) => Math.abs(moved[k]) <= 0.001),
      `${color}: ${moved}`,
    );
    assert.deepEqual(await edits(), ['leftUpperArm', 'leftLowerArm']);
    assert.equal(await selected(), 'leftHand');
    await page.getByTestId('discard').click();
  }

  await t.test('single-axis arrows move one world axis; 2D views offer no fixed axis', async () => {
    await reset();
    current = write(base);
    await record(live, v1);
    await posed(current);
    await view('3d');
    await clickJoint('leftHand');
    assert.equal(await control(), 'translate x y z');
    await arrowDrag('red', 0);
    await arrowDrag('blue', 2);
    for (const [name, axes] of [
      ['front', 'translate x y'],
      ['side', 'translate y z'],
      ['top', 'translate x z'],
    ]) {
      await view(name);
      assert.equal(await control(), axes);
    }
    await view('front');
    await arrowDrag('green', 1);
    // The move tool rotates joints that cannot move.
    await clickJoint('head');
    assert.equal(await control(), 'rotate x y z');
  });

  await t.test('the rotate tool keeps three working rings in 2D; G and R switch tools', async () => {
    await reset();
    await view('front');
    await page.keyboard.press('r');
    assert.equal(await pressed('tool-rotate'), 'true');
    assert.equal(await pressed('tool-move'), 'false');
    await clickJoint('leftHand');
    assert.equal(await control(), 'rotate x y z');
    await clickJoint('head');
    const { kinds } = await handle('red');
    for (const color of ['red', 'green', 'blue']) assert.ok(kinds[color].length > 20, color);
    // The ring facing the camera turns steadily.
    const values = await turn('blue', 2, 5);
    for (let i = 1; i < values.length; i++)
      assert.ok(
        Math.sign(values[i] - values[i - 1]) === Math.sign(values.at(-1) - values[0]) &&
          Math.abs(values[i] - values[i - 1]) > 0.5,
        `${values}`,
      );
    await page.getByTestId('discard').click();
    // Keys typed into a form control are left alone; modifier chords are never taken.
    await page.getByTestId('joint-select').focus();
    await page.keyboard.press('g');
    assert.equal(await pressed('tool-rotate'), 'true');
    await page.getByTestId('joint-select').blur();
    await page.keyboard.press('Control+g').catch(() => {});
    assert.equal(await pressed('tool-rotate'), 'true');
    await page.keyboard.press('g');
    assert.equal(await pressed('tool-move'), 'true');
    assert.equal(await control(), 'rotate x y z');
  });

  await t.test('an AI update during a drag waits for the release', async () => {
    await reset();
    await view('front');
    const before = await markers();
    await drag(at(before.leftHand), at(before.leftHand, 20, 20), { hold: true });
    const old = current;
    current = write({ ...base, bones: { ...arms, head: [0, 10, 0] } });
    // The server polls every 500 ms; the page has the update well before this.
    await sleep(2500);
    assert.equal(await stage.getAttribute('data-pose-version'), old);
    await page.mouse.up();
    await page.getByTestId('conflict').waitFor({ state: 'visible', timeout: 5000 });
    assert.deepEqual(await edits(), ['leftUpperArm', 'leftLowerArm']);
    await page.getByTestId('discard').click();
    await posed(current, null, 5000);
  });

  await t.test('touch: a second finger and a cancel never break a wrist drag', async () => {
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
    await tab.goto(studio.urls[0]);
    await tab.waitForFunction(
      (version) =>
        document.querySelector('#stage').dataset.poseVersion === version &&
        document.querySelector('[data-testid="viewport-message"]').hidden,
      current,
      { timeout: 20000 },
    );
    await tab.getByTestId('view-front').click();
    const before = await markers(tab);
    const p = at(before.leftHand);
    const step = (i) => [p.x + 4 * i, p.y - 3 * i, 1];
    await touch('touchStart', [step(0)]);
    for (let i = 1; i <= 5; i++) await touch('touchMove', [step(i)]);
    const first = await markers(tab);
    assert.ok(gap(first.leftHand, before.leftHand) > 0.01);
    const box = await tab.getByTestId('viewport-canvas').boundingBox();
    await touch('touchStart', [step(5), [box.x + 40, box.y + 40, 2]]);
    await touch('touchMove', [step(5)]);
    for (let i = 6; i <= 10; i++) await touch('touchMove', [step(i)]);
    const second = await markers(tab);
    assert.ok(gap(second.leftHand, first.leftHand) > 0.005, 'the drag continues');
    // The second finger neither panned nor zoomed the view.
    assert.ok(screenGap(second.hips, before.hips) < 0.5);
    await touch('touchEnd', []);
    await frames(tab);
    assert.deepEqual(await edits(tab), ['leftUpperArm', 'leftLowerArm']);
    const kept = await markers(tab);
    // A cancelled touch drops that drag only.
    const q = at(kept.leftHand);
    await touch('touchStart', [[q.x, q.y, 3]]);
    for (let i = 1; i <= 5; i++) await touch('touchMove', [[q.x - 4 * i, q.y + 3 * i, 3]]);
    assert.ok(gap((await markers(tab)).leftHand, kept.leftHand) > 0.005);
    await touch('touchCancel', []);
    await frames(tab);
    unchanged(kept, await markers(tab));
    assert.deepEqual(await edits(tab), ['leftUpperArm', 'leftLowerArm']);
    // The view still pans after the cancel, so the camera controls are back on.
    await touch('touchStart', [[box.x + 40, box.y + 40, 4]]);
    for (let i = 1; i <= 5; i++) await touch('touchMove', [[box.x + 40 + 10 * i, box.y + 40, 4]]);
    await touch('touchEnd', []);
    assert.ok(screenGap((await markers(tab)).hips, kept.hips) > 10, 'pans again');
    await touchContext.close();
  });

  await t.test('rings over a wrist marker still rotate with the move tool', async () => {
    await reset();
    await view('front');
    await clickJoint('leftLowerArm');
    assert.equal(await control(), 'rotate x y z');
    // The rings keep their size on screen while the body shrinks, so zoom until one crosses the
    // wrist marker.
    let spot = null;
    const box = await canvas.boundingBox();
    for (let i = 0; i < 24 && !spot; i++) {
      const shown = await markers();
      const hand = at(shown.leftHand);
      const { kinds } = await handle('red', { near: hand, radius: 9 });
      const ring = [...kinds.red, ...kinds.green, ...kinds.blue][0];
      if (ring) spot = { x: box.x + ring[0], y: box.y + ring[1], hand };
      else {
        await page.mouse.move(shown.leftLowerArm.px, shown.leftLowerArm.py);
        await page.mouse.wheel(0, i < 12 ? 120 : -120);
        await sleep(50);
      }
    }
    assert.ok(spot, 'no ring crosses the wrist marker');
    assert.ok(Math.hypot(spot.x - spot.hand.x, spot.y - spot.hand.y) < 10);
    await drag(spot, { x: spot.x + 18, y: spot.y + 18 }, { steps: 6 });
    // A wrist drag would have edited the upper arm too and selected the wrist.
    assert.equal(await selected(), 'leftLowerArm');
    assert.deepEqual(await edits(), ['leftLowerArm']);
    await page.getByTestId('discard').click();
  });

  await t.test('VRM 0.x: a model loaded in a 2D view is fitted; a front drag keeps Z', async () => {
    await reset();
    // Orbit the 3D camera and pan and zoom the front view, so neither framing matches a fresh one.
    await view('3d');
    const corner = await emptySpot();
    await drag(corner, { x: corner.x + 120, y: corner.y + 30 });
    await view('front');
    await drag(corner, { x: corner.x + 70, y: corner.y + 50 });
    const hips = (await markers()).hips;
    await page.mouse.move(hips.px, hips.py);
    await page.mouse.wheel(0, 300);
    await sleep(100);
    assert.ok(Math.abs(mapping('front', await markers()).scale - frontScale) > frontScale * 0.05);
    current = write(base);
    await record(live, v0);
    await posed(current, (await state()).current.modelKey);
    const before = await markers();
    // Fitted again: the scale of the first fit, every body marker inside the canvas.
    assert.ok(Math.abs(mapping('front', before).scale - frontScale) < frontScale * 0.02, 'refitted');
    const box = await canvas.boundingBox();
    for (const m of Object.values(before))
      if (m.shown)
        assert.ok(m.x > 0 && m.x < box.width && m.y > 0 && m.y < box.height, `${m.name} off canvas`);
    const to = at(before.leftHand, -20, -30);
    await drag(at(before.leftHand), to);
    const after = await markers();
    const moved = delta(before.leftHand, after.leftHand);
    assert.ok(
      Math.abs(moved[2]) <= 0.001 && Math.abs(moved[0]) > 0.01 && Math.abs(moved[1]) > 0.01,
      `${moved}`,
    );
    assert.ok(screenGap(after.leftHand, { px: to.x, py: to.y }) < 2);
    assert.deepEqual(await edits(), ['leftUpperArm', 'leftLowerArm']);
    await page.getByTestId('discard').click();
    // The 3D camera was framed on the new model too, exactly like the first model.
    await view('3d');
    const shown = await markers();
    for (const name of ['head', 'hips', 'leftFoot', 'rightHand'])
      assert.ok(onCanvas(shown[name], framed[name]) < 2, `${name} not framed`);
  });

  assert.deepEqual(pageErrors, []);
});
