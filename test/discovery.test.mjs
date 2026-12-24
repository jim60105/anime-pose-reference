import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const fedora = '/usr/bin/chromium-browser';
const paths = ['/playwright', '/usr/bin/chromium', '/usr/bin/google-chrome', fedora];
const i686 = 'lvp_icd.i686.json';
const x64 = 'lvp_icd.x86_64.json';
const full = (file) => `/usr/share/vulkan/icd.d/${file}`;
const inherited = { VK_DRIVER_FILES: '/first', VK_ICD_FILENAMES: '/legacy' };

function doctor(host, overrides = {}, failure = false) {
  const dir = mkdtempSync(join(tmpdir(), 'doctor-'));
  try {
    const env = { ...process.env, TMPDIR: dir };
    delete env.ANIME_POSE_CHROMIUM;
    delete env.VK_DRIVER_FILES;
    delete env.VK_ICD_FILENAMES;
    const fixture = { browsers: [fedora], gpu: true, icds: [x64], renderers: ['GPU'], ...host };
    const { status, stdout, stderr, error } = spawnSync(
      process.execPath,
      ['--import', './test/discovery-host.mjs', 'dist/cli.js', 'doctor'],
      { env: { ...env, ...overrides, TEST_HOST: JSON.stringify(fixture) }, encoding: 'utf8', timeout: 10000 },
    );
    if (error) throw error;
    if (failure) assert.ok(status > 0, stderr);
    else assert.equal(status, 0, stderr);
    const { attempts, caller } = JSON.parse(readFileSync(join(dir, 'trace'), 'utf8'));
    assert.deepEqual(caller, [overrides.VK_DRIVER_FILES ?? null, overrides.VK_ICD_FILENAMES ?? null]);
    return { attempts, stderr, info: failure ? null : JSON.parse(stdout) };
  } finally {
    rmSync(dir, { recursive: true });
  }
}

test('doctor selects the first installed browser unless explicitly overridden', () => {
  for (const [index, path] of paths.entries()) {
    const { info, attempts } = doctor({ browsers: paths.slice(index) });
    assert.equal(info.executablePath, path);
    assert.equal(attempts[0].executablePath, path);
    assert.equal(info.backend, 'vulkan');
    assert.equal(info.renderer, 'GPU');
    assert.deepEqual(info.errors, []);
    assert.equal(attempts.length, 1);
  }
  const { info } = doctor({ browsers: paths }, { ANIME_POSE_CHROMIUM: fedora });
  assert.equal(info.executablePath, fedora);
});

test('doctor fails on a missing override or an empty installation', () => {
  const bad = doctor({ browsers: paths }, { ANIME_POSE_CHROMIUM: '/missing' }, true);
  assert.match(bad.stderr, /ENOENT \/missing/);
  assert.ok(bad.attempts.every((a) => a.executablePath === '/missing'));
  const absent = doctor({ browsers: [] }, {}, true);
  assert.match(absent.stderr, /playwright install chromium/);
  assert.match(absent.stderr, /ANIME_POSE_CHROMIUM/);
  assert.deepEqual(absent.attempts, []);
});

test('Lavapipe receives both architectures in either discovery order', () => {
  for (const files of [[i686, x64], [x64, i686]]) {
    const icds = ['intel.json', ...files, 'not-lvp.json', 'lvp.txt'];
    const { attempts, info } = doctor({ icds, renderers: [null, 'Mesa llvmpipe'] }, inherited);
    assert.deepEqual(attempts.map((a) => a.angle), ['vulkan', 'vulkan']);
    assert.deepEqual(attempts[0].drivers, ['/first', '/legacy']);
    for (const list of attempts[1].drivers) assert.deepEqual(list.split(':').sort(), files.map(full).sort());
    assert.equal(info.backend, 'lavapipe');
    assert.equal(info.renderer, 'Mesa llvmpipe');
    assert.deepEqual(info.errors, ['vulkan: Error: WebGL2 failed 1']);
  }
});

test('CPU discovery uses a single Lavapipe ICD or skips directly to EGL', () => {
  const mesa = doctor({ gpu: false, renderers: ['llvmpipe'] });
  assert.equal(mesa.info.backend, 'lavapipe');
  assert.deepEqual(mesa.attempts[0].drivers, [full(x64), full(x64)]);
  const egl = doctor({ gpu: false, icds: ['intel.json'] });
  assert.equal(egl.info.backend, 'egl');
  assert.deepEqual(egl.info.errors, []);
});

test('doctor reports each failed probe before SwiftShader or total failure', () => {
  const errors = ['vulkan', 'lavapipe', 'egl', 'swiftshader'].map(
    (name, i) => `${name}: Error: WebGL2 failed ${i + 1}`,
  );
  const { attempts, info } = doctor({ renderers: [null, null, null, 'SwiftShader'] }, inherited);
  assert.deepEqual(attempts.map((a) => a.angle), ['vulkan', 'vulkan', 'gl', 'swiftshader']);
  for (const a of attempts.slice(2)) assert.deepEqual(a.drivers, ['/first', '/legacy']);
  assert.equal(info.backend, 'swiftshader');
  assert.deepEqual(info.errors, errors.slice(0, 3));
  const failed = doctor({ renderers: [] }, inherited, true);
  assert.ok(failed.stderr.includes(errors.join('\n')), failed.stderr);
});
