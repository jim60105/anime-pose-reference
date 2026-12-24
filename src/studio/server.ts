import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { constants, statSync } from 'node:fs';
import { open, readFile, type FileHandle } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { networkInterfaces } from 'node:os';
import { basename, join } from 'node:path';
import { pipeline } from 'node:stream';
import { z } from 'zod';
import { expand, loadLimits, readSource, root } from '../pose.js';
import { listRuns, readRunImage, type RunRecord } from '../runs.js';
import type { Current, PublicRun, StudioState } from './protocol.js';

export type Studio = { host: string; port: number; urls: string[]; close(): Promise<void> };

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

export function startStudio(options: { host: string; port: number }): Promise<Studio> {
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

  /** Recomputes the state; never throws, so the polling timer keeps running after any failure. */
  function refresh() {
    try {
      const errors: string[] = [];
      try {
        records = listRuns();
      } catch (error) {
        // Keep the last known records so a readable pose file is still followed.
        errors.push('執行紀錄目錄無法讀取（' + (code(error) ?? describe(error)) + '）');
      }
      const latest = records[0];
      let current: Current | null = null;
      if (latest) {
        let failed = '姿勢檔';
        try {
          const source = readSource(latest.poseFile);
          failed = '角度限制檔';
          const limits = loadLimits(latest.limitsFile ?? undefined);
          const sheet = records.find(
            (run) =>
              run.poseFile === latest.poseFile &&
              run.model === latest.model &&
              run.mode === 'preview' &&
              run.image !== null,
          );
          current = {
            runId: latest.id,
            poseId: source.pose.id,
            path: latest.poseFile,
            version: source.version,
            sheet: sheet ? { runId: sheet.id, version: sheet.version } : null,
            model: basename(latest.model),
            pose: source.pose,
            presetBones: expand({ ...source.pose, bones: {} }),
            limits,
            clamp: latest.clamp,
            // A missing model only disables the 3D view; it is not an error and its path stays private.
            modelKey: modelKey(latest.model),
          };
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
      const run = listRuns().find((item) => item.id === id);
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
          (closing ??= new Promise((done) => {
            stopTimers();
            for (const client of clients) client.end();
            clients.clear();
            server.close(() => done());
            server.closeAllConnections();
          })),
      });
    });
  });
}
