#!/usr/bin/env node
import { Command, Option } from 'commander';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve, join, dirname } from 'node:path';
import {
  loadPose,
  loadLimits,
  locatePose,
  readSource,
  mirror,
  list,
  check,
  expand,
  json,
  root,
} from './pose.js';
import { newRun, recordRun } from './runs.js';
import { run, serve } from './worker.js';
import { checkHandDetails } from './backend.js';

const cli = new Command().name('anime-pose').description('VRM 無頭姿勢參考工具 · A').version('0.1.0');
const print = (v: unknown) => process.stdout.write(json(v));
cli
  .command('list')
  .description('列出姿勢庫')
  .action(() => {
    print(list());
  });
cli
  .command('doctor')
  .description('檢查 WebGL2 與實際驅動')
  .action(async () => {
    print((await run()).info);
  });
cli
  .command('worker')
  .description('啟動常駐瀏覽器')
  .option('--idle <seconds>', '閒置回收秒數', '180')
  .action(({ idle }) => {
    if (!Number.isInteger(+idle) || +idle < 1 || +idle > 86400) throw Error('--idle 必須為 1 到 86400');
    return serve(+idle);
  });
cli
  .command('mirror <pose>')
  .description('鏡像姿勢為獨立 JSON')
  .option('-o, --out <file>')
  .action((file, { out }) => {
    const result = mirror(loadPose(file));
    if (out) {
      mkdirSync(dirname(out), { recursive: true });
      writeFileSync(out, json(result));
    } else print(result);
  });
function input(cmd: string) {
  return cli
    .command(cmd + ' <pose>')
    .option('--clamp', '截斷超限角度')
    .option('--limits <file>', '自訂各關節範圍');
}
input('validate')
  .description('離線檢查與解析 JSON')
  .action((file, opt) => {
    print(check(loadPose(file), opt.clamp, opt.limits));
  });
for (const mode of ['preview', 'render'] as const) {
  const command = input(mode);
  if (mode === 'render')
    command
      .option('--svg-reference', '輸出可編輯的骨架 SVG 與彩圖疊圖')
      .option('--hand-detail', '輸出放大四倍的左右手彩圖與骨架 SVG')
      .option('--skeleton-occlusion', '在全圖或手部骨架標示骨段遮擋');
  command
    .description(mode === 'preview' ? '產生四視圖與報告' : '輸出六通道與關節座標')
    .option(
      '-m, --model <file>',
      '本機 VRM',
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
      const { pose, warnings } = check(source.pose, opt.clamp, limits);
      const model = resolve(opt.model);
      const { output, info } = await run({
        mode,
        model,
        pose: { ...pose, bones: expand(pose) },
        limits,
        clamp: !!opt.clamp,
        warnings,
        style: opt.style,
        normalX: opt.normalX,
        normalY: opt.normalY,
        svgReference: opt.svgReference,
        handDetail: opt.handDetail,
        skeletonOcclusion: opt.skeletonOcclusion,
      });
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
        `警告：--host ${host} 讓其他電腦也能連線，但連線未加密，同網段可能竊聽權杖。` +
          `請只在可信網路使用，或不加 --host 重新啟動，再改走 SSH 通道：` +
          `ssh -L ${studio.port}:127.0.0.1:${studio.port} 主機`,
      );
    print({ host: studio.host, port: studio.port, urls: studio.urls });
  });
cli.parseAsync().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
