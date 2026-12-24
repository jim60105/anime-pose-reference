import { chromium, type Browser } from 'playwright';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, delimiter, join } from 'node:path';
import { root, type Pose, type Limits } from './pose.js';
import type { HandSkip, Side } from './reference.js';

export type Job = {
  mode: 'preview' | 'render';
  model: string;
  pose: Pose;
  style: 'vrm' | 'mannequin';
  normalX: 'right' | 'left';
  normalY: 'up' | 'down';
  warnings: unknown[];
  limits: Limits;
  clamp: boolean;
  svgReference?: boolean;
  handDetail?: boolean;
  skeletonOcclusion?: boolean;
};
export type Output = {
  resolved?: Pose;
  images: Record<string, string>;
  svgs?: Partial<Record<'skeleton' | `hand-${Side}`, string>>;
  skippedHands?: Partial<Record<Side, HandSkip>>;
  metadata: Record<string, unknown>;
};
export function checkHandDetails({ images, svgs, skippedHands }: Output) {
  if (!skippedHands) throw Error('缺少 --hand-detail 的略過資訊');
  for (const side of ['left', 'right'] as const) {
    const name = `hand-${side}` as const;
    const reason = skippedHands[side];
    if (reason === undefined) {
      if (!images[name] || !svgs?.[name]) throw Error(`缺少 --hand-detail 的 ${name} 圖檔`);
    } else if (
      !['missing-wrist', 'insufficient-fingers', 'too-large'].includes(reason) ||
      name in images ||
      svgs?.[name] !== undefined
    )
      throw Error(`--hand-detail 的 ${name} 略過結果不符`);
  }
}
export interface RenderBackend {
  info: Record<string, unknown>;
  render(job: Job): Promise<Output>;
  close(): Promise<void>;
}
const entries = (dir: string) =>
  existsSync(dir) ? readdirSync(dir).map((name) => join(dir, name)) : [];
export async function connectBackend(): Promise<RenderBackend> {
  const executablePath =
    process.env.ANIME_POSE_CHROMIUM ||
    [
      chromium.executablePath(),
      '/usr/bin/chromium',
      '/usr/bin/google-chrome',
      '/usr/bin/chromium-browser',
    ].find(existsSync);
  if (!executablePath)
    throw Error('找不到 Chromium，請執行 npx playwright install chromium 或設定 ANIME_POSE_CHROMIUM');
  const icds = entries('/usr/share/vulkan/icd.d').filter((f) => f.endsWith('.json'));
  const devices = entries('/dev/dri').filter((f) => f.includes('renderD'));
  const mesa = icds.filter((f) => basename(f).startsWith('lvp')).join(delimiter);
  const candidates: { name: string; args: string[]; icd?: string }[] = [];
  const vk = ['--use-angle=vulkan', '--enable-features=Vulkan', '--disable-vulkan-surface'];
  if (devices.length || process.env.VK_DRIVER_FILES || process.env.VK_ICD_FILENAMES)
    candidates.push({ name: 'vulkan', args: vk });
  if (mesa) candidates.push({ name: 'lavapipe', args: vk, icd: mesa });
  candidates.push(
    { name: 'egl', args: ['--use-angle=gl', '--ozone-platform=headless'] },
    { name: 'swiftshader', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] },
  );
  const errors: string[] = [];
  for (const { name, args, icd } of candidates) {
    let browser: Browser | undefined;
    try {
      const env: NodeJS.ProcessEnv = {
        ...process.env,
        ...(icd ? { VK_DRIVER_FILES: icd, VK_ICD_FILENAMES: icd } : {}),
      };
      delete env.DISPLAY;
      delete env.WAYLAND_DISPLAY;
      browser = await chromium.launch({
        headless: true,
        executablePath,
        timeout: 15000,
        env,
        ignoreDefaultArgs: [
          '--disable-gpu',
          '--use-angle=swiftshader-webgl',
          '--enable-unsafe-swiftshader',
        ],
        args: ['--headless=new', '--enable-gpu', '--ignore-gpu-blocklist', ...args],
      });
      const page = await browser.newPage();
      const renderer = await page.evaluate(() => {
        const gl = document.createElement('canvas').getContext('webgl2');
        if (!gl) throw Error('WebGL2 unavailable');
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        return String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
      });
      await page.close();
      if (/swiftshader/i.test(renderer) && name !== 'swiftshader') throw Error('自動退回 SwiftShader');
      return new ChromiumBackend(browser, {
        backend: name,
        renderer,
        chromium: browser.version(),
        executablePath,
        devices,
        icds,
        errors,
        pid: process.pid,
      });
    } catch (e) {
      errors.push(name + ': ' + String(e).split('\n')[0].slice(0, 400));
      await browser?.close();
    }
  }
  throw Error(errors.join('\n'));
}
class ChromiumBackend implements RenderBackend {
  constructor(
    private browser: Browser,
    public info: Record<string, unknown>,
  ) {}
  close() {
    return this.browser.close();
  }
  async render(job: Job) {
    const { model, ...params } = job;
    const bytes = readFileSync(model);
    if (bytes.toString('ascii', 0, 4) !== 'glTF') throw Error('需要內嵌資源的二進位 VRM');
    const page = await this.browser.newPage({ serviceWorkers: 'block' });
    const errors: string[] = [];
    try {
      page.on('console', (msg) => {
        if (msg.type() === 'error') errors.push(msg.text());
      });
      await page.route('**/*', (route) => {
        const url = route.request().url();
        if (url === 'https://studio.invalid/')
          return route.fulfill({
            contentType: 'text/html',
            body: '<!doctype html><meta charset="utf-8">',
          });
        if (url === 'https://studio.invalid/avatar.vrm')
          return route.fulfill({ contentType: 'application/octet-stream', body: bytes });
        return route.abort();
      });
      await page.goto('https://studio.invalid/');
      await page.addScriptTag({ path: join(root, 'dist/browser.bundle.js') });
      const result = await page.evaluate(async (params) => window.renderPose(params), params);
      if (errors.length) throw Error(errors.join('\n').slice(0, 3000));
      return result;
    } finally {
      await page.close();
    }
  }
}
