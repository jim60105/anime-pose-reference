import { connectBackend } from '../dist/backend.js';
import { list, loadPose, expand, check, root, json } from '../dist/pose.js';
import { writeFileSync, mkdirSync } from 'node:fs';
import { resolve, join } from 'node:path';
const custom = process.argv[2] || process.env.ANIME_POSE_MODEL;
const model = resolve(custom || root + '/models/studio.vrm');
const dir = custom ? 'out/model-check' : 'previews';
const backend = await connectBackend();
try {
  mkdirSync(dir, { recursive: true });
  console.log(backend.info.renderer);
  for (const { id } of list()) {
    const { pose, warnings } = check(loadPose(id));
    const { images, metadata } = await backend.render({
      pose: { ...pose, bones: expand(pose) },
      mode: 'preview',
      model,
      style: 'vrm',
      normalY: 'up',
      warnings,
    });
    console.log(id, {
      height: metadata.framing.height,
      clipped: metadata.framing.clipped,
      missing: metadata.missingBones.length,
      warnings: warnings.length,
    });
    writeFileSync(join(dir, id + '.png'), Buffer.from(images.debug_sheet, 'base64'));
    if (custom) writeFileSync(join(dir, id + '.json'), json(metadata));
  }
} finally {
  await backend.close();
}
