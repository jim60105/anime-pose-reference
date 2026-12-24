// Compare orientation only. A learned estimator need not reproduce mesh details.
import { PNG } from 'pngjs';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
const [dir, reference] = process.argv.slice(2);
if (!dir || !reference) throw Error('node scripts/compare-normal.mjs <render 目錄> <NormalBae PNG>');
const [mesh, mask, ref] = [join(dir, 'normal.png'), join(dir, 'silhouette.png'), reference].map((p) =>
  PNG.sync.read(readFileSync(p)),
);
if ([mask, ref].some((p) => p.width !== mesh.width || p.height !== mesh.height))
  throw Error('三張圖的寬高必須相同');
const axes = ['X', 'Y', 'Z'].map((axis, j) => {
  let same = 0,
    opposite = 0,
    count = 0;
  for (let i = 0; i < mask.data.length; i += 4) {
    if (!mask.data[i] || !ref.data[i + 3]) continue;
    const a = mesh.data[i + j],
      b = ref.data[i + j];
    if (Math.abs(a - 127.5) < 20) continue;
    same += Math.abs(a - b);
    opposite += Math.abs(255 - a - b);
    count++;
  }
  if (!count) throw Error('無有效的前景樣本');
  const delta = (opposite - same) / count;
  return {
    axis,
    count,
    meanError: same / count,
    flippedError: opposite / count,
    suggestion: Math.abs(delta) < 5 ? 'uncertain' : delta > 0 ? 'keep' : 'flip',
  };
});
console.log(JSON.stringify(axes, null, 2));
