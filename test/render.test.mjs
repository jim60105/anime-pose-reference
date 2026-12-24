import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { promisify } from 'node:util';
import { PNG } from 'pngjs';
import { chromium } from 'playwright';
import { Vector3 } from 'three';
import { serializeReference } from '../dist/reference.js';
import { readSource, root } from '../dist/pose.js';
import { listRuns, readRunImage } from '../dist/runs.js';

test('preview rejects reference options without writing files', async () => {
  for (const flag of ['--svg-reference', '--hand-detail', '--skeleton-occlusion']) {
    const out = file('invalid-preview' + flag);
    await assert.rejects(
      run(process.execPath, [cli, 'preview', 'wave-casual', flag, '-o', out], { env }),
      (e) => e.code > 0 && e.stderr.includes(flag),
    );
    assert.ok(!existsSync(out));
  }
});

test('occlusion requires a render target before writing', async () => {
  const out = file('missing-target');
  await assert.rejects(
    run(process.execPath, [cli, 'render', 'wave-casual', '--skeleton-occlusion', '-o', out], { env }),
    (e) => e.code > 0 && e.stderr.includes('--svg-reference') && e.stderr.includes('--hand-detail'),
  );
  assert.ok(!existsSync(out));
});

async function checkStrokeLayers(page) {
  const front = {
    a: { name: 'rightLowerArm', x: 12, y: 4 },
    b: { name: 'rightHand', x: 12, y: 36 },
    width: 4,
    segments: [{ start: 0, end: 1, visibility: 'visible' }],
  };
  const back = {
    a: { name: 'leftLowerArm', x: 4, y: 20 },
    b: { name: 'leftHand', x: 47, y: 20 },
    width: 4,
    segments: [
      { start: 0, end: 24 / 43, visibility: 'occluded' },
      { start: 24 / 43, end: 40 / 43, visibility: 'unknown' },
      { start: 40 / 43, end: 1, visibility: 'occluded' },
    ],
  };
  const svg = serializeReference({ edges: [front, back], joints: new Map() }, 50, 40);
  const [dash, gap, crossing, unknown, shortStart, shortGap] = await page.evaluate(async (svg) => {
    const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
    for (const stroke of doc.querySelectorAll('[data-edge]'))
      stroke.setAttribute('stroke', stroke.dataset.edge.includes('right') ? 'red' : 'blue');
    const img = new Image();
    img.src = 'data:image/svg+xml,' + encodeURIComponent(new XMLSerializer().serializeToString(doc));
    await img.decode();
    const ctx = document.createElement('canvas').getContext('2d');
    ctx.drawImage(img, 0, 0);
    return [6, 8, 12, 36, 44, 45].map((x) => [...ctx.getImageData(x, 20, 1, 1).data]);
  }, svg);
  assert.deepEqual(dash, [0, 0, 255, 255]);
  assert.equal(gap[3], 0);
  assert.deepEqual(crossing, [255, 0, 0, 255]);
  assert.ok(Math.abs(unknown[3] - 127.5) < 1);
  assert.ok(shortStart[3] > 0);
  assert.equal(shortGap[3], 0);
}

function wristPixel({ position, target, focalLengthMm, rollDeg }, wrist) {
  const eye = new Vector3(...position);
  const forward = new Vector3(...target).sub(eye).normalize();
  const right = forward
    .clone()
    .cross(new Vector3(0, 1, 0))
    .normalize();
  const up = right.clone().cross(forward);
  const delta = new Vector3(...wrist).sub(eye);
  const scale = (640 * focalLengthMm) / (35 * delta.dot(forward));
  const x = delta.dot(right),
    y = delta.dot(up);
  const angle = (rollDeg * Math.PI) / 180,
    c = Math.cos(angle),
    s = Math.sin(angle);
  return [320 + scale * (c * x + s * y), 192 - scale * (c * y - s * x)];
}

function expectedGeometry(person, hand) {
  const expected = new Map(),
    edges = [];
  function points(names, values) {
    names.forEach((name, i) => {
      if (values[i * 3 + 2]) expected.set(name, values.slice(i * 3, i * 3 + 2));
    });
  }
  function chain(...names) {
    for (let i = 1; i < names.length; i++)
      if (expected.has(names[i - 1]) && expected.has(names[i]))
        edges.push(`edge-${names[i - 1]}-${names[i]}`);
  }
  if (!hand) {
    points(
      'nose neck rightUpperArm rightLowerArm rightHand leftUpperArm leftLowerArm leftHand rightUpperLeg rightLowerLeg rightFoot leftUpperLeg leftLowerLeg leftFoot rightEye leftEye rightEar leftEar'.split(
        ' ',
      ),
      person.pose_keypoints_2d,
    );
    chain('neck', 'nose');
    for (const side of ['left', 'right']) {
      chain('neck', side + 'UpperArm', side + 'LowerArm', side + 'Hand');
      chain('neck', side + 'UpperLeg', side + 'LowerLeg', side + 'Foot');
      chain('nose', side + 'Eye', side + 'Ear');
    }
  }
  for (const side of hand ? [hand] : ['left', 'right']) {
    const wrist = side + 'Hand';
    const names = [wrist];
    for (const finger of ['Thumb', 'Index', 'Middle', 'Ring', 'Little']) {
      const parts = finger === 'Thumb' ? ['Metacarpal', 'Proximal'] : ['Proximal', 'Intermediate'];
      names.push(...[...parts, 'Distal', 'Tip'].map((part) => side + finger + part));
    }
    points(names, person[`hand_${side}_keypoints_2d`]);
    for (let i = 1; i < names.length; i += 4) chain(wrist, ...names.slice(i, i + 4));
  }
  return { expected, edges };
}

async function readReference(page, folder, name) {
  return page.evaluate(
    async ({ svg, color }) => {
      const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
      const attr = (el, ...names) => names.map((n) => parseFloat(el.getAttribute(n)));
      const dots = [...doc.querySelectorAll('#joints circle')].map((el) => [
        el.id,
        ...attr(el, 'cx', 'cy', 'r'),
        el.dataset.estimated === 'true',
      ]);
      const lines = [...doc.querySelectorAll('#edges g line')].map((el) => [
        el.parentNode.id,
        ...attr(el, 'x1', 'y1', 'x2', 'y2', 'stroke-width'),
      ]);
      const root = doc.documentElement;
      const segments = [...doc.querySelectorAll('use[data-edge]')].map((use) => {
        const line = doc.getElementById(use.getAttribute('href').slice(1));
        return {
          edge: use.dataset.edge, state: use.dataset.visibility,
          points: attr(line, 'x1', 'y1', 'x2', 'y2'),
          dash: use.getAttribute('stroke-dasharray')?.split(' ').map(Number),
        };
      });
      const result = {
        dots,
        lines,
        segments,
        size: attr(root, 'width', 'height'),
        view: root.getAttribute('viewBox'),
      };
      if (!color)
        return {
          ...result,
          crop: attr(root, 'data-x', 'data-y', 'data-width', 'data-height', 'data-scale'),
        };
      const canvas = document.createElement('canvas');
      [canvas.width, canvas.height] = result.size;
      const ctx = canvas.getContext('2d');
      async function draw(src) {
        const image = new Image();
        image.src = src;
        await image.decode();
        ctx.drawImage(image, 0, 0);
        return canvas.toDataURL().split(',')[1];
      }
      const src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
      const mask = await draw(src);
      await draw('data:image/png;base64,' + color);
      const combined = await draw(src);
      return { ...result, mask, combined };
    },
    {
      svg: readFileSync(file(folder, name + '.svg'), 'utf8'),
      color: name === 'skeleton' && readFileSync(file(folder, 'color.png'), 'base64'),
    },
  );
}

const near = ([x, y], [u, v]) => assert.ok(Math.hypot(x - u, y - v) <= 0.01, `${x},${y} vs ${u},${v}`);

function checkGeometry(result, { expected, edges }) {
  assert.deepEqual(
    result.dots.map(([id]) => id).sort(),
    [...expected.keys()].map((n) => 'joint-' + n).sort(),
  );
  assert.deepEqual(result.lines.map(([id]) => id).sort(), edges.sort());
  const [x0, y0, , , scale] = result.crop ?? [0, 0, 0, 0, 1];
  const original = (x, y) => [x0 + x / scale, y0 + y / scale];
  for (const [id, x, y] of result.dots) near(original(x, y), expected.get(id.slice(6)));
  for (const [id, x, y, u, v] of result.lines) {
    const [, a, b] = id.split('-');
    near(original(x, y), expected.get(a));
    near(original(u, v), expected.get(b));
  }
}

async function checkReference(page, folder) {
  const data = meta(folder, 'keypoints');
  const result = await readReference(page, folder, 'skeleton');
  assert.deepEqual(result.size, [640, 384]);
  assert.equal(result.view, '0 0 640 384');
  checkGeometry(result, expectedGeometry(data.people[0]));
  const overlay = img(folder, 'skeleton-overlay');
  assert.deepEqual([overlay.width, overlay.height], [640, 384]);
  const decode = (s) => PNG.sync.read(Buffer.from(s, 'base64')).data;
  assert.ok(overlay.data.equals(decode(result.combined)));
  const mask = decode(result.mask),
    color = img(folder, 'color').data;
  assert.equal(mask[3], 0);
  // A subpixel fringe can round to zero alpha on transparent black.
  // Outside that one-pixel fringe the original color must be bit-identical.
  for (let i = 0; i < mask.length; i += 4) {
    if (overlay.data.readUInt32BE(i) === color.readUInt32BE(i)) continue;
    const x = (i / 4) % overlay.width;
    const y = Math.floor(i / 4 / overlay.width);
    let covered = false;
    for (let row = Math.max(0, y - 1); row <= Math.min(overlay.height - 1, y + 1); row++)
      for (let col = Math.max(0, x - 1); col <= Math.min(overlay.width - 1, x + 1); col++)
        if (mask[4 * (row * overlay.width + col) + 3]) covered = true;
    assert.ok(covered, `Unexpected background change at ${x},${y}`);
  }
  for (const side of ['leftHand', 'rightHand']) {
    const [, x, y] = result.dots.find(([id]) => id === 'joint-' + side);
    near([x, y], wristPixel(data.camera, data.joints[side]));
    const i = (Math.floor(y) * 640 + Math.floor(x)) * 4;
    assert.ok(mask[i] > mask[i + 2] && mask[i + 3] === 255);
  }
  return result;
}

async function checkHands(page, folder, sides, full) {
  const data = meta(folder, 'keypoints');
  const color = img(folder, 'color');
  for (const side of sides) {
    const name = 'hand-' + side;
    const detail = img(folder, name);
    const svg = await readReference(page, folder, name);
    const geometry = expectedGeometry(data.people[0], side);
    const points = [...geometry.expected.values()];
    function bounds(axis, size) {
      const pixels = points.map((p) => Math.floor(p[axis]));
      const start = Math.max(0, Math.min(...pixels) - 8);
      return [start, Math.min(size, Math.max(...pixels) + 9) - start];
    }
    const [x, w] = bounds(0, color.width);
    const [y, h] = bounds(1, color.height);
    assert.deepEqual(svg.crop, [x, y, w, h, 4]);
    assert.deepEqual(svg.size, [4 * w, 4 * h]);
    assert.equal(svg.view, `0 0 ${4 * w} ${4 * h}`);
    assert.deepEqual([detail.width, detail.height], svg.size);
    for (let v = 0; v < detail.height; v++) {
      const row = (y + Math.floor(v / 4)) * color.width + x;
      for (let u = 0; u < detail.width; u++)
        assert.equal(
          detail.data.readUInt32BE(4 * (v * detail.width + u)),
          color.data.readUInt32BE(4 * (row + Math.floor(u / 4))),
        );
    }
    checkGeometry(svg, geometry);
    for (const [id, , , radius, estimated] of svg.dots) {
      assert.equal(estimated, data.estimated.includes(id.slice(6)));
      if (full) assert.equal(radius, 4 * full.dots.find(([key]) => key === id)[3]);
    }
    if (full)
      for (const [id, , , , , width] of svg.lines)
        assert.equal(width, 4 * full.lines.find(([key]) => key === id)[5]);
  }
}
const run = promisify(execFile);
const dir = mkdtempSync(join(tmpdir(), 'studio-'));
const file = (...p) => join(dir, ...p);
const env = { ...process.env, TMPDIR: dir, ANIME_POSE_STUDIO_DIR: file('studio') };
delete env.ANIME_POSE_MODEL;
const cli = 'dist/cli.js';
const img = (folder, name) => PNG.sync.read(readFileSync(file(folder, name + '.png')));
const meta = (folder, name) => JSON.parse(readFileSync(file(folder, name + '.json')));
const call = async (...args) =>
  JSON.parse((await run(process.execPath, [cli, ...args], { env, timeout: 60000 })).stdout);
test('preview and render record runs only after success', { timeout: 120000 }, async () => {
  const studio = file('records');
  const records = { ...env, ANIME_POSE_STUDIO_DIR: studio };
  process.env.ANIME_POSE_STUDIO_DIR = studio;
  const work = mkdtempSync(join(tmpdir(), 'record-work-'));
  const pose = { schemaVersion: '1.0', id: 'record-check', extends: 'wave-casual' };
  writeFileSync(join(work, 'pose.json'), JSON.stringify(pose));
  const absolute = resolve(cli);
  const exec = (args, extra = records) =>
    run(process.execPath, [absolute, ...args], { env: extra, cwd: work, timeout: 60000 });
  const fields = { source: 'cli', poseId: 'record-check', poseFile: realpathSync(join(work, 'pose.json')) };
  JSON.parse((await exec(['preview', 'pose.json', '-o', 'sheet'])).stdout);
  const [sheet] = listRuns();
  assert.deepEqual(listRuns().length, 1);
  assert.deepEqual(
    { ...sheet, id: undefined, createdAt: undefined, version: undefined },
    {
      ...fields,
      id: undefined,
      createdAt: undefined,
      version: undefined,
      mode: 'preview',
      model: join(root, 'models/studio.vrm'),
      style: 'vrm',
      clamp: false,
      limitsFile: null,
      image: 'debug_sheet',
    },
  );
  assert.equal(sheet.version, readSource(sheet.poseFile).version);
  assert.deepEqual(readRunImage(sheet.id), readFileSync(join(work, 'sheet', 'debug_sheet.png')));
  writeFileSync(join(work, 'limits.json'), '{}');
  JSON.parse((await exec(['render', 'pose.json', '-o', 'final', '--clamp', '--limits', 'limits.json'])).stdout);
  const [color] = listRuns();
  assert.deepEqual(listRuns().length, 2);
  assert.deepEqual([color.mode, color.image, color.clamp], ['render', 'color', true]);
  assert.equal(color.limitsFile, join(work, 'limits.json'));
  assert.equal(color.poseFile, fields.poseFile);
  assert.deepEqual(readRunImage(color.id), readFileSync(join(work, 'final', 'color.png')));
  writeFileSync(join(work, 'bad.json'), JSON.stringify({ ...pose, oops: 1 }));
  await assert.rejects(exec(['preview', 'bad.json', '-o', 'bad']), (e) => e.code > 0);
  await assert.rejects(exec(['preview', 'pose.json', '-m', 'missing.vrm', '-o', 'nomodel']), (e) => e.code > 0);
  // The last output file cannot be written, so a record published any earlier would show up here.
  mkdirSync(join(work, 'partial', 'report.json'), { recursive: true });
  await assert.rejects(exec(['preview', 'pose.json', '-o', 'partial']), (e) => e.code > 0);
  assert.ok(existsSync(join(work, 'partial', 'debug_sheet.png')));
  assert.equal(listRuns().length, 2);
  const blocked = join(work, 'blocked');
  writeFileSync(blocked, '');
  const { stdout, stderr } = await exec(['preview', 'pose.json', '-o', 'blocked-out'], {
    ...env,
    ANIME_POSE_STUDIO_DIR: blocked,
  });
  assert.deepEqual(JSON.parse(stdout).files, ['debug_sheet.png', 'report.json']);
  assert.deepEqual(readdirSync(join(work, 'blocked-out')).sort(), ['debug_sheet.png', 'report.json']);
  assert.match(stderr, /執行紀錄寫入失敗/);
});

test('render rejects invalid or missing normal X before creating output', async () => {
  for (const value of [['up'], []]) {
    const out = file('invalid-' + (value[0] ?? 'missing'));
    await assert.rejects(
      run(process.execPath, [cli, 'render', 'wave-casual', '--out', out, '--normal-x', ...value], {
        env,
      }),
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
  const browser = await chromium.launch({ executablePath: info.executablePath });
  t.after(() => browser.close());
  const page = await browser.newPage();
  await checkStrokeLayers(page);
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
  await t.test('IK grounding, replay, wrist and ankle limits', async () => {
    const target = (offset,poleDirection)=>({relativeTo:'hips',offset,poleDirection});
    const ikTargets = {
      leftWrist: target([0.16, 0.06, 0.07], [1, 0, -0.4]),
      rightWrist: target([-0.16, 0.06, 0.07], [-1, 0, -0.4]),
      leftAnkle: target([0.091, -0.7, 0.12], [0, 0, 1]),
    };
    const preview = async (folder, options, ...flags) => {
      pose('standing-neutral', options);
      const result = await call('preview', path, '-o', file(folder), ...flags);
      assert.deepEqual(result.files.sort(), ['debug_sheet.png', 'report.json']);
      const data = meta(folder, 'report');
      assert.deepEqual(result.warnings, data.warnings);
      return data;
    };
    function checkTargets({ ik, joints }, angle) {
      const v = (name) => new Vector3(...joints[name]);
      const rotate = (xyz) => new Vector3(...xyz).applyAxisAngle(new Vector3(0, 1, 0), angle);
      for (const [key, { offset, poleDirection }] of Object.entries(ikTargets)) {
        const side = key.startsWith('left') ? 'left' : 'right';
        const [limb, tip] = key.endsWith('Wrist') ? ['Arm', 'Hand'] : ['Leg', 'Foot'];
        const root = v(side + 'Upper' + limb),
          mid = v(side + 'Lower' + limb),
          end = v(side + tip);
        const goal = v('hips').add(rotate(offset));
        assert.ok(ik[key].reachable && ik[key].errorM <= 0.0001);
        assert.deepEqual(ik[key].actualM, joints[side + tip]);
        assert.ok(end.distanceTo(goal) <= 0.0001);
        const axis = goal.sub(root).normalize();
        const bend = mid.sub(root).projectOnPlane(axis).normalize();
        assert.ok(bend.dot(rotate(poleDirection).projectOnPlane(axis).normalize()) > 0.99999);
      }
    }
    checkTargets(await preview('neutral-ik', { ikTargets }), 0);
    const bones = {
      hips: [0, 30, 0],
      leftHand: [10, 5, 20],
      leftFoot: [5, 0, 5],
      rightLowerLeg: [12, 0, 0],
    };
    const options = { ikTargets, bones, hipsOffset: [0, 1, 0] };
    const none = await preview('floating', { ...options, grounding: 'none' });
    const grounded = await preview('grounded', options);
    checkTargets(none, Math.PI / 6);
    checkTargets(grounded, Math.PI / 6);
    assert.ok(none.boundsM.min[1] > 0.9 && Math.abs(grounded.boundsM.min[1]) < 1e-4);
    for (const key of Object.keys(ikTargets))
      assert.ok(
        Math.abs(none.ik[key].targetM[1] - grounded.ik[key].targetM[1] - none.boundsM.min[1]) < 1e-4,
      );
    const reversed = Object.fromEntries(Object.entries(ikTargets).reverse());
    pose('standing-neutral', { ...options, ikTargets: reversed });
    const flags = ['--svg-reference', '--hand-detail'];
    const result = await call('render', path, '-o', file('ik'), ...flags, '--skeleton-occlusion');
    assert.ok(result.files.includes('resolved.json'));
    const data = meta('ik', 'keypoints');
    assert.deepEqual(data.joints, grounded.joints);
    assert.deepEqual(data.ik, grounded.ik);
    const fk = meta('ik', 'resolved');
    for (const name of ['extends', 'handPreset', 'ikTargets', '$schema']) assert.ok(!(name in fk));
    for (const [name, value] of Object.entries(bones)) assert.deepEqual(fk.bones[name], value);
    const input = file('ik', 'resolved.json');
    await call('validate', input);
    const replay = await call('render', input, '-o', file('fk'), ...flags);
    assert.ok(!replay.files.includes('resolved.json'));
    const saved = meta('fk', 'keypoints');
    assert.ok(!('ik' in saved));
    assert.deepEqual(saved.camera, data.camera);
    for (const [name, xyz] of Object.entries(data.joints))
      assert.ok(new Vector3(...xyz).distanceTo(new Vector3(...saved.joints[name])) <= 1e-4);
    const geometry = expectedGeometry(data.people[0]);
    const svg = await readReference(page, 'fk', 'skeleton');
    checkGeometry(svg, geometry);
    await checkHands(page, 'fk', ['left', 'right'], svg);
    for (const side of ['left', 'right']) {
      const original = expectedGeometry(data.people[0], side).expected;
      const actual = expectedGeometry(saved.people[0], side).expected;
      for (const [name, xy] of original) near(xy, actual.get(name));
    }
    const layered = await readReference(page, 'ik', 'skeleton');
    for (const [id, x, y] of layered.dots) near([x, y], geometry.expected.get(id.slice(6)));
    assert.ok(
      img('ik', 'skeleton-overlay').data.equals(
        PNG.sync.read(Buffer.from(layered.combined, 'base64')).data,
      ),
    );
    for (const side of ['left', 'right']) {
      sameImage('ik', 'fk', 'hand-' + side);
      const hand = await readReference(page, 'ik', 'hand-' + side);
      const ids = expectedGeometry(data.people[0], side).edges;
      const segments = layered.segments.filter((s) => ids.includes(s.edge));
      assert.deepEqual(new Set(segments.map((s) => s.edge)), new Set(ids));
      assert.deepEqual(
        hand.segments.map((s) => s.state),
        segments.map((s) => s.state),
      );
      const [x, y, , , scale] = hand.crop;
      for (const [i, { points }] of hand.segments.entries())
        for (const k of [0, 2])
          near([x + points[k] / scale, y + points[k + 1] / scale], segments[i].points.slice(k, k + 2));
    }
    const limits=file('limits.json');
    writeFileSync(limits,JSON.stringify({leftLowerLeg:{x:[0,0]}}));
    const constrained={leftAnkle:ikTargets.leftAnkle,rightAnkle:target([-0.091,-0.7,0.12],[0,0,1]),leftWrist:target([5,0,0],[1,0,0])};
    for(const clamp of [false,true]){
      const report=await preview('limit-'+clamp,{ikTargets:constrained},'--limits',limits,...(clamp?['--clamp']:[]));
      const {leftAnkle,rightAnkle,leftWrist}=report.ik;
      assert.ok(report.warnings.some(w=>w.bone==='leftLowerLeg' && w.axis==='x' && w.clamped===clamp && w.value>10));
      assert.ok(leftAnkle.reachable && rightAnkle.reachable && rightAnkle.errorM<=1e-4);
      assert.ok(clamp?leftAnkle.errorM>0.1:leftAnkle.errorM<=1e-4);
      assert.ok(!leftWrist.reachable && leftWrist.errorM>4);
    }
    assert.ok(!('ik' in await preview('empty-ik',{ikTargets:{}})));
    // Derive the target from the dummy so a proportion change cannot invalidate the case.
    const elbow = { leftUpperArm: [0, 0, -60], leftLowerArm: [0, -120, -4] };
    const start = (await preview('elbow-fk', { bones: elbow })).joints;
    const sub = (a, b) => a.map((v, i) => v - b[i]);
    const middle = start.leftUpperArm.map((v, i) => (v + start.leftHand[i]) / 2);
    const wrist = target(sub(start.leftHand, start.hips), sub(start.leftLowerArm, middle));
    const bent = { bones: elbow, ikTargets: { leftWrist: wrist } };
    for (const clamp of [false, true]) {
      const report = await preview('elbow-' + clamp, bent, ...(clamp ? ['--clamp'] : []));
      assert.ok(!report.warnings.some((w) => w.bone === 'leftLowerArm'), JSON.stringify(report.warnings));
      assert.ok(report.ik.leftWrist.errorM <= 0.0001);
    }
    // The resolved equivalent angles replay under --clamp without new warnings.
    pose('standing-neutral', bent);
    assert.deepEqual((await call('render', path, '-o', file('elbow-ik'), '--clamp')).warnings, []);
    const solved = meta('elbow-ik', 'resolved').bones.leftLowerArm;
    solved.forEach((a, i) => assert.ok(Math.abs(a - elbow.leftLowerArm[i]) < 1e-4, `${solved}`));
    const replayed = await call('preview', file('elbow-ik', 'resolved.json'), '-o', file('elbow-replay'), '--clamp');
    assert.deepEqual(replayed.warnings, []);
    const original = meta('elbow-ik', 'keypoints').joints;
    const replayJoints = meta('elbow-replay', 'report').joints;
    assert.deepEqual(Object.keys(replayJoints).sort(), Object.keys(original).sort());
    for (const [name, xyz] of Object.entries(original))
      assert.ok(new Vector3(...xyz).distanceTo(new Vector3(...replayJoints[name])) <= 1e-4, name);
    // When no equivalent fits, the closest one still warns and clamps.
    const narrow = file('narrow.json');
    writeFileSync(narrow, JSON.stringify({ leftLowerArm: { x: [-95, 95], y: [-100, 5], z: [-150, 150] } }));
    const reach = { ...bent, bones: { ...elbow, leftLowerArm: [0, -100, -4] } };
    for (const clamp of [false, true]) {
      const report = await preview('narrow-' + clamp, reach, '--limits', narrow, ...(clamp ? ['--clamp'] : []));
      const arm = report.warnings.filter((w) => w.bone === 'leftLowerArm');
      assert.equal(arm.length, 1, JSON.stringify(arm));
      assert.ok(arm[0].axis === 'y' && arm[0].value < -100 && arm[0].clamped === clamp);
      assert.ok(clamp ? report.ik.leftWrist.errorM > 0.01 : report.ik.leftWrist.errorM <= 1e-4);
    }
    // Directly specified angles keep their values while another limb is solved.
    const direct = { bones: { leftLowerArm: [-180, -60, 176] }, ikTargets: { rightWrist: ikTargets.rightWrist } };
    const axesOf = (warnings) =>
      warnings.filter((w) => w.bone === 'leftLowerArm').map(({ axis, value, clamped }) => [axis, value, clamped]);
    const loose = await preview('direct', direct);
    assert.deepEqual(axesOf(loose.warnings), [
      ['x', -180, false],
      ['z', 176, false],
    ]);
    assert.ok(loose.ik.rightWrist.errorM <= 1e-4);
    pose('standing-neutral', direct);
    const kept = await call('render', path, '-o', file('direct'), '--clamp');
    assert.deepEqual(axesOf(kept.warnings), [
      ['x', -180, true],
      ['z', 176, true],
    ]);
    assert.deepEqual(meta('direct', 'resolved').bones.leftLowerArm, [-95, -60, 150]);
  });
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
  let rising = 0,
    falling = 0,
    risingRed = 0,
    fallingRed = 0;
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
  for (const [rightDir, leftDir] of [
    ['first', 'left'],
    ['down', 'both'],
  ]) {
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
  pose('wave-casual', { camera: { resolution: [640, 384], rollDeg: 23, focalLengthMm: 40 } });
  writeFileSync(file('mirror.json'), JSON.stringify(await call('mirror', path)));
  const plain = await call('render', path, '-o', file('plain'));
  assert.ok(!('skippedHands' in plain));
  const handFiles = ['hand-left.png', 'hand-left.svg', 'hand-right.png', 'hand-right.svg'];
  const fullFiles = ['skeleton.svg', 'skeleton-overlay.png'];
  for (const [folder, input, options] of [
    ['rolled', path, ['--svg-reference']],
    ['hands', path, ['--hand-detail']],
    ['combined', path, ['--svg-reference', '--hand-detail']],
    ['mirror', file('mirror.json'), ['--svg-reference', '--hand-detail']],
  ]) {
    const rendered = await call('render', input, ...options, '-o', file(folder));
    const files = [...plain.files];
    let full;
    if (options.includes('--svg-reference')) {
      files.push(...fullFiles);
      full = await checkReference(page, folder);
    }
    if (options.includes('--hand-detail')) {
      files.push(...handFiles);
      assert.deepEqual(rendered.skippedHands, {});
      await checkHands(page, folder, ['left', 'right'], full);
    } else assert.ok(!('skippedHands' in rendered));
    assert.deepEqual(rendered.files.sort(), files.sort());
    assert.deepEqual(rendered.files, readdirSync(file(folder)).sort());
    if (input === path) {
      for (const name of ['color', 'openpose', 'silhouette', 'part_id', 'depth', 'normal'])
        sameImage('plain', folder, name);
      assert.deepEqual(meta('plain', 'keypoints'), meta(folder, 'keypoints'));
    }
  }
  const reuse = await call('render', path, '-o', file('combined'));
  assert.deepEqual(reuse.files.sort(), plain.files.sort());
  for (const name of [...handFiles, ...fullFiles]) {
    assert.ok(!reuse.files.includes(name));
    assert.ok(existsSync(file('combined', name)));
  }
  // Aim through the torso at the far hand so the same finger has multiple states.
  pose('wave-casual', {
    camera: { position: [-3, 2.7, -0.35], target: [0, 0.97, 0], resolution: [640, 640], focalLengthMm: 56 },
  });
  await call('render', path, '--hand-detail', '--svg-reference', '-o', file('baseline'));
  for (const [folder, options] of [['layered', ['--svg-reference']], ['detail', []]]) {
    const rendered = await call('render', path, '--skeleton-occlusion', '--hand-detail', ...options, '-o', file(folder));
    assert.deepEqual(rendered.files.sort(), [...plain.files, ...handFiles, ...(options.length ? fullFiles : [])].sort());
    assert.deepEqual(rendered.files, readdirSync(file(folder)).sort());
    assert.deepEqual(rendered.skippedHands, {});
    for (const name of ['color', 'openpose', 'silhouette', 'part_id', 'depth', 'normal', 'hand-left', 'hand-right'])
      sameImage('baseline', folder, name);
    assert.deepEqual(meta('baseline', 'keypoints'), meta(folder, 'keypoints'));
  }
  const full = await readReference(page, 'layered', 'skeleton');
  assert.ok(img('layered', 'skeleton-overlay').data.equals(PNG.sync.read(Buffer.from(full.combined, 'base64')).data));
  assert.ok(full.segments.some((s) => s.state === 'visible'));
  const finger = full.segments.filter((s) => s.edge === 'edge-leftHand-leftIndexProximal');
  assert.ok(finger.some((s) => s.state === 'occluded'));
  assert.ok(finger.some((s) => s.state === 'unknown'));
  for (const side of ['left', 'right']) {
    const hand = await readReference(page, 'layered', 'hand-' + side);
    assert.deepEqual(hand.segments, (await readReference(page, 'detail', 'hand-' + side)).segments);
    const ids = expectedGeometry(meta('layered', 'keypoints').people[0], side).edges;
    const expected = full.segments.filter((s) => ids.includes(s.edge));
    assert.deepEqual(new Set(hand.segments.map((s) => s.edge)), new Set(ids));
    assert.equal(hand.segments.length, expected.length);
    const [x, y, , , scale] = hand.crop;
    for (const [i, { edge, state, points, dash }] of hand.segments.entries()) {
      const original = expected[i];
      assert.equal(edge, original.edge);
      assert.equal(state, original.state);
      if (state === 'occluded') assert.deepEqual(dash, [4 * scale, 2 * scale]);
      for (const k of [0, 2])
        near([x + points[k] / scale, y + points[k + 1] / scale], original.points.slice(k, k + 2));
    }
  }
  const wrist = new Vector3(...a.joints.leftHand);
  const index = new Vector3(...a.joints.leftIndexProximal);
  const target = wrist.clone().lerp(index, 0.5);
  const cameraDistance = 2;
  pose('wave-casual', {
    camera: {
      resolution: [256, 256],
      target: target.toArray(),
      position: [target.x, target.y, target.z + cameraDistance],
      focalLengthMm: (35 * cameraDistance) / (4 * wrist.distanceTo(index)),
      rollDeg: 0,
    },
  });
  const single = await call('render', path, '--hand-detail', '-o', file('single'));
  const cropped = meta('single', 'keypoints').people[0];
  assert.equal(cropped.hand_right_keypoints_2d[2], 0);
  assert.deepEqual(single.skippedHands, { right: 'missing-wrist' });
  assert.deepEqual(single.files.sort(), [...plain.files, 'hand-left.png', 'hand-left.svg'].sort());
  assert.deepEqual(single.files, readdirSync(file('single')).sort());
  await checkHands(page, 'single', ['left']);
  pose('wave-casual', {
    camera: { resolution: [128, 128], position: [10, 1, 2], target: [10, 1, 0] },
  });
  const skipped = await call('render', path, '--hand-detail', '-o', file('hands'));
  assert.deepEqual(skipped.skippedHands, { left: 'missing-wrist', right: 'missing-wrist' });
  assert.deepEqual(skipped.files.sort(), plain.files);
  for (const name of handFiles) assert.ok(existsSync(file('hands', name)));
  pose('seated', { bones: { leftLowerLeg: [150, 0, 0] }, camera: { focalLengthMm: 200 } });
  const result = await call('preview', path, '--clamp', '--out', file('sheet'));
  assert.equal(result.info.pid, worker.pid);
  assert.deepEqual(readdirSync(file('sheet')).sort(), ['debug_sheet.png', 'report.json']);
  assert.deepEqual(result.files.sort(), ['debug_sheet.png', 'report.json']);
  assert.ok(!('skippedHands' in result));
  const report = meta('sheet', 'report');
  assert.ok(report.framing.clipped);
  assert.ok(Math.abs(report.boundsM.min[1]) < 0.0001);
  assert.ok(report.warnings[0].clamped);
  assert.ok(report.joints.rightHand[1] < a.joints.rightHand[1]);
  assert.equal(img('sheet', 'debug_sheet').width, 1120);
  const preview = await call(
    'preview',
    path,
    '--clamp',
    '--normal-x',
    'left',
    '--out',
    file('sheet-left'),
  );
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
