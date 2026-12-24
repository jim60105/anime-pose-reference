import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { connectBackend } from '../dist/backend.js';

test('sparse projection preserves estimates and clips incident edges without bridging', async (t) => {
  const backend = await connectBackend();
  t.after(() => backend.close());
  const page = await backend.browser.newPage();
  const bundle = await build({
    stdin: {
      resolveDir: process.cwd(),
      contents: `
      export { PerspectiveCamera } from 'three';
      export { project } from './dist/projection.js';
      export { serializeReference } from './dist/reference.js';`,
    },
    globalName: 'fixture',
    bundle: true,
    write: false,
  });
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  const { ids, estimates, wrist } = await page.evaluate(() => {
    const camera = new fixture.PerspectiveCamera(60, 1, 0.1, 10);
    const { geometry } = fixture.project(
      {
        head: [0, 0.2, -2],
        leftUpperArm: [0.2, 0, -2],
        rightUpperArm: [-0.2, 0, -2],
        leftLowerArm: [0.4, 0, -2],
        leftHand: [0.5, 0, -2],
        rightHand: [-4, 0, -2],
        rightLowerArm: [-0.4, 0, -2],
        rightIndexProximal: [-0.6, 0, -2],
        leftIndexProximal: [0.6, 0, -2],
        leftIndexDistal: [0.8, 0, -2],
        leftMiddleIntermediate: [0.7, 0.1, -2],
        leftMiddleDistal: [0.8, 0.1, -2],
        leftUpperLeg: [0, 0, 1],
        leftLowerLeg: [0, -0.5, -2],
      },
      [0, 0, 0, 1],
      camera,
      200,
      200,
      true,
    );
    const doc = new DOMParser().parseFromString(
      fixture.serializeReference(geometry, 200, 200),
      'image/svg+xml',
    );
    return {
      ids: [...doc.querySelectorAll('[id]')].map((n) => n.id),
      estimates: [...doc.querySelectorAll('[data-estimated="true"]')].map((n) => n.id),
      wrist: geometry.joints.get('leftHand'),
    };
  });
  assert.equal(wrist.depth, 2);
  assert.ok(wrist.x > 100);
  assert.equal(ids.filter((id) => id === 'joint-leftHand').length, 1);
  for (const id of [
    'edge-leftLowerArm-leftHand',
    'edge-leftHand-leftIndexProximal',
    'joint-leftIndexDistal',
    'joint-rightIndexProximal',
    'edge-leftMiddleDistal-leftMiddleTip',
  ])
    assert.ok(ids.includes(id), id);
  assert.ok(estimates.includes('joint-neck') && estimates.includes('joint-leftMiddleTip'));
  assert.ok(
    !ids.some((id) =>
      /rightHand|leftUpperLeg|leftIndexIntermediate|leftIndexProximal-leftIndexDistal|leftHand-leftMiddleIntermediate/.test(
        id,
      ),
    ),
  );
});
