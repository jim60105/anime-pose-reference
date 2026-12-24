import { connectBackend } from '../dist/backend.js';
import { list, loadPose, expand, check, root, json } from '../dist/pose.js';
import { writeFileSync, mkdirSync } from 'node:fs';
import { resolve, join } from 'node:path';
const custom = process.argv[2] || process.env.ANIME_POSE_MODEL;
const model = resolve(custom || root + '/models/studio.vrm');
const destination = process.argv[3];
if (destination !== undefined && !custom) throw Error('指定圖庫輸出目錄時須指定模型');
if (destination === '') throw Error('圖庫輸出目錄不得為空字串');
const dir = destination ?? (custom ? 'out/model-check' : 'previews');
if (destination !== undefined) mkdirSync(dir);
const backend = await connectBackend();
try {
  if (destination === undefined) mkdirSync(dir, { recursive: true });
  console.log(backend.info.renderer);
  for (const { id } of list()) {
    const { pose, warnings } = check(loadPose(id));
    const { images, metadata } = await backend.render({
      pose: { ...pose, bones: expand(pose) },
      mode: 'preview',
      model,
      style: 'vrm',
      normalX: 'right',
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
