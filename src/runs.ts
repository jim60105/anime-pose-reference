import { randomBytes } from 'node:crypto';
import {
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { z } from 'zod';
import { json, root } from './pose.js';

const idPattern = /^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z-[0-9a-f]{8}$/;
const absolute = z.string().refine((path) => isAbsolute(path));
const runSchema = z.strictObject({
  id: z.string().regex(idPattern),
  createdAt: z.iso.datetime(),
  source: z.enum(['cli', 'studio']),
  mode: z.enum(['preview', 'render']),
  poseId: z.string(),
  poseFile: absolute,
  version: z.string(),
  model: absolute,
  style: z.enum(['vrm', 'mannequin']),
  clamp: z.boolean(),
  limitsFile: absolute.nullable(),
  image: z.enum(['debug_sheet', 'color']).nullable(),
});
export type RunRecord = z.infer<typeof runSchema>;
const keep = 20;
const staleMs = 60 * 60 * 1000;

/** Read on every call so tests and servers can redirect records through the environment. */
export const studioDirectory = () =>
  resolve(process.env.ANIME_POSE_STUDIO_DIR || join(root, 'out/.studio'));
const runsDirectory = () => join(studioDirectory(), 'runs');
const missing = (error: unknown) => (error as NodeJS.ErrnoException).code === 'ENOENT';

export function newRun(fields: Omit<RunRecord, 'id' | 'createdAt'>): RunRecord {
  const createdAt = new Date().toISOString();
  const id = createdAt.replace(/[:.]/g, '-') + '-' + randomBytes(4).toString('hex');
  // Spread first so a copied record can never keep its old id or timestamp.
  return { ...fields, id, createdAt };
}

/** Publishes the record atomically by renaming a private temporary directory, then prunes. */
export function recordRun(run: RunRecord, image: Buffer | null): void {
  if ((run.image === null) !== (image === null)) throw Error('執行紀錄的圖片與 image 欄位不一致');
  const record = runSchema.parse(run);
  const dir = runsDirectory();
  mkdirSync(dirname(studioDirectory()), { recursive: true });
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const temp = join(dir, '.tmp-' + record.id);
  try {
    mkdirSync(temp, { mode: 0o700 });
    writeFileSync(join(temp, 'run.json'), json(record), { mode: 0o600 });
    if (image) writeFileSync(join(temp, 'image.png'), image, { mode: 0o600 });
    renameSync(temp, join(dir, record.id));
  } catch (error) {
    rmSync(temp, { recursive: true, force: true });
    throw error;
  }
  prune(dir);
}

// Several processes may prune at once, so every removal tolerates missing entries.
function prune(dir: string) {
  const counts = { preview: 0, render: 0 };
  for (const run of listRuns())
    if (++counts[run.mode] > keep) rmSync(join(dir, run.id), { recursive: true, force: true });
  for (const name of readdirSync(dir)) {
    if (!name.startsWith('.tmp-')) continue;
    const path = join(dir, name);
    try {
      if (Date.now() - statSync(path).mtimeMs > staleMs) rmSync(path, { recursive: true, force: true });
    } catch (error) {
      if (!missing(error)) throw error;
    }
  }
}

/** Valid records, newest first; unreadable or malformed entries are skipped. */
export function listRuns(): RunRecord[] {
  const dir = runsDirectory();
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch (error) {
    if (missing(error)) return [];
    throw error;
  }
  const runs: RunRecord[] = [];
  for (const name of names) {
    if (!idPattern.test(name)) continue;
    try {
      const run = runSchema.parse(JSON.parse(readFileSync(join(dir, name, 'run.json'), 'utf8')));
      if (run.id === name) runs.push(run);
    } catch {
      // A record being removed or a damaged file must not hide the others.
    }
  }
  return runs.sort((a, b) => (a.id < b.id ? 1 : a.id > b.id ? -1 : 0));
}

export function readRunImage(id: string): Buffer {
  if (!idPattern.test(id)) throw Error('無效的執行紀錄 ID：' + id);
  return readFileSync(join(runsDirectory(), id, 'image.png'));
}
