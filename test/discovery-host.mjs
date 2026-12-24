import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { chromium } from 'playwright';

const { browsers, icds, gpu, renderers } = JSON.parse(process.env.TEST_HOST);
const dirs = new Map([
  ['/usr/share/vulkan/icd.d', icds],
  ['/dev/dri', gpu ? ['renderD128'] : []],
]);
const { readdirSync } = fs;
fs.existsSync = (path) => dirs.has(path) || browsers.includes(path);
fs.readdirSync = (path, ...args) => dirs.get(path) ?? readdirSync(path, ...args);
syncBuiltinESMExports();

const drivers = (env) => [env.VK_DRIVER_FILES, env.VK_ICD_FILENAMES];
const attempts = [];
process.on('exit', () => {
  fs.writeFileSync(`${process.env.TMPDIR}/trace`, JSON.stringify({ attempts, caller: drivers(process.env) }));
});
chromium.executablePath = () => '/playwright';
chromium.launch = async ({ executablePath, args, env }) => {
  const angle = args.find((arg) => arg.startsWith('--use-angle=')).split('=')[1];
  attempts.push({ executablePath, angle, drivers: drivers(env) });
  if (!browsers.includes(executablePath)) throw Error(`ENOENT ${executablePath}`);
  const renderer = renderers.shift();
  return {
    version: () => 'test',
    close: async () => {},
    newPage: async () => ({
      evaluate: async () => {
        if (!renderer) throw Error(`WebGL2 failed ${attempts.length}`);
        return renderer;
      },
      close: async () => {},
    }),
  };
};
