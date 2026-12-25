#!/usr/bin/env node
import { Command, Option } from 'commander';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, resolve, join, dirname, relative, sep } from 'node:path';
import {
  loadPose,
  loadLimits,
  locatePose,
  readSource,
  mirror,
  list,
  check,
  json,
  documentJson,
  parseSource,
  libraryDirectory,
  root,
} from './pose.js';
import { convertVroid, defaultId } from './vroid.js';
import { poseJob } from './job.js';
import { newRun, recordRun } from './runs.js';
import { run, serve } from './worker.js';
import { checkHandDetails } from './backend.js';

const cli = new Command()
  .name('anime-pose')
  .description('在無頭環境調整 VRM 姿勢並輸出繪圖參考圖')
  .version('0.1.0');
const print = (v: unknown) => process.stdout.write(json(v));
cli
  .command('list')
  .description('列出內建姿勢')
  .action(() => {
    print(list());
  });
cli
  .command('doctor')
  .description('檢查 WebGL2 與實際使用的渲染器')
  .action(async () => {
    print((await run()).info);
  });
cli
  .command('worker')
  .description('啟動常駐行程，重用同一個瀏覽器')
  .option('--idle <seconds>', '閒置幾秒後自動結束', '180')
  .action(({ idle }) => {
    if (!Number.isInteger(+idle) || +idle < 1 || +idle > 86400) throw Error('--idle 必須為 1 到 86400');
    return serve(+idle);
  });
cli
  .command('mirror <pose>')
  .description('交換姿勢的左右兩側，輸出獨立的 JSON')
  .option('-o, --out <file>')
  .action((file, { out }) => {
    const result = mirror(loadPose(file));
    if (out) {
      mkdirSync(dirname(out), { recursive: true });
      writeFileSync(out, json(result));
    } else print(result);
  });
cli
  .command('import <file>')
  .description('將 VRoid Studio 的 .vroidpose 轉成獨立的姿勢 JSON')
  .option('--id <id>', '姿勢 ID，預設取自檔名')
  .option('-o, --out <file>', '輸出的姿勢檔，已存在時不覆寫')
  .action((file: string, { id, out }: { id?: string; out?: string }) => {
    const target = out === undefined ? undefined : resolve(out);
    const document = convertVroid(JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, '')), {
      id: id ?? defaultId(file),
      description: `由 VRoid Studio 姿勢檔 ${basename(file)} 轉換。`,
      camera: readSource(join(libraryDirectory(), 'standing-neutral.json')).pose.camera,
      schema:
        target &&
        relative(dirname(target), join(root, 'schemas/pose.v1.schema.json')).split(sep).join('/'),
    });
    const text = documentJson(document);
    // Validated before anything is written, so a failed import never leaves a file behind.
    const source = parseSource(target ?? resolve('import.json'), text);
    if (!target) return void process.stdout.write(text);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, text, { flag: 'wx' });
    print({ id: source.pose.id, file: target, warnings: check(source.pose).warnings });
  });
function input(cmd: string) {
  return cli
    .command(cmd + ' <pose>')
    .option('--clamp', '將超出限制的角度截斷到範圍內')
    .option('--limits <file>', '自訂角度限制的 JSON 檔');
}
input('validate')
  .description('檢查姿勢檔並輸出解析結果，不載入模型')
  .action((file, opt) => {
    print(check(loadPose(file), opt.clamp, opt.limits));
  });
for (const mode of ['preview', 'render'] as const) {
  const command = input(mode);
  if (mode === 'render')
    command
      .option('--svg-reference', '輸出可編輯的骨架 SVG 與彩圖疊圖')
      .option('--hand-detail', '輸出放大四倍的左右手彩圖與骨架 SVG')
      .option('--skeleton-occlusion', '在骨架參考圖標示被遮擋的連線');
  command
    .description(mode === 'preview' ? '產生四視圖與報告' : '輸出六種參考圖與關節座標')
    .option(
      '-m, --model <file>',
      '本機 VRM 模型檔',
      process.env.ANIME_POSE_MODEL ?? join(root, 'models/studio.vrm'),
    )
    .option('-o, --out <dir>', '輸出目錄', 'out/' + mode)
    .addOption(new Option('--style <style>').choices(['vrm', 'mannequin']).default('vrm'))
    .addOption(new Option('--normal-x <direction>').choices(['right', 'left']).default('right'))
    .addOption(new Option('--normal-y <direction>').choices(['up', 'down']).default('up'))
    .action(async (file, opt) => {
      if (opt.skeletonOcclusion && !opt.svgReference && !opt.handDetail)
        throw Error('--skeleton-occlusion 需搭配 --svg-reference 或 --hand-detail');
      const limits = loadLimits(opt.limits);
      const source = readSource(locatePose(file));
      const model = resolve(opt.model);
      const job = poseJob(source.pose, {
        mode,
        model,
        limits,
        clamp: !!opt.clamp,
        style: opt.style,
        normalX: opt.normalX,
        normalY: opt.normalY,
        svgReference: opt.svgReference,
        handDetail: opt.handDetail,
        skeletonOcclusion: opt.skeletonOcclusion,
      });
      const { pose } = job;
      const { output, info } = await run(job);
      if (!output) throw Error('缺少渲染結果');
      if (
        pose.ikTargets &&
        Object.keys(pose.ikTargets).length &&
        (!output.metadata.ik || (mode === 'render' && !output.resolved))
      )
        throw Error('缺少 IK 結果，請重新啟動常駐行程');
      const svg = output.svgs?.skeleton;
      if (opt.svgReference && (!svg || !output.images['skeleton-overlay']))
        throw Error('缺少 --svg-reference 的骨架或合成圖');
      if (opt.handDetail) checkHandDetails(output);
      mkdirSync(opt.out, { recursive: true });
      const files: string[] = [];
      function save(name: string, data: string | Buffer) {
        writeFileSync(join(opt.out, name), data);
        files.push(name);
      }
      const images = new Map<string, Buffer>();
      for (const [name, data] of Object.entries(output.images)) {
        images.set(name, Buffer.from(data, 'base64'));
        save(name + '.png', images.get(name)!);
      }
      if (opt.svgReference && svg) save('skeleton.svg', svg);
      if (opt.handDetail)
        for (const name of ['hand-left', 'hand-right'] as const) {
          const hand = output.svgs?.[name];
          if (hand) save(name + '.svg', hand);
        }
      const metadata = mode === 'preview' ? 'report.json' : 'keypoints.json';
      save(metadata, json(output.metadata));
      if (output.resolved) save('resolved.json', json(output.resolved));
      // Recording is best effort: a failure only warns and never changes stdout or the exit status.
      try {
        const image = mode === 'preview' ? 'debug_sheet' : 'color';
        const data = images.get(image) ?? null;
        recordRun(
          newRun({
            source: 'cli',
            mode,
            poseId: pose.id,
            poseFile: source.path,
            version: source.version,
            model,
            style: opt.style,
            clamp: !!opt.clamp,
            limitsFile: opt.limits ? resolve(opt.limits) : null,
            image: data ? image : null,
          }),
          data,
        );
      } catch (error) {
        console.error('執行紀錄寫入失敗：' + (error instanceof Error ? error.message : String(error)));
      }
      print({
        id: pose.id,
        dir: resolve(opt.out),
        files,
        skippedHands: output.skippedHands,
        warnings: output.metadata.warnings,
        info,
      });
    });
}
cli
  .command('studio')
  .description('在瀏覽器查看 AI 正在操作的姿勢')
  .option('--host <host>', '監聽位址', '127.0.0.1')
  .option('--port <port>', '連接埠，0 表示自動選擇', '4178')
  .action(async ({ host, port }: { host: string; port: string }) => {
    if (!host.trim()) throw Error('--host 不可為空字串');
    if (!/^\d+$/.test(port) || +port > 65535) throw Error('--port 必須為 0 到 65535 的整數');
    const { startStudio } = await import('./studio/server.js');
    const studio = await startStudio({ host, port: +port });
    // Registered before printing so a caller that signals right after reading the URL still gets a clean exit.
    for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => void studio.close());
    if (!['127.0.0.1', 'localhost', '::1'].includes(host))
      console.error(
        `警告：--host ${host} 讓其他電腦也能連線，但連線未加密，同網段可能竊聽權杖，取得權杖的人還能改寫姿勢檔。` +
          `請只在可信網路使用，或不加 --host 重新啟動，再改走 SSH 通道：` +
          `ssh -L ${studio.port}:127.0.0.1:${studio.port} 主機`,
      );
    print({ host: studio.host, port: studio.port, urls: studio.urls });
  });
cli.parseAsync().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
