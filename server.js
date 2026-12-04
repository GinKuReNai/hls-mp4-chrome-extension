import { randomBytes } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { createServer } from 'node:http';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { createDownloads } from './lib/downloads.js';
import { createDownloader } from './lib/ffmpeg.js';
import { createRequestHandler } from './lib/http-api.js';

const host = '127.0.0.1';
const port = 18765;
const token = randomBytes(24).toString('hex');
const directory = resolve(process.argv[2] ?? join(homedir(), 'Downloads', 'HLS'));
await mkdir(directory, { recursive: true });

const downloads = createDownloads({ download: createDownloader(directory) });
const handler = createRequestHandler({ authority: `${host}:${port}`, token, downloads });
const server = createServer({ requestTimeout: 15000, headersTimeout: 10000 }, handler);
server.on('error', error => {
  console.error(`保存サービスを開始できませんでした（${error.code ?? error.message}）。`);
  process.exitCode = 1;
});
server.listen(port, host, () => {
  console.log(`Save folder: ${directory}\nConnection key: ${token}`);
});

function shutdown() {
  server.close();
  void downloads.shutdown();
}

process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
