import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import {
  Box2, InstancedMesh, Matrix4, Mesh, MeshPhysicalMaterial, MeshStandardMaterial,
  PerspectiveCamera, PlaneGeometry, Vector3,
} from 'three';
import { MToonMaterial } from '@pixiv/three-vrm';
import { connectBackend } from '../dist/backend.js';
import { palette } from '../dist/materials.js';
import { classifyEdge, expandExclusion, instanceBounds, meshExclusion } from '../dist/occlusion.js';
import { classifyGeometry, serializeReference } from '../dist/reference.js';

const joint = (name, x, y, depth = 2) => ({ name, x, y, depth, radius: 2 });
const arm = {
  a: joint('leftLowerArm', 10, 40), b: joint('leftHand', 70, 40), width: 4,
};
const finger = {
  a: joint('leftIndexProximal', 10, 40), b: joint('leftIndexIntermediate', 70, 40), width: 2,
};
function field(part = 'leftLowerArm', depth = 1.8, range = 2) {
  const image = () => ({ width: 80, height: 80, data: new Uint8ClampedArray(80 * 80 * 4) });
  const evidence = { min: 1, max: 1 + range, exclusions: [], depth: image(), parts: image() };
  function paint(x, width, name, distance, y = 0, height = 80) {
    const color = Buffer.from(palette[name] ?? name, 'hex');
    const g = Math.round(255 * (1 - (0.85 * (distance - 1)) / range));
    for (let v = y; v < y + height; v++)
      for (let u = x; u < x + width; u++) {
        const i = 4 * (u + 80 * v);
        evidence.parts.data.set([...color, 255], i);
        evidence.depth.data.set([g, g, g, 255], i);
      }
  }
  paint(0, 80, part, depth);
  return { evidence, paint };
}
const at = (runs, t) => runs.find(({ start, end }) => start <= t && t < end).visibility;
const classify = (evidence, edge = arm) => classifyEdge(edge, evidence, [edge]);

test('a nearer opposing forearm hides only the interior of a 20px crossing', () => {
  const { evidence, paint } = field();
  paint(30, 20, 'rightLowerArm', 1.6);
  const runs = classify(evidence);
  assert.deepEqual(runs.map(({ visibility }) => visibility), ['visible', 'unknown', 'occluded', 'unknown', 'visible']);
  assert.deepEqual(runs.map(({ end }) => end * 60 + 10), [29, 31, 49, 51, 70]);
  let end = 0;
  for (const run of runs) {
    assert.equal(run.start, end);
    end = run.end;
  }
  assert.equal(end, 1);
});

test('perspective, quantization and all five depths constrain the decision', () => {
  const sloped = { ...arm, a: joint('leftLowerArm', 10, 40, 1), b: joint('leftHand', 71, 40, 3) };
  const { evidence, paint } = field('torso', 1.7);
  const runs = classify(evidence, sloped);
  assert.equal(at(runs, 0.5), 'unknown');
  assert.equal(at(runs, 0.8), 'occluded');
  for (const [part, depth, range] of [['torso', 1.99, 2], ['torso', 1.94, 12], ['leftLowerArm', 2.1, 2]])
    assert.equal(at(classify(field(part, depth, range).evidence), 0.5), 'unknown');
  paint(40, 1, 'torso', 2, 39, 1);
  assert.equal(at(classify(evidence), 0.5), 'unknown');
  assert.equal(at(classify(evidence), 0.7), 'occluded');
});

test('seams, isolated noise, mixed or missing evidence and estimates remain uncertain', () => {
  const { evidence, paint } = field('torso', 1.5);
  const runs = classify(evidence);
  assert.deepEqual(runs.map(({ visibility }) => visibility), ['unknown', 'occluded', 'unknown']);
  assert.deepEqual(runs.map(({ end }) => end * 60), [3, 57, 60]);
  for (const part of ['000000', 'deadbe', 'leftHand']) {
    paint(40, 1, part, 1.5, 41, 1);
    assert.equal(at(classify(evidence), 0.5), 'unknown');
  }
  const unknown = [{ start: 0, end: 1, visibility: 'unknown' }];
  for (const patch of [{ depth: undefined }, { parts: undefined }, { max: 1 }, { min: NaN }])
    assert.deepEqual(classify({ ...evidence, ...patch }), unknown);
  for (const patch of [{ x: 10 }, { estimated: true }])
    assert.deepEqual(classify(evidence, { ...arm, b: { ...arm.b, ...patch } }), unknown);
  const border = { ...arm, a: { ...arm.a, y: 0 }, b: { ...arm.b, y: 0 } };
  assert.deepEqual(classify(evidence, border), unknown);
  paint(0, 80, 'leftLowerArm', 1.6);
  paint(30, 4, 'rightLowerArm', 1.4);
  paint(40, 5, 'rightLowerArm', 1.4);
  evidence.depth.data[4 * (50 + 39 * 80)] = 0;
  const noisy = classify(evidence);
  assert.equal(at(noisy, 21 / 60), 'unknown');
  assert.equal(at(noisy, 32 / 60), 'occluded');
  assert.equal(at(noisy, 40 / 60), 'unknown');
});

test('parallel nonincident fingers sharing skin cannot resolve one another', () => {
  const { evidence } = field('leftHand');
  for (const y of [40, 43, 44]) {
    const parallel = { a: joint('leftMiddleProximal', 20, y), b: joint('leftMiddleIntermediate', 60, y), width: 2 };
    const edges = [finger, parallel];
    for (const edge of edges) {
      const runs = classifyEdge(edge, evidence, edges);
      assert.equal(at(runs, 0.5), y <= 43 ? 'unknown' : 'visible');
      if (edge === finger) assert.equal(at(runs, 0.05), 'visible');
    }
  }
});

test('crossing fingers blend twice and hiding a complete edge preserves every other pixel', async (t) => {
  const { evidence, paint } = field('leftHand');
  paint(18, 9, 'torso', 1.4);
  const edges = [{ ...finger }, { a: joint('leftMiddleProximal', 40, 10), b: joint('leftMiddleIntermediate', 40, 70), width: 2 }];
  const joints = new Map(edges.flatMap(({ a, b }) => [[a.name, a], [b.name, b]]));
  classifyGeometry({ edges, joints }, evidence);
  for (const edge of edges) {
    assert.equal(at(edge.segments, 0.5), 'unknown');
    assert.equal(at(edge.segments, 0.9), 'visible');
  }
  assert.equal(at(edges[0].segments, 0.2), 'occluded');
  const backend = await connectBackend();
  t.after(() => backend.close());
  const page = await backend.browser.newPage();
  const actual = await page.evaluate(async ([svg, remaining]) => {
    async function pixels(source) {
      const img = new Image();
      img.src = 'data:image/svg+xml,' + encodeURIComponent(source);
      await img.decode();
      const ctx = document.createElement('canvas').getContext('2d');
      ctx.drawImage(img, 0, 0);
      return ctx.getImageData(0, 0, 80, 80).data;
    }
    const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
    const all = await pixels(svg);
    for (const line of doc.querySelectorAll('[data-edge="edge-leftIndexProximal-leftIndexIntermediate"]')) line.style.display = 'none';
    const hidden = await pixels(new XMLSerializer().serializeToString(doc));
    const expected = await pixels(remaining);
    const alpha = (data, x, y) => data[(x + y * 80) * 4 + 3];
    return { both: alpha(all, 40, 40), single: alpha(hidden, 40, 40), joint: alpha(hidden, 10, 40), same: expected.every((v, i) => v === hidden[i]) };
  }, [edges, [edges[1]]].map((list) => serializeReference({ edges: list, joints }, 80, 80)));
  assert.ok(Math.abs(actual.both - 255 * 0.75) < 1);
  assert.ok(Math.abs(actual.single - 255 * 0.5) < 1);
  assert.equal(actual.joint, 255);
  assert.ok(actual.same);
});

test('an outline-free MToon surface excludes its projection without hiding unrelated bones', () => {
  const mesh = new Mesh(new PlaneGeometry(0.2, 0.2), new MToonMaterial());
  const box = meshExclusion(mesh);
  for (let i = 0; i < mesh.geometry.attributes.position.count; i++)
    expandExclusion(box, mesh.getVertexPosition(i, new Vector3()), false, 80, 80);
  const { evidence } = field();
  evidence.exclusions.push(box);
  const runs = classify(evidence);
  assert.equal(at(runs, 0.5), 'unknown');
  assert.equal(at(runs, 0.2), 'visible');
});

test('opaque instances beyond the base depth range invalidate only ambiguous pixels', () => {
  const mesh = new InstancedMesh(new PlaneGeometry(1, 1), new MeshStandardMaterial(), 1);
  mesh.setMatrixAt(0, new Matrix4().makeTranslation(0, 0, -4));
  const camera = new PerspectiveCamera(90, 1, 0.1, 10);
  const { evidence, paint } = field('leftLowerArm', 3);
  const farArm = { ...arm, a: { ...arm.a, depth: 3 }, b: { ...arm.b, depth: 3 } };
  evidence.instances = [instanceBounds(mesh, new Matrix4(), camera, 80, 80)];
  const runs = classify(evidence, farArm);
  assert.equal(at(runs, 0.5), 'unknown');
  assert.equal(at(runs, 0.2), 'visible');
  paint(30, 20, 'leftLowerArm', 2.8);
  assert.equal(at(classify(evidence, farArm), 0.5), 'visible');
});

test('exclusion reaches neighboring samples and covers unbounded VRM materials', () => {
  const { evidence } = field();
  const box = new Box2();
  expandExclusion(box, new Vector3(0, -0.03, 0), false, 80, 80);
  evidence.exclusions.push(box);
  assert.equal(at(classify(evidence), 0.5), 'unknown');
  assert.equal(at(classify(evidence), 0.6), 'visible');
  expandExclusion(box, new Vector3(), true, 80, 80);
  assert.equal(at(classify(evidence), 0.6), 'unknown');
  const material = new MeshPhysicalMaterial({ transmission: 0.8 });
  const mesh = new Mesh(undefined, [new MeshStandardMaterial(), material]);
  assert.ok(meshExclusion(mesh));
  material.visible = false;
  assert.equal(meshExclusion(mesh), undefined);
  material.visible = true;
  const instance = new InstancedMesh(mesh.geometry, material, 1);
  for (const target of [instance, mesh]) {
    if (target === mesh) material.isOutline = true;
    assert.equal(at(classify({ ...evidence, exclusions: [meshExclusion(target)] }), 0.1), 'unknown');
  }
});

test('native passes identify the upper crossing, excluding a transparent foreground only where projected', async (t) => {
  const backend = await connectBackend();
  t.after(() => backend.close());
  const page = await backend.browser.newPage();
  const bundle = await build({
    stdin: { resolveDir: process.cwd(), contents: `
      export * as T from 'three';
      export { material, palette } from './dist/materials.js';
      export * from './dist/occlusion.js';` },
    bundle: true, write: false, globalName: 'fixture',
  });
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  const results = await page.evaluate((arm) => {
    const { T, material, palette, classifyEdge, capturePass, meshExclusion, expandExclusion } = fixture;
    const renderer = new T.WebGLRenderer();
    renderer.setSize(80, 80, false);
    const ctx = document.createElement('canvas').getContext('2d');
    ctx.canvas.width = ctx.canvas.height = 80;
    const camera = new T.PerspectiveCamera(90, 1, 0.1, 10);
    const scene = new T.Scene();
    function plane(width, height, distance, part) {
      const geometry = new T.PlaneGeometry(width, height);
      const rgb = new T.Color('#' + palette[part]).convertLinearToSRGB().toArray();
      geometry.setAttribute('partColor', new T.Float32BufferAttribute([...rgb, ...rgb, ...rgb, ...rgb], 3));
      const mesh = new T.Mesh(geometry, new T.MeshStandardMaterial());
      mesh.position.set(0, distance / 2, -distance);
      mesh.updateMatrixWorld();
      scene.add(mesh);
      return mesh;
    }
    const back = plane(3.2, 0.6, 2, 'leftLowerArm');
    const front = plane(0.8, 1.4, 1.6, 'rightLowerArm');
    const sources = [back.material, front.material];
    function read(transparent) {
      sources[1].transparent = transparent;
      sources[1].opacity = transparent ? 0.8 : 1;
      front.material = sources[1];
      const box = meshExclusion(front);
      if (box) for (let i = 0; i < front.geometry.attributes.position.count; i++) {
        const p = front.getVertexPosition(i, new T.Vector3()).applyMatrix4(front.matrixWorld);
        expandExclusion(box, p.project(camera), false, 80, 80);
      }
      const evidence = { min: 1, max: 3, exclusions: [] };
      for (const pass of ['depth', 'part_id']) {
        scene.children.forEach((mesh, i) => mesh.material = material(sources[i], pass, 1, 3, 'right', 'up'));
        renderer.render(scene, camera);
        evidence[pass === 'depth' ? 'depth' : 'parts'] = capturePass(ctx, renderer.domElement);
      }
      function status(y, t) {
        arm.a.y = arm.b.y = y;
        return classifyEdge(arm, evidence, [arm]).find((s) => s.start <= t && s.end > t).visibility;
      }
      const native = status(20, 0.5);
      if (box) evidence.exclusions.push(box);
      return [native, status(20, 0.5), status(20, 0.2), status(60, 0.5)];
    }
    return [read(false), read(true)];
  }, arm);
  assert.deepEqual(results, [
    ['occluded', 'occluded', 'visible', 'unknown'],
    ['occluded', 'unknown', 'visible', 'unknown'],
  ]);
});
