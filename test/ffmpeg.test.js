import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtemp, readdir, rm, stat, truncate, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { test } from 'node:test';
import { createDownloader } from '../lib/ffmpeg.js';

async function fixture(t) {
  const directory = await mkdtemp(join(tmpdir(), 'hls-test-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const child = Object.assign(new EventEmitter(), {
    stdout: new PassThrough(), stderr: new PassThrough(),
    kill() { queueMicrotask(() => child.emit('close', null)); },
  });
  const download = createDownloader(directory, {
    launch(command, args) {
      assert.equal(command, 'ffmpeg');
      assert.equal(args.at(-1), join(directory, 'test.mp4.part'));
      return child;
    },
  });
  return { directory, child, download };
}

test('publishes a 10 GiB file and reports its final size', async t => {
  const { directory, child, download } = await fixture(t);
  const size = 10 * 1024 ** 3;
  const progress = [];
  const partial = join(directory, 'test.mp4.part');
  const result = download({
    url: 'https://example.test/video.m3u8', filename: 'test.mp4',
    signal: new AbortController().signal, onBytes: bytes => progress.push(bytes), onFinalize() {},
  });
  await writeFile(partial, '');
  await truncate(partial, size);
  child.stdout.write(`total_size=${size}\n`);
  child.emit('close', 0);
  assert.equal(await result, size);
  assert.deepEqual(progress, [size]);
  assert.equal((await stat(join(directory, 'test.mp4'))).size, size);
  assert.deepEqual(await readdir(directory), ['test.mp4']);
});

test('aborting removes the partial file', async t => {
  const { directory, download } = await fixture(t);
  const controller = new AbortController();
  const result = download({
    url: 'https://example.test/video.m3u8', filename: 'test.mp4',
    signal: controller.signal, onBytes() {}, onFinalize() { assert.fail('cancelled job was published'); },
  });
  await writeFile(join(directory, 'test.mp4.part'), 'partial');
  controller.abort();
  await assert.rejects(result, { name: 'AbortError' });
  assert.deepEqual(await readdir(directory), []);
});
