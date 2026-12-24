import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import {
  closeSync,
  constants,
  fchmodSync,
  fsyncSync,
  mkdirSync,
  openSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { open, readFile, type FileHandle } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { networkInterfaces } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { pipeline } from 'node:stream';
import { z } from 'zod';
import { applyEdits } from '../edits.js';
import { poseJob } from '../job.js';
import {
  boneNames,
  bonesSchema,
  documentJson,
  expand,
  libraryDirectory,
  loadLimits,
  parseSource,
  readSource,
  root,
  type Limits,
  type Pose,
  type PoseSource,
} from '../pose.js';
import { listRuns, newRun, readRunImage, recordRun, studioDirectory, type RunRecord } from '../runs.js';
import { run } from '../worker.js';
import type {
  ConflictReply,
  Current,
  EditRequest,
  ErrorReply,
  PublicRun,
  SaveReply,
  StudioState,
} from './protocol.js';

export type Studio = { host: string; port: number; urls: string[]; close(): Promise<void> };
export type StudioOptions = {
  host: string;
  port: number;
  render?: typeof run; // replaced by tests to simulate render results and failures
};

const security = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Cache-Control': 'no-store',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Content-Security-Policy':
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; " +
    "connect-src 'self' blob: data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
};
// Fixed table: request paths never become file system paths.
const assets: Record<string, [file: string, type: string]> = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/page.js': ['page.js', 'text/javascript; charset=utf-8'],
  '/studio.css': ['studio.css', 'text/css; charset=utf-8'],
};
const pollMs = 500;
const bodyLimit = 64 * 1024;
const knownBones = new Set<string>(boneNames);
// Zod's partial record silently drops an own "__proto__" key, so names are checked before parsing.
const editSchema = z.strictObject({
  runId: z.string().max(200),
  version: z.string().max(200),
  bones: z
    .any()
    .refine(
      (value) =>
        typeof value === 'object' &&
        value !== null &&
        !Array.isArray(value) &&
        Object.keys(value).every((name) => knownBones.has(name)),
      { message: '骨骼必須是物件，且只能使用 VRM 骨骼名稱' },
    )
    .pipe(bonesSchema),
});
const heartbeatMs = 15000;
const digest = (value: string) => createHash('sha256').update(value).digest();
const code = (error: unknown) => (error as NodeJS.ErrnoException)?.code;
const publicRun = ({ id, createdAt, source, mode, poseId, image }: RunRecord): PublicRun => ({
  id,
  createdAt,
  source,
  mode,
  poseId,
  image,
});

function describe(error: unknown): string {
  const text =
    error instanceof z.ZodError
      ? error.issues.map((issue) => (issue.path.join('.') || '(root)') + ': ' + issue.message).join('\n')
      : error instanceof Error
        ? error.message
        : String(error);
  return text.slice(0, 1000);
}

/** Identifies one version of the model file without exposing its path; null when unreadable. */
function modelKey(path: string): string | null {
  try {
    const info = statSync(path);
    if (!info.isFile()) return null;
    return createHash('sha256')
      .update(`${path}\0${info.mtimeMs}\0${info.size}`)
      .digest('hex')
      .slice(0, 16);
  } catch {
    return null;
  }
}

function listUrls(host: string, port: number, token: string): string[] {
  let hosts = [host];
  if (host === '0.0.0.0' || host === '::') {
    hosts = ['127.0.0.1'];
    for (const list of Object.values(networkInterfaces()))
      for (const item of list ?? [])
        if (item.family === 'IPv4' && !item.internal && !hosts.includes(item.address))
          hosts.push(item.address);
  }
  return hosts.map((h) => `http://${h.includes(':') ? `[${h}]` : h}:${port}/?token=${token}`);
}

/** Writes through a temporary file in the same directory so readers never see a partial file. */
function replaceFile(path: string, text: string) {
  const mode = statSync(path).mode & 0o7777;
  const temp = join(dirname(path), `.${basename(path)}.${randomBytes(6).toString('hex')}.tmp`);
  let fd: number | undefined;
  try {
    fd = openSync(temp, 'wx', 0o600);
    writeFileSync(fd, text);
    fchmodSync(fd, mode);
    fsyncSync(fd);
    closeSync(fd);
    fd = undefined;
    renameSync(temp, path);
  } catch (error) {
    if (fd !== undefined) closeSync(fd);
    rmSync(temp, { force: true });
    throw error;
  }
}

/** Creates `<name>-edit.json`, then `-edit-2`, … without ever replacing an existing file. */
function createDerived(dir: string, name: string, text: string): string {
  mkdirSync(dir, { recursive: true });
  // Canonical, because the path goes into run records and parent lookups.
  const real = realpathSync(dir);
  for (let n = 1; n <= 1000; n++) {
    const path = join(real, `${name}-edit${n > 1 ? '-' + n : ''}.json`);
    let fd: number;
    try {
      fd = openSync(path, 'wx');
    } catch (error) {
      if (code(error) === 'EEXIST') continue;
      throw error;
    }
    try {
      writeFileSync(fd, text);
      fsyncSync(fd);
    } catch (error) {
      rmSync(path, { force: true });
      throw error;
    } finally {
      closeSync(fd);
    }
    return path;
  }
  throw Error('衍生姿勢的檔名已用盡：' + join(real, name + '-edit-*.json'));
}

/** Reads a request body; resolves null once it exceeds the limit, after draining the rest. */
function readBody(req: IncomingMessage): Promise<Buffer | null> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let over = Number(req.headers['content-length']) > bodyLimit;
    req.on('data', (chunk: Buffer) => {
      if (over) return;
      size += chunk.length;
      if (size > bodyLimit) {
        over = true;
        chunks.length = 0;
      } else chunks.push(chunk);
    });
    req.on('end', () => resolve(over ? null : Buffer.concat(chunks)));
    req.on('error', reject);
    req.on('close', () => {
      if (!req.complete) reject(Error('request aborted'));
    });
  });
}

export function startStudio(options: StudioOptions): Promise<Studio> {
  const render = options.render ?? run;
  const token = randomBytes(32).toString('base64url');
  const expected = digest(token);
  const valid = (candidate: string | undefined | null) =>
    typeof candidate === 'string' && timingSafeEqual(digest(candidate), expected);
  const state: StudioState = {
    instance: randomBytes(8).toString('hex'),
    revision: 0,
    runs: [],
    current: null,
    error: null,
  };
  let records: RunRecord[] = [];
  // Every record seen since startup, so a save still works after its record was pruned.
  const known = new Map<string, RunRecord>();
  // Newest record created by this server; it stays current even if writing it to disk failed.
  let lastCreated: RunRecord | null = null;
  // All POST work runs one task at a time, so two saves never interleave.
  let queue: Promise<unknown> = Promise.resolve();
  let lastValid: Current | null = null;
  let lastValidModel = ''; // model path of lastValid, which Current only names by basename
  let snapshot = JSON.stringify({ runs: state.runs, current: state.current, error: state.error });
  const clients = new Set<ServerResponse>();
  let poll: NodeJS.Timeout | undefined;
  let heartbeat: NodeJS.Timeout | undefined;
  let port = options.port;
  let closing: Promise<void> | undefined;

  const send = (res: ServerResponse, text: string) => {
    try {
      res.write(text);
    } catch {
      // A broken socket is cleaned up by its close event.
    }
  };
  const message = () => 'event: state\ndata: ' + JSON.stringify(state) + '\n\n';

  function remember(list: RunRecord[]) {
    for (const item of list) known.set(item.id, item);
  }
  /** Looks up a record seen since startup; throws only when the record directory is unreadable. */
  function findRun(id: string): RunRecord | undefined {
    if (!known.has(id)) remember(listRuns());
    return known.get(id);
  }

  function buildCurrent(record: RunRecord, source: PoseSource, limits: Limits): Current {
    const sheet = records.find(
      (item) =>
        item.poseFile === record.poseFile &&
        item.model === record.model &&
        item.mode === 'preview' &&
        item.image !== null,
    );
    return {
      runId: record.id,
      poseId: source.pose.id,
      path: record.poseFile,
      version: source.version,
      sheet: sheet ? { runId: sheet.id, version: sheet.version } : null,
      model: basename(record.model),
      pose: source.pose,
      presetBones: expand({ ...source.pose, bones: {} }),
      limits,
      clamp: record.clamp,
      // A missing model only disables the 3D view; it is not an error and its path stays private.
      modelKey: modelKey(record.model),
    };
  }

  /** Recomputes the state; never throws, so the polling timer keeps running after any failure. */
  function refresh() {
    try {
      const errors: string[] = [];
      try {
        records = listRuns();
        remember(records);
      } catch (error) {
        // Keep the last known records so a readable pose file is still followed.
        errors.push('執行紀錄目錄無法讀取（' + (code(error) ?? describe(error)) + '）');
      }
      const listed = records[0];
      const latest = lastCreated && (!listed || lastCreated.id > listed.id) ? lastCreated : listed;
      let current: Current | null = null;
      if (latest) {
        let failed = '姿勢檔';
        try {
          const source = readSource(latest.poseFile);
          failed = '角度限制檔';
          const limits = loadLimits(latest.limitsFile ?? undefined);
          current = buildCurrent(latest, source, limits);
          lastValid = current;
          lastValidModel = latest.model;
        } catch (error) {
          errors.push(failed + '無法讀取：' + describe(error));
          current =
            lastValid?.path === latest.poseFile
              ? { ...lastValid, modelKey: modelKey(lastValidModel) }
              : null;
        }
      }
      const runs = records.map(publicRun);
      const error = errors.length ? errors.join('\n') : null;
      const next = JSON.stringify({ runs, current, error });
      if (next === snapshot) return;
      snapshot = next;
      Object.assign(state, { revision: state.revision + 1, runs, current, error });
      const text = message();
      for (const client of clients) send(client, text);
    } catch (error) {
      console.error('Pose Studio 狀態更新失敗：' + describe(error));
    }
  }

  function stopTimers() {
    clearInterval(poll);
    clearInterval(heartbeat);
    poll = heartbeat = undefined;
  }

  function events(res: ServerResponse) {
    refresh();
    res.writeHead(200, { ...security, 'Content-Type': 'text/event-stream; charset=utf-8' });
    clients.add(res);
    res.on('close', () => {
      clients.delete(res);
      if (!clients.size) stopTimers();
    });
    send(res, 'retry: 1000\n\n' + message());
    poll ??= setInterval(refresh, pollMs);
    heartbeat ??= setInterval(() => {
      for (const client of clients) send(client, ': ping\n\n');
    }, heartbeatMs);
  }

  function reply(
    res: ServerResponse,
    status: number,
    body: string,
    headers: Record<string, string> = {},
  ) {
    res.writeHead(status, { ...security, 'Content-Type': 'text/plain; charset=utf-8', ...headers });
    res.end(body);
  }
  const replyJson = (res: ServerResponse, status: number, body: object) =>
    reply(res, status, JSON.stringify(body), { 'Content-Type': 'application/json; charset=utf-8' });
  const fail = (res: ServerResponse, status: number, error: string) =>
    replyJson(res, status, { error } satisfies ErrorReply);

  /** Checks run in the order 403, 415, 413, 400 before the request joins the queue. */
  async function edit(req: IncomingMessage, res: ServerResponse, kind: 'save' | 'preview') {
    const host = req.headers.host;
    if (typeof host !== 'string' || req.headers.origin !== 'http://' + host)
      return fail(res, 403, '拒絕來源不同的請求。');
    const type = (req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
    if (type !== 'application/json') return fail(res, 415, '內容類型必須是 application/json。');
    let body: Buffer | null;
    try {
      body = await readBody(req);
    } catch {
      return res.destroy();
    }
    if (!body) return fail(res, 413, '內容超過 64 KiB 上限。');
    let request: EditRequest;
    try {
      request = editSchema.parse(JSON.parse(body.toString('utf8')));
    } catch (error) {
      return fail(res, 400, '請求格式錯誤：' + describe(error));
    }
    if (kind === 'save' && !Object.keys(request.bones).length)
      return fail(res, 400, '請求格式錯誤：至少需要調整一個骨骼。');
    const task = async () => {
      // A server that is closing must not write files after close() resolves.
      if (closing) return res.destroy();
      try {
        await (kind === 'save' ? save(res, request) : preview(res, request));
      } catch (error) {
        console.error('Pose Studio 請求失敗：' + describe(error));
        if (!res.headersSent) fail(res, 500, '伺服器錯誤：' + describe(error));
        else res.destroy();
      }
    };
    const result = queue.then(task);
    queue = result.catch(() => {});
    return result;
  }

  type Prepared = {
    record: RunRecord;
    path: string;
    text: string;
    next: PoseSource;
    derived: string | null;
  };
  /**
   * Finds the record (404), compares versions (409) and applies the edits (422). Synchronous, so a
   * save can write before anything else runs. Returns null after replying.
   */
  function prepare(res: ServerResponse, request: EditRequest): Prepared | null {
    const record = findRun(request.runId);
    if (!record) {
      fail(res, 404, '找不到紀錄，請重新執行 preview。');
      return null;
    }
    let path: string;
    let source: PoseSource;
    try {
      // realpath again, so a symbolic link swapped in after recording is kept and its target written.
      path = realpathSync(record.poseFile);
      source = readSource(path);
    } catch (error) {
      fail(res, 422, '姿勢檔無法讀取：' + describe(error));
      return null;
    }
    if (source.version !== request.version) {
      // Reload the records so the reply names the newest four-view sheet even without a live page.
      refresh();
      let limits: Limits;
      let note = '';
      try {
        limits = loadLimits(record.limitsFile ?? undefined);
      } catch (error) {
        limits = lastValid?.path === record.poseFile ? lastValid.limits : loadLimits();
        note = '\n角度限制檔無法讀取：' + describe(error);
      }
      replyJson(res, 409, {
        error: '姿勢檔已被修改，請先確認目前的內容。' + note,
        current: buildCurrent(record, source, limits),
      } satisfies ConflictReply);
      return null;
    }
    // Built-in poses are never overwritten; edits go to a new file that extends them.
    const builtin = dirname(path) === libraryDirectory();
    const name = basename(path, '.json');
    const base = builtin
      ? { schemaVersion: '1.0', id: source.pose.id.slice(0, 95) + '-edit', extends: name }
      : source.raw;
    const derived = builtin ? join(studioDirectory(), 'poses') : null;
    const target = derived ? join(derived, name + '-edit.json') : path;
    const text = documentJson(applyEdits(base, source.pose, request.bones));
    try {
      // The edited pose is always re-parsed: merging bones directly would let a kept IK target win.
      return { record, path, text, next: parseSource(target, text), derived };
    } catch (error) {
      fail(res, 422, '套用調整後的姿勢無效：' + describe(error));
      return null;
    }
  }

  /** Renders the four-view sheet with the record's model, style, limits and clamp setting. */
  async function shoot(record: RunRecord, pose: Pose): Promise<Buffer> {
    const job = poseJob(pose, {
      mode: 'preview',
      model: record.model,
      style: record.style,
      normalX: 'right',
      normalY: 'up',
      limits: loadLimits(record.limitsFile ?? undefined),
      clamp: record.clamp,
    });
    const { output } = await render(job);
    const data = output?.images.debug_sheet;
    if (!output || !data) throw Error('缺少渲染結果');
    if (job.pose.ikTargets && Object.keys(job.pose.ikTargets).length && !output.metadata.ik)
      throw Error('缺少 IK 結果，請重新啟動常駐行程');
    return Buffer.from(data, 'base64');
  }

  async function save(res: ServerResponse, request: EditRequest) {
    const prepared = prepare(res, request);
    if (!prepared) return;
    const { record, text, derived } = prepared;
    let path: string;
    try {
      path = derived ? createDerived(derived, basename(prepared.path, '.json'), text) : prepared.path;
      if (!derived) replaceFile(path, text);
    } catch (error) {
      return fail(res, 500, '姿勢檔寫入失敗：' + describe(error));
    }
    // The file is saved; failures from here on are reported in previewError, never as a failed save.
    const next = { ...prepared.next, path };
    // The id is taken now, so a CLI run made while re-shooting still counts as newer than the save.
    const pending = newRun({
      source: 'studio',
      mode: 'preview',
      poseId: next.pose.id,
      poseFile: next.path,
      version: next.version,
      model: record.model,
      style: record.style,
      clamp: record.clamp,
      limitsFile: record.limitsFile,
      image: null,
    });
    const errors: string[] = [];
    let sheet: Buffer | null = null;
    try {
      sheet = await shoot(record, next.pose);
    } catch (error) {
      errors.push('重拍失敗：' + describe(error));
    }
    const created: RunRecord = { ...pending, image: sheet ? 'debug_sheet' : null };
    // Followed even when the record cannot be written, so the next save does not branch again.
    lastCreated = created;
    known.set(created.id, created);
    try {
      recordRun(created, sheet);
    } catch (error) {
      errors.push('執行紀錄寫入失敗：' + describe(error));
    }
    refresh();
    replyJson(res, 200, {
      path,
      previewError: errors.length ? errors.join('\n') : null,
      state,
    } satisfies SaveReply);
  }

  async function preview(res: ServerResponse, request: EditRequest) {
    const prepared = prepare(res, request);
    if (!prepared) return;
    let image: Buffer;
    try {
      image = await shoot(prepared.record, prepared.next.pose);
    } catch (error) {
      return fail(res, 500, '重拍失敗：' + describe(error));
    }
    res.writeHead(200, { ...security, 'Content-Type': 'image/png', 'Content-Length': image.length });
    res.end(image);
  }

  async function handle(req: IncomingMessage, res: ServerResponse) {
    // Parsed by hand because WHATWG URL parsing throws on some request targets.
    const target = req.url ?? '';
    const mark = target.indexOf('?');
    const pathname = mark < 0 ? target : target.slice(0, mark);
    const query = new URLSearchParams(mark < 0 ? '' : target.slice(mark + 1));
    const cookieName = 'pose_studio_' + port;
    const cookies = (req.headers.cookie ?? '')
      .split(';')
      .map((part) => part.trim().split('='))
      .filter(([name]) => name === cookieName)
      .map(([, ...value]) => value.join('='));
    const viaQuery = valid(query.get('token'));
    if (!viaQuery && !cookies.some(valid))
      return reply(res, 401, '未授權：請開啟 studio 指令輸出的網址。');
    if (viaQuery)
      res.setHeader('Set-Cookie', `${cookieName}=${token}; HttpOnly; SameSite=Strict; Path=/`);
    if (pathname === '/save' || pathname === '/preview') {
      if (req.method !== 'POST') return reply(res, 405, '不支援的方法。', { Allow: 'POST' });
      return edit(req, res, pathname === '/save' ? 'save' : 'preview');
    }
    if (req.method !== 'GET') return reply(res, 405, '不支援的方法。', { Allow: 'GET' });
    const asset = assets[pathname];
    if (asset) {
      let body: Buffer;
      try {
        body = await readFile(join(root, 'dist/web', asset[0]));
      } catch {
        return reply(res, 500, '找不到網頁檔案，請先執行 npm run build。');
      }
      res.writeHead(200, { ...security, 'Content-Type': asset[1], 'Content-Length': body.length });
      return res.end(body);
    }
    if (pathname === '/events') return events(res);
    const image = /^\/runs\/([^/]+)\/image$/.exec(pathname);
    if (image) {
      let id: string;
      try {
        id = decodeURIComponent(image[1]);
      } catch {
        return reply(res, 404, '找不到紀錄。');
      }
      let body: Buffer;
      try {
        // Only ids of listed records are accepted; the browser can never name a file.
        if (!listRuns().some((run) => run.id === id && run.image !== null))
          return reply(res, 404, '找不到紀錄。');
        body = readRunImage(id);
      } catch (error) {
        return code(error) === 'ENOENT'
          ? reply(res, 404, '找不到紀錄。')
          : reply(res, 500, '無法讀取紀錄圖片。');
      }
      res.writeHead(200, { ...security, 'Content-Type': 'image/png', 'Content-Length': body.length });
      return res.end(body);
    }
    const model = /^\/runs\/([^/]+)\/model$/.exec(pathname);
    if (model) return sendModel(res, model[1]);
    reply(res, 404, '找不到資源。');
  }

  async function sendModel(res: ServerResponse, encoded: string) {
    const notFound = () => reply(res, 404, '找不到模型。');
    let id: string;
    try {
      id = decodeURIComponent(encoded);
    } catch {
      return notFound();
    }
    let handle: FileHandle | undefined;
    let size: number;
    try {
      // Only models of listed records are served; the browser can never name a file.
      const run = findRun(id);
      if (!run) return notFound();
      // O_NONBLOCK keeps a FIFO swapped in for the model from blocking a thread pool worker.
      handle = await open(run.model, constants.O_RDONLY | constants.O_NONBLOCK);
      const info = await handle.stat();
      if (!info.isFile()) {
        await handle.close();
        return notFound();
      }
      size = info.size;
    } catch (error) {
      await handle?.close().catch(() => {});
      return ['ENOENT', 'ENOTDIR', 'EISDIR'].includes(code(error) ?? '')
        ? notFound()
        : reply(res, 500, '無法讀取模型。');
    }
    res.writeHead(200, {
      ...security,
      'Content-Type': 'application/octet-stream',
      'Content-Length': size,
    });
    if (!size) {
      await handle.close();
      return res.end();
    }
    // Reading through the opened handle keeps the bytes consistent with Content-Length even if the
    // file is replaced; `end` stops a file that grows in place from overrunning it.
    const stream = handle.createReadStream({ start: 0, end: size - 1 });
    let sent = 0;
    stream.on('data', (chunk) => (sent += chunk.length));
    // Captured now: once the response ends, it no longer holds the socket.
    const socket = res.socket;
    // pipeline closes the file when the client disconnects early. A short read must drop the
    // connection, or the client would wait for bytes that Content-Length still promises.
    pipeline(stream, res, (error) => {
      if (!error && sent === size) return;
      res.destroy();
      socket?.destroy();
    });
  }

  const server = createServer((req, res) => {
    handle(req, res).catch((error) => {
      console.error('Pose Studio 請求失敗：' + describe(error));
      if (!res.headersSent) reply(res, 500, '伺服器錯誤。');
      else res.destroy();
    });
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(options.port, options.host, () => {
      server.off('error', reject);
      server.on('error', (error) => console.error('Pose Studio 伺服器錯誤：' + describe(error)));
      port = (server.address() as AddressInfo).port;
      resolve({
        host: options.host,
        port,
        urls: listUrls(options.host, port, token),
        close: () =>
          (closing ??= new Promise<void>((done) => {
            stopTimers();
            for (const client of clients) client.end();
            clients.clear();
            server.close(() => done());
            server.closeAllConnections();
            // Wait for a save already writing or re-shooting; queued ones see `closing` and stop.
          }).then(() => queue.then(() => {}))),
      });
    });
  });
}
