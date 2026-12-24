import { createConnection, createServer, type Socket } from 'node:net';
import { mkdirSync, lstatSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { root } from './pose.js';
import { connectBackend, type Job, type Output, type RenderBackend } from './backend.js';
const directory = join(tmpdir(), 'anime-pose-' + process.getuid!());
const path = join(directory, createHash('sha256').update(root).digest('hex').slice(0, 12) + '.sock');
type Reply = { info: Record<string, unknown>; output?: Output; error?: string };
async function execute(backend: RenderBackend, job?: Job): Promise<Reply> {
  return { info: backend.info, output: job ? await backend.render(job) : undefined };
}
function receive(socket: Socket) {
  return new Promise<string>((resolve, reject) => {
    let data = '';
    socket.setEncoding('utf8');
    socket.on('data', (chunk) => {
      data += chunk;
      if (data.endsWith('\n')) resolve(data);
    });
    socket.on('end', () => {
      if (!data.endsWith('\n')) reject(Error('worker 連線中斷'));
    });
    socket.once('error', reject);
    socket.setTimeout(120000, () => socket.destroy(Error('worker timeout')));
  });
}
function checkDirectory() {
  const dir = lstatSync(directory);
  if (!dir.isDirectory() || dir.uid !== process.getuid!() || dir.mode & 0o077)
    throw Error('worker 目錄權限錯誤');
}
async function request(job?: Job) {
  checkDirectory();
  const socket = createConnection(path);
  try {
    const result = receive(socket);
    socket.once('connect', () => socket.write(JSON.stringify({ job }) + '\n'));
    const reply: Reply = JSON.parse(await result);
    if (reply.error) throw Error(reply.error);
    return reply;
  } finally {
    socket.destroy();
  }
}
export async function run(job?: Job) {
  try {
    return await request(job);
  } catch (error) {
    if (!['ENOENT', 'ECONNREFUSED'].includes((error as NodeJS.ErrnoException).code ?? '')) throw error;
    const backend = await connectBackend();
    try {
      return await execute(backend, job);
    } finally {
      await backend.close();
    }
  }
}
export async function serve(idle: number) {
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  try {
    await request();
    throw Error('worker 已在執行');
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ECONNREFUSED') unlinkSync(path);
    else if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
  }
  const backend = await connectBackend();
  let pending = 0,
    queue = Promise.resolve(),
    timer: NodeJS.Timeout;
  const stop = () => {
    clearTimeout(timer);
    server.close(() => void backend.close());
  };
  const reset = () => {
    timer = setTimeout(stop, idle * 1000);
  };
  const server = createServer((socket) => {
    clearTimeout(timer);
    pending++;
    const data = receive(socket)
      .then((v) => JSON.parse(v))
      .catch(() => null);
    queue = queue.then(async () => {
      try {
        const payload = await data;
        if (!payload) throw Error('empty request');
        socket.end(JSON.stringify(await execute(backend, payload.job)) + '\n');
      } catch (e) {
        socket.end(JSON.stringify({ error: String(e) }) + '\n');
      } finally {
        if (--pending === 0 && server.listening) reset();
      }
    });
  });
  server.once('error', (e) => {
    console.error(e.message);
    process.exitCode = 1;
    void backend.close();
  });
  server.listen(path, () => {
    console.log(JSON.stringify({ ...backend.info, path, idle }));
    process.once('SIGTERM', stop);
    process.once('SIGINT', stop);
    reset();
  });
}
